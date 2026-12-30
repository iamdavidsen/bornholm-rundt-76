import {Quaternion,Vector3} from 'three/webgpu'
import type {Car} from '../drive/physics'
import {recordImpact} from '../drive/collision'
import {FIXED_DT} from '../drive/spec'
import {clamp,type XYZ} from '../math'
import type {Obstacle} from './obstacles'
import {penetration} from './footprint'

// A few rounded contact samples describe each solid part of the street
// furniture. All coordinates are local metres from the prop's placed origin.
// The flag travels with its mast, but its cloth carries no collision mass.
type Sample=[number,number,number,number]
const seat:Sample[]=[]
for(let i=-2;i<=2;i++)seat.push([i*.35,.46,-.036,.245])
for(const side of [-1,1]){
  for(const z of [-.16,.16])seat.push([side*.72,.034,z,.034])
  seat.push([side*.86,.894,-.292,.063])
}
function shaft(start:number,end:number,r:number):Sample[]{
  const n=Math.ceil((end-start)/.34)
  return Array.from({length:n+1},(_,i)=>[0,start+(end-start)*i/n,0,r])
}
// Mass (kg), centre height, radius of gyration and broad-phase half-span.
const shapes={
  bench:{mass:52,cg:.53,gyr:.58,reach:1.15,points:seat},
  bollard:{mass:18,cg:.35,gyr:.245,reach:.5,points:shaft(.084,.705,.084)},
  lamp:{mass:68,cg:2.06,gyr:1.64,reach:3.1,points:[
    [0,.16,0,.16],[0,.49,0,.13],...shaft(.71,3.98,.067),
    [0,4.31,0,.262],[0,4.689,0,.31]] as Sample[]},
  mast:{mass:14,cg:2.5,gyr:1.71,reach:3.32,points:[
    [0,.12,0,.12],...shaft(.34,5.73,.048)] as Sample[]}
}
export type FurnitureKind=keyof typeof shapes
type Sync=(origin:Vector3,rotation:Quaternion)=>void
const up=new Vector3(0,1,0)
const point=new Vector3(),lever=new Vector3(),speed=new Vector3(),spin=new Vector3()
const normal=new Vector3(),candidate=new Vector3(),increment=new Quaternion()

/** Once its foot gives way, an item moves about its own centre of mass.
 * A scalar moment of inertia makes angular impulse orientation-independent.
 * Only struck props need pose integration and instance updates. */
class Prop {
  readonly position:Vector3
  readonly rotation:Quaternion
  readonly velocity=new Vector3()
  readonly omega=new Vector3()
  readonly shape:typeof shapes[FurnitureKind]
  readonly invMass:number
  readonly invInertia:number
  bin=0
  awake=false
  loose=false
  rest=0
  constructor(readonly kind:FurnitureKind,x:number,y:number,z:number,yaw:number,private sync:Sync){
    const shape=this.shape=shapes[kind]
    this.invMass=1/shape.mass
    this.invInertia=this.invMass/(shape.gyr*shape.gyr)
    this.position=new Vector3(x,y+shape.cg,z)
    this.rotation=new Quaternion().setFromAxisAngle(up,yaw)
  }
  private sample(p:Sample){
    return point.set(p[0],p[1]-this.shape.cg,p[2]).applyQuaternion(this.rotation).add(this.position)
  }
  private atContact(){
    return speed.crossVectors(this.omega,lever).add(this.velocity)
  }
  private inverse(direction:Vector3){
    return this.invMass+spin.crossVectors(lever,direction).lengthSq()*this.invInertia
  }
  private impulse(direction:Vector3,j:number){
    this.velocity.addScaledVector(direction,j*this.invMass)
    this.omega.addScaledVector(spin.crossVectors(lever,direction),j*this.invInertia)
  }
  /** Rounded car body, shared by upright items and any loose debris struck
   * again. The car receives the opposite impulse at the point of contact.
   * Resolve overlap by moving the light item rather than teleporting the car. */
  hit(car:Car,c:number,s:number){
    const corner=.18,hx=car.spec.width*.49-corner,hz=car.spec.length*.5-corner
    let depth=0,contacts=0
    for(const p of this.shape.points){
      this.sample(p)
      const dx=point.x-car.x,dz=point.z-car.z
      const x=dx*c+dz*s,z=dx*s-dz*c,y=point.y-car.y
      const roof=Math.abs(z)<1.04?1.24:.79
      if(y+p[3]<.12||y-p[3]>roof)continue
      let a=x-clamp(x,-hx,hx),b=z-clamp(z,-hz,hz)
      // Initial impact against the vertical bumper. A tumbling prop can
      // subsequently slide across the bonnet or bounce off the roof.
      let h=this.loose?y-clamp(y,.12+corner,roof-corner):0
      const radius=corner+p[3],d2=a*a+b*b+h*h
      if(d2>=radius*radius)continue
      let distance=Math.sqrt(d2)
      // At top speed the bumper advances more than half a metre in a tick.
      // Find its first face on the way in, before the post is beside the
      // front wing and a purely sideways normal would miss the strike.
      if(!this.loose){
        const mx=(car.sideSpeed+car.yawRate*(z-car.cgForward))*FIXED_DT
        const mz=(car.forwardSpeed-car.yawRate*x)*FIXED_DT
        let lo=0,hi=1
        for(let i=0;i<7;i++){
          const t=i===0?1:.5*(lo+hi)
          const u=x+t*mx,v=z+t*mz
          const da=u-clamp(u,-hx,hx),db=v-clamp(v,-hz,hz)
          const d=Math.hypot(da,db)
          if(d>=radius){
            hi=t;a=da;b=db
            distance=d-t*(a*mx+b*mz)/d
          }else if(!i)break
          else lo=t
        }
      }
      if(a*a+b*b+h*h<1e-14){
        const side=hx-Math.abs(x),end=hz-Math.abs(z)
        distance=-Math.min(side,end)
        if(side<end)a=x>0?1:-1
        else b=z>0?1:-1
        h=0
      }
      const overlap=radius-distance
      if(overlap<depth-.002)continue
      candidate.set(c*a+s*b,h,s*a-c*b).normalize()
      // The GT's low nose lifts the seat on a square hit. Contact with a
      // face spans several samples, so use its centre for the torque arm.
      if(z>hz-.3&&y>.36&&y<.78&&h===0){
        candidate.y=.17
        candidate.normalize()
      }
      point.sub(this.position).addScaledVector(candidate,-p[3])
      if(contacts&&overlap<=depth+.002&&candidate.dot(normal)>.999){
        lever.lerp(point,1/++contacts)
      }else if(overlap>depth){
        normal.copy(candidate)
        lever.copy(point)
        contacts=1
      }
      depth=Math.max(depth,overlap)
    }
    if(!depth)return 0
    const ax=this.position.x+lever.x-car.x-car.cgForward*s
    const az=this.position.z+lever.z-car.z+car.cgForward*c
    const arm=ax*normal.z-az*normal.x
    const closing=car.vx*normal.x+car.vz*normal.z+car.yawRate*arm+
      car.vy*normal.y-this.atContact().dot(normal)
    if(!this.awake&&closing<.045)return 0
    this.position.addScaledVector(normal,depth)
    if(closing<=0)return 0
    this.loose=true
    const invMass=1/car.spec.mass,invMoment=invMass/car.inertia
    const j=closing*1.11/(this.inverse(normal)+invMass+arm*arm*invMoment)
    this.impulse(normal,j)
    car.vx-=normal.x*j*invMass
    car.vz-=normal.z*j*invMass
    if(normal.y)car.vy-=normal.y*j*invMass
    car.yawRate-=arm*j*invMoment
    car.refreshVelocity()
    // Audio and camera impact are expressed as the speed of an energetically
    // equivalent heavy collision. A slim post should not sound like a wall.
    const impact=Math.sqrt(j*closing*invMass)
    recordImpact(car,impact,this.position.x+lever.x,this.position.z+lever.z)
    return impact
  }
  private bounce(direction:Vector3,friction:number){
    const vn=this.atContact().dot(direction)
    if(vn>=0)return
    const rebound=vn<-.9 ? .22/(1-vn*.07) : 0
    const j=-vn*(1+rebound)/this.inverse(direction)
    this.impulse(direction,j)
    this.atContact()
    speed.addScaledVector(direction,-speed.dot(direction))
    const slide=speed.length()
    if(slide<1e-5)return
    speed.multiplyScalar(-1/slide)
    this.impulse(speed,Math.min(j*friction,slide/this.inverse(speed)))
  }
  private scenery(world:Furniture){
    let depth=0
    for(const p of this.shape.points){
      this.sample(p)
      let y=world.height(point.x,point.z)
      const wall=world.at(point.x,point.z,p[3])
      if(wall&&point.y>=wall.y-.12){
        normal.y=0
        const d=penetration(wall,point.x,point.z,p[3],normal)
        if(d>0){
          if(point.y>=wall.top)y=Math.max(y,wall.top)
          else {
            lever.subVectors(point,this.position).addScaledVector(normal,-p[3])
            this.bounce(normal,.37)
            this.position.addScaledVector(normal,d)
            point.addScaledVector(normal,d)
          }
        }
      }
      const overlap=y+p[3]-point.y
      if(overlap<-.001)continue
      depth=Math.max(depth,overlap)
      lever.subVectors(point,this.position)
      lever.y-=p[3]
      this.bounce(up,.74)
    }
    if(depth>0)this.position.y+=depth
    return depth>0
  }
  private advance(dt:number,world:Furniture){
    this.velocity.y-=9.81*dt
    this.velocity.multiplyScalar(1/(1+this.velocity.length()*.023*dt))
    this.position.addScaledVector(this.velocity,dt)
    const w=this.omega.length()
    if(w>1e-7){
      normal.copy(this.omega).multiplyScalar(1/w)
      this.rotation.premultiply(increment.setFromAxisAngle(normal,w*dt)).normalize()
    }
    const contact=this.scenery(world)
    const tip=w*this.shape.reach
    this.omega.multiplyScalar(Math.exp(-((contact?3.5:.29)+.046*tip)*dt))
    // Let a short post stop rocking on uneven granite. Compare kinetic
    // energy per kg so a mast has to rotate much more slowly to settle.
    const motion=this.velocity.lengthSq()+this.shape.gyr**2*this.omega.lengthSq()
    if(motion>.022)this.rest=0
    else if(contact)this.rest+=dt
  }
  step(dt:number,world:Furniture){
    // Keep fast rotating lamp heads from stepping through the pavement.
    const n=clamp(Math.ceil(dt*(this.velocity.length()+this.omega.length()*this.shape.reach)/.16),1,7)
    for(let i=0;i<n;i++)this.advance(dt/n,world)
    if(this.rest>.24){
      this.velocity.setScalar(0)
      this.omega.setScalar(0)
      this.awake=false
    }
    this.display()
  }
  display(){
    point.set(0,-this.shape.cg,0).applyQuaternion(this.rotation).add(this.position)
    this.sync(point,this.rotation)
  }
}

function bin(p:Vector3){return (p.x>>5)+(p.z>>5)*1024}
/** Kept separate from buildings and guard rails. A narrow street lamp must
 * not retract the chase camera, block map routing or invalidate a safe spawn. */
export class Furniture {
  private cells=new Map<number,Prop[]>()
  private moving:Prop[]=[]
  height=(x:number,z:number)=>0
  constructor(readonly at:(x:number,z:number,r:number)=>Obstacle|undefined){}
  get awake(){return this.moving.length}
  private index(p:Prop){
    const key=p.bin=bin(p.position)
    let list=this.cells.get(key)
    if(!list)this.cells.set(key,list=[])
    list.push(p)
  }
  add(kind:FurnitureKind,x:number,y:number,z:number,yaw:number,sync:Sync){
    const p=new Prop(kind,x,y,z,yaw,sync)
    this.index(p)
    return p
  }
  /** A snapshot of props whose swept reach intersects a horizontal disc.
   * Position is the centre of mass, including for displaced street lights. */
  nearby(x:number,z:number,radius:number):readonly Readonly<Prop>[]{
    return this.within(x,z,radius)
  }
  private within(x:number,z:number,radius:number){
    const found:Prop[]=[],r=radius+3.32
    for(let i=(x-r)>>5;i<=(x+r)>>5;i++)for(let j=(z-r)>>5;j<=(z+r)>>5;j++){
      const list=this.cells.get(i+j*1024)
      if(list)for(const p of list)if((p.position.x-x)**2+(p.position.z-z)**2<=(radius+p.shape.reach)**2)found.push(p)
    }
    return found
  }
  /** A combat session shares the island's instances. Restore even items
   * displaced before entry, including motion that was still in progress. */
  checkpoint(){
    const saved=Array.from(this.cells.values()).flat().map(p=>({
      p,x:p.position.clone(),q:p.rotation.clone(),v:p.velocity.clone(),w:p.omega.clone(),
      awake:p.awake,loose:p.loose,rest:p.rest
    }))
    return ()=>{
      this.moving.length=0
      for(const {p,x,q,v,w,awake,loose,rest} of saved){
        if(!p.loose&&!p.awake&&!loose&&!awake)continue
        p.position.copy(x);p.rotation.copy(q);p.velocity.copy(v);p.omega.copy(w)
        p.rest=rest;p.awake=awake;p.loose=loose
        if(awake)this.moving.push(p)
        this.relocate(p)
        p.display()
      }
    }
  }
  /** Short radial impulses use the same free rigid bodies as a bumper
   * strike. An off-centre hit tips a mast before its base lifts. */
  scatter(at:XYZ,radius:number,clear:(from:XYZ,to:XYZ)=>boolean){
    if(!this.cells.size)return
    for(const obj of this.within(at.x,at.z,radius)){
      const p=obj.position,dx=p.x-at.x,dz=p.z-at.z
      const d=Math.hypot(dx,dz),reach=obj.shape.reach
      const y=clamp(at.y,p.y-reach*.58,p.y+reach*.58)
      const energy=Math.max(0,1-Math.hypot(d,y-at.y)/radius)
      const impulse=Math.min(13,radius*1.49*energy*Math.sqrt(35*obj.invMass))
      if(impulse<(obj.loose?.84:2.08)||!clear(at,{x:p.x,y,z:p.z}))continue
      const u=d>.004?dx/d:1,v=d>.004?dz/d:0
      obj.loose=true;obj.rest=0
      obj.velocity.x+=u*impulse;obj.velocity.z+=v*impulse
      obj.velocity.y+=Math.min(4.7,impulse*.53)
      obj.velocity.clampLength(0,20)
      const turn=impulse*(y-p.y-reach*.32)/(obj.shape.gyr**2)
      obj.omega.x+=v*turn;obj.omega.z-=u*turn
      obj.omega.clampLength(0,23)
      if(!obj.awake){obj.awake=true;this.moving.push(obj)}
    }
  }
  solve(car:Car){
    if(!this.cells.size)return 0
    const c=Math.cos(car.heading),s=Math.sin(car.heading)
    let peak=0
    for(let i=(car.x-6)>>5;i<=(car.x+6)>>5;i++)for(let j=(car.z-6)>>5;j<=(car.z+6)>>5;j++){
      const list=this.cells.get(i+j*1024)
      if(!list)continue
      for(const obj of list){
        const d=obj.shape.reach+2.55
        if((obj.position.x-car.x)**2+(obj.position.z-car.z)**2>d*d)continue
        const impact=obj.hit(car,c,s)
        if(!obj.awake&&impact>0){
          obj.awake=true
          obj.rest=0
          this.moving.push(obj)
        }
        peak=Math.max(peak,impact)
      }
    }
    return peak
  }
  private relocate(obj:Prop){
    if(bin(obj.position)===obj.bin)return
    const old=this.cells.get(obj.bin)!
    old.splice(old.indexOf(obj),1)
    this.index(obj)
  }
  tick(dt:number){
    for(let i=this.moving.length-1;i>=0;i--){
      const obj=this.moving[i]
      obj.step(dt,this)
      this.relocate(obj)
      if(!obj.awake)this.moving.splice(i,1)
    }
  }
}
