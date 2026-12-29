import * as T from 'three/webgpu'
import {activeView} from './visibility'
import type {XYZ} from '../math'

type Batch={
  mesh:T.InstancedMesh
  slots:(Instance|undefined)[]
  count:number
  drawn:number
  shadowCount:number
  tail:Instance[]
  dirty:boolean
}
interface Instance extends XYZ {lod:Batch[],switches:number[],matrix:T.Matrix4,tint:T.Color,range:number,bounds:number,moved:boolean}
const cellKey=(p:XYZ)=>(p.x>>6)+(p.z>>6)*128
interface Cell extends XYZ {items:Instance[],reach:number}
export interface Model {
  lod:Batch[]
  switches:number[]
  max:number
  bounds:number
}
export interface Piece {geometry:T.BufferGeometry,material:T.Material,at?:number,shadow?:boolean,receive?:boolean,cap?:number}

/** Position-binned draw compaction for identical static details. No per-frame
 * matrix construction. Never determines the simulation or collision geometry. */
export class Scatter {
  readonly group=new T.Group()
  private cells=new Map<number,Cell>()
  private batches:Batch[]=[]
  private vp=new T.Matrix4()
  private frustum=new T.Frustum()
  private sphere=new T.Sphere()
  constructor(name:string){this.group.name=name}
  model(name:string,pieces:Piece[],range:number,bounds:number,capacity=600):Model{
    const lod=pieces.map(p=>{
      const mesh=new T.InstancedMesh(p.geometry,p.material,p.cap??capacity)
      mesh.instanceMatrix.setUsage(T.StreamDrawUsage)
      mesh.castShadow=p.shadow??true
      mesh.receiveShadow=p.receive??true
      mesh.count=0
      mesh.name=name
      mesh.visible=false
      mesh.frustumCulled=false
      this.group.add(mesh)
      const batch:Batch={mesh,slots:[],count:0,drawn:0,shadowCount:0,tail:[],dirty:false}
      if(mesh.castShadow){
        mesh.onBeforeShadow=()=>{mesh.count=batch.shadowCount}
        mesh.onAfterShadow=()=>{mesh.count=batch.drawn}
      }
      this.batches.push(batch)
      return batch
    })
    return {lod,switches:pieces.map(p=>p.at??0),max:range,bounds}
  }
  private insert(item:Instance){
    const {x,y,z,range,bounds}=item
    const key=cellKey(item)
    let cell=this.cells.get(key)
    if(!cell){
      cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y,items:[],reach:0}
      this.cells.set(key,cell)
    }
    cell.reach=Math.max(range+bounds,cell.reach)
    cell.items.push(item)
  }
  add(model:Model,matrix:T.Matrix4,color:T.ColorRepresentation=0xffffff,range=model.max){
    const x=matrix.elements[12],y=matrix.elements[13],z=matrix.elements[14]
    const item={x,y,z,matrix,tint:new T.Color(color),range,bounds:model.bounds,lod:model.lod,switches:model.switches,moved:false}
    this.insert(item)
    return item
  }
  place(model:Model,x:number,y:number,z:number,yaw=0,w=1,h=w,d=w,color:T.ColorRepresentation=0xffffff){
    const m=new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(w,h,d)).setPosition(x,y,z)
    return this.add(model,m,color)
  }
  /** Rigid unit-scale instances. Relocate a loose prop only when it crosses a
   * tile edge, retaining the existing upload and distance-culling machinery. */
  move(item:Instance,p:T.Vector3,rotation:T.Quaternion){
    const key=cellKey(item)
    // The instance can return to an earlier LOD or vacated slot. Mark
    // old copies stale even if the final move was visible in a different one.
    if(!item.moved)for(const b of item.lod){
      for(let i=0;i<b.slots.length;i++)if(b.slots[i]===item)b.slots[i]=undefined
    }
    item.matrix.makeRotationFromQuaternion(rotation).setPosition(p)
    item.x=p.x;item.y=p.y;item.z=p.z;item.moved=true
    if(key!==cellKey(p)){
      const old=this.cells.get(key)!.items
      old.splice(old.indexOf(item),1)
      this.insert(item)
    }
  }
  private submit(batch:Batch,item:Instance){
    if(batch.count===batch.mesh.instanceMatrix.count)return
    const n=batch.count++
    if(batch.slots[n]===item&&!item.moved)return
    item.moved=false
    batch.slots[n]=item
    batch.mesh.setMatrixAt(n,item.matrix)
    batch.mesh.setColorAt(n,item.tint)
    batch.dirty=true
  }
  update(camera:T.Camera,scale:number){
    const view=activeView(camera)
    const vp=this.vp,frustum=this.frustum,b=this.sphere,eye=camera.position
    camera.updateMatrixWorld()
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp,camera.coordinateSystem,camera.reversedDepth)
    for(const cell of this.cells.values()){
      const rr=cell.reach*scale+84
      if((cell.x-eye.x)**2+(cell.z-eye.z)**2>rr*rr)continue
      b.center.set(cell.x,cell.y,cell.z)
      b.radius=108
      if(!frustum.intersectsSphere(b))continue
      for(const item of cell.items){
        const d=(item.x-eye.x)**2+(item.y-eye.y)**2+(item.z-eye.z)**2
        if(d>(item.range*scale+item.bounds)**2)continue
        b.center.set(item.x,item.y,item.z)
        b.radius=item.bounds+5
        if(d>57*57&&!frustum.intersectsSphere(b))continue
        let i=0
        while(i+1<item.lod.length&&d>(item.switches[i+1]*scale)**2)i++
        const batch=item.lod[i]
        if(view){
          b.radius=item.bounds+1.4
          if(!frustum.intersectsSphere(b)||d>28*28&&view.hidden(item.x,item.y+b.radius,item.z,b.radius)){
            if(batch.mesh.castShadow&&view.casts(b.center,b.radius))batch.tail.push(item)
            continue
          }
        }
        this.submit(batch,item)
      }
    }
    for(const batch of this.batches){
      const m=batch.mesh
      m.count=batch.drawn=batch.count
      for(const item of batch.tail)this.submit(batch,item)
      batch.tail.length=0
      batch.shadowCount=batch.count
      m.visible=batch.count>0
      if(batch.dirty){
        for(const a of [m.instanceMatrix,m.instanceColor])if(a){
          a.clearUpdateRanges()
          a.addUpdateRange(0,batch.count*a.itemSize)
          a.needsUpdate=true
        }
        batch.dirty=false
      }
      batch.count=0
    }
  }
  dispose(){
    const mat=new Set<T.Material>()
    for(const {mesh:m} of this.batches){
      m.dispose()
      m.geometry.dispose()
      mat.add(m.material as T.Material)
    }
    for(const m of mat)m.dispose()
    this.group.clear()
    this.cells.clear()
    this.group.removeFromParent()
  }
}

/** Merge small painted prop parts once at load time, retaining vertex colours. */
export class Parts {
  pos:number[]=[];norm:number[]=[];rgba:number[]=[];ix:number[]=[]
  add(g:T.BufferGeometry,x:number,y:number,z:number,col:T.ColorRepresentation,rx=0,ry=0,rz=0){
    const p=g.attributes.position
    const base=this.pos.length/3
    g.rotateX(rx);g.rotateY(ry);g.rotateZ(rz);g.translate(x,y,z)
    const c=new T.Color(col)
    for(let i=0;i<p.count;i++){
      this.pos.push(p.getX(i),p.getY(i),p.getZ(i))
      const n=g.attributes.normal
      this.norm.push(n.getX(i),n.getY(i),n.getZ(i))
      this.rgba.push(c.r,c.g,c.b)
    }
    if(g.index)for(let i=0;i<g.index.count;i++)this.ix.push(g.index.getX(i)+base)
    else for(let j=0;j<p.count;j++)this.ix.push(j+base)
    g.dispose()
    return this
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,col:T.ColorRepresentation,rx=0,ry=0,rz=0){
    return this.add(new T.BoxGeometry(w,h,d),x,y,z,col,rx,ry,rz)
  }
  pole(x:number,y:number,z:number,r:number,h:number,col:T.ColorRepresentation,top=r,sides=8){
    return this.add(new T.CylinderGeometry(top,r,h,sides),x,y,z,col)
  }
  build(){
    const geo=new T.BufferGeometry()
    geo.setIndex(this.ix)
    geo.setAttribute('position',new T.Float32BufferAttribute(this.pos,3))
    geo.setAttribute('normal',new T.Float32BufferAttribute(this.norm,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.rgba,3))
    return geo
  }
}
