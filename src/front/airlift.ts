import * as T from 'three/webgpu'
import {smoothstep,uv,vec2} from 'three/tsl'
import {angle,ease,mix,TAU,type XYZ} from '../math'
import {PlumeBatch,plumeSheet} from '../render/skyfire'
import type {BattleDrop,Side,VehicleKind} from './battleTypes'
import type {Campaign} from './gameplay'
import type {Delivery} from './delivery'
import type {Transfer} from './records'
import {Forge,steel,gold} from './workshop'
import {havorn,turbine,canticle,collar,cocoon,locker,pivot,iris,hook} from './shuttles'

type Tint=readonly[number,number,number]
type Flight=BattleDrop|Delivery
type Sound=XYZ & {side:Side,id:number,distance:number,thrust:number}
type Landing=XYZ & {flight:BattleDrop,kind?:VehicleKind,yaw:number,reverse:boolean}
const {sin,cos,sqrt,max,min,PI}=Math
const exhaust=[.43,1.98,2.38] as const,plasma=[2.6,.24,1.14] as const
const white=[2.67,2.54,2.23] as const,clay=[.507,.422,.279] as const
const signs=[-1,1]
const closeRange=146,visualRange=1160,leaveAfter=7.6
const upAxis=new T.Vector3(0,1,0),one=new T.Vector3(1,1,1)
const axis=new T.Vector3(),v=new T.Vector3(),start=new T.Vector3(),end=new T.Vector3()
const turn=new T.Quaternion(),attitude=new T.Euler(0,0,0,'YXZ')
const part=new T.Matrix4(),frame=new T.Matrix4(),sling=new T.Matrix4(),scale=new T.Vector3()

/** Match Battle.deploy's lane once for each transfer. Air routes and
 * ground routes usually meet at an angle. With the symmetric doors,
 * the pilot never has to turn more than a quarter turn on approach. */
function approach(c:Campaign,d:Transfer):Landing{
  const {squads,units,land}=c.war
  const group=squads[d.squad],kind=units[group.transport]?.kind
  const target:Landing={flight:d,...d.destination,yaw:0,reverse:false}
  if(kind!=='skimmer'&&kind!=='aa'&&kind!=='tank')return target
  target.kind=kind
  let heading=0
  if(group.from!==d.point){
    const path=land.path(group.from,d.point)
    const lane=land.lane(path,max(3,path.at(-1)!.s-d.remaining),kind)
    target.x=lane.x;target.z=lane.z;target.y=c.island.height(lane.x,lane.z)
    heading=lane.heading
  }
  target.reverse=cos(heading-d.heading)<0
  target.yaw=angle(heading-d.heading+(target.reverse?PI:0))
  return target
}

/** Different shuttles, nacelles and port/starboard doors all share
 * geometry. Camera culling is per flight, before adding any instances. */
function pool(parent:T.Group,material:T.Material,shape:T.BufferGeometry,name:string,count:number,shadow:boolean){
  const mesh=new T.InstancedMesh(shape,material,count)
  mesh.name=name
  mesh.count=0
  mesh.visible=mesh.frustumCulled=mesh.matrixAutoUpdate=false
  mesh.receiveShadow=mesh.castShadow=shadow
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  parent.add(mesh)
  return mesh
}
function cable(){
  const b=new Forge(.84)
  b.rod([0,0,0],[0,1,0],.047,steel,.047,7)
  for(const a of [.026,.911])b.rod([0,a,0],[0,a+.056,0],.068,gold,.068,7)
  return b.geometry()
}
function fleet(parent:T.Group,material:T.Material,alien:boolean,far:boolean){
  const slots=far?16:2
  return {
    body:pool(parent,material,alien?canticle(far):havorn(far),
      alien?'Canticle • Choir transport':'Havørn • Guard transport',slots,!far),
    engine:far&&alien?undefined:pool(parent,material,alien?collar():turbine(far),
      alien?'Induction collars':'Vector turbines',4*slots,!far&&!alien),
    shutter:pool(parent,material,alien?cocoon(far):locker(far),
      alien?'Canticle • shell':'Havørn • cargo shutters',2*slots,!far)
  }
}
function mount(mesh:T.InstancedMesh,x:number,y:number,z:number,rx:number,ry:number){
  part.compose(v.set(x,y,z),turn.setFromEuler(attitude.set(rx,ry,0)),one)
  part.premultiply(frame)
  mesh.setMatrixAt(mesh.count++,part)
}

/** The simulation retires a transfer the instant the squad is deployed.
 * Keep just its immutable arrival data until the carrier has flown away.
 * No second clock runs while the game is paused or showing a map. */
export class Airlift {
  readonly group=new T.Group()
  readonly audible:Sound[]=[]
  private readonly sources:Sound[]=Array.from({length:36},()=>({x:0,y:0,z:0,side:'human',id:0,distance:0,thrust:0}))
  private readonly flights=new Map<number,Landing>()
  private order?:Delivery
  private campaign?:Campaign
  private time=0
  private power=1
  private eye=new T.Vector3()
  private right=new T.Vector3()
  private up=new T.Vector3()
  private clip=new T.Frustum()
  private sphere=new T.Sphere(new T.Vector3(),21)
  private human
  private alien
  private cables:T.InstancedMesh
  private batches:T.InstancedMesh[]
  private light=new PlumeBatch(this.group,plumeSheet(),true)
  private smoke=new PlumeBatch(this.group,plumeSheet(),false)
  constructor(material:T.Material){
    this.group.name='Island War • airlift'
    this.human=[fleet(this.group,material,false,false),fleet(this.group,material,false,true)]
    this.alien=[fleet(this.group,material,true,false),fleet(this.group,material,true,true)]
    this.cables=pool(this.group,material,cable(),'Sling cables',8,false)
    this.batches=this.group.children.filter((m):m is T.InstancedMesh=>m instanceof T.InstancedMesh)
    this.light.quads.mesh.name='Lift jets and tractor fields'
    this.smoke.quads.mesh.name='Downwash'
    // At a grazing angle the lowest mips include the adjacent plume.
    // Taper the sample before its edge, including the flat ground flash.
    const edge=uv().mul(vec2(4,5)).fract().sub(.5).abs()
    const mask=smoothstep(.373,.483,edge.x.max(edge.y)).oneMinus()
    for(const batch of [this.light,this.smoke]){
      const m=batch.quads.mesh.material
      m.opacityNode=(m.opacityNode as T.Node<'float'>).mul(mask)
    }
  }
  private reset(){
    this.audible.length=0
    this.light.clear();this.smoke.clear()
    for(const m of this.batches){m.count=0;m.visible=false}
  }
  clear(){
    this.reset()
    this.order=this.campaign=undefined
    this.flights.clear()
  }
  private glow(p:XYZ,width:number,height:number,t:Tint,k:number,dust=false){
    const r=this.right,u=this.up
    const batch=dust?this.smoke:this.light
    batch.strip(dust?16:18,p.x-r.x*width,p.y-r.y*width,p.z-r.z*width,
      p.x+r.x*width,p.y+r.y*width,p.z+r.z*width,
      u.x*height,u.y*height,u.z*height,u.x*height,u.y*height,u.z*height,
      t,dust?this.power:k,dust?k:1)
  }
  private beam(a:XYZ,b:XYZ,w:number,W:number,t:Tint,k:number,base:number,tip:number){
    axis.subVectors(this.eye,a).cross(v.subVectors(b,a)).normalize()
    const {x,y,z}=axis
    this.light.strip(17,a.x,a.y,a.z,b.x,b.y,b.z,x*w,y*w,z*w,x*W,y*W,z*W,t,k,base,tip)
  }
  private motors(alien:boolean,engine:T.InstancedMesh|undefined,near:boolean,hover:number,k:number){
    const t=this.time
    const jet=alien?plasma:exhaust,motor=alien?iris:pivot
    const angle=(hover-1)*(alien?1.19:1.518)
    const dy=-cos(angle),dz=-sin(angle)
    for(const s of signs)for(const dir of signs){
      const x=motor.x*s,z=motor.z*dir,y=motor.y
      if(engine)mount(engine,x,y,z,alien?0:angle,alien?s*dir*t*2.7:0)
      const glow=k*(.89+.068*sin(t*53+s*dir)+.043*sin(t*79+dir))
      const length=(2.76+1.79*(1-hover))*(1+.093*sin(t*17+x+z))
      const lip=alien?.24:1.991
      start.set(x,y+dy*lip,z+dz*lip).applyMatrix4(frame)
      end.set(x,y+dy*(lip+length),z+dz*(lip+length)).applyMatrix4(frame)
      this.beam(start,end,1.12,.314,jet,glow*1.63,.88,.01)
      this.glow(start,1.82,1.82,jet,glow*.91)
      if(!near)continue
      this.glow(start,3.98,3.98,jet,glow*.193)
      this.beam(start,end,.453,.101,white,glow*1.81,.92,0)
      end.set(x,y+dy*(lip+length*2),z+dz*(lip+length*2)).applyMatrix4(frame)
      this.beam(start,end,.921,1.394,jet,glow*.534,.48,0)
    }
    if(!near)return
    if(alien){
      start.set(0,.14,-7.348).applyMatrix4(frame)
      this.glow(start,2.759,.41,plasma,k*1.46)
      this.glow(start,1.27,1.27,plasma,k)
    }else{
      for(const s of signs){
        start.set(1.47*s,-.741,-9.641).applyMatrix4(frame)
        this.glow(start,1.457,1.19,white,k*.538)
      }
      start.set(0,2.68,2.368).applyMatrix4(frame)
      this.glow(start,1.741,1.741,white,k*ease((sin(t*5.2)-.884)/.116)*1.71)
    }
  }
  private cargo(c:Campaign,d:Flight,pad:Landing|undefined,mesh:T.InstancedMesh,near:boolean,age:number,landed:boolean,k:number,height:number){
    const alien=d.side==='alien'
    // The Vagt extends 7.42 m ahead of the track origin. Centre its
    // enclosure on the gun and stern, allowing for the radio whips.
    const kind='kind' in d?d.kind:pad?.kind,car=kind==='car',tank=kind==='tank'
    const sx=car?.69:tank?1.044:1,sz=car?.61:!kind?.688:alien?.79:tank?1.279:1
    const sy=car?.595:!kind?.833:alien?1:1.415
    const offset=tank?(pad&&!pad.reverse?-1.449:1.449):0
    const lower=ease((age+1.56)/1.52)
    const hoist=ease((age-.213)/1.083)
    const split=landed?2.54*ease(age/.424)*(1-ease((age-.956)/.539)):0
    const stow=landed?ease((age-.37)/1.057):0
    // Let the split pallet settle to the same camber as the tracks.
    // Keep the wings level and run a separate line to each attachment.
    const settle=lower*(1-hoist),roof=4.14*sy+.039
    let pitch=0,roll=0
    if(near&&settle>0){
      const {island}=c,{x,z}=pad??d
      const m=frame.elements,a=2*sx,b=3.64*sz
      const rx=m[0]*a,rz=m[2]*a,fx=-m[8]*b,fz=-m[10]*b
      pitch=Math.atan((island.height(x+fx,z+fz)-island.height(x-fx,z-fz))/(2*b))*settle
      roll=Math.atan((island.height(x+rx,z+rz)-island.height(x-rx,z-rz))/(2*a))*settle
    }
    sling.compose(v.set(0,mix(-2.346-roof,-height,settle),0),
      turn.setFromEuler(attitude.set(pitch,0,roll)),one).premultiply(frame)
    for(const s of signs){
      part.compose(v.set(s*split,roof,offset),turn.setFromAxisAngle(upAxis,s===1?0:PI),
        scale.set(sx,sy*(1-.913*stow),sz)).premultiply(sling)
      mesh.setMatrixAt(mesh.count++,part)
      if(!near)continue
      for(const dir of signs){
        start.set(s*hook.x,hook.y,dir*hook.z).applyMatrix4(frame)
        end.set(s*(hook.x*sx+split),roof,dir*hook.z*sz+offset).applyMatrix4(sling)
        if(alien){
          this.beam(start,end,.319,.614,plasma,k*1.37,.64,.41)
          this.beam(start,end,.079,.176,white,k*.884,.94,.46)
          this.glow(end,1.69,1.69,plasma,k*.81)
        }else{
          axis.subVectors(end,start)
          scale.set(1,axis.length(),1)
          part.compose(start,turn.setFromUnitVectors(upAxis,axis.normalize()),scale)
          this.cables.setMatrixAt(this.cables.count++,part)
        }
      }
    }
    if(!near||!alien)return
    start.set(0,-1.59,0).applyMatrix4(frame)
    end.set(0,roof,0).applyMatrix4(sling)
    this.beam(start,end,1.449,3.51,plasma,k,.372,.16)
    this.glow(start,3.814,2.44,plasma,k*.69)
  }
  private wash(c:Campaign,d:Flight,q:XYZ,age:number,landed:boolean,k:number,distance:number){
    const intensity=k*ease((age+2.139)/.983)*(1-ease((age-.81)/1.627))*ease((209-distance)/112)
    if(intensity<.001)return
    const alien=d.side==='alien',tint=alien?plasma:exhaust,motor=alien?iris:pivot
    // Loose dust moves out from four rotor footprints and curls up at
    // the edge. Stagger lifetimes so individual billows fade at turnover.
    const n=distance<73?8:4
    for(const s of signs)for(const dir of signs){
      start.set(s*motor.x,motor.y,dir*motor.z).applyMatrix4(frame)
      const {x,z}=start,ground=c.island.height(x,z)
      const wind=intensity*ease((19.5-start.y+ground)/6.7)
      if(wind<.002)continue
      end.set(x,ground+.097,z)
      this.beam(start,end,.72,2.407,tint,wind,.052,.11)
      this.glow(end,4.81,1.819,tint,wind*.199)
      for(let j=0;j<n;j++){
        const l=(this.time*.928+j*.618034+.24*s+.132*dir+1)%1
        const angle=TAU*(j/n+.076*sin(dir+j+this.time))
        const r=.842+4.38*l
        const a=x+sin(angle)*r,b=z+cos(angle)*r
        start.set(a,c.island.height(a,b)+.124+l*l*1.13,b)
        this.glow(start,2.976+l*2.863,.863+l*1.47,clay,wind*sin(l*PI)*.494,true)
      }
    }
    if(!landed||age<0||age>.813)return
    const p=age/.813,flash=intensity*(1-ease(p))
    start.set(q.x,q.y+.646,q.z)
    this.glow(start,7.77,2.56,tint,flash*1.42)
    this.glow(start,9.968,.386,white,flash*1.39)
    const r=2.44+7.31*sqrt(p)
    this.light.strip(19,q.x-r,q.y+.184,q.z,q.x+r,q.y+.184,q.z,0,0,r,0,0,r,tint,flash,.728)
  }
  private fly(c:Campaign,d:Flight,pad?:Landing){
    const ai='destination' in d
    const id=ai?d.id:-d.id,age=this.time-d.eta
    const q=pad??d,alien=d.side==='alien',landed=ai?age>=0:d.landed
    const nose=d.heading+(ai?0:PI),way=id%2?1:-1
    const a=sin(nose),b=cos(nose)
    const depart=max(0,age-.75),inbound=max(0,-age-1.42)
    const hover=ease((age+3.872)/2.453)*(1-ease(depart/1.94))
    const turnIn=way*((ai?0:ease(inbound/2.28)*.387)-ease(depart/2.49)*.784)
    const course=nose+turnIn+(pad?.yaw??0)*hover
    // Phase the pull-up off the fixed ETA. A requested shuttle arrives
    // nose-on from beyond the marked patch, with a bank into the flare.
    const travel=21.4*inbound*inbound-33.8*depart*depart
    const bend=-turnIn*travel*.698
    let x=q.x-a*travel+b*bend,z=q.z+b*travel+a*bend
    let y=q.y+12.36+6.46*max(0,-age-.94)**2+11.23*max(0,age-.39)**2
    if(ai&&age<0){
      // Follow the actual map transit in cruise. Only the last few
      // seconds need an eased stop so the sling can descend vertically.
      const u=ease(inbound/3.26)
      x=mix(q.x,d.x,u);z=mix(q.z,d.z,u)
      y=mix(q.y+12.36,d.y+14.28,ease((-age-1.119)/2.73))
    }
    const p=this.sphere.center
    p.set(x,y,z)
    if(p.distanceToSquared(this.eye)>(visualRange+110)**2)return
    y=max(y,c.island.height(x,z)+11+18*(1-hover))+.121*sin(this.time*2.86+id)
    p.y=y
    const distance=p.distanceTo(this.eye)
    if(distance>visualRange)return
    const thrust=(.84+.135*hover+.297*ease(depart*2.4))*ease((this.time-d.born)*2.46)
      *ease((leaveAfter-age)/1.06)*ease((visualRange-distance)/340)
    if(distance<536&&this.audible.length<this.sources.length){
      const source=this.sources[this.audible.length]
      source.x=x;source.y=y;source.z=z;source.side=d.side;source.id=id;source.distance=distance
      source.thrust=thrust*ease((536-distance)/101)
      this.audible.push(source)
    }
    if(!this.clip.intersectsSphere(this.sphere))return
    const levels=alien?this.alien:this.human
    const near=distance<closeRange&&levels[0].body.count<levels[0].body.instanceMatrix.count
    const {body,engine,shutter}=levels[near?0:1]
    if(body.count>=body.instanceMatrix.count)return
    const pitch=.172*sin(min(PI,inbound*1.289))-.069*(1-hover)+.211*ease(depart/1.351)
    const roll=way*(.241*sin(min(PI,inbound*1.056))-.449*sin(min(PI,depart*.984)))
    frame.compose(p,turn.setFromEuler(attitude.set(pitch,-course,roll)),one)
    body.setMatrixAt(body.count++,frame)
    const k=thrust*this.power
    this.motors(alien,engine,near,hover,k)
    this.cargo(c,d,pad,shutter,near,age,landed,k,y-q.y)
    this.wash(c,d,q,age,landed,k,distance)
  }
  update(c:Campaign,camera:T.PerspectiveCamera,night:number){
    if(c!==this.campaign||this.time>c.time)this.clear()
    else this.reset()
    this.campaign=c
    this.time=c.time
    this.power=1-.386*night
    if(!c.dispatch&&!this.order&&!c.war.drops.length&&!this.flights.size)return
    camera.updateMatrixWorld()
    this.eye.copy(camera.position)
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    this.clip.setFromProjectionMatrix(part.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
      camera.coordinateSystem,camera.reversedDepth)
    if(c.dispatch)this.order=c.dispatch
    if(this.order){
      if(this.time>=this.order.eta+leaveAfter||!c.dispatch&&this.time<this.order.eta)this.order=undefined
      else this.fly(c,this.order)
    }
    for(const d of c.war.drops)if(this.flights.get(d.id)?.flight!==d)this.flights.set(d.id,approach(c,d))
    for(const pad of this.flights.values()){
      const d=pad.flight
      if(this.time>=d.eta+leaveAfter)this.flights.delete(d.id)
      else this.fly(c,d,pad)
    }
    for(const m of this.batches)if(m.visible=m.count>0)m.instanceMatrix.needsUpdate=true
    this.light.draw();this.smoke.draw()
  }
}
