import {angle,clamp,damp,distSq,distance,ease,mix,nextRandom,random,sat,type XYZ} from '../math'
import {sample,type RouteSample} from './line'
import {LightRun,type LightPlan} from './thirdLight'
import {threshold} from '../world/taxi'
import {catapult,launchCells} from '../world/flotilla'
import type {Island} from '../world/terrain'

/** Third Light and Inversion, in island coordinates. The director sees a
 * position and velocity only. Nothing here can affect a car or race clock. */
export type FlightKind='lark'|'mako'|'needle'|'talon'|'anvil'
export type AirMode=0|1|2
export type Origin='ronne'|'deck'|'gate'
export type Phase='hangar'|'launch'|'climb'|'inbound'|'breach'|'combat'
export type Weapon='aaa'|'tank'|'sam'|'missile'|'gun'|'plasma'|'pulse'
export type CueKind=Weapon|'jet'|'rupture'|'detonation'|'breach'|'takeoff'|'flare'|'awaken'|'cross'|'collapse'
export interface Listener extends XYZ {vx:number;vz:number;heading:number}
interface Terrain {height:Island['height']}
export interface AirCue extends XYZ {kind:CueKind; time:number; size:number; id:number}
export interface Impact extends AirCue {vx:number;vy:number;vz:number;species?:FlightKind}
type Base='ronne'|'deck'
const RAD=Math.PI/180
const {cos,sin,abs,sqrt}=Math
const sq=(a:XYZ,b:XYZ)=>distSq(a,b)+(a.y-b.y)**2
const forward=(a:Listener,b:XYZ)=>sin(a.heading)*(b.x-a.x)-cos(a.heading)*(b.z-a.z)
export const jet=(k:FlightKind)=>k==='lark'||k==='mako'
export const service={deck:10,ronne:15} as const
export const stations={
  ronne:{...threshold,run:328,stand:1.935},
  deck:{...catapult.start,run:catapult.run,stand:catapult.stand}
}
export const localPoint=(a:XYZ,heading:number,right:number,ahead:number,up:number)=>({
  x:a.x+right*cos(heading)+ahead*sin(heading),y:a.y+up,z:a.z+right*sin(heading)-ahead*cos(heading)
})

/** Fixed-size history of a world-space emitter. Time-based resampling
 * keeps trajectories and the cost of drawing them independent of FPS. */
export class Wake {
  readonly data:Float32Array
  head=0; count=0
  next=0
  constructor(readonly length=48){this.data=new Float32Array(length*4)}
  clear(){this.head=this.count=this.next=0}
  add(t:number,x:number,y:number,z:number,interval:number){
    if(t<this.next)return
    this.next=t+interval
    const a=this.data,i=4*this.head
    a[i]=x;a[i+1]=y;a[i+2]=z;a[i+3]=t
    this.head=(this.head+1)%this.length
    if(this.count<this.length)this.count++
  }
  at(back:number){return ((this.length+this.head-1-back)%this.length)*4}
}
/** Lead the pilot's turn into the next bend. Keep the listener at the car.
 * Fade out this prediction on a spin, a shortcut or an uncertain junction.
 * No craft positions, weapon origins, player inputs or audio are changed. */
export function flightLead(p:Listener,line:readonly RouteSample[],progress:number,reverse=false){
  const v=Math.hypot(p.vx,p.vz)
  if(v<7||line.length<2)return p
  const road=sample(line,progress)
  const heading=road.heading+(reverse?Math.PI:0)
  const forward=(p.vx*sin(heading)-p.vz*cos(heading))/v
  const confidence=ease((v-7)/11)*ease((forward-.38)/.43)*ease((cos(heading-p.heading)-.38)/.45)*
    (1-ease((distance(road,p)-road.width*.57)/10))
  if(confidence<.001)return p
  const ahead=3.65+.9*ease((v-28)/21)
  const direction=reverse?-1:1
  const dest=sample(line,road.s+direction*v*ahead)
  const trust=confidence*ease(abs(dest.s-road.s)/Math.max(1,v*ahead))
  if(trust<.001)return p
  const bend=angle(dest.heading+(reverse?Math.PI:0)-p.heading)
  const steer=clamp(bend,-1.84,1.84)*(1-ease((abs(bend)-2.4)/.74))
  return {x:p.x,y:p.y,z:p.z,vx:mix(p.vx,(dest.x-p.x)/4.55,trust),
    vz:mix(p.vz,(dest.z-p.z)/4.55,trust),heading:p.heading+.72*steer*trust}
}

export class Craft implements XYZ {
  x=0;y=0;z=0;vx=0;vy=0;vz=0
  speed=0;heading=0;pitch=0;bank=0;turn=0
  gear=0;power=0;size=1
  phase:Phase='hangar'
  since=0;born=0;epoch=0
  origin:Origin
  get inAir(){return this.phase!=='hangar'&&this.phase!=='launch'}
  get active(){return this.phase!=='hangar'}
  get engaged(){return this.phase==='combat'}
  get alien(){return this.origin==='gate'}
  get hpMax(){return this.kind==='anvil'?6:this.alien?1.38:2.1}
  health=0
  respawn=0
  turnAt=0;nextFire=0;evadeAt=0;evadeSide=1;fireAt=-9
  remaining=0
  goal={x:0,y:0,z:0}
  pursuit?:Craft
  readonly left=new Wake(28)
  readonly right=new Wake(28)
  constructor(readonly id:number,readonly kind:FlightKind,public number:1|2=1){
    this.origin=kind==='lark'?'ronne':kind==='mako'?'deck':'gate'
    this.health=this.hpMax
  }
  start(phase:Phase,t:number){
    this.phase=phase;this.born=this.since=t;this.epoch++
    this.gear=this.bank=this.pitch=this.turn=0
    this.power=.8;this.size=1
    this.health=this.hpMax;this.remaining=0
    this.left.clear();this.right.clear()
    this.fireAt=-9;this.evadeAt=0;this.nextFire=t+2.25;this.pursuit=undefined
  }
  moving(speed:number,heading:number,pitch=0){
    this.speed=speed;this.heading=heading;this.pitch=pitch
    this.vx=sin(heading)*cos(pitch)*speed;this.vz=-cos(heading)*cos(pitch)*speed
    this.vy=sin(pitch)*speed
  }
  /** Rotate a model-space attachment with the airframe. +X starboard,
   * positive bank rolls the right wing down. +Z in the source is up. */
  mark(side:number,ahead:number,up:number,out:XYZ){
    const rx=side*cos(this.bank)+up*sin(this.bank),ry=up*cos(this.bank)-side*sin(this.bank)
    const f=ahead*cos(this.pitch)-ry*sin(this.pitch)
    out.x=this.x+rx*cos(this.heading)+f*sin(this.heading)
    out.y=this.y+ry*cos(this.pitch)+ahead*sin(this.pitch)
    out.z=this.z+rx*sin(this.heading)-f*cos(this.heading)
    return out
  }
}

export class Shot implements XYZ {
  x=0;y=0;z=0;vx=0;vy=0;vz=0
  kind:Weapon='gun'
  born=0;end=0;speed=0
  readonly muzzle={x:0,y:0,z:0}
  target!:Craft
  epoch=0
  live=false
  spent=false
  readonly wake=new Wake(60)
  get guided(){return this.kind==='missile'||this.kind==='sam'}
  get heavy(){return this.kind==='pulse'||this.kind==='tank'}
  get alien(){return this.kind==='pulse'||this.kind==='plasma'}
}

/** A launch stays assigned to its origin for the entire takeoff roll.
 * The next ready aircraft can only enter after the runway is clear. */
export class Airspace {
  readonly aircraft:Craft[]=[]
  readonly shots:Shot[]=[]
  readonly hits:Impact[]=[]
  readonly cues:AirCue[]=[]
  readonly targets:Craft[]=[]
  readonly gate={x:0,y:0,z:0,heading:0,tilt:0,radius:0,pulse:0,age:0,closing:false,serial:0,showcase:0,finale:false}
  readonly ready={ronne:0,deck:0}
  readonly stats={killed:0,jetsLost:0,breaches:0,deck:0,ronne:0,rockets:0,bursts:0}
  readonly terrain:Terrain
  time=0
  mode:AirMode=0
  private count=0
  private signal=0
  private plan?:LightPlan
  private readonly show=new LightRun()
  private gateNext=0
  private gateBehind=0
  private entryBearing=.235
  private naval=0
  private ignition=0
  private pace=0
  private threat=0
  private readonly sequence={seed:76}
  private pick=()=>nextRandom(this.sequence)
  /** Nested mutable cursors for the race rewind buffer. */
  get cursors(){return [this.focus,this.reference,this.sequence,this.show] as const}
  private focus={x:0,y:0,z:0,heading:0}
  private reference={x:0,y:0,z:0}
  private barrel={x:0,y:0,z:0}
  constructor(terrain:Terrain){
    this.terrain=terrain
    const types:FlightKind[]=['lark','mako','lark','mako','lark','mako','lark','mako','needle','talon','needle','talon','needle','talon','anvil']
    types.forEach((k,i)=>this.aircraft.push(new Craft(i,k,i&2?2:1)))
    for(let i=0;i<96;i++)this.shots.push(new Shot())
  }
  private ground(x:number,z:number){return Math.max(0,this.terrain.height(x,z))}
  private cue(kind:CueKind,p:XYZ,size=1){
    if(sq(p,this.reference)>1600**2)return
    if(this.cues.length>=48)this.cues.shift()
    this.cues.push({x:p.x,y:p.y,z:p.z,kind,time:this.time,id:++this.signal,size})
  }
  protected impact(p:XYZ,kind:CueKind,size:number,source?:Craft){
    if(this.hits.length>=48)this.hits.shift()
    this.hits.push({x:p.x,y:p.y,z:p.z,kind,time:this.time,size,id:++this.signal,
      vx:source?.vx??0,vy:source?.vy??0,vz:source?.vz??0,species:source?.kind})
    this.cue(kind,p,size)
  }
  private locateGate(p:Listener,first=false){
    const gate=this.gate
    const plan=this.plan,act=plan&&this.show.shot(plan,this.time)
    if(plan&&act){
      this.show.open(gate,plan,act)
      this.gateBehind=0;this.gateNext=this.time+2.55
      return
    }
    gate.showcase=0;gate.finale=false;this.show.act=0
    const h=p.heading+(first?this.entryBearing:(this.pick()<.5?1:-1)*(.183+.336*this.pick()))
    const range=first?642:606+this.pick()*176
    const gap=first?138:135+this.pick()*26
    gate.x=p.x+sin(h)*range;gate.z=p.z-cos(h)*range
    gate.y=Math.max(this.ground(gate.x,gate.z)+gap,p.y+gap)
    for(let j=0;j<8;j++){
      gate.y=Math.max(gate.y,this.ground(gate.x+sin(j*.7854)*87,gate.z+cos(j*.7854)*87)+132)
    }
    gate.heading=h;gate.tilt=-.17
    gate.pulse=0;gate.radius=first?1:0;gate.age=first?4:0
    gate.serial++;gate.closing=false;this.gateBehind=0
    this.gateNext=this.time+(first?1.8:2.71)
  }
  reset(p:Listener,mode:AirMode,plan?:LightPlan,progress=0){
    this.plan=plan
    this.show.reset(progress)
    this.gate.showcase=0;this.gate.finale=false
    this.mode=mode;this.time=0;this.count=0;this.gate.serial=0
    this.cues.length=this.hits.length=this.targets.length=0
    this.ready.ronne=this.ready.deck=0
    this.sequence.seed=331076^Math.round(p.x/32)^Math.round(p.z/32)*1024
    this.focus.x=this.reference.x=p.x;this.focus.y=this.reference.y=p.y
    this.focus.z=this.reference.z=p.z;this.focus.heading=p.heading
    this.threat=4;this.ignition=1.5;this.naval=1.1;this.pace=0
    Object.assign(this.stats,{killed:0,jetsLost:0,breaches:0,deck:0,ronne:0,rockets:0,bursts:0})
    for(const s of this.shots){s.live=false;s.wake.clear()}
    for(const f of this.aircraft){f.phase='hangar';f.respawn=Infinity;f.number=f.id&2?2:1}
    if(!mode)return
    // A wing entering above the west coast should not frame the exact
    // same opening as the east. Keep Svaneke's sunrise reveal intact.
    const harbour=distSq(p,{x:7878,z:5089})<445**2
    const regional=random(1976+Math.floor(p.x/620)*131+Math.floor(p.z/620)*997)
    const mirror=harbour||regional()<.5?1:-1
    this.entryBearing=harbour?.235:mirror*(.296+.139*regional())
    if(mode===2)this.locateGate(p,true)
    // The viewer joins an engagement already crossing the road. Positions
    // are established just once. Every subsequent pass is a flown path.
    const place=(idx:number,x:number,z:number,y:number,yaw:number,speed:number,run:number)=>{
      if(!harbour){
        x*=mirror*(.87+.28*regional())
        z*=.93+.15*regional()
        y+=regional()*11-4
        yaw=mirror*(yaw+regional()*9-4.5)
      }
      const f=this.aircraft[idx],q=localPoint(p,p.heading,x,z,y)
      f.start('combat',0);f.x=q.x;f.y=Math.max(q.y,this.ground(q.x,q.z)+32);f.z=q.z
      f.born=-6;f.turnAt=run
      f.moving(speed,p.heading+yaw*RAD)
      f.goal=localPoint(f,f.heading,0,speed*run+110,18)
      f.nextFire=.37+idx*.262
      // A formation already overhead has left a short trail before the
      // first frame. New launches and portal arrivals still start clean.
      if(f.kind!=='anvil'){
        f.left.next=f.right.next=-1
        for(let i=12;i>0;i--)this.vapor(f,-i*.05)
      }
    }
    place(0,-153,206,39,73,125,2.52)
    place(1,326,327,68,-76,146,3.8)
    if(mode===2){
      place(2,11,-239,43,9,142,4.27)
      place(3,-397,490,105,129,130,4.1)
      place(4,-275,-406,63,38,151,5.7)
      place(5,310,-125,101,-43,148,5.35)
      place(8,28,257,50,73,101,2.16)
      place(9,161,361,75,-76,121,3.34)
      place(10,-371,361,94,105,108,5)
      place(11,136,-41,66,-18,130,3.4)
      place(12,-198,477,111,-142,114,4.27)
      this.aircraft[13].respawn=2.28
      if(!plan||this.show.passed)place(14,-183,522,134,104,34,8.52)
      this.aircraft[0].pursuit=this.aircraft[8]
      this.aircraft[1].pursuit=this.aircraft[9]
      this.aircraft[8].pursuit=this.aircraft[1]
      this.aircraft[10].pursuit=this.aircraft[0]
    }
    this.aircraft[6].respawn=distance(stations.ronne,p)<1450?.78:8.7
    this.aircraft[7].respawn=distance(stations.deck,p)<1450?.85:15.2
    this.collect()
  }
  private collect(){
    this.targets.length=0
    for(const f of this.aircraft)if(f.alien&&f.engaged)this.targets.push(f)
  }
  private gateStep(dt:number,p:Listener){
    const g=this.gate
    g.age+=dt;g.pulse*=Math.exp(-dt*1.72)
    const range=distance(p,g)
    // Switching the show on just short of the ridge may leave too little
    // time for a breach. Return the reserved Anvil to the normal queue.
    if(this.plan&&!this.show.passed&&!this.show.crossing&&this.show.s>=1935){
      this.show.passed=true
      this.aircraft[14].respawn=this.time
    }
    if(g.closing){
      if(g.finale){
        g.radius=ease(1-g.age/1.55)
        // Keep the recoil fixed through the finish. A driver who parks
        // here should still get reinforcements after the show.
        if(g.age>=12){
          this.show.concluded=true
          this.locateGate(p)
        }
        return
      }
      g.radius=ease(1-g.age/1.94)
      if(!g.radius)this.locateGate(p)
    }else{
      g.radius=ease(g.age/2.42)
      const plan=this.plan,q=this.show
      if(plan){
        const shot=q.shot(plan,this.time)
        if(shot!==q.act){
          // A rushed arrival can catch an ambient portal mid-expansion.
          // Mirror that aperture to start its fade at the same radius.
          g.closing=true;g.age=1.94*(1-sat(g.age/2.42))
          return
        }
        if(shot===1&&!q.awakened&&g.age>=.16){
          q.awakened=true
          this.cue('awaken',g)
        }
        if(shot===2&&q.ready(plan)&&g.radius>=.999){
          q.launch(this.aircraft[14],plan,g,this.time)
          this.stats.breaches++
          this.gateNext=this.time+3.9
          g.pulse=1.52
          this.cue('breach',g,g.pulse)
        }
        if(g.finale&&g.radius>=.999&&plan.length-q.s<132){
          g.closing=true;g.age=0;g.pulse=1
          this.cue('collapse',g)
        }
        if(shot)return
      }
      this.gateBehind=forward(p,g)<0?this.gateBehind+dt:0
      if(g.age>6.2&&(range>1010||this.gateBehind>4.8||range<159)&&this.time>this.gateNext-.6){
        g.closing=true;g.age=0
      }
    }
  }
  /** A replacement may take over any free simulation slot. Paint follows
   * the airframe that taxied into place, independent of the slot ID. */
  standby(base:Base):1|2{return this.stats[base]%2?1:2}
  protected depart(f:Craft,kind:Base){
    const a=stations[kind]
    f.number=this.standby(kind)
    f.start('launch',this.time);f.gear=1
    f.x=a.x;f.z=a.z;f.moving(0,a.heading)
    f.y=(kind==='deck'?catapult.start.y:this.ground(a.x,a.z))+a.stand
    // One airframe on a catapult or runway at a time.
    this.ready[kind]=this.time+service[kind]
    this.stats[kind]++
    this.impact(f,'takeoff',kind==='deck'?1:.72)
  }
  // A slot's index must not decide who gets the next catapult or breach.
  // Check only while an origin is actually clear for a departure.
  private nextInLine(f:Craft){
    for(const waiting of this.aircraft){
      if(!waiting.active&&waiting.origin===f.origin&&waiting.respawn<f.respawn)return false
    }
    return true
  }
  protected scramble(f:Craft,p:Listener){
    const {time:t,gate:g}=this
    if(f.respawn>t)return
    if(f.origin!=='gate'){
      if(this.ready[f.origin]<=t&&this.nextInLine(f))this.depart(f,f.origin)
      return
    }
    if(this.mode!==2||t<this.gateNext||g.closing||g.radius<.999)return
    if(this.plan&&this.show.act===2&&!this.show.passed&&
      (this.show.speed>2||this.show.crossing))return
    if(!this.nextInLine(f))return
    const big=f.kind==='anvil',pos=localPoint(g,g.heading,(this.pick()-.5)*8,4,0)
    f.start('breach',t);f.size=.01
    f.x=pos.x;f.y=pos.y;f.z=pos.z
    const az=Math.atan2(p.x-g.x,g.z-p.z)
    f.moving(big?22:f.kind==='talon'?138:113,az+(this.pick()-.5)*.49,big?-.035:-.17)
    f.goal=localPoint(p,p.heading,(this.pick()-.5)*500,80+this.pick()*130,big?124:50)
    f.turnAt=t+3.9
    this.gateNext=t+(big?3.9:1.55)
    g.pulse=big?1.52:1
    this.stats.breaches++
    this.cue('breach',f,g.pulse)
  }
  protected takeoff(f:Craft){
    const deck=f.origin==='deck',a=stations[deck?'deck':'ronne'],t=this.time-f.since
    const launch=deck?82:78,acc=launch**2/(2*a.run),roll=2*a.run/launch
    const age=t-roll
    const airborne=Math.max(0,age),u=clamp(t/roll,0,1)
    const run=a.run*u*u+launch*airborne+airborne*airborne*7
    f.x=a.x+sin(a.heading)*run;f.z=a.z-cos(a.heading)*run
    f.gear=1-ease((age-.52)/1.21)
    f.power=.76+.24*ease(t/.72)
    const z=deck?catapult.start.y:this.ground(f.x,f.z)
    const pitch=ease((age+.4)/1.83)*.383
    // Follow the ground exactly until rotation. At the deck edge the
    // wheel datum remains above the water regardless of runway elevation.
    f.y=(deck?z:mix(z,this.ground(a.x+sin(a.heading)*a.run,a.z-cos(a.heading)*a.run),ease(airborne/.67)))+
      a.stand+airborne*airborne*6.86
    f.moving(launch*u+airborne*14,a.heading,pitch)
    if(age>=0)f.phase='climb'
    if(age>2.66){
      f.phase='inbound';f.since=this.time;f.gear=0
    }
  }
  private patrol(f:Craft){
    const d=this.focus,r=this.pick
    const big=f.kind==='anvil',far=distance(f,d)>464
    const arc=angle(Math.atan2(d.x-f.x,f.z-d.z)-f.heading)
    const side=sin(d.heading)*(f.z-d.z)+cos(d.heading)*(f.x-d.x)
    const target=localPoint(d,d.heading,Math.sign(side||1)*(big?-302:-(69+r()*171)),
      big?347+r()*193:188+r()*(far?135:207),0)
    target.y=Math.max(this.ground(target.x,target.z),this.ground(d.x,d.z))+
      (big?117+r()*57:34+r()*(far?33:72))
    f.goal=target
    f.turnAt=this.time+(far?1.67:2.87)+r()*1.39+(big?4.7:0)-this.pace*.41
    f.pursuit=undefined
    if(this.mode!==2||big||far||abs(arc)>2.24||r()>.67)return
    let best=470
    for(const o of this.aircraft){
      if(o.alien===f.alien||!o.engaged||distSq(o,d)>461**2)continue
      const range=distance(f,o)
      if(range<109)continue
      const score=range+abs(angle(Math.atan2(o.x-f.x,f.z-o.z)-f.heading))*99
      if(score<best){best=score;f.pursuit=o}
    }
  }
  protected fly(f:Craft,dt:number){
    const t=this.time,big=f.kind==='anvil',fast=f.kind==='talon',age=t-f.since
    let yaw=f.heading,alt=f.y,speed=f.speed,roll=0
    const toCentre=distance(f,this.focus)
    if(this.plan&&big&&this.show.crossing){
      if(this.show.transit(this.plan,f,t,dt))this.cue('cross',f,-1)
      return
    }
    if(f.phase==='breach'){
      f.size=ease((age+.023)/(big?2.36:.46))
      roll=(big?.09:.91)*sin(age*4.2)
      alt+=f.vy*.8
      if(age>(big?2.42:.86)){f.phase='combat';f.since=t}
    }else if(f.phase==='inbound'){
      const guided=this.plan&&this.show.intercept(this.plan,f,this.gate)
      if(guided){
        yaw=guided.yaw;alt=guided.alt;speed=guided.speed
      }else{
        yaw=Math.atan2(this.focus.x-f.x,f.z-this.focus.z)
        speed=toCentre>1300?296:173
        alt=Math.max(108,this.focus.y+99)
        if(toCentre<531){
          f.phase='combat';f.since=t
          f.turnAt=t+.37;f.goal=localPoint(this.focus,this.focus.heading,0,180,51)
          f.nextFire=t+.53
        }
      }
    }else{
      if(t>=f.turnAt||distSq(f,f.goal)<75**2||toCentre>640&&distSq(this.focus,f.goal)>462**2)this.patrol(f)
      const target=f.pursuit
      if(target?.engaged&&distance(target,f)>95&&toCentre<466&&distSq(target,this.focus)<515**2){
        const lead=clamp(distance(target,f)*.0035,.35,1.52)
        yaw=Math.atan2(target.x+target.vx*lead-f.x,f.z-target.z-target.vz*lead)
        alt=target.y+target.vy*.65+16*cos(t*.81+f.id*2.52)
      }else{
        yaw=Math.atan2(f.goal.x-f.x,f.z-f.goal.z);alt=f.goal.y
      }
      const wander=sin(t*(fast?2.31:1.04)+f.id*7.61)
      const closing=toCentre>541
      speed=big?(closing?81:38+this.pace*21):closing?211:(fast?139:f.alien?104:132)+wander*13
      if(!big){
        alt+=(f.alien?15:7)*wander
        if(f.evadeAt>t){
          yaw=f.heading+f.evadeSide*1.7
          alt+=54*(f.evadeAt-t);speed+=31
        }
      }
    }
    this.steer(f,dt,yaw,alt,speed,roll,toCentre)
  }
  /** Shared flight envelope for the air show and the playable squadrons.
   * Orders change the desired path, never a craft's position or velocity. */
  protected steer(f:Craft,dt:number,yaw:number,alt:number,speed:number,roll:number,toCentre:number){
    const t=this.time,big=f.kind==='anvil',fast=f.kind==='talon'
    const turn=angle(yaw-f.heading)
    // Bank into a turn, limit curvature at high speed, use the roll to
    // drive heading. Talons can snap-roll, the heavy Anvil pivots slowly.
    const maxRate=big?.274:(fast?1.48:f.alien?1.186:.957)*clamp(148/f.speed,.62,1.29)
    f.turn=damp(f.turn,clamp(turn*1.53,-maxRate,maxRate),big?1.85:fast?4.65:3.72,dt)
    roll+=Math.atan2(f.turn*f.speed,big?41:22)*.95
    f.bank=damp(f.bank,roll,fast?5.8:4.14,dt)
    f.power=damp(f.power,sat(.55+abs(f.turn)*.31+Math.max(0,alt-f.y)*.0063),3.1,dt)
    const h=f.heading+f.turn*dt
    const v=damp(f.speed,speed,big?.84:1.28,dt)
    const vx=sin(h)*v,vz=-cos(h)*v
    const clearance=big?89:29
    const now=this.ground(f.x,f.z)+clearance
    let floor=now
    for(let i=1;i<=5;i++){
      const ahead=.246*i
      floor=Math.max(floor,this.ground(f.x+vx*ahead,f.z+vz*ahead)+clearance-ahead*4)
    }
    alt=Math.max(alt,floor)
    const pitch=clamp(Math.atan2(alt-f.y,v*(floor>f.y?.54:.97)),big?-.319:-.492,big?.342:.59)
    f.moving(v,h,damp(f.pitch,pitch,3.8,dt))
    f.x+=f.vx*dt;f.y=Math.max(now-4,f.y+f.vy*dt);f.z+=f.vz*dt
    if(f.engaged&&toCentre>1340&&!big&&!f.alien){f.phase='inbound';f.since=t}
  }
  protected vapor(f:Craft,offset=0){
    const k=f.kind
    const x=k==='lark'?5.325:k==='mako'?5.41:k==='needle'?7.81:k==='talon'?10.49:51.5
    const behind=k==='lark'?-3.07:k==='mako'?-4.216:k==='needle'?.733:k==='talon'?-7.19:-11.8
    const up=k==='lark'?.048:k==='mako'?-.181:k==='needle'?.855:k==='talon'?-1.92:11
    const p=f.mark(-x*f.size,behind*f.size,up*f.size,this.barrel)
    f.left.add(this.time+offset,p.x+f.vx*offset,p.y+f.vy*offset,p.z+f.vz*offset,.042)
    f.mark(x*f.size,behind*f.size,up*f.size,p)
    f.right.add(this.time+offset,p.x+f.vx*offset,p.y+f.vy*offset,p.z+f.vz*offset,.042)
  }
  protected find(f:Craft,limit:number,min:number):Craft|undefined{
    const big=f.kind==='anvil'
    const nx=f.vx/f.speed,ny=f.vy/f.speed,nz=f.vz/f.speed
    let picked:Craft|undefined,best=Infinity
    for(const o of this.aircraft){
      if(o.alien===f.alien||!o.engaged||this.time-o.born<1.6)continue
      const x=o.x-f.x,y=o.y-f.y,z=o.z-f.z
      const range=sqrt(x*x+y*y+z*z)
      if(range<min||range>limit)continue
      const facing=(nx*x+ny*y+nz*z)/range
      if(!big&&facing<.6)continue
      const cost=range*(1.9-facing)+(o.kind==='anvil'?135:0)
      if(cost<best){best=cost;picked=o}
    }
    return picked
  }
  protected weapons(f:Craft,gunOnly?:Craft){
    const t=this.time
    if(t<f.nextFire||t-f.born<.9||distSq(f,this.reference)>875**2)return
    const big=f.kind==='anvil',r=this.pick
    let target:Craft|undefined
    if(f.remaining>0){
      target=f.pursuit
      if(!target?.engaged||distSq(f,target)<51**2||distSq(f,target)>585**2){
        f.remaining=0;f.nextFire=t+.6;return
      }
    }else{
      target=this.find(f,big?830:608,big?122:84)
      if(!target){f.nextFire=t+.225;return}
      if(target!==gunOnly&&!f.alien&&this.ignition<=t&&distSq(f,target)>125**2){
        const attach=f.mark((r()<.5?1:-1)*3.11,-1.7,-.51,this.barrel)
        this.fire('missile',attach,target,f)
        this.ignition=t+2.25+r()*2.13;f.nextFire=t+2.95;return
      }
      if(target!==gunOnly&&f.alien&&this.threat<=t&&distSq(f,target)>98**2&&(big||r()<.45)){
        const attach=f.mark(big?(r()<.5?17.5:-17.5):0,big?66:4.3,big?-3.52:0,this.barrel)
        this.fire('pulse',attach,target,f)
        this.threat=t+3.41+r()*2.3;f.nextFire=t+3.42;return
      }
      if(big||distSq(f,target)>429**2){f.nextFire=t+.36;return}
      f.remaining=f.alien?3:6
      f.pursuit=target
    }
    const side=f.kind==='lark'?-1.08:f.kind==='mako'?.87:f.kind==='talon'?(f.remaining%2?1.86:-1.86):0
    const gun=f.mark(side,f.alien?4.81:2.25,f.kind==='lark'?.51:f.kind==='mako'?-.5:0,this.barrel)
    this.fire(f.alien?'plasma':'gun',gun,target,f)
    f.fireAt=t;f.remaining--;f.nextFire=t+(f.remaining?(f.alien?.157:.074):2.32+r()*2.75)
  }
  /** Ground crews pass through the original target reference. A shot
   * belongs to that life, so a late rocket never follows a respawn. */
  readonly fire=(kind:Weapon,origin:XYZ,aim:XYZ,source?:Craft)=>{
    if(this.mode!==2||!(aim instanceof Craft)||!aim.engaged)return
    const t=this.time
    if(kind==='sam'&&this.shots.some(s=>s.live&&s.kind==='sam'&&t-s.born<1.38))return
    const s=this.shots.find(q=>!q.live&&!q.wake.count)
    if(!s)return
    s.x=s.muzzle.x=origin.x;s.y=s.muzzle.y=origin.y;s.z=s.muzzle.z=origin.z
    s.target=aim;s.epoch=aim.epoch
    s.kind=kind;s.born=t;s.live=true;s.spent=false
    const v=kind==='aaa'?494:kind==='tank'?338:kind==='gun'?553:kind==='plasma'?379:
      kind==='pulse'?252:kind==='sam'?282:315
    const r=this.pick,range=sqrt(sq(aim,origin)),flight=range/v
    const guided=s.guided||kind==='pulse'
    const spread=guided?0:kind==='aaa'?13:kind==='gun'?7:9
    const lead=flight*(guided?.46:.89+r()*.24)
    const x=aim.x-s.x+aim.vx*lead+(r()-.5)*spread
    const y=aim.y-s.y+aim.vy*lead+(r()-.5)*spread
    const z=aim.z-s.z+aim.vz*lead+(r()-.5)*spread
    const up=kind==='sam'?range*(.41+r()*.49):kind==='missile'?-range*.113:0
    s.speed=s.guided?v*.38:v
    const scale=s.speed/Math.max(.0001,Math.hypot(x,y+up,z))
    s.vx=x*scale;s.vy=(y+up)*scale;s.vz=z*scale
    s.end=t+(guided?clamp(flight*1.73+.83,1.23,5.25):flight*(kind==='tank'?1.04:1.13)+.061)
    if(s.guided)this.stats.rockets++
    if(!guided)this.stats.bursts++
    this.launched(s,source)
    if(kind!=='aaa'&&kind!=='gun'||(this.count++%4)===0)this.cue(kind,s)
  }
  protected launched(s:Shot,_source?:Craft){
    const aim=s.target,r=this.pick
    if((s.guided||s.kind==='pulse')&&aim.id>=0&&aim.kind!=='anvil'&&r()<(s.kind==='pulse'?.44:.29)){
      aim.evadeSide=r()<.5?1:-1;aim.evadeAt=this.time+1.01
      this.impact(aim,'flare',aim.alien?.5:.79,aim)
      s.spent=r()<.68
    }
  }
  protected damage(f:Craft,s:Shot){
    const damage=s.guided?2.16:s.kind==='pulse'?2.41:s.kind==='tank'?1.41:
      s.kind==='plasma'?.43:s.kind==='aaa'?.33:.31
    this.strike(f,damage,true)
  }
  /** Flypasts retain a minimum escort. During a playable battle any
   * aircraft can be destroyed, including the last one in formation. */
  protected strike(f:Craft,damage:number,escort:boolean){
    const t=this.time
    f.health-=damage
    if(f.health>0||(escort&&!f.alien&&this.aircraft.filter(q=>q.engaged&&!q.alien).length<=3)){
      if(escort)f.health=Math.max(.31,f.health)
      this.impact(f,'detonation',Math.min(1.33,damage)*.497)
      f.evadeSide=this.pick()<.5?-1:1;f.evadeAt=t+.692
      return
    }
    const big=f.kind==='anvil'
    this.impact(f,f.alien?'rupture':'jet',big?2.75:1,f)
    f.phase='hangar';f.since=t;f.remaining=0
    f.respawn=t+(big?9:f.alien?1.52:1.75)+this.pick()*1.64
    if(f.alien)this.stats.killed++
    else this.stats.jetsLost++
  }
  private ordnance(s:Shot,dt:number){
    const t=this.time,age=t-s.born,f=s.target
    const lock=f.engaged&&s.epoch===f.epoch
    const guided=s.guided||s.kind==='pulse'
    const r2=sq(f,s)
    if(guided&&lock&&!(s.spent&&age>.36)){
      s.speed=damp(s.speed,s.kind==='sam'?324:s.kind==='pulse'?262:353,1.89,dt)
      const lag=sqrt(r2)/s.speed
      const lead=Math.min(lag*.873,.71)
      const x=f.x+f.vx*lead-s.x,y=f.y+f.vy*lead-s.y,z=f.z+f.vz*lead-s.z
      const k=s.speed/Math.max(1,sqrt(x*x+y*y+z*z))
      const pull=mix(s.kind==='sam'?2.86:5.25,12.41,ease(age/.77))
      s.vx=damp(s.vx,x*k,pull,dt);s.vy=damp(s.vy,y*k,pull,dt);s.vz=damp(s.vz,z*k,pull,dt)
    }
    if(!guided)s.vy-=dt*5.2
    if(guided||s.kind==='tank')s.wake.add(t,s.x,s.y,s.z,.038)
    // Closest approach over the whole step. Even short tracers can
    // cover more than one wingspan between frames on slower machines.
    const vx=s.vx-f.vx,vy=s.vy-f.vy,vz=s.vz-f.vz
    const u=clamp(((f.x-s.x)*vx+(f.y-s.y)*vy+(f.z-s.z)*vz)/(vx*vx+vy*vy+vz*vz+1e-8),0,dt)
    const miss=(f.x-s.x-u*vx)**2+(f.y-s.y-u*vy)**2+(f.z-s.z-u*vz)**2
    s.x+=s.vx*dt;s.y+=s.vy*dt;s.z+=s.vz*dt
    const hitRadius=f.kind==='anvil'?35:guided?9:s.kind==='tank'?12:5.97
    if(lock&&miss<hitRadius**2){
      s.live=false
      this.damage(f,s)
    }else if(t>=s.end||(age>.11&&s.y<this.ground(s.x,s.z)+4)||(!lock&&guided&&r2<87**2)){
      s.live=false
      if((s.heavy||s.guided||s.kind==='aaa'&&this.pick()<.135)&&s.y>this.ground(s.x,s.z)+26)
        this.impact(s,'detonation',s.heavy?.571:s.guided?.655:.279)
    }
  }
  private fleetFire(p:Listener){
    if(this.time<this.naval||distSq(p,stations.deck)>1450**2)return
    const launch=launchCells[Math.floor(this.pick()*launchCells.length)]
    let best=1030*1030,target:Craft|undefined
    for(const f of this.targets){
      const d=sq(f,launch)
      if(d<best){best=d;target=f}
    }
    if(target)this.fire('sam',launch,target)
    this.naval=this.time+(target?3.7+this.pick()*3.26:.73)
  }
  private step(dt:number,p:Listener){
    this.time+=dt
    const t=this.time
    this.pace=damp(this.pace,sat((Math.hypot(p.vx,p.vz)-11)/32),2,dt)
    this.focus.heading+=angle(p.heading-this.focus.heading)*(1-Math.exp(-dt*2.9))
    this.focus.x=damp(this.focus.x,p.x+p.vx*4.55,2.1,dt)
    this.focus.z=damp(this.focus.z,p.z+p.vz*4.55,2.1,dt)
    this.focus.y=damp(this.focus.y,p.y,2.38,dt)
    if(this.mode===2)this.gateStep(dt,p)
    for(const f of this.aircraft){
      if(!f.active){this.scramble(f,p);continue}
      if(f.phase==='launch'||f.phase==='climb')this.takeoff(f)
      else this.fly(f,dt)
      if(this.mode===2&&f.engaged)this.weapons(f)
      if(f.inAir&&distSq(f,p)<1250**2)this.vapor(f)
    }
    if(this.mode===2){
      this.fleetFire(p)
      for(const s of this.shots){
        if(s.live)this.ordnance(s,dt)
        else if(s.wake.count&&t-s.wake.data[s.wake.at(0)+3]>2.24)s.wake.clear()
      }
    }
    while(this.hits.length&&t-this.hits[0].time>4.1)this.hits.shift()
  }
  /** Teleports start a new establishing shot. A normal reset or a turn
   * never drags an aircraft around with the camera. */
  advance(dt:number,p:Listener,mode:AirMode,plan?:LightPlan,progress=0){
    if(mode!==2)plan=undefined
    if(plan!==this.plan||mode!==this.mode||distSq(p,this.reference)>875**2)this.reset(p,mode,plan,progress)
    if(!mode||dt<=0)return
    if(plan)this.show.progress(progress,Math.hypot(p.vx,p.vz),dt)
    this.reference.x=p.x;this.reference.y=p.y;this.reference.z=p.z
    const steps=Math.ceil(dt*60)
    for(let i=0;i<steps;i++)this.step(dt/steps,p)
    this.collect()
  }
}
