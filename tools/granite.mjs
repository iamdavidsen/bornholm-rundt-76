/** Simplify the continuous shell and the film's small shoreline scans.
 * All levels use one vertex pool. Lock both sides of each section boundary
 * and quantize on the same global 1/512 m lattice to avoid LOD cracks. */
import {readFileSync as read, writeFileSync as write} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {MeshoptSimplifier as simplify, MeshoptEncoder as encoder} from 'meshoptimizer'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const game=join(dirname(fileURLToPath(import.meta.url)),'..')
const [dest,surface]=process.argv.slice(2)
if(!surface)throw Error('Use tools/granite.py to generate the surveyed sections before packing.')
await Promise.all([simplify.ready,encoder.ready])

const out=[],roots=[]
const totals=[0,0,0]
const numbers=values=>Buffer.from(Int32Array.from(values).buffer)
function pack(verts,levels,offset){
  const [remap,n]=encoder.reorderMesh(levels[0],true,true)
  if(n>65534)throw Error('Oversized ledge: '+n)
  for(const tri of levels.slice(1))for(let i=0;i<tri.length;i++)tri[i]=remap[tri[i]]
  // A locked vertex can become isolated if all of its triangles collapse.
  // Emit a plant only when the root still belongs to the coarsest surface.
  const surviving=new Set(levels.at(-1))
  const data=Buffer.alloc(n*12)
  for(let i=0;i<remap.length;i++){
    const j=remap[i]*12,b=11*i
    if(j>=data.length)continue
    for(let k=0;k<3;k++)data.writeInt16LE(Math.round((verts[b+k]-offset[k])*512),j+2*k)
    const x=verts[b+3],y=verts[b+4],z=verts[b+5]
    const len=Math.abs(x)+Math.abs(y)+Math.abs(z)||1
    const u=z>=0?x/len:(1-Math.abs(y)/len)*(x<0?-1:1)
    const v=z>=0?y/len:(1-Math.abs(x)/len)*(y<0?-1:1)
    data.writeInt8(Math.round(u*127),j+6)
    data.writeInt8(Math.round(v*127),j+7)
    for(let k=0;k<4;k++)data[j+8+k]=Math.round(255*Math.max(0,Math.min(1,verts[b+6+k])))
    if(verts[b+10]&&surviving.has(remap[i]))roots.push(verts[b],verts[b+1],verts[b+2],verts[b+10])
  }
  const bytes=encoder.encodeVertexBufferLevel(data,n,12,2,0)
  out.push(numbers([...offset,n,bytes.length]),bytes)
  for(const [i,tri] of levels.entries()){
    if(tri.some(a=>a>=n))throw Error('Bad vertex remap')
    const packed=encoder.encodeIndexBuffer(new Uint8Array(tri.buffer,tri.byteOffset,tri.byteLength),tri.length,4)
    out.push(numbers([tri.length,packed.length]),packed)
    totals[i]+=tri.length/3
  }
}

// Scans only supply the silhouettes of ankle-high talus, individual
// fieldstones and wave-polished reefs. Their mineral grains are projected
// in world space, avoiding UV islands broken by mesh simplification.
const scans=[
  ['coast_rocks_05',0,970,178,65],
  ['coast_land_rocks_03',0,1380,326,108],
  ['boulder_01',0,465,108,33],
  ['rock_moss_set_01',0,494,99,36],
  ['rock_moss_set_01',3,366,88,31],
  ['rock_moss_set_02',2,287,68,29],
  ['coast_rocks_03',0,2560,620,170]
]
for(const [id,[name,part,...targets]] of scans.entries()){
  const root=join(game,'..','production/assets/scans',name)
  const data=JSON.parse(read(join(root,name+'.gltf')))
  const buffers=data.buffers.map(b=>read(join(root,b.uri)))
  function array(index){
    const a=data.accessors[index],v=data.bufferViews[a.bufferView],b=buffers[v.buffer]
    const len={VEC2:2,VEC3:3,SCALAR:1}[a.type]
    const T={5126:Float32Array,5123:Uint16Array,5125:Uint32Array,5121:Uint8Array}[a.componentType]
    return new T(b.buffer,b.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*len)
  }
  const p=data.meshes[part].primitives[0],pos=array(p.attributes.POSITION),normal=array(p.attributes.NORMAL)
  let ix=Uint32Array.from(array(p.indices))
  const levels=targets.map(target=>{
    ;[ix]=simplify.simplify(ix,pos,3,3*target,.62,['Prune','Permissive'])
    if(ix.length/3>target*1.35)[ix]=simplify.simplifySloppy(ix,pos,3,null,target*3,1)
    return ix
  })
  const verts=new Float32Array(pos.length/3*11)
  const top=data.accessors[p.attributes.POSITION].max[1]
  for(const i of levels[0]){
    const b=11*i
    for(let j=0;j<3;j++){
      verts[b+j]=pos[3*i+j]
      verts[b+j+3]=normal[3*i+j]
    }
    const height=pos[3*i+1]/top
    const flat=Math.max(0,normal[3*i+1])
    const band=Math.sin(6*pos[3*i]+4*pos[3*i+1]-2*pos[3*i+2])
    verts[b+6]=.31+.28*height+.11*band
    verts[b+7]=.39*(1-height)+.14*(1-flat)
    verts[b+8]=.41+.18*band
    verts[b+9]=(id===3||id===4 ? .31 : .04)+flat*.36
  }
  pack(verts,levels,[0,0,0])
}

const raw=read(surface)
let tiles=0,offset=0
function take(Type,n){
  const array=new Type(raw.buffer,raw.byteOffset+offset,n)
  offset+=array.byteLength
  return array
}
while(offset<raw.length){
  const [rows,cols,count,kind]=take(Uint32Array,4)
  const verts=take(Float32Array,rows*cols*11)
  const indices=take(Uint32Array,count)
  const attrs=new Float32Array(rows*cols*7),lock=new Uint8Array(rows*cols)
  const origin=[0,1,2].map(j=>{
    let lo=Infinity,hi=-Infinity
    for(let i=j;i<verts.length;i+=11){lo=Math.min(lo,verts[i]);hi=Math.max(hi,verts[i])}
    return Math.round((lo+hi)*.5)
  })
  for(let i=0;i<rows*cols;i++){
    if(i<cols||i>=(rows-1)*cols||(kind===2&&(i%cols===0||i%cols===cols-1))||verts[11*i+10])lock[i]=1
    for(let k=0;k<7;k++)attrs[i*7+k]=verts[i*11+3+k]
  }
  const levels=[]
  let ix=indices
  for(const [k,fraction] of (kind===2?[.162,.059,.022]:kind===1?[.146,.045,.009]:[.185,.043,.009]).entries()){
    const n=Math.max(3,3*Math.floor(count/3*fraction))
    ;[ix]=simplify.simplifyWithAttributes(ix,verts,11,attrs,7,
      [.045,.045,.045,.051,.092,.044,.036],lock,n,(kind===2?[.57,1.32,3.8]:[.173,.42,1.52])[k],kind===2?['ErrorAbsolute','LockBorder']:['ErrorAbsolute'])
    levels.push(ix)
  }
  pack(verts,levels,origin)
  tiles++
}
const header=numbers([0x34374842,scans.length,tiles,roots.length/4])
const packed=gzipSync(Buffer.concat([header,Buffer.from(Float32Array.from(roots).buffer),...out]),{level:6})
write(join(dest,'stone.bin.gz'),packed)
console.log(tiles,'continuous sections;',totals,'LOD triangles;',roots.length/4,'rooted tufts;',packed.length,'bytes')
