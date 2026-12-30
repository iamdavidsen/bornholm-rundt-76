/** Run node tools/flotilla/pack.mjs after extract.py. One vertex stream
 * per hull, shared by three index streams and a single material. */
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {MeshoptEncoder as encoder,MeshoptSimplifier as simplify} from 'meshoptimizer'
const here=dirname(fileURLToPath(import.meta.url))
const out=join(here,'../../public/flotilla')
mkdirSync(out,{recursive:true})
// The flight deck can be visited on foot. Keep the master projection at
// twelve pixels per metre within a 4096 limit. The reusable non-skid
// surface carries diffuse intensity, relief and roughness in linear RGB.
function surfaces(){
  const paint=join(here,'../../../watchtower/art/navy/paint')
  for(const [input,name,size,quality] of [
    ['nonskid','deck','1248x4080','92'],
    ['flint','grit','768x768','91']
  ])execFileSync('magick',[join(paint,input+'.jpg'),'-filter','Lanczos','-resize',size,
    '-strip','-quality',quality,'-define','webp:method=6',join(out,name+'.webp')],{stdio:'inherit'})
}
if(process.argv.includes('--deck-only')){
  surfaces()
  process.exit(0)
}
await Promise.all([encoder.ready,simplify.ready])

const chunks=[Buffer.from('B76N')]
const byte=x=>Math.round(Math.max(0,Math.min(1,x))*255)
function pack(input,count,stride,mode){
  const bytes=encoder.encodeGltfBuffer(input,count,stride,mode)
  const header=Buffer.alloc(8)
  header.writeUInt32LE(count)
  header.writeUInt32LE(bytes.length,4)
  chunks.push(header,bytes)
}

for(const name of ['carrier','destroyer','frigate']){
  const data=ext=>new Uint8Array(readFileSync(join(here,'.work',name+'.'+ext))).buffer
  const points=new Float32Array(data('v'))
  const tris=new Uint32Array(data('i'))
  const n=points.length/13
  const attrs=new Float32Array(n*5)
  for(let i=0;i<n;i++){
    const r=points.subarray(13*i,13*i+13)
    attrs.set([r[6],r[7],r[8],r[11]/12,r[12]],i*5)
  }
  const reduce=(fraction,error)=>simplify.simplifyWithAttributes(tris,points,13,attrs,5,
    [.013,.013,.013,.019,.1],null,Math.floor(tris.length/3*fraction)*3,error,['Prune','Permissive'])[0]
  const mid=reduce(.31,.0025),far=reduce(.081,.0071)
  const [ids,count]=encoder.reorderMesh(tris,true,true)
  const stream=Buffer.alloc(count*16)
  for(let i=0;i<ids.length;i++){
    if(ids[i]>=count)continue
    const row=points.subarray(13*i,13*i+13),k=ids[i]*16
    for(let j=0;j<3;j++){
      stream.writeInt16LE(Math.round(row[j]*176),k+2*j)
      stream.writeInt8(Math.round(row[3+j]*127),k+8+j)
      stream[k+12+j]=byte(Math.sqrt(row[6+j]))
    }
    stream[k+6]=byte(row[9])
    stream[k+7]=byte(row[10])
    stream[k+11]=byte(row[11]/12)
    stream[k+15]=byte(row[12])
  }
  pack(stream,count,16,'ATTRIBUTES')
  for(const ix of [tris,mid,far]){
    if(ix!==tris)for(let i=0;i<ix.length;i++)ix[i]=ids[ix[i]]
    if(ix.some(v=>v>=count))throw Error('Invalid mesh '+name)
    pack(new Uint8Array(ix.buffer,ix.byteOffset,ix.byteLength),ix.length,4,'TRIANGLES')
  }
  console.log(name,count,'vertices, triangles at each range:',tris.length/3,mid.length/3,far.length/3)
}
const fleet=Buffer.concat(chunks)
writeFileSync(join(out,'hulls.bin'),fleet)
console.log(fleet.byteLength,'bytes')
surfaces()
