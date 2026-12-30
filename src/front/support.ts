import {clamp,distSq,type XYZ} from '../math'
import type {Airspace,Craft} from '../race/airspace'
import {mid} from './armature'
import type {BattlePlayer,BattleUnit,BattleView,Side} from './battleTypes'
import {aircraftId} from './flights'

/** One pass shares a pass id. A tracer grows from its fixed origin towards
 * a swept tip. Once stopped it fades for .18 seconds past time + duration. */
export interface SupportTrail {
  id:number;pass:number;time:number;duration:number;side:Side
  source:number;target:number;from:XYZ;to:XYZ
}
interface Round extends SupportTrail {
  sourceEpoch:number;targetEpoch:number;last:number
  vx:number;vy:number;vz:number;power:number;spent:boolean
}
interface Call {
  side:Side;target:number;epoch:number;requested:number;next:number
  aircraft?:Craft;airEpoch:number;fired:number
}

const active=(u:BattleUnit|undefined,side:Side)=>u&&u.vehicle&&u.side!==side&&
  u.hp>0&&u.state!=='mounted'&&u.state!=='parked'
const weapon=(side:Side)=>side==='human'?'vulcan':'pulse'
const playerGround=(p:BattlePlayer)=>p.hp>0&&p.ride!=='jet'&&p.ride!=='fighter'
const count=5,span=.083,speed=565,cooldown=34

/** A mark asks an existing friendly aircraft for one opening on a hostile
 * vehicle. There is no remote damage, rerouting or fallback spawn. Enemy
 * fire, a newly occupied seat or cover can interrupt the pass. */
export class AirSupport {
  private call?:Call
  private strafe?:Call
  private scanAt=0
  private wing:Side='human'
  private next={human:0,alien:0}
  private pass=0
  private serial=0
  private rounds:Round[]=[]
  private end={x:0,y:0,z:0}
  constructor(readonly war:BattleView,readonly air:Airspace){}
  get trails():readonly SupportTrail[]{return this.rounds}
  get target(){return this.call?.target??-2}
  readyIn(side:Side){return Math.max(0,this.next[side]-this.war.time)}
  clear(){this.call=this.strafe=undefined;this.rounds.length=0;this.scanAt=0}

  /** Cooldowns belong to the team on the battle clock. A resumed
   * deployment has new aircraft, so never restore a call or its shots. */
  checkpoint(){return {...this.next}}
  restore(next?:Partial<Record<Side,number>>){
    this.clear()
    for(const side of ['human','alien'] as const){
      const t=next?.[side]
      this.next[side]=typeof t==='number'&&Number.isFinite(t)?clamp(t,0,this.war.time+cooldown):0
    }
  }

  /** Called after the spotter's unobstructed ray has selected this id. */
  mark(p:BattlePlayer,id:number){
    const u=this.war.units[id],side=p.side,now=this.war.time
    if(!playerGround(p)||this.call||this.readyIn(side)||!active(u,side)||distSq(u,p)>605**2)return false
    this.call={side,target:id,epoch:u.epoch,requested:now,next:now+.62,airEpoch:-1,fired:0}
    return true
  }
  private present(source:number,epoch:number,side:Side){
    return this.war.extra.some(a=>a.id===source&&a.epoch===epoch&&a.side===side&&a.radius>0)
  }
  private opening(p:BattlePlayer,u:BattleUnit,side=p.side){
    let best=-Infinity,choice:Craft|undefined
    const a=p.aimHeading??p.heading,s=Math.sin(a),c=Math.cos(a)
    const centre={x:u.x,y:mid(u),z:u.z}
    for(const f of this.air.aircraft){
      if(f.alien!==(side==='alien')||f.kind==='anvil'||!f.engaged||f.remaining||f.evadeAt>this.air.time)continue
      const x=u.x-f.x,y=centre.y-f.y,z=u.z-f.z
      const d=Math.hypot(x,y,z)
      if(y>-16||d<128||d>545||f.speed<5)continue
      const alignment=(x*f.vx+y*f.vy+z*f.vz)/(d*f.speed)
      if(alignment<.867)continue
      const dx=f.x-p.x,dz=f.z-p.z
      const frame=(dx*s-dz*c)/Math.max(1,Math.hypot(dx,dz,f.y-p.y))
      const weight=alignment+frame*.13-Math.abs(d-304)*.00035
      const source=aircraftId+f.id
      if(weight<=best||!this.present(source,f.epoch,side))continue
      if(this.war.trace(f,centre,source)?.target!==u.id)continue
      best=weight;choice=f
    }
    return choice
  }

  private send(q:Call,u:BattleUnit,f:Craft){
    const b=this.war,source=aircraftId+f.id
    if(!f.engaged||f.epoch!==q.airEpoch||f.evadeAt>this.air.time||
        !this.present(source,q.airEpoch,q.side))return false
    const dx=u.x-f.x,dy=mid(u)-f.y,dz=u.z-f.z
    const distance=Math.hypot(dx,dy,dz)
    if(distance<64||(dx*f.vx+dy*f.vy+dz*f.vz)<.75*distance*f.speed)return false
    const right=f.kind==='lark'?-1.08:f.kind==='mako'?.87:f.kind==='talon'?(q.fired%2?1.86:-1.86):0
    const from=f.mark(right,f.alien?4.81:2.25,f.kind==='lark'?.51:f.kind==='mako'?-.5:0,{x:0,y:0,z:0})
    const t=distance/speed
    const aim={x:u.x+u.vx*t,y:mid(u)+u.vy*t,z:u.z+u.vz*t}
    const x=aim.x-from.x,y=aim.y-from.y,z=aim.z-from.z
    const flight=Math.hypot(x,y,z)/speed
    this.rounds.push({id:++this.serial,pass:this.pass,from,to:{...from},source,sourceEpoch:q.airEpoch,
      target:q.target,targetEpoch:q.epoch,side:q.side,time:b.time,last:b.time,duration:flight+.04,
      vx:x/flight,vy:y/flight,vz:z/flight,power:q===this.call?26:19,spent:false})
    f.fireAt=this.air.time
    b.emit('fire',from,weapon(q.side),aim,1.24,source)
    q.next=b.time+span;q.fired++
    return true
  }

  private advance(){
    const b=this.war,now=b.time
    for(let i=this.rounds.length-1;i>=0;i--){
      const r=this.rounds[i]
      if(r.spent){
        if(now>r.time+r.duration+.18)this.rounds.splice(i,1)
        continue
      }
      const dt=Math.min(now,r.time+r.duration)-r.last
      if(dt<=0)continue
      const a=r.to,end=this.end
      end.x=a.x+r.vx*dt;end.y=a.y+r.vy*dt;end.z=a.z+r.vz*dt
      const hit=b.trace(a,end,r.source)
      a.x=hit?.x??end.x;a.y=hit?.y??end.y;a.z=hit?.z??end.z
      r.last+=dt
      if(hit){
        r.spent=true;r.duration=r.last-r.time
        if(!this.present(r.source,r.sourceEpoch,r.side))continue
        // An intervening actor physically blocks the strike. The player
        // and bystanders are never substitute targets, even on a hijack.
        if(hit.target===r.target&&hit.epoch===r.targetEpoch&&active(b.units[r.target],r.side))
          b.impact(hit,r.power,weapon(r.side),r.source)
        else if(hit.target===-2)b.impact(hit,0,weapon(r.side),r.source)
      }else if(now>=r.time+r.duration)r.spent=true
    }
  }

  /** While the spotter is silent, alternating low passes support the
   * local armour battle. Prioritise active guns. A marked target takes
   * priority and never spends its team's charge on an automatic pass. */
  private cover(p:BattlePlayer){
    const b=this.war
    if(b.time<this.scanAt||this.air.mode!==2||this.air.time<2.1)return
    if(!this.strafe){
      const side=this.wing
      this.wing=side==='human'?'alien':'human'
      this.scanAt=b.time+.28
      let best=Infinity,choice:BattleUnit|undefined
      for(const u of b.units){
        if(!active(u,side))continue
        const d=distSq(p,u)
        if(d>520**2)continue
        const score=d*(b.time-u.lastShot<4?.53:1)*(u.kind==='aa'?.78:1)
        if(score<best){best=score;choice=u}
      }
      if(!choice)return
      const f=this.opening(p,choice,side)
      if(!f)return
      f.nextFire=Math.max(f.nextFire,this.air.time+.56)
      this.strafe={side,target:choice.id,epoch:choice.epoch,requested:b.time,next:b.time,
        aircraft:f,airEpoch:f.epoch,fired:0}
      this.pass++
    }
    const q=this.strafe,u=b.units[q.target]
    if(!active(u,q.side)||u.epoch!==q.epoch||!this.send(q,u,q.aircraft!)||q.fired===count){
      this.strafe=undefined
      this.scanAt=b.time+3.45
    }else this.scanAt=q.next
  }

  /** Tick after aircraft proxies refresh. The Battle clock also stops
   * response time, cooldown and all traces while the game is paused. */
  update(p:BattlePlayer):'inbound'|'missed'|undefined{
    if(this.rounds.length)this.advance()
    const q=this.call
    if(!q){this.cover(p);return}
    this.strafe=undefined
    const b=this.war,u=b.units[q.target]
    if(!active(u,q.side)||u.epoch!==q.epoch||p.side!==q.side||!playerGround(p)){
      this.call=undefined;return
    }
    if(b.time<q.next)return
    if(!q.aircraft){
      if(b.time-q.requested>7.5){this.call=undefined;return 'missed'}
      q.next=b.time+.067
      const f=this.opening(p,u)
      if(!f)return
      q.aircraft=f;q.airEpoch=f.epoch;this.pass++
      // Reserve the gun briefly. Steering, evasion and target selection
      // belong to Airspace throughout the original approach and exit.
      f.nextFire=Math.max(f.nextFire,this.air.time+.56)
      this.next[q.side]=b.time+cooldown
    }
    if(!this.send(q,u,q.aircraft)||q.fired===count)this.call=undefined
    if(q.fired===1&&this.call)return 'inbound'
  }
}
