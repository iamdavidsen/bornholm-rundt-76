import * as T from 'three/webgpu'
import {retire} from './retire'
import type {Visibility} from './visibility'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import {PITCH,WIDTH,DEPTH,STRIDE} from '../world/terrain'
import {ease} from '../math'
import {makeGroundMaterial} from './roadSurface'
import {coverGrowth,cornHeight,dryness,type Growth} from './botany'

interface Mark {
  x:number; z:number; dx:number; dz:number; s:number; hw:number; lines:number; mask:number
}
/** Keep survey coordinates in a spatial hash only along the narrow road corridor. */
class Survey {
  private bins=new Map<number,Mark[]>()
  constructor(net:Network){
    for(const road of net.roads) {
      const line=road.line
      const start=net.graph.get(road.a)!.length>2
      const end=net.graph.get(road.b)!.length>2
      for(let i=0;i<line.length;i++){
        const p=line[i]
        const a=line[Math.max(0,i-1)], b=line[Math.min(line.length-1,i+1)]
        const dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz)
        const head=line[Math.max(0,i-10)],tail=line[Math.min(line.length-1,i+10)]
        const curve=Math.abs((tail.x-p.x)*(p.z-head.z)-(tail.z-p.z)*(p.x-head.x))/Math.max(1,(tail.s-p.s)*(p.s-head.s))
        const dist=Math.min(start?p.s:Infinity,end?road.length-p.s:Infinity)
        const mask=ease((dist-8)/7)
        const style=road.kind==='street'||road.kind==='gravel'?0:curve>.17?1:.69
        const mark={x:p.x,z:p.z,dx:dx/l,dz:dz/l,s:p.s+road.start,hw:2/road.width,lines:style*mask,mask}
        const key=(p.x>>4)+(p.z>>4)*1024
        for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++){
          const k=key+x+z*1024
          let bin=this.bins.get(k)
          if(!bin)this.bins.set(k,bin=[])
          bin.push(mark)
        }
      }
    }
  }
  write(x:number,z:number,attrs:Float32Array,index:number){
    const bin=this.bins.get((x>>4)+(z>>4)*1024)
    if(!bin)return
    let best=Infinity,near:Mark|undefined
    for(const m of bin){
      const d=(x-m.x)**2+(z-m.z)**2
      if(d<best){best=d;near=m}
    }
    if(!near)return
    const m=near,dx=x-m.x,dz=z-m.z
    attrs[index++]=(m.dx*dz-m.dz*dx)*m.hw
    attrs[index++]=m.s+m.dx*dx+m.dz*dz
    attrs[index++]=m.lines
    attrs[index]=m.mask
  }
}
const colors=['494637','788244','ac944c','56603a','d4be91','786b5d','887e70','929054','a18e76','c79f58'].map(s=>new T.Color('#'+s))
const SIDE=128, CELLS=SIDE/PITCH, COLUMNS=WIDTH/SIDE
const LAYOUT=18
interface Chunk{mesh:T.Mesh|null;used:number}
/** Every LOD has a shared boundary sampled at two metres. The intermediate
 * triangles fan into neighbouring tiles with no curtain or crack at a seam. */
function pattern(step:number){
  const coords:number[]=[], indices:number[]=[]
  const n=CELLS/step
  function add(x:number,y:number){coords.push(x,y);return (coords.length>>1)-1}
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++)add(i*step,j*step)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1
    if(step===1 || (j>0&&i>0&&j<n-1&&i<n-1)){
      indices.push(a,c,b,b,c,d)
      continue
    }
    const p=[a]
    if(i===0)for(let k=1;k<step;k++)p.push(add(0,j*step+k))
    p.push(c)
    if(j===n-1)for(let k=1;k<step;k++)p.push(add(i*step+k,CELLS))
    p.push(d)
    if(i===n-1)for(let k=1;k<step;k++)p.push(add(CELLS,(j+1)*step-k))
    p.push(b)
    if(j===0)for(let k=1;k<step;k++)p.push(add((i+1)*step-k,0))
    p.push(a)
    const center=add((i+.5)*step,(j+.5)*step)
    for(let k=1;k<p.length;k++)indices.push(center,p[k-1],p[k])
  }
  return {coords:new Uint16Array(coords),indices:new Uint16Array(indices)}
}
const layouts=[1,2,4,8].map(pattern)
export class Landscape {
  private survey:Survey
  private growth:Growth
  private cache=new Map<number,Chunk>()
  private frame=0
  private lastX=-1e5
  private lastZ=-1e5
  private lastScale=0
  private surveyMaterial?:T.Material
  /** In flight the outside two rings shade whole fields with the same
   * atlas as the distant coast. Nearby detail keeps the road material. */
  flight(material?:T.Material){
    this.surveyMaterial=material
  }
  private active:T.Mesh[]=[]
  private readonly pending:number[]=[]
  private readonly reserve=new T.Box3()
  readonly group=new T.Group()
  private constructor(private island:Island,net:Network,private material:T.Material) {
    this.survey=new Survey(net)
    this.growth=coverGrowth(net)
    this.group.name='Bornholm · adaptive terrain'
    this.group.matrixAutoUpdate=false
  }
  static async create(island:Island,net:Network){
    return new Landscape(island,net,await makeGroundMaterial())
  }
  private build(tx:number,tz:number,level:number){
    const h=this.island.elevation
    const start=tx*CELLS+tz*CELLS*STRIDE
    let land=false
    for(let j=0;j<=CELLS&&!land;j+=5)for(let i=0;i<=CELLS;i+=5){
      if(h[start+j*STRIDE+i]>-350){land=true;break}
    }
    if(!land)return null
    const {coords,indices}=layouts[level]
    const buf=new Float32Array((coords.length>>1)*LAYOUT)
    const {road,dirt,cover}=this.island
    let lo=Infinity,hi=-Infinity
    for(let i=0,k=0;i<coords.length;i+=2,k+=LAYOUT){
      const col=coords[i],row=coords[i+1]
      const x=tx*SIDE+col*PITCH,z=tz*SIDE+row*PITCH
      const idx=start+row*STRIDE+col
      const nx=((h[idx-1]??h[idx])-(h[idx+1]??h[idx]))*.005
      const nz=((h[idx-STRIDE]??h[idx])-(h[idx+STRIDE]??h[idx]))*.005
      const inv=1/Math.sqrt(nx*nx+nz*nz+16)
      const kind=cover[idx],c=colors[kind]
      buf[k]=x;buf[k+1]=h[idx]*.005;buf[k+2]=z
      lo=Math.min(lo,buf[k+1]);hi=Math.max(hi,buf[k+1])
      buf[k+3]=nx*inv;buf[k+4]=4*inv;buf[k+5]=nz*inv
      buf[k+6]=road[idx]*.0625;buf[k+7]=dirt[idx]*.0625
      buf[k+8]=cover[idx]===5?1:cover[idx]===8?.7:0
      buf[k+9]=cover[idx]===4?1:cover[idx]===6?-1:0
      if(Math.min(road[idx],dirt[idx])<124)this.survey.write(x,z,buf,k+10)
      const occlusion=this.island.shade[idx]/255
      let ao=1-occlusion,red=1,green=1,blue=1
      if(kind===1||kind===7||kind===3){
        const dry=dryness(x,z,kind,occlusion)
        red=.53+.76*dry;green=1.02-.14*dry;blue=1.15-.27*dry
      }else if(kind===2||kind===9){
        ao*=.53+.46*cornHeight(x,z,kind)
      }else if(kind===4||kind===5){
        buf[k+17]=this.growth(x,buf[k+1],z,kind,Math.min(road[idx],dirt[idx])*.0625)
      }
      buf[k+14]=c.r*ao*red;buf[k+15]=c.g*ao*green;buf[k+16]=c.b*ao*blue
    }
    const geo=new T.BufferGeometry(),v=new T.InterleavedBuffer(buf,LAYOUT)
    geo.setAttribute('position',new T.InterleavedBufferAttribute(v,3,0))
    geo.setAttribute('normal',new T.InterleavedBufferAttribute(v,3,3))
    geo.setAttribute('cover',new T.InterleavedBufferAttribute(v,4,6))
    geo.setAttribute('track',new T.InterleavedBufferAttribute(v,4,10))
    geo.setAttribute('meadow',new T.InterleavedBufferAttribute(v,3,14))
    geo.setAttribute('growth',new T.InterleavedBufferAttribute(v,1,17))
    geo.setIndex(new T.BufferAttribute(indices,1))
    // Every tessellation includes all four corners. Record the height
    // extrema while writing the vertices and reuse the exact XZ span.
    // Avoid three extra scans of the interleaved buffer on a camera cut.
    const box=new T.Box3()
    box.min.set(tx*SIDE,lo,tz*SIDE)
    box.max.set((tx+1)*SIDE,hi,(tz+1)*SIDE)
    geo.boundingBox=box
    geo.boundingSphere=box.getBoundingSphere(new T.Sphere())
    const mesh=new T.Mesh(geo,this.material)
    mesh.matrixAutoUpdate=false
    mesh.userData.outerRing=level>=2
    mesh.receiveShadow=true
    mesh.name='Bornholm '+tx+'/'+tz+' L'+level
    return mesh
  }
  /** Reuse the same tile geometry across frames and changes of direction. */
  update(x:number,z:number,scale:number){
    if(Math.abs(this.lastX-x)+Math.abs(this.lastZ-z)<20&&scale===this.lastScale)return
    this.lastX=x;this.lastZ=z;this.lastScale=scale
    this.frame++
    for(const m of this.active)m.visible=false
    this.active.length=0
    this.pending.length=0
    const extent=1290*scale+105
    const i0=Math.max(0,Math.floor((x-extent)/SIDE)),i1=Math.min(WIDTH/SIDE-1,Math.floor((x+extent)/SIDE))
    const j0=Math.max(0,Math.floor((z-extent)/SIDE)),j1=Math.min(DEPTH/SIDE-1,Math.floor((z+extent)/SIDE))
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const d=Math.hypot((i+.5)*SIDE-x,(j+.5)*SIDE-z)
      if(d>extent)continue
      const lod=d<125+130*scale?0:d<110+350*scale?1:d<100+690*scale?2:3
      const k=(i+j*COLUMNS)*4+lod
      let item=this.cache.get(k)
      if(!item){
        // Keep both high-detail rings, the wide rear camera, a full
        // tile margin and the 20 m travel threshold resident.
        if(d>586){this.pending.push(k);continue}
        item=this.load(k)
      }
      item.used=this.frame
      if(item.mesh){
        item.mesh.visible=true
        this.active.push(item.mesh)
      }
    }
    for(const [k,item] of this.cache){
      if(this.frame-item.used<18&&this.cache.size<890)continue
      if(item.used===this.frame)continue
      if(item.mesh){item.mesh.removeFromParent();retire(item.mesh)}
      this.cache.delete(k)
    }
  }
  private load(k:number){
    const tile=k>>2
    const mesh=this.build(tile%COLUMNS,Math.floor(tile/COLUMNS),k&3)
    const item={mesh,used:this.frame}
    this.cache.set(k,item)
    if(mesh)this.group.add(mesh)
    return item
  }
  /** Keep resident tiles ready for the mirror and instant look-back.
   * Layer zero controls only the main draw, unlike Mesh.visible which
   * the separate mirror scene uses to discover its own terrain. */
  cull(view:Visibility){
    // Avoid constructing unseen distant terrain on a camera cut. Check
    // pending tiles on every pan even with the car at rest. A full tile
    // of padding builds ahead of the visible edge. The possible height
    // range is bounded by the signed 16-bit island samples at 5 mm.
    let waiting=0
    const box=this.reserve
    for(const k of this.pending){
      const tile=k>>2,i=tile%COLUMNS,j=Math.floor(tile/COLUMNS)
      box.min.set((i-1)*SIDE,-164,(j-1)*SIDE)
      box.max.set((i+2)*SIDE,164,(j+2)*SIDE)
      if(view.enabled&&!view.intersects(box)){
        this.pending[waiting++]=k
        continue
      }
      const {mesh}=this.load(k)
      if(mesh)this.active.push(mesh)
    }
    this.pending.length=waiting
    // Finish terrain around the car over the next few seconds, ensuring
    // a sustained turn or look back finds it ready without delaying entry.
    for(let n=0;n<5&&this.pending.length;n++){
      const k=this.pending.pop()!
      const {mesh}=this.load(k)
      if(mesh)this.active.push(mesh)
    }
    for(const mesh of this.active){
      mesh.layers.mask=!view.enabled||view.seesBox(mesh.geometry.boundingBox!)?1:0
      if(mesh.userData.outerRing)mesh.material=this.surveyMaterial??this.material
    }
  }
  dispose(){
    for(const tile of this.cache.values())if(tile.mesh)retire(tile.mesh)
    this.group.clear()
    this.active.length=this.pending.length=0
    this.cache.clear()
    this.group.removeFromParent()
    this.material.dispose()
  }
}
