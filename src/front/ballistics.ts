import {clamp, damp, mix, random, sat, type XYZ} from '../math'
import type {AirDefence, BattleContact, BattleView, Side} from './battleTypes'
import {kit} from './armature'
import {along, look, range, step, toward, unit} from './sides'

export type Round='grenade'|'launcher'|'cannon'|'plasma'|'flak'|'missile'|'vulcan'
export type SmallArm='rifle'|'pulse'|'shotgun'|'marksman'|'pistol'
export type Weapon=SmallArm|Round
export type Target=XYZ & {id:number, epoch:number, radius:number, vx:number, vy:number, vz:number,
  airborne:boolean, defence?:AirDefence}

export function target(war:BattleView,id:number,out?:Target):Target|undefined{
  const actor=id>=10000?war.extra.find(a=>a.id===id):war.units[id]
  if(!actor)return
  const t=out??{id,epoch:0,x:0,y:0,z:0,radius:0,vx:0,vy:0,vz:0,airborne:false}
  if('kind' in actor){
    if(actor.hp<=0||actor.state==='aboard'||actor.state==='mounted')return
    t.y=actor.y+(actor.kind==='skimmer'?1.91:actor.vehicle?1.48:actor.kind==='drone'?1.6:1.15-.4*actor.crouch)
    t.radius=actor.vehicle?1.9:.39
    t.airborne=false;t.defence=undefined
  }else{
    if(actor.radius<=0)return
    t.y=actor.y;t.radius=actor.radius;t.airborne=!!actor.airborne
    t.defence=actor.defence
  }
  t.id=id;t.epoch=actor.epoch??0;t.x=actor.x;t.z=actor.z
  t.vx=actor.vx??0;t.vy=actor.vy??0;t.vz=actor.vz??0
  return t
}

/** Intercept a constant-velocity target. A wet-weather corner or evasive
 * roll can, intentionally, invalidate the prediction after launch. */
export function intercept(at:XYZ,t:XYZ & Pick<Target,'vx'|'vy'|'vz'>,speed:number,cap=2.3){
  const x=t.x-at.x,y=t.y-at.y,z=t.z-at.z
  const a=speed**2-(t.vx**2+t.vy**2+t.vz**2),b=x*t.vx+y*t.vy+z*t.vz,c=x*x+y*y+z*z
  const d=b*b+a*c
  const dt=clamp(d<=0?0:c/Math.max(.001,Math.sqrt(d)-b),0,cap)
  return {x:t.x+t.vx*dt,y:t.y+t.vy*dt,z:t.z+t.vz*dt}
}

/** A reticle must dwell over the same visible craft. Keep a little
 * hysteresis at its edge, but never follow a respawn or see through a hill. */
export class Tracker {
  id=-2
  epoch=-1
  progress=0
  private next=0
  private contact=false
  private defence?:AirDefence
  get jammed(){return !!this.defence?.decoy}
  get locked(){return this.id!==-2&&this.contact&&!this.jammed&&this.progress>=1}
  /** Advice for the shoulder launcher only. A first pass covers roughly
   * 150 m before a fighter can flare. A closing target buys more range. */
  launcherWindow(war:BattleView,at:XYZ,body=target(war,this.id)){
    if(!this.contact||!body?.airborne||body.id!==this.id||body.epoch!==this.epoch||
      !body.defence||body.defence!==this.defence||body.defence.rearming===undefined)return
    if(this.jammed)return 'decoy'
    if(!this.locked)return
    if(body.defence.rearming)return 'spent'
    const d=range(at,body)
    const closing=((at.x-body.x)*body.vx+(at.y-body.y)*body.vy+(at.z-body.z)*body.vz)/Math.max(1,d)
    return closing>20&&d<155+.82*closing?'pass':'wait'
  }
  clear(){this.id=-2;this.epoch=-1;this.progress=this.next=0;this.contact=false;this.defence=undefined}
  update(war:BattleView,dt:number,side:Side,at:XYZ,d:XYZ,span:number,cone:number,delay:number){
    if(war.time>=this.next){
      this.next=war.time+.06
      let best=Infinity,chosen:Target|undefined
      const check=(id:number)=>{
        const t=target(war,id)
        if(!t)return
        const l=range(t,at)
        if(l>span||l<6)return
        const tail=this.id===id&&this.epoch===t.epoch
        const cos=along(d,toward(at,t))
        if(cos<Math.cos(cone*(tail?1.46:1)+Math.min(.22,t.radius/l)))return
        const rank=1-cos+.004*l/span-(tail?.006:0)
        if(rank>=best)return
        const hit=war.trace(at,t)
        if(hit&&hit.target!==id)return
        best=rank;chosen=t
      }
      for(const u of war.units)if(u.side!==side&&u.vehicle)check(u.id)
      for(const a of war.extra)if(a.side!==side)check(a.id)
      this.contact=!!chosen
      this.defence=chosen?.defence
      if(chosen&&(chosen.id!==this.id||chosen.epoch!==this.epoch)){
        this.progress=0
        this.id=chosen.id;this.epoch=chosen.epoch
      }
    }
    const tracking=this.locked
    this.progress=this.jammed?Math.min(.45,this.progress):sat(this.progress+dt*(this.contact?1/delay:-4))
    if(!tracking&&this.locked)this.defence?.warn(at,false)
    if(!this.contact&&!this.progress)this.id=-2
  }
}

/** A spot belongs to a visible combatant, never a sector beyond the
 * reticle. Give a near miss a narrow margin, capped in world space so
 * tapping Q on the horizon can't pick a whole squad. Presses are edges. */
export function spotContact(war:BattleView,side:Side,at:XYZ,d:XYZ,lock:Tracker){
  const hit=war.trace(at,step(at,d,600))
  if(hit&&hit.target!==-2){
    if(hit.friendly||war.units[hit.target]?.state==='parked')return
    return target(war,hit.target)
  }

  let chosen:Target|undefined,best=Infinity
  const check=(id:number)=>{
    const t=target(war,id)
    if(!t||!t.radius)return
    const l=range(t,at)
    if(l<1||l>600)return
    const locked=lock.locked&&lock.id===id&&lock.epoch===t.epoch
    const offset=1-along(d,toward(at,t))
    const margin=Math.min(.021*l,t.airborne?6:t.radius>1?2:1.04)+t.radius
    if(!locked&&2*offset*l*l>margin*margin)return
    const cost=locked?-1:offset+.00009*l/600
    if(cost>=best)return
    const visible=war.trace(at,t)
    if(visible?.target!==id||visible.friendly)return
    best=cost;chosen=t
  }
  for(const u of war.units)if(u.side!==side&&u.hp>0&&u.state!=='parked')check(u.id)
  for(const a of war.extra)if(a.side!==side&&a.airborne)check(a.id)
  return chosen
}

interface Pattern {
  speed:number
  life:number
  gravity:number
  power:number
  burst:number
  radius:number
}
export const shells:Record<Round,Pattern>={
  grenade:{speed:25,life:2.05,gravity:14.2,power:0,burst:168,radius:8.6},
  launcher:{speed:99,life:4.7,gravity:1.2,power:174,burst:122,radius:6.4},
  cannon:{speed:231,life:3.72,gravity:6.5,power:169,burst:127,radius:7},
  plasma:{speed:178,life:3.2,gravity:0,power:71,burst:76,radius:kit.skimmer.area},
  flak:{speed:401,life:2.5,gravity:1.8,power:28,burst:13,radius:2.9},
  missile:{speed:245,life:5.1,gravity:0,power:157,burst:132,radius:8.5},
  vulcan:{speed:590,life:1.9,gravity:2.2,power:32,burst:8,radius:1.8}
}
/** Drop divided by range, for the sight ladder on a level bore. */
export function levelDrop(kind:'launcher'|'cannon',distance:number){
  const {gravity,speed}=shells[kind]
  return gravity*distance/(2*speed**2)
}
export interface Munition extends XYZ {
  serial:number;kind:Round;side:Side;born:number;life:number
  origin:XYZ;vx:number;vy:number;vz:number;lock?:Target
  v:number;rest:boolean;bounces:number
}
export interface Streak {
  serial:number;kind:SmallArm;born:number;from:XYZ;to:XYZ;side:Side
}

/** Player fire is finite. Fast infantry rays resolve immediately. Every
 * heavy round and thrown charge instead lives in the same world as AI,
 * with swept collision from its previous position through this step. */
export class Ballistics {
  readonly rounds:Munition[]=[]
  readonly streaks:Streak[]=[]
  readonly tracker=new Tracker()
  private serial=0
  private pick=random(8309)
  private end={x:0,y:0,z:0}
  clear(){
    this.rounds.length=this.streaks.length=0
    this.tracker.clear()
  }
  spread(yaw:number,pitch:number,cone:number){
    const t=this.pick()*Math.PI*2,r=cone*Math.sqrt(this.pick())
    return look(yaw+Math.cos(t)*r/Math.max(.12,Math.cos(pitch)),pitch+Math.sin(t)*r)
  }
  ray(war:BattleView,side:Side,at:XYZ,d:XYZ,kind:SmallArm,power:number,limit:number,fade:number,show=true){
    const end=step(at,d,limit),hit=war.trace(at,end)
    if(hit){
      const f=sat((hit.distance-fade)/fade)
      war.impact(hit,power*mix(1,kind==='shotgun'?.14:.59,f),kind)
    }
    if(show)this.streaks.push({serial:++this.serial,kind,born:war.time,from:at,to:hit??end,side})
    return hit??end
  }
  launch(war:BattleView,side:Side,at:XYZ,d:XYZ,kind:Round,drift?:XYZ){
    const pat=shells[kind],v=pat.speed,t=this.tracker
    const lock=(kind==='launcher'||kind==='missile')&&t.locked?target(war,t.id):undefined
    const body:Munition={serial:++this.serial,kind,born:war.time,origin:at,life:pat.life,
      x:at.x,y:at.y,z:at.z,v,side,rest:false,bounces:0,
      vx:d.x*v+(drift?.x??0),vy:d.y*v+(drift?.y??0),vz:d.z*v+(drift?.z??0),
      lock:lock?.epoch===t.epoch?lock:undefined}
    body.lock?.defence?.warn(at,true)
    this.rounds.push(body)
    war.emit('fire',at,kind,step(at,d,Math.min(pat.life*v,600)))
    return body
  }
  private home(war:BattleView,b:Munition,dt:number){
    const t=b.lock!
    const epoch=t.epoch
    if(!target(war,t.id,t)||t.epoch!==epoch||t.defence?.decoy){b.lock=undefined;return}
    const hi=b.kind==='missile'
    // The shoulder launcher needs its second stage to catch a jet.
    // The short ground profile keeps its old time of flight.
    b.v=damp(b.v,hi?341:t.airborne?262:190,3,dt)
    const goal=toward(b,intercept(b,t,b.v,.9))
    let turn=hi?8.3:10.1
    if(t.airborne){
      // A hard crossing can take the aircraft out of the seeker cone.
      // Keep the round flying, including its chance of an unguided hit.
      const speed=Math.max(.001,Math.hypot(b.vx,b.vy,b.vz))
      const cosine=(b.vx*goal.x+b.vy*goal.y+b.vz*goal.z)/speed
      if(cosine<.16){b.lock=undefined;return}
      turn=Math.min(turn,(hi?1.95:1.8)/Math.sqrt(Math.max(.0001,1-cosine*cosine)))
    }
    const d=unit({x:damp(b.vx,b.v*goal.x,turn,dt),y:damp(b.vy,b.v*goal.y,turn,dt),z:damp(b.vz,b.v*goal.z,turn,dt)})
    b.vx=d.x*b.v;b.vy=d.y*b.v;b.vz=d.z*b.v
  }
  private bounce(b:Munition,c:BattleContact){
    const d=toward(c,b)
    b.x=c.x+d.x*.034;b.y=c.y+.046;b.z=c.z+d.z*.034
    if(c.material==='terrain'||c.material==='deck'||c.material==='water'){
      b.vx*=.66;b.vy=Math.abs(b.vy)*.38;b.vz*=.66
    }else{
      b.vx*=-.39;b.vz*=-.39;b.vy*=.57
    }
    b.rest=++b.bounces>=4||c.material==='water'||Math.hypot(b.vx,b.vy,b.vz)<2.5
  }
  update(war:BattleView,dt:number){
    while(this.streaks.length&&this.streaks[0].born<war.time-.31)this.streaks.shift()
    for(let i=this.rounds.length-1;i>=0;i--){
      const b=this.rounds[i],pat=shells[b.kind]
      b.life-=dt
      let hit:BattleContact|undefined
      if(!b.rest){
        if(b.lock)this.home(war,b,dt)
        else b.vy-=pat.gravity*dt
        const end=this.end
        end.x=b.x+b.vx*dt;end.y=b.y+b.vy*dt;end.z=b.z+b.vz*dt
        hit=war.trace(b,end)
        if(hit&&b.kind==='grenade'&&hit.target===-2&&b.life>0){
          this.bounce(b,hit)
          continue
        }
        b.x=hit?.x??end.x;b.y=hit?.y??end.y;b.z=hit?.z??end.z
      }
      if(!hit&&b.life>0)continue
      // The aircraft already absorbed the impact. Its own proximity
      // burst can still damage a wingman flying too closely alongside.
      const struck=hit&&hit.target>=10000&&war.extra.some(a=>a.id===hit.target&&a.airborne)?hit.target:undefined
      if(hit)war.impact(hit,pat.power,b.kind)
      if(hit||b.kind==='grenade'||b.kind==='missile'||b.kind==='launcher')
        war.blast(b,pat.radius,pat.burst,b.kind,-1,struck)
      this.rounds.splice(i,1)
    }
  }
}
