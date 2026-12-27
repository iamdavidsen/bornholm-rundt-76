/**
 * Recover the film wiper vertices on the four compressed body shells.
 * Read only the released meshopt data. No change to dry models or draws.
 */
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MeshoptDecoder } from 'meshoptimizer'

const root=join(dirname(fileURLToPath(import.meta.url)),'../..')
const model={
  gt:[.731,.539,.727,.008,-.064,.588,1.183,.044,1,1],
  rs:[.817,.695,.733,.266,.215,.603,1.306,.055,1,1],
  rally:[.931,.782,.721,.411,.351,.61,1.357,.041,.954,.917],
  wedge:[.857,.697,.737,-.087,-.137,.57,1.126,.04,1.037,1.044]
}
await MeshoptDecoder.ready

function source(kind){
  const packed=read(join(root,'public/cars/'+kind+'.glb'))
  const end=20+packed.readUInt32LE(12)
  const file=JSON.parse(packed.toString('utf8',20,end))
  const info=file.extras
  function raw(accessor){
    const view=file.bufferViews[file.accessors[accessor].bufferView]
    const ext=view.extensions.EXT_meshopt_compression
    const data=Buffer.alloc(ext.count*ext.byteStride)
    const start=end+8+ext.byteOffset
    MeshoptDecoder.decodeGltfBuffer(data,ext.count,ext.byteStride,packed.subarray(start,start+ext.byteLength),ext.mode,ext.filter)
    return data
  }
  function part(id){
    const prim=file.meshes[info.lods[0][id]].primitives[0]
    const stream=raw(prim.attributes.POSITION)
    const index=raw(prim.indices)
    const v=[]
    for(let i=0;i<stream.length;i+=info.stride){
      const key=info.keys[(stream.readUInt16LE(i+24)>>13)+(stream.readUInt16LE(i+26)>>13)*8]
      const [x,y,z]=[0,2,4].map(o=>stream.readInt16LE(i+o)/info.quantize)
      v.push({key,x,y,z})
    }
    const ids=new Uint16Array(index.buffer,index.byteOffset,index.length/2)
    const label=Int32Array.from(v,(_,i)=>i)
    function find(i){
      while(label[i]!==i)i=label[i]
      return i
    }
    for(let i=0;i<ids.length;i+=3){
      const a=find(ids[i]),b=find(ids[i+1]),c=find(ids[i+2]),m=Math.min(a,b,c)
      label[a]=label[b]=label[c]=m
    }
    const groups=new Map()
    v.forEach(({x,y,z,key},i)=>{
      const tag=find(i)
      if(!groups.has(tag))groups.set(tag,{tag,key,ids:[],lo:[1e5,1e5,1e5],hi:[-1e5,-1e5,-1e5]})
      const g=groups.get(tag)
      g.ids.push(i)
      for(const [j,h] of [x,y,z].entries()){
        g.lo[j]=Math.min(g.lo[j],h)
        g.hi[j]=Math.max(g.hi[j],h)
      }
    })
    for(const g of groups.values())g.mid=g.lo.map((a,i)=>(a+g.hi[i])/2)
    return {v,groups}
  }
  return {body:part('body'),canopy:part('glass')}
}

const models={}
for(const [kind,f] of Object.entries(model)){
  const [ym,ye,xe,yt,yc,xt,zt,d,sx,sy]=f
  const {body,canopy}=source(kind)
  const sill=[]
  for(let i=0;i<=21;i++){
    const q=i/21
    const x=q*xe*sx,z=-(ym+(ye-ym)*q*q)*sy
    const points=canopy.v.filter(v=>Math.abs(v.x-x)<.00015&&Math.abs(v.z-z)<.00015)
    if(!points.length)throw Error('Missing sill at '+kind+' '+i)
    sill.push(+points[0].y.toFixed(5))
  }
  // Geometry is packed by original material component. Fit and verify
  // the ranges near the lower trim, rejecting unrelated bonnet clips.
  const ranges=[]
  for(const g of body.groups.values()){
    const [x,y,z]=g.mid
    if(Math.abs(x)>=.64||y<=Math.min(...sill)-.02||y>=Math.max(...sill)+.16||
       z>=-ym*sy+.29||z<=-ym*sy-.07)continue
    for(const i of g.ids){
      const last=ranges.at(-1)
      if(!last||last.key!==g.key||last.end!==i)ranges.push({key:g.key,start:i,end:i+1})
      else last.end++
    }
  }
  const spans=[]
  function part(key,n){
    const hits=ranges.filter(r=>r.key===key&&r.end-r.start===n*2)
    if(hits.length!==1)throw Error('Check geometry of '+kind+' '+key+' '+n)
    return hits[0].start
  }
  function pair(key,count,from=0,to=count,link=0){
    spans.push([part(key,count)+from,count,to-from,link])
  }
  const full=kind==='gt'||kind==='rs'
  if(full){
    pair('tyre',270)
    pair('steel',306,0,162)
    pair('alloy',336,0,160)
    pair('alloy',336,256,336)
    pair('black',128)
    pair('graphite',1139,0,891)
    pair('graphite',1139,891,1139,1)
    pair('chrome',96,0,96,1)
  }else{
    pair('black',105)
    pair('steel',75)
    pair('graphite',36,0,36,1)
  }
  // Reject changed vertex order before the animation can affect other parts.
  for(const [offset,stride,n] of spans){
    for(let i=0;i<n;i++){
      if(body.v[offset+i].x>0||body.v[offset+stride+i].x<0)throw Error(kind+' mixed blades at '+offset)
    }
  }
  models[kind]={f,sill,spans,size:body.v.length}
  console.log(kind,2*spans.reduce((sum,v)=>sum+v[2],0),'moving vertices')
}
const target=join(root,'src/render/wiperRig.json')
const result=JSON.stringify(models)+'\n'
if(process.argv.includes('--check')){
  if(read(target,'utf8')!==result)throw Error('Stale calibration. Regenerate wiperRig.json.')
  console.log('The four wiper calibrations match the published vehicle GLBs.')
}else write(target,result)

