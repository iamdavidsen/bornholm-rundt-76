import * as T from 'three/webgpu'
import {angle,clamp,ease,mix,sat,TAU} from '../math'
import type {Island} from '../world/terrain'
import type {BattleUnit,FootKind} from './battleTypes'

/** One 64-pixel floating point row. The first 60 pixels hold 20 affine
 * transforms, so actors can share meshes across poses and drawing tiers. */
export const POSE_WIDTH=64
export interface Anatomy{
  name:FootKind
  height:number; shoulder:number; hip:number; thigh:number; shin:number
  upper:number; lower:number; width:number;forward:number;right:number;up:number
  dip:number;step:number;ankle:number
}
type Root=Pick<BattleUnit,'x'|'y'|'z'|'epoch'>
/** Both the planted boot and its image history start over on a jump
 * between sites, a paused clock, or a fresh life in the same slot. */
export function continuousPose(a:Root,u:Root,dt:number){
  return dt>0&&dt<.157&&a.epoch===u.epoch&&
    (u.x-a.x)**2+(u.y-a.y)**2+(u.z-a.z)**2<(.29+dt*22)**2
}
type Motion=Root&{
  time:number,speed:number,carry:number,dt:number
  left:T.Vector2,right:T.Vector2
}
const sides=[-1,1]
const {sin,cos,hypot,sqrt}=Math
function pulse(t:number,stamp:number,duration:number){
  return stamp<0||stamp>t?0:1-ease((t-stamp)/duration)
}

export class FootRig{
  private motion=new WeakMap<BattleUnit,Motion>()
  private rows!:Float32Array
  private offset=0
  private matrix=new T.Matrix4()
  private rotation=new T.Quaternion()
  private angles=new T.Euler(0,0,0,'YXZ')
  private dir=new T.Vector3()
  private pole=new T.Vector3()
  private joint=new T.Vector3()
  private yAxis=new T.Vector3()
  private zAxis=new T.Vector3()
  private xAxis=new T.Vector3()
  private front=new T.Vector3()
  private right=new T.Vector3()
  private foot=new T.Vector3()
  private aFoot=new T.Vector3()
  private bFoot=new T.Vector3()
  private lift=[0,0]
  private rollOff=[0,0]
  private groundHeight=[0,0]
  private hip=new T.Vector3()
  private start=new T.Vector3()
  private end=new T.Vector3()
  private torso=new T.Quaternion()
  private weapon=new T.Quaternion()
  private sin=0
  private cos=1
  constructor(private ground:Pick<Island,'height'>){}
  private orient(q:T.Quaternion,heading:number,pitch=0,roll=0){
    return q.setFromEuler(this.angles.set(pitch,-heading,roll))
  }
  private bone(id:number,p:T.Vector3,q:T.Quaternion){
    this.matrix.makeRotationFromQuaternion(q)
    this.write(id,p)
  }
  private write(id:number,p:T.Vector3,span=0){
    const a=this.rows,b=this.matrix.elements
    let j=this.offset+id*12
    for(let i=0;i<3;i++){
      a[j++]=b[i];a[j++]=b[4+i];a[j++]=b[8+i]
      a[j++]=(i===0?p.x:i===1?p.y:p.z)+b[4+i]*span
    }
  }
  private segment(id:number,p:T.Vector3,end:T.Vector3,length:number,span=0){
    const y=this.yAxis.subVectors(p,end)
    const distance=y.length()
    if(distance<1e-5)y.set(0,1,0)
    else y.multiplyScalar(1/distance)
    const z=this.zAxis.crossVectors(this.right,y)
    if(z.lengthSq()<.0001)z.crossVectors(this.front,y)
    z.normalize()
    const x=this.xAxis.crossVectors(y,z)
    // An extreme aim or bank can exceed the normal reach of a limb.
    // Stretch along its own axis only. The cuff and wrist stay joined.
    y.multiplyScalar(distance/length)
    this.matrix.makeBasis(x,y,z)
    this.write(id,p,span)
  }
  /** Two-link arm or leg. The lower sleeve shares its bind origin
   * with the upper sleeve, leaving a continuous skin at the elbow. */
  private reach(id:number,p:T.Vector3,target:T.Vector3,a:number,b:number,lateral:number,vertical:number,ahead:number){
    const dir=this.dir.subVectors(target,p)
    const span=clamp(dir.length(),Math.abs(a-b)+.004,a+b-.001)
    if(dir.lengthSq()<1e-8)dir.set(0,-1,0)
    else dir.normalize()
    const pole=this.pole.set(this.cos*lateral+this.sin*ahead,vertical,this.sin*lateral-this.cos*ahead)
    pole.addScaledVector(dir,-pole.dot(dir))
    if(pole.lengthSq()<1e-5){
      pole.crossVectors(this.right,dir)
      if(pole.lengthSq()<1e-5)pole.crossVectors(this.front,dir)
    }
    pole.normalize()
    const u=(span*span+a*a-b*b)/(2*span)
    const j=this.joint.copy(p).addScaledVector(dir,u).addScaledVector(pole,sqrt(Math.max(0,a*a-u*u)))
    this.segment(id,p,j,a)
    this.segment(id+1,j,target,b,a)
  }
  private yaw(yaw:number){
    this.sin=sin(yaw);this.cos=cos(yaw)
    this.front.set(this.sin,0,-this.cos)
    this.right.set(this.cos,0,this.sin)
  }
  // Passing a route fork or acquiring a target can change the desired
  // pose in one tick. Keep gait tied to real travel, blend carry and
  // speed only over the transition, and discard stale history on a cut.
  private approach(u:BattleUnit,t:number,low:number,speed:number){
    let a=this.motion.get(u)
    if(!a){
      a={time:t,epoch:u.epoch,speed,carry:low,dt:0,x:u.x,y:u.y,z:u.z,left:new T.Vector2(),right:new T.Vector2()}
      this.motion.set(u,a)
    }
    const dt=t-a.time
    a.dt=continuousPose(a,u,dt)?dt:0
    a.x=u.x;a.y=u.y;a.z=u.z
    a.time=t;a.epoch=u.epoch
    a.speed=a.dt?a.speed+clamp(speed-a.speed,-dt*20,dt*20):speed
    a.carry=a.dt?a.carry+clamp(low-a.carry,-dt*11,dt*4.4):low
    return a
  }
  // Limit primary contact slip even if an actor reverses abruptly.
  private plant(p:T.Vector3,last:T.Vector2,dt:number,lift:number){
    if(!dt)return
    const dx=p.x-last.x,dz=p.z-last.y,d=dx*dx+dz*dz
    const step=dt*(.73+14.28*ease(lift/.43))
    if(d>step*step){
      const k=step/sqrt(d)
      p.x=last.x+dx*k;p.z=last.y+dz*k
    }
  }
  private craft(u:BattleUnit,t:number,s:Anatomy,muzzle:T.Vector3,kick:number,fall:number){
    const pitch=u.aimPitch-.15*kick-fall*.94
    const bank=clamp((u.vx*cos(u.heading)+u.vz*sin(u.heading))*.065,-.39,.39)
    const pulse=sin(t*3.1+u.id)
    const q=this.orient(this.weapon,u.aimHeading+fall,pitch,bank+fall*1.41)
    const pos=this.hip.set(u.x,u.y+1.6+.071*pulse-1.28*fall,u.z)
    this.bone(0,pos,q)
    for(const d of sides){
      this.rotation.copy(q).multiply(this.torso.setFromEuler(this.angles.set(0,d*.045*pulse,d*(.077*pulse+.26*kick))))
      this.bone(d<0?16:17,pos,this.rotation)
    }
    this.rotation.copy(q).multiply(this.torso.setFromEuler(this.angles.set(0,0,t*3.25+u.id)))
    this.bone(18,pos,this.rotation)
    muzzle.set(0,0,-s.forward).applyQuaternion(q).add(pos)
  }
  pose(out:Float32Array,row:number,u:BattleUnit,s:Anatomy,t:number,muzzle:T.Vector3,detail=true){
    this.offset=row*POSE_WIDTH*4
    this.rows=out
    const kick=pulse(t,u.lastShot,.19),hit=pulse(t,u.hitAt,.245)
    const variant=sin(u.id*4.11+u.epoch*.44)
    const fall=u.died>=0&&u.hp<=0?ease((t-u.died)/(.68+.077*variant)):0
    if(s.name==='drone'){this.craft(u,t,s,muzzle,kick,fall);return}
    const heavy=s.name==='brute'||s.name==='heavy'
    const human=u.side==='human'
    const active=u.reloadAt>=0&&u.reloadEnd>t&&u.reloadAt<=t
    const reload=active?(t-u.reloadAt)/Math.max(.01,u.reloadEnd-u.reloadAt):0
    const turn=ease(reload*4)*(1-ease((reload-.69)*3.23))
    const lowCarry=u.state==='moving'||u.state==='idle'?1-pulse(t,u.lastShot,.43):0
    const actual=hypot(u.vx,u.vz),dir=Math.max(.15,actual)
    const travel=this.approach(u,t,lowCarry,actual)
    const speed=travel.speed
    const striding=ease(speed/.95)*(1-fall)
    const run=ease((speed-1.35)/3.2)*striding
    const stride=u.gait/(2*s.step)
    const sway=sin(stride*TAU)*striding
    const bounce=-cos((stride*2-.224-.032*variant)*TAU)*(.028*striding+.018*run)*(1+.133*variant)
    const breath=sin(t*2.7+u.id*5.08)*.006
    const duck=s.dip*u.crouch
    const kneel=u.crouch*(1-u.crouch)*4
    const rush=travel.carry*(1-fall)*(1-turn)
    const base=angle(u.aimHeading-u.heading)
    const ready=human?(1-fall)*(1-.47*run):0
    const trunk=u.heading+base*.74+fall*(.18+.26*variant)+ready*(.246+.052*variant)+sway*(.056+.04*run)
    const tilt=-.057-.061*ready-(.125+.023*variant)*run-.144*u.crouch-.072*kneel+.099*hit+.037*kick+fall*(1.59+.028*variant)
    const twist=-.066*sway-.155*hit-(.136+.13*variant)*fall-.036*ready+.065*variant*kneel
    const restHeight=human?heavy?.276:.249:heavy?.283:.234
    const crouch=mix(duck+.066*striding+.033*run+.015*ready,s.hip-restHeight,fall)
    this.yaw(u.heading)
    this.hip.set(u.x,u.y+s.hip-crouch+bounce,u.z).addScaledVector(this.right,.029*sway)
    // The leg with less available reach sets the pelvis height before
    // either leg is solved. Stance positions stay anchored on a bank.
    const span=s.width*(human?.52:.581)
    const reach=s.thigh+s.shin-.002
    let low=this.hip.y
    const land=mix(.505,.353,run)+.012*variant
    for(const d of sides){
      // Left plants on even steps, right on odd. The foot travels back
      // by the distance the body advanced until the end of stance.
      const phase=(stride+(d>0?.5:0))%1
      const lift=sat((phase-land)/(1-land)),swing=sin(Math.PI*lift)
      const off=(land*.5-phase+ease(lift))*s.step*2*striding
      const side=d*(span+.034+u.crouch*.048+(.036+.017*variant)*ready*(1-striding)+(.071+variant*.045)*fall)
      const stagger=human?-.111*(1-.83*striding)-duck*(d>0?.06:.27):.044+duck*.35
      const step=mix(stagger*d,(s.thigh+s.shin)*(.909+d*(.029+.048*variant)),fall)
      const p=(d<0?this.aFoot:this.bFoot).set(u.x+this.cos*side+this.sin*step+off*u.vx/dir,0,
        u.z+this.sin*side-this.cos*step+off*u.vz/dir)
      // Tip the rear boot onto its toe as the kneecap settles. In a
      // run, release the heel before lifting the entire sole clear.
      const close=human&&d>0?ease((u.crouch-.39)/.61)*(1-striding)*(1-fall):0
      const push=human?run*sin(Math.PI*sat((phase-land+.099)/.388)):0
      const roll=.757*close+.53*push
      this.lift[d<0?0:1]=swing
      this.rollOff[d<0?0:1]=roll
      p.y=u.y+s.ankle+striding*swing*(.118+.137*run)*(1+.137*variant)
      if(roll>0)p.y+=(.192*sin(roll)-.085*(1-cos(roll)))*(1-swing)
      const last=d<0?travel.left:travel.right
      this.plant(p,last,travel.dt,swing*striding+fall+kneel*.057)
      let slope=detail?clamp(this.ground.height(p.x,p.z)-u.y,-.21,.21):0
      let dx=this.hip.x+this.cos*span*d-p.x,dz=this.hip.z+this.sin*span*d-p.z
      const r=dx*dx+dz*dz
      const maxStep=Math.max(.086,reach*reach-Math.max(0,this.hip.y-p.y-Math.min(slope,0)-.084)**2)
      if(r>maxStep){
        const scale=sqrt(maxStep/r)
        p.x+=dx*(1-scale);p.z+=dz*(1-scale)
        dx*=scale;dz*=scale
        if(detail)slope=clamp(this.ground.height(p.x,p.z)-u.y,-.21,.21)
      }
      last.set(p.x,p.z)
      this.groundHeight[d<0?0:1]=slope
      p.y+=slope
      low=Math.min(low,p.y+sqrt(Math.max(.04,reach*reach-dx*dx-dz*dz)))
    }
    this.hip.y=Math.max(this.hip.y-.307,low)
    this.bone(0,this.hip,this.orient(this.rotation,u.heading-.1*sway+.087*ready,.02+.84*fall,.036*sway))
    const chest=this.orient(this.torso,trunk+.036*sway,tilt,twist)
    this.bone(1,this.hip,chest)
    const head=this.start.set(.006*ready,s.height-s.hip-(human?.181:s.name==='hunter'?.192:.322)+breath,-.034)
      .applyQuaternion(chest).add(this.hip)
    if(fall)head.y=mix(head.y,u.y+(human?.192:heavy?.346:.287),ease((fall-.82)/.18))
    this.bone(2,head,this.orient(this.rotation,u.aimHeading+.018*sway+.34*fall*variant,
      u.aimPitch*.7-.29*turn+fall*1.2+.034*hit-.022*ready,.054*sway+twist*.52-.079*ready))
    for(const d of sides){
      const p=d<0?this.aFoot:this.bFoot
      const slope=this.groundHeight[d<0?0:1],swing=this.lift[d<0?0:1]
      const root=this.start.copy(this.hip).addScaledVector(this.right,d*span)
      const id=d<0?9:12
      this.reach(id,root,p,s.thigh,s.shin,d*(.131+u.crouch*.16+.44*fall),0,1)
      if(human){
        // The pad rides over the kneecap, facing along the bend rather
        // than rolling underneath the calf when the rear knee touches.
        const y=this.yAxis.copy(this.dir).negate()
        const z=this.zAxis.copy(this.pole).negate()
        this.matrix.makeBasis(this.xAxis.crossVectors(y,z),y,z)
        this.write(d<0?16:17,this.joint)
      }
      let slopeX=0,slopeZ=0
      if(detail&&swing<.3&&fall<.05){
        const diff=clamp(this.ground.height(p.x+this.sin*.14,p.z-this.cos*.14)-slope-u.y,-.034,.034)
        const land=1-ease(swing/.3)
        slopeX=land*diff/.14
        slopeZ=land*clamp((this.ground.height(p.x+this.cos*.14,p.z+this.sin*.14)-slope-u.y)/.14,-.25,.25)
      }
      this.bone(id+2,p,this.orient(this.rotation,u.heading+d*(.104+.11*ready),
        slopeX-this.rollOff[d<0?0:1]-swing*striding*(.33+.27*run)+fall*.72,slopeZ-d*.58*fall))
    }
    // Pivot the stock at the shoulder. The muzzle follows the same
    // SI offset as the shot simulation, with small recoil and low carry.
    const rest=rush*(.149+.162*run+.036*variant+.044*sway)
    const hold=this.orient(this.weapon,u.aimHeading+.18*turn-rush*(.16+.38*run-.043*sway),
      clamp(u.aimPitch,-1.23,1.23)-rest+.048*kick+.175*turn-.16*hit,
      -.48*turn+twist*.68+.27*rush*run)
    const aft=this.start.set(s.right,s.up-s.hip+breath,-.021).applyQuaternion(chest).add(this.hip)
    if(fall){
      const drop=ease(fall),side=s.width+s.upper*.83
      const land=this.end.set(u.x+cos(u.heading)*side-sin(u.heading)*.43,
        u.y+(human?heavy?.133:.077:heavy?.224:.149),u.z+sin(u.heading)*side+cos(u.heading)*.43)
      aft.lerp(land,drop)
      hold.slerp(this.orient(this.rotation,u.heading+.27+.13*variant,-.034,1.39),drop)
    }
    const origin=this.end.set(0,0,-s.forward+.021+(heavy?.117:.079)*kick+.111*turn)
      .applyQuaternion(hold).add(aft)
    this.bone(15,origin,hold)
    muzzle.copy(origin)
    this.yaw(trunk)
    for(const d of sides){
      const id=d<0?3:6
      const shoulder=this.start.set(s.width*d,s.shoulder-s.hip,0).applyQuaternion(chest).add(this.hip)
      const grip=this.foot.set(d<0?(human?-.007:-.033):.02,d<0?(human?-.069:-.042):-.079,
        s.forward-(d<0?(human?.449:.461):.163)).applyQuaternion(hold).add(muzzle)
      if(d<0&&turn>0){
        const swap=this.end.set(-.178,.21,-.19).applyQuaternion(chest).add(this.hip)
        const withdraw=ease(reload*4.8)*(1-ease((reload-.413)*4.3))
        grip.lerp(swap,withdraw)
      }
      if(d<0&&fall>0){
        const away=this.end.copy(shoulder).addScaledVector(this.right,-s.upper*1.16)
        away.y=u.y+(human?.075:heavy?.135:.116)
        grip.lerp(away,ease(fall*1.62))
      }
      // Slide the released palm instead of stretching the forearm.
      const distance=grip.distanceTo(shoulder),reach=s.upper+s.lower-.003
      if(distance>reach)grip.lerp(shoulder,(distance-reach)/distance)
      // Spread the elbows along the ground as the arms release the
      // stock. The upright bend pole would drive both sleeves into it.
      const flat=ease((fall-.44)/.5)
      this.reach(id,shoulder,grip,s.upper,s.lower,d*(.39+.32*run),-1+.83*flat,
        d<0?.035+flat:-.18-flat)
      this.bone(id+2,grip,hold)
    }
  }
}
