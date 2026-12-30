import * as T from 'three/webgpu'
import {catapult,parked,shipMark} from '../world/flotilla'
import type {XYZ} from '../math'

type Band=[axle:number,radius:number,colour:number,alloy?:boolean]
const side:Band[]=[
  [1.014,1.008,0x222528],[1.086,.976,0x292a2b],[1.114,.918,0x232528],
  [1.115,.846,0x27282b],[1.132,.836,0x363739],[1.122,.814,0x1c1d21],
  [1.123,.749,0x212324],[1.132,.736,0x313336],[1.123,.704,0x242526],
  [1.123,.593,0x202124],[1.065,.552,0x101115],[1.1,.531,0x121418],
  [1.15,.518,0x838179,true],[1.174,.494,0xcac9b9,true],[1.17,.452,0xb7b4a9,true],
  [1.124,.435,0x373a38,true],[1.124,.409,0x313436,true],[1.152,.379,0xa9a698,true],
  [1.157,.277,0x858376,true],[1.139,.238,0x48483e,true],[1.183,.213,0xc8c6b7,true],
  [1.219,.189,0x777871,true],[1.219,.145,0x484c48,true],[1.231,.123,0xa09d91,true],
  [1.252,.068,0x9d9b8e,true],[1.252,.001,0x716e62,true]
]
/** Revolved rubber, grooves, inspection stripe, stepped rim and machined
 * hub, sized over the existing silhouettes. The bottom flattens under
 * load so each pressure patch remains level on the actual deck. */
function turnedWheel(){
  const profile:Band[]=side.map(([x,r,c,m])=>[-x,r,c,m] as Band).reverse()
  for(const x of [-.54,0,.54])profile.push([x-.056,1.027,0x2a2b2c],
    [x-.024,1.009,0x101115],[x+.024,1.009,0x101115],[x+.056,1.027,0x28292b])
  profile.push(...side)
  const p:number[]=[],n:number[]=[],col:number[]=[],props:number[]=[],uv:number[]=[],indices:number[]=[]
  const count=36,colour=new T.Color()
  for(let i=0;i<profile.length;i++){
    const [x,r,ink,metal]=profile[i]
    const before=profile[Math.max(0,i-1)],after=profile[Math.min(profile.length-1,i+1)]
    const dx=after[0]-before[0],dr=after[1]-before[1],l=Math.hypot(dx,dr)
    for(let j=0;j<count;j++){
      const a=j*Math.PI*2/count,y=Math.cos(a),z=Math.sin(a)
      const lug=r>.27&&r<.4&&j%6===0
      const mark=j===4&&r>.74&&r<.91&&Math.abs(x)>1
      colour.set(mark?0xe7a447:lug?0x343b3c:ink)
      p.push(x+(lug?.053*Math.sign(x):0),Math.max(-1.019,y*r),z*r)
      n.push(-dr/l,dx*y/l,dx*z/l)
      col.push(colour.r,colour.g,colour.b)
      props.push(metal?.37:.76,metal?.54:.017,0,7)
      uv.push(y*r+x*.07,z*r+x*.17)
      if(i+1<profile.length){
        const k=i*count+j,next=i*count+(j+1)%count
        indices.push(k,next,k+count,next,next+count,k+count)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(n,3))
  geo.setAttribute('tint',new T.Float32BufferAttribute(col,3))
  geo.setAttribute('properties76',new T.Float32BufferAttribute(props,4))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  return geo
}

/** Axle centres relative to the aircraft's gear datum. */
function axles(mako:boolean,fit:(x:number,lead:number,r:number,half:number)=>void){
  const pair=(width:number,lead:number,r:number,half:number)=>{
    if(width)fit(-width,lead,r,half)
    fit(width,lead,r,half)
  }
  pair(mako?1.485:1.392,mako?-1.132:-1.905,mako?.372:.38,mako?.115:.118)
  pair(mako?.072:0,mako?3.402:4.405,mako?.273:.293,mako?.057:.091)
}

/** There is only one nearby player Mako at a time. Hand this batch
 * between the stand, the pilot and a serviced craft when disembarking.
 * The existing gear parent retracts it along with the main struts. */
export class MakoWheels extends T.InstancedMesh{
  constructor(material:T.Material){
    super(turnedWheel(),material,4)
    this.name='Island Guard • landing wheels'
    this.receiveShadow=true
    this.visible=false
    const m=new T.Matrix4()
    let i=0
    axles(true,(x,lead,r,half)=>{
      m.makeScale(half,r,r).setPosition(x,r*1.019-catapult.stand,-lead)
      this.setMatrixAt(i++,m)
    })
  }
  update(camera:T.Camera,plane?:T.Mesh){
    const gear=plane?.children[0]
    this.visible=!!(gear?.visible&&plane&&camera.position.distanceToSquared(plane.position)<(this.visible?28:25)**2)
    if(this.visible&&gear&&this.parent!==gear)gear.add(this)
  }
}

/** One optional draw across all nearby stationary aircraft. The
 * distant carrier and the ambient flights keep the original geometry. */
export class ReserveWheels extends T.InstancedMesh{
  private readonly spots:{at:XYZ,matrix:T.Matrix4,near:boolean}[]=[]
  constructor(material:T.Material){
    super(turnedWheel(),material,parked.length*4)
    this.name='87 • reserve wheels'
    this.count=0
    this.receiveShadow=true
    this.visible=this.frustumCulled=false
    for(const [i,p]of parked.entries()){
      if(i===7||i===8)continue
      axles(p.kind==='mako',(x,lead,r,half)=>{
        const at=shipMark(p,x,lead,r*1.019)
        const matrix=new T.Matrix4().makeRotationY(-p.heading)
          .scale(new T.Vector3(half,r,r)).setPosition(at.x,at.y,at.z)
        this.spots.push({at,matrix,near:false})
      })
    }
  }
  update(p:XYZ){
    let changed=false
    for(const wheel of this.spots){
      const {x,y,z}=wheel.at
      const near=(p.x-x)**2+(p.y-y)**2+(p.z-z)**2<(wheel.near?28:25)**2
      if(near!==wheel.near){wheel.near=near;changed=true}
    }
    if(!changed)return
    this.count=0
    for(const wheel of this.spots)if(wheel.near)this.setMatrixAt(this.count++,wheel.matrix)
    this.visible=this.count>0
    this.instanceMatrix.needsUpdate=true
  }
}
