import {binary,compressedSite} from '../assets'
import {treeStreams} from '../fieldData'
import * as T from 'three/webgpu'
import type {Copse,Flora,Plant} from '../world/flora'
import type {Island} from '../world/terrain'
import {TAU,ease,random} from '../math'
import {makeTreeMaterials} from './treeMaterials'
import {activeView} from './visibility'
import {SUN} from './lighting'

interface Tree {name:string;radius:number;bottom:number;top:number;height:number}

const crownHeight=(tree:Tree,p:Plant)=>tree.top*p.scale*(1.09-.15*p.warmth)
const crownBase=(tree:Tree,p:Plant)=>tree.bottom*p.scale*1.1
const crownRadius=(tree:Tree,p:Plant)=>tree.radius*p.scale*(.92+.19*p.warmth)
const crownPadding=.55
const endDistance=(range:number,p:Plant)=>range*(.913+p.warmth*.087)
const detailDistance=(detail:number,p:Plant)=>detail*(.81+.19*p.scale)
const focusLimit=1.12
const edgeFade=(d:number,end:number)=>ease((d/end-.84)/.16)

function nearModels(data:ArrayBuffer){
  const geometries:T.BufferGeometry[]=[]
  let pos=0
  while(pos<data.byteLength){
    const [count,indexCount]=new Uint32Array(data,pos,2)
    pos+=8
    const v=new T.InterleavedBuffer(new Float32Array(data,pos,count),11)
    pos+=count*4
    const geo=new T.BufferGeometry()
    geo.setIndex(new T.BufferAttribute(new Uint16Array(data,pos,indexCount),1))
    pos+=((indexCount+1)&~1)*2
    geo.setAttribute('position',new T.InterleavedBufferAttribute(v,3,0))
    geo.setAttribute('normal',new T.InterleavedBufferAttribute(v,3,3))
    geo.setAttribute('uv',new T.InterleavedBufferAttribute(v,2,6))
    geo.setAttribute('color',new T.InterleavedBufferAttribute(v,3,8))
    geometries.push(geo)
  }
  return geometries
}

function farModel(tree:Tree,row:number,h:number){
  const {radius:r,bottom:b,top:t,height}=tree
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([-r,b,0,r,b,0,r,t,0,-r,t,0],3))
  geo.setAttribute('normal',new T.Float32BufferAttribute([0,0,1,0,0,1,0,0,1,0,0,1],3))
  const v=1-(row+height)/h,u=1-row/h
  geo.setAttribute('uv',new T.Float32BufferAttribute([0,v,.125,v,.125,u,0,u],2))
  geo.setIndex([0,1,2,0,2,3])
  return geo
}

/** Regeneration under the mature trees. All stems large enough to hit are
 * owned by world/flora. Keep the low growth off the roads and out of towns. */
function understory(c:Copse,island:Island){
  const rng=random(c.x*5179+c.z*31489)
  const plants:Plant[]=[]
  for(const p of c.items){
    if(p.index>=7||rng()<.28||island.land(p.x,p.z)!=='forest')continue
    const a=TAU*rng(),r=1.3+rng()*2.9
    const x0=p.x+r*Math.sin(a),z0=p.z+r*Math.cos(a)
    const n=1+(rng()*2.71|0)
    for(let i=0;i<n;i++){
      const x=x0+(rng()-.5)*3.2,z=z0+(rng()-.5)*3.2
      const scale=(.26+.54*rng())*(i===0?1:.69)
      if(island.shoulder(x,z)<2.05||island.land(x,z)!=='forest')continue
      const y=island.height(x,z)
      if(y<1.24)continue
      plants.push({x,y:y-.06,z,scale,index:7+(rng()*3|0),yaw:rng()*TAU,warmth:rng()*.86})
    }
  }
  return plants
}

function upload(attr:T.InstancedBufferAttribute,count:number){
  attr.clearUpdateRanges()
  attr.addUpdateRange(0,count*attr.itemSize)
  attr.needsUpdate=true
}

const tilt=new T.Quaternion(),around=new T.Quaternion()
const localEye=new T.Vector3(),size=new T.Vector3(),root=new T.Vector3()
/** The impact rotation is in world space. For a crown, face the eye
 * around the *new* trunk axis. Its slice in the eight-view atlas still
 * depends on the yaw of the original tree. The mirror uses the same pose. */
export function tiltedTree(matrix:T.Matrix4,p:Plant,eye?:T.Vector3){
  const m=p.motion!
  root.set(m.x,m.y,m.z)
  tilt.set(m.qx,m.qy,m.qz,m.qw)
  let yaw=p.yaw
  if(eye){
    localEye.subVectors(eye,root).applyQuaternion(around.copy(tilt).conjugate())
    yaw=Math.atan2(localEye.x,localEye.z)
  }
  const width=p.scale*(.92+.19*p.warmth)
  size.set(width,p.scale*(1.09-.15*p.warmth),width)
  tilt.multiply(around.setFromAxisAngle(T.Object3D.DEFAULT_UP,yaw))
  matrix.compose(root,tilt,size)
  const angle=(yaw-p.yaw)/TAU
  return (angle-Math.floor(angle))*8
}

/** The trunk and all shoots of a tree share their matrix, tint and dissolve
 * threshold. The materials reproject the current world position for temporal
 * filtering, so the active rows can be written consecutively. */
class Batch {
  private objects:T.InstancedMesh[]=[]
  private count=0
  private total=0
  private detail:T.InstancedBufferAttribute
  private colors:T.InstancedBufferAttribute
  private matrix:T.InstancedBufferAttribute
  private tilted=new T.Matrix4()
  constructor(private cap:number,private impostor:boolean,private sunOnly=false){
    this.detail=new T.InstancedBufferAttribute(new Float32Array(cap*2),2).setUsage(T.StreamDrawUsage)
    this.colors=new T.InstancedBufferAttribute(new Float32Array(cap*3),3).setUsage(T.StreamDrawUsage)
    this.matrix=new T.InstancedBufferAttribute(new Float32Array(cap*16),16).setUsage(T.StreamDrawUsage)
  }
  add(group:T.Group,geometry:T.BufferGeometry,material:T.Material,name:string,order:number){
    if(this.sunOnly){
      // Share the vertex/index buffers; only instance attributes need
      // independent rows for the sun and the driving camera.
      const copy=new T.BufferGeometry().setIndex(geometry.index)
      for(const [name,attribute] of Object.entries(geometry.attributes))copy.setAttribute(name,attribute)
      geometry=copy
    }
    geometry.setAttribute('forest',this.detail)
    const mesh=new T.InstancedMesh(geometry,material,0)
    mesh.instanceMatrix=this.matrix
    mesh.instanceColor=this.colors
    mesh.name=name
    mesh.count=0
    mesh.castShadow=this.sunOnly
    mesh.receiveShadow=!this.impostor&&!this.sunOnly
    mesh.frustumCulled=false
    mesh.renderOrder=order
    if(this.sunOnly){
      mesh.onBeforeShadow=()=>{mesh.count=this.total}
      mesh.onAfterShadow=()=>{mesh.count=0}
    }
    this.objects.push(mesh)
    group.add(mesh)
    return mesh
  }
  include(p:Plant,threshold:number,dx:number,dz:number,d:number,eye:T.Vector3){
    if(this.count>=this.cap)return
    const i=this.count++,k=i*16,a=this.matrix.array
    // The needles are cooler than beech. The same tint follows every
    // shoot, trunk and far crown, including during their overlap.
    const pine=p.index>=4&&p.index<7
    const bright=.83+.37*p.warmth
    const red=pine?.812:p.index===1?.984:.868
    const blue=pine?1.426:p.index===1?1.013:1.227
    this.colors.setXYZ(i,bright*(red+.217*p.warmth),bright,bright*(blue-.337*p.warmth))
    if(p.motion){
      const slice=tiltedTree(this.tilted,p,this.impostor?eye:undefined)
      const {qx,qz}=p.motion
      const upright=Math.max(0,1-2*(qx*qx+qz*qz))
      this.detail.setXY(i,threshold,this.impostor?slice:upright)
      this.tilted.toArray(a,k)
      return
    }
    const width=p.scale*(.92+.19*p.warmth)
    const height=p.scale*(1.09-.15*p.warmth)
    let c:number,s:number,azimuth=1
    if(this.impostor){
      c=dz/d;s=dx/d
      const angle=(Math.atan2(s,c)-p.yaw)/TAU
      azimuth=(angle-Math.floor(angle))*8
    }else{
      c=Math.cos(p.yaw);s=Math.sin(p.yaw)
    }
    this.detail.setXY(i,threshold,azimuth)
    // A compacted slot may have belonged to a fallen tree last frame.
    a[k+1]=a[k+4]=a[k+6]=a[k+9]=0
    a[k]=width*c;a[k+2]=-width*s;a[k+5]=height
    a[k+8]=width*s;a[k+10]=width*c
    a[k+12]=p.x;a[k+13]=p.y;a[k+14]=p.z;a[k+15]=1
  }
  commit(){
    const n=this.total=this.count
    for(const mesh of this.objects){
      mesh.count=this.sunOnly?0:n
      mesh.visible=n>0
    }
    if(!n)return
    upload(this.matrix,n)
    upload(this.colors,n)
    upload(this.detail,n)
    this.count=0
  }
}

export async function makeGrove(flora:Flora,island?:Island){
  const [materials,metadata,data]=await Promise.all([
    makeTreeMaterials(),
    fetch('./world/grove.json').then(r=>r.json() as Promise<Tree[]>),
    binary(compressedSite?'./world/copse.bin.gz':'./world/trees.bin.gz')
  ])
  const group=new T.Group()
  group.name='Bøg, fyr og krat'
  if(compressedSite)treeStreams(data)
  const templates=nearModels(data)
  const foliage:{cover:T.InstancedMesh,shoots:T.InstancedMesh}[]=[]
  const near:Batch[]=[],far:Batch[]=[],depth:Batch[]=[]
  const atlasHeight=metadata.reduce((h,tree)=>h+tree.height,0)
  let row=0
  for(let i=0;i<metadata.length;i++){
    const tree=metadata[i]
    const real=new Batch(i>=7?360:320,false)
    const fake=new Batch(i>=7?2200:10400,true)
    real.add(group,templates[2*i],i>=4&&i<7?materials.pine:materials.beech,tree.name+' · bark',0)
    const cover=real.add(group,templates[2*i+1],materials.cover,tree.name+' · leaf depth',-1)
    const shoots=real.add(group,templates[2*i+1],materials.leaf,tree.name+' · shoots',1)
    foliage.push({cover,shoots})
    const shade=new Batch(i>=7?360:320,false,true)
    shade.add(group,templates[2*i],i>=4&&i<7?materials.pine:materials.beech,tree.name+' · trunk shadow',0)
    shade.add(group,templates[2*i+1],materials.leaf,tree.name+' · canopy shadow',1)
    depth.push(shade)
    fake.add(group,farModel(tree,row,atlasHeight),materials.crown,tree.name+' · crown',2)
    row+=tree.height
    near.push(real);far.push(fake)
  }
  const batches=[...near,...far,...depth]
  const projected=new T.Sphere()
  const bounds=new T.Sphere(),vp=new T.Matrix4(),frustum=new T.Frustum()
  // Survey once after all local landscape edits. These bounds are only
  // used beyond the maximum shrub and sun-caster distance. A fallen tree
  // always takes the individual path regardless of where its roots were.
  const ceiling=new Float32Array(128*144),floor=new Float32Array(128*144)
  const reachXZ=new Float32Array(128*144)
  // Keep the original plants in draw order so later impacts still reach
  // both detail levels. Distant cells never need their understory.
  const stems:Plant[][]=[]
  const centreRadius=new Float32Array(128*144)
  for(const [key,cell] of flora){
    const trees=cell.items.filter(p=>p.index<7)
    stems[key]=trees
    let high=-Infinity,low=Infinity,r=0,centre=0
    for(const p of trees){
      const tree=metadata[p.index],top=p.y+crownHeight(tree,p)
      const y=(top+p.y+crownBase(tree,p))*.5
      centre=Math.max(centre,(p.x-cell.x)**2+(y-cell.y)**2+(p.z-cell.z)**2)
      high=Math.max(high,top+.6)
      low=Math.min(low,top+.5)
      const width=crownRadius(tree,p)+.6
      r=Math.max(r,Math.max(Math.abs(p.x-cell.x),Math.abs(p.z-cell.z))+width)
    }
    // Include a centimetre of slack for rounding to Float32.
    centreRadius[key]=Math.sqrt(centre)+.01
    ceiling[key]=high;floor[key]=low;reachXZ[key]=r
  }
  const thickets=new Map<Copse,{plants:Plant[],used:number}>()
  let frame=0
  function update(camera:T.Camera,scale=1,t=0,pixels=0){
    frame++
    materials.clock.value=t
    camera.updateMatrixWorld()
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp,camera.coordinateSystem,camera.reversedDepth)
    const {x,z}=camera.position,view=activeView(camera)
    const range=1220*scale
    const shrubRange=296*scale
    const treeDetail=94*scale+6,shrubDetail=38*scale+3
    function projectedCrown(p:Plant){
      const tree=metadata[p.index],h=tree.top*p.scale,shift=.5*h/SUN.y
      projected.center.set(p.x-shift*SUN.x,p.y+h*.48,p.z-shift*SUN.z)
      projected.radius=shift*1.12+tree.radius*p.scale
      return frustum.intersectsSphere(projected)
    }
    function include(p:Plant,clear=false){
      const m=p.motion
      if(m?.hidden)return
      const dx=x-(m??p).x,dz=z-(m??p).z,d2=dx*dx+dz*dz
      const shrub=p.index>=7
      const end=endDistance(shrub?shrubRange:range,p)
      if(d2>=end*end)return
      const d=Math.sqrt(d2)
      const swap=m?Math.max(126,165*scale):detailDistance(shrub?shrubDetail:treeDetail,p)
      const reach=view&&!m&&d<swap*focusLimit?swap*(1+.1*view.aim(-dx,-dz,d)):swap
      const real=ease((reach-d)/(.23*reach))
      if(view&&!m){
        const tree=metadata[p.index]
        const h=crownHeight(tree,p),low=crownBase(tree,p)
        const width=crownRadius(tree,p)+crownPadding
        const half=(h-low)*.5
        bounds.center.set(p.x,p.y+low+half,p.z)
        bounds.radius=Math.sqrt(half*half+width*width)+crownPadding
        const shown=frustum.intersectsSphere(bounds)&&(clear||!view.hidden(p.x,p.y+h+crownPadding,p.z,width))
        if(!shown){
          if(real>0&&projectedCrown(p)&&view.casts(bounds.center,bounds.radius))depth[p.index].include(p,real,0,0,1,camera.position)
          return
        }
        if(real>0){
          near[p.index].include(p,real,dx,dz,d,camera.position)
          if(view.withinMap(bounds.center,bounds.radius))depth[p.index].include(p,real,0,0,1,camera.position)
        }
        if(real<1)far[p.index].include(p,real+edgeFade(d,end),dx,dz,d,camera.position)
        return
      }
      if(real>0&&(m||projectedCrown(p))){
        // Keep a moving, falling tree even after its crown has left
        // the upright model's bounds.
        near[p.index].include(p,real,dx,dz,d,camera.position)
        depth[p.index].include(p,real,0,0,1,camera.position)
      }
      if(real<1)far[p.index].include(p,real+edgeFade(d,end),dx,dz,d,camera.position)
    }
    // Every upright crown centre in this cell is inside the frustum.
    // Partially obscured ridges still need a horizon test per tree.
    function distant(p:Plant,clear:boolean){
      if(p.motion){include(p);return}
      const dx=x-p.x,dz=z-p.z,d2=dx*dx+dz*dz
      const end=endDistance(range,p)
      if(d2>=end*end)return
      const d=Math.sqrt(d2)
      if(d<detailDistance(treeDetail,p)*focusLimit){include(p,clear);return}
      if(!clear&&view){
        const tree=metadata[p.index]
        if(view.hidden(p.x,p.y+crownHeight(tree,p)+crownPadding,p.z,crownRadius(tree,p)+crownPadding))return
      }
      far[p.index].include(p,edgeFade(d,end),dx,dz,d,camera.position)
    }
    const firstI=Math.max((x-range)>>6,0),lastI=Math.min((x+range)>>6,127)
    const firstJ=Math.max((z-range)>>6,0),lastJ=Math.min((z+range)>>6,143)
    for(let j=firstJ;j<=lastJ;j++)for(let i=firstI;i<=lastI;i++){
      const key=i+j*128,cell=flora.get(key)
      if(!cell)continue
      const d=(cell.x-x)**2+(cell.z-z)**2
      if(d>(range+54)**2)continue
      bounds.center.set(cell.x,cell.y,cell.z)
      bounds.radius=d<139*139?99:62
      if(!frustum.intersectsSphere(bounds))continue
      if(view&&d>(shrubRange+70)**2){
        if(!reachXZ[key])continue
        const status=view.occlusion?view.horizon.enclosure(cell.x,cell.z,floor[key],ceiling[key],reachXZ[key]):0
        if(status>0){
          for(const p of cell.items)if(p.motion)include(p)
          continue
        }
        let inside=true
        for(const plane of frustum.planes){
          if(plane.distanceToPoint(bounds.center)<centreRadius[key]){inside=false;break}
        }
        if(inside){
          for(const p of stems[key])distant(p,status<0)
        }else for(const p of stems[key])include(p,status<0)
        continue
      }
      for(const p of cell.items)include(p)
      if(island&&d<(shrubRange+54)**2){
        let extra=thickets.get(cell)
        if(!extra){
          extra={plants:understory(cell,island),used:frame}
          thickets.set(cell,extra)
        }
        extra.used=frame
        for(const p of extra.plants)include(p)
      }
    }
    if(frame%120===0)for(const [cell,item] of thickets)if(item.used<frame-120)thickets.delete(cell)
    for(const batch of batches)batch.commit()
    // Against dense leaf layers a cheap alpha and depth pass can reject
    // hidden pixels before lighting. At smaller sizes a single drawing of
    // the branches is cheaper. Leave the sun and mirror passes unchanged.
    const layered=pixels>=5_000_000
    for(const {cover,shoots} of foliage){
      cover.visible=layered&&shoots.visible
      shoots.material=layered?materials.lit:materials.leaf
    }
  }
  const bore=new T.Vector3()
  function sightline(camera:T.Camera,car?:{x:number,y:number,z:number},inside=false){
    const aim=materials.sight.value
    if(inside){
      camera.getWorldDirection(bore)
      aim.set(bore.x,bore.y,bore.z,-1.47)
      return
    }
    if(!car){aim.set(0,0,0,0);return}
    const p=camera.position,x=car.x-p.x,y=car.y+.86-p.y,z=car.z-p.z
    const distance=Math.max(1,Math.hypot(x,y,z))
    aim.set(x/distance,y/distance,z/distance,Math.max(0,distance-.65))
  }
  return {group,update,sightline}
}
