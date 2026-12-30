import * as T from 'three/webgpu'
import {clamp,damp,ease,mix,sat,type XYZ} from '../math'
import {Director} from '../render/camera'
import {deckHeight} from '../world/flotilla'
import type {VehicleVisual} from '../render/vehicles'
import {flying,look,step} from './sides'
import type {Campaign} from './gameplay'

const v=new T.Vector3(),a=new T.Vector3(),dest=new T.Vector3()
const orbit={lookX:0,lookY:0,stickX:0,stickY:0,looking:true,rear:false}
const marksman=(ads:number)=>ease((ads-.42)/.55)
const footAim=(ads:number)=>ease((ads-.035)/.937)

/** One world lens. A zoom changes perspective for the world, reticle,
 * tracers, iron sights and characters at the same time. Vehicle markers
 * use the projected barrel ray, never a camera-only damage ray. */
export class BattleLens {
  private car?:Director
  private last=-1
  private stamp=0
  private compression=0
  private speed=0
  private roll=0
  private angle=0
  private step=0
  readonly cross=new T.Vector3()
  heading=0
  mountHidden=false
  aimAlpha=0
  scope=0
  cockpit=false
  constructor(readonly camera:T.PerspectiveCamera){}
  clear(){
    this.last=-1
    this.car?.reset()
    this.scope=this.aimAlpha=0
  }
  private lens(near:number,fov:number){
    const c=this.camera
    c.near=near
    c.fov=fov
    if(c.view?.enabled)c.clearViewOffset()
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    this.heading=-c.rotation.y
  }
  private clearance(c:Campaign,from:XYZ,to:T.Vector3,dt:number){
    const n=to.distanceTo(v.copy(from)),wall=c.war.trace(from,to)
    const stop=wall&&wall.material!=='unit'&&wall.material!=='tree'?
      Math.max(0,n-wall.distance+.37):0
    this.compression=Math.max(stop,damp(this.compression,stop,8,dt))
    if(n>0)to.lerp(v,sat(this.compression/n))
    to.y=Math.max(to.y,c.island.height(to.x,to.z)+.49,c.island.waterline(to.x,to.z)+.38)
    return to.distanceTo(v)
  }
  private walk(c:Campaign,dt:number,motion:number,cut:boolean){
    const {p,weapons:w}=c,cam=this.camera
    const hip=1-footAim(p.ads)
    const bob=p.stride*hip*motion
    const high=p.eye
    if(cut||p.airborne||Math.abs(this.step-high.y)>.39)this.step=high.y
    else this.step=damp(this.step,high.y,32,dt)
    cam.position.set(p.x,this.step-.049*p.land*motion+Math.cos(p.gait)*.008*bob,p.z)
    const roll=motion*hip*(p.lean*-.012+Math.sin(p.gait*.5)*.004*p.stride)
    const swing=p.glide?motion*(clamp(-p.lean*.036,-.076,.076)+Math.sin(p.sailTime*2.7)*.006):0
    cam.rotation.set(c.viewPitch,-c.viewHeading,roll+swing,'YXZ')
    const narrow=sat((1.13-cam.aspect)/.67)
    const zoom=w.scoped?23:w.weapon==='launcher'?47:48
    this.aimAlpha=1-hip
    this.scope=w.scoped?marksman(p.ads):0
    const lens=mix(68+motion*(p.sprint*5+Number(p.glide)*(3+p.dive*4.8))+narrow*13,zoom,1-hip)
    this.lens(.017,lens)
  }
  private flight(c:Campaign,dt:number,motion:number,cut:boolean){
    const {p,air}=c,cam=this.camera
    const pilot=air.pilot
    const speed=sat((air.speed-85)/126)
    this.speed=cut?speed:damp(this.speed,speed,4.7,dt)
    const aim=footAim(p.ads)
    this.aimAlpha=aim
    this.cockpit=this.mountHidden=c.firstPerson
    const narrow=sat((1.22-cam.aspect)/.74)
    if(this.cockpit&&pilot){
      const alien=p.ride==='fighter'
      pilot.mark(0,alien?3.2:4.4,alien?.2:1,cam.position)
      cam.rotation.set(p.pitch,-p.heading,p.roll,'YXZ')
      this.lens(.033,mix(63+this.speed*6*motion+10*narrow,46,aim))
      return
    }
    const roll=p.roll*(.115+.285*motion)
    this.roll=cut?roll:damp(this.roll,roll,11,dt)
    const back=(p.ride==='fighter'?23.8:22.3)*(1+narrow*.55)*(1+.09*this.speed)
    const lift=(4.61+motion*this.speed*.67)*(1-.29*aim)*(1+narrow*.48)
    cam.rotation.set(p.pitch,-p.heading,this.roll,'YXZ')
    dest.set(0,lift,back).applyQuaternion(cam.quaternion)
    a.copy(p)
    dest.add(a)
    const planned=dest.y
    if(air.agl<46){
      // Stay above the runway on rotation without passing through a
      // building, cliff or the deck of the carrier.
      const d=this.clearance(c,a,dest,dt)
      if(d<9)dest.y+=10-d
      if(air.rolling||air.recovery.grounded||air.recovery.phase==='final'){
        // Keep the eye on deck while rolling. On rotation the aft boom
        // can drop below the rising aeroplane and follow its new pitch.
        const deck=(air.rolling&&air.recovery.phase!=='lift'?air.launchSite:air.recovery.site)==='deck'
        const lower=deck?deckHeight+2.21:p.y+3.12-Math.min(11,Math.max(0,air.agl-2)*.75)
        dest.y=Math.max(dest.y,Math.min(p.y+3.12,lower))
      }
    }
    cam.position.copy(dest)
    cam.rotateX(-.028-Math.atan2(Math.max(0,dest.y-planned),back)*.81)
    this.lens(.151,mix(57+this.speed*8.74*motion+13*narrow,42,aim))
  }
  private armour(c:Campaign,dt:number,motion:number,cut:boolean){
    const {p,turret:g}=c,cam=this.camera
    const aim=this.aimAlpha=footAim(p.ads),o=c.centre
    const h=p.aimHeading,x=p.aimPitch,narrow=sat((1.18-cam.aspect)/.73)
    const pace=sat(p.speed/31)
    this.speed=cut?pace:damp(this.speed,pace,5,dt)
    const incline=ease((x-.095)/.57)
    const shrink=1-.31*aim
    const length=(p.ride==='skimmer'?11.56:13.6)*(1+narrow*.5)
    const lift=(2.88+motion*this.speed*.19)*(1+.63*narrow)*shrink
    const lead=look(h,Math.min(x,.142))
    dest.copy(o).addScaledVector(lead,-length)
    dest.y+=lift
    const r=this.clearance(c,o,dest,dt)
    const obstruction=1-ease((r-3.1)/3.52)
    const fade=c.firstPerson?1:Math.max(obstruction,incline,ease((aim-.21)/.715))
    this.mountHidden=fade>.493
    if(fade>=.9999)cam.position.copy(o)
    else cam.position.copy(dest).lerp(v.copy(o),fade)
    const impact=g.kick*.008*motion
    this.angle=cut?0:damp(this.angle,impact,13,dt)
    cam.rotation.set(x-.094*(1-fade)+this.angle,-h,p.roll*.055*motion,'YXZ')
    this.lens(fade>.92?.047:.099,mix((c.firstPerson?54:58.3)+narrow*14+motion*this.speed*4,p.ride==='aa'?31:27.5,aim))
  }
  private road(c:Campaign,rig:VehicleVisual,dt:number,motion:number){
    const boom=this.car??=new Director(this.camera,c.island,c.walls)
    const {road}=c
    this.cockpit=c.firstPerson
    boom.orbit=road.carAngle
    boom.elevation=clamp(-road.carPitch,-.26,.88)
    boom.drive(c.car,rig,c.firstPerson?3:0,orbit,dt,motion,this.stamp)
    this.heading=boom.heading
  }
  private end(c:Campaign,dt:number){
    const cam=this.camera,p=c.p
    const time=clamp(c.time-c.died,0,4)
    const h=p.aimHeading+time*.268+.49
    const r=(c.onFoot?3.2:flying(p.ride)?25:12)+time*(c.onFoot?1.12:2.16)
    a.set(p.x,p.y+(c.onFoot?.65:2.55),p.z)
    dest.copy(a);dest.x-=Math.sin(h)*r;dest.z+=Math.cos(h)*r
    dest.y+=r*.57+time*.79
    this.clearance(c,a,dest,dt)
    cam.position.copy(dest);cam.rotation.order='YXZ'
    cam.lookAt(a)
    this.lens(.106,61)
  }
  update(c:Campaign,rig:VehicleVisual|undefined,dt:number,motion=1){
    const cut=this.last!==c.cut
    if(cut){
      this.last=c.cut
      this.compression=this.angle=0
      this.stamp++
    }
    this.scope=this.aimAlpha=0
    this.mountHidden=this.cockpit=false
    if(!c.alive)this.end(c,dt)
    else if(c.onFoot)this.walk(c,dt,motion,cut)
    else if(flying(c.p.ride))this.flight(c,dt,motion,cut)
    else if(c.p.ride==='car'&&rig)this.road(c,rig,dt,motion)
    else this.armour(c,dt,motion,cut)
    // Project the point a round would reach with the current barrel
    // direction. A close fence must appear under this same reticle.
    if(!c.alive||c.onFoot||!c.armed){this.cross.set(0,0,0);return}
    const at=c.centre,end=step(at,c.aim,flying(c.p.ride)?496:202)
    const hit=c.war.trace(at,end)
    this.cross.copy(hit??end).project(this.camera)
  }
}
