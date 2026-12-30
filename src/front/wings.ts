import {clamp,distance,distSq,random,sat,type XYZ} from '../math'
import {Craft,localPoint,type Airspace,type Listener} from '../race/airspace'
import type {AirDefence} from './battleTypes'
import {range} from './sides'

/** Extra sections fly only in a battle. The original eight Guard slots
 * continue to queue on the carrier and runway. Reserve jets intercept
 * from offshore. Every Choir replacement still comes through the rift. */
export const reserves=['lark','mako','needle','talon','lark','mako','needle','talon',
  'lark','mako','needle','lark','mako'] as const
export function assemble(air:Airspace,p:Listener,first:number){
  for(let i=first;i<air.aircraft.length;i++){
    const f=air.aircraft[i],k=i-first
    const r=random(317+i*13+Math.floor(p.x/74))
    const flank=k%4<2?1:-1
    const q=localPoint(p,p.heading,flank*(86+Math.floor(k/4)*144+r()*87),
      (k%2?1:-1)*(194+r()*293),56+64*r())
    f.start('combat',0);f.born=-6
    f.x=q.x;f.z=q.z;f.y=Math.max(q.y,air.terrain.height(q.x,q.z)+43)
    const aim=localPoint(p,p.heading,(r()-.5)*208,115+r()*132,48+r()*45)
    f.moving(116+32*r(),Math.atan2(aim.x-q.x,q.z-aim.z),-.067)
    f.goal=aim;f.turnAt=1.6+1.2*r();f.nextFire=.86+r()*2.9
    if(f.alien)air.targets.push(f)
  }
}

/** One watch per flying hull. A lock starts a break. Only a launch
 * spends decoys, with the same cooldown against pilots and AI. */
export class Wingman implements AirDefence {
  private epoch=-1
  private breakAt=Infinity
  private flareAt=Infinity
  private until=0
  private ready=0
  private turn=0
  private rethink=0
  private danger=0
  private targetEpoch=0
  target?:Craft
  yaw=0
  altitude=0
  speed=0
  constructor(private air:Airspace,private f:Craft){}
  get hull(){return sat(this.f.health/this.f.hpMax)}
  get decoy(){return this.epoch===this.f.epoch&&this.air.time<this.until}
  get rearming(){
    if(this.f.kind==='anvil')return
    return this.epoch===this.f.epoch&&!this.decoy&&this.air.time<this.ready
  }
  reset(){
    this.epoch=this.f.epoch
    this.breakAt=this.flareAt=Infinity
    this.until=this.ready=this.rethink=this.danger=0
    this.target=undefined
  }
  warn(from:XYZ,launch:boolean){
    const f=this.f,t=this.air.time
    if(!f.engaged||f.kind==='anvil')return
    if(this.epoch!==f.epoch)this.reset()
    // Approach from behind, or launch late in a head-on merge, to
    // close the distance before the defender can roll out and flare.
    const x=f.x-from.x,y=f.y-from.y,z=f.z-from.z
    const rear=(x*f.vx+y*f.vy+z*f.vz)/Math.max(1,range(f,from)*f.speed)
    const delay=.34+.067*((f.id*3+f.epoch)%4)+.63*sat((rear-.45)*2)
    if(launch&&this.ready<=t)this.flareAt=Math.min(this.flareAt,t+delay+.22)
    if(t<this.danger||this.breakAt!==Infinity)return
    this.turn=Math.sign(x*Math.cos(f.heading)+z*Math.sin(f.heading))||1
    this.breakAt=t+delay
  }
  respond(){
    const f=this.f,t=this.air.time
    if(this.epoch!==f.epoch)this.reset()
    if(t>=this.breakAt){
      this.breakAt=Infinity;this.danger=t+2.55
      f.evadeSide=this.turn;f.evadeAt=t+(f.alien?1.06:1.28)
    }
    if(t<this.flareAt)return false
    this.flareAt=Infinity
    this.until=t+.63
    this.ready=t+6.75
    return true
  }
  private choose(p:Listener,threat?:Craft){
    const f=this.f,t=this.air.time
    this.rethink=t+.37+.071*(f.id%4)
    let best=465
    // High cover attacks planes pursuing a friendly wing. Keep a
    // separate low pass crossing the sector for ground support.
    let target=threat
    if(!target&&f.id%3!==0){
      for(const q of this.air.aircraft){
        if(!q.engaged||q.alien===f.alien||distSq(q,p)>558**2)continue
        const d=range(f,q)
        if(d<95||d>615)continue
        const facing=((q.x-f.x)*f.vx+(q.y-f.y)*f.vy+(q.z-f.z)*f.vz)/(d*f.speed)
        const escort=q.pursuit?.engaged&&q.pursuit.alien===f.alien
        const cost=d+178*(1-facing)-(escort?105:0)-(q===this.target?87:0)+(q.kind==='anvil'?107:0)
        if(cost<best){best=cost;target=q}
      }
    }
    this.target=target;this.targetEpoch=target?.epoch??-1
    if(target||t<f.turnAt&&distSq(f,f.goal)>96**2&&distSq(f.goal,p)<506**2)return
    const side=(f.x-p.x)*Math.cos(p.heading)+(f.z-p.z)*Math.sin(p.heading)
    const lead=clamp(Math.hypot(p.vx,p.vz)*2.12,0,390)
    const cross=Math.sin(f.id*27.13+t*1.42)
    const goal=localPoint(p,p.heading,-Math.sign(side||1)*(134+84*cross),
      120+lead+150*Math.sin(t*.43+f.id),f.id%3===0?37:80+cross*32)
    f.goal=goal;f.turnAt=t+2.34+.44*cross
  }
  /** Steer to a predicted merge, then extend through it. The shared
   * flight envelope still enforces bank, turn rate and terrain clearance. */
  guide(p:Listener,threat?:Craft){
    const f=this.f,t=this.air.time,d=distance(f,p)
    if(f.evadeAt>t){
      this.yaw=f.heading+f.evadeSide*1.92
      this.altitude=f.y+(f.y-p.y>94?-81:88)
      this.speed=f.alien?171:196
      this.rethink=f.evadeAt
      return
    }
    if(t>=this.rethink)this.choose(p,threat)
    const q=this.target
    let x=f.goal.x,z=f.goal.z,y=f.goal.y
    const moving=Math.hypot(p.vx,p.vz)
    const delta=Math.sin(f.id*7.93+t*1.45)
    this.speed=(f.kind==='talon'?146:f.alien?111:139)+delta*15
    const ahead=((f.x-p.x)*p.vx+(f.z-p.z)*p.vz)/Math.max(1,moving)
    if(d>590||moving>44&&ahead<135&&threat?.id!==-1){
      // Overtake on a flank before turning across the pilot's nose.
      // A chase centred behind a boosting aircraft is invisible to it.
      const flank=(f.id%2?1:-1)*(57+f.id%5*37)
      x=p.x+p.vx*3.1+Math.cos(p.heading)*flank
      z=p.z+p.vz*3.1+Math.sin(p.heading)*flank
      y=p.y+36+(f.id%6)*16
      this.speed=clamp(moving+103,196,283)
    }else if(q?.engaged&&q.epoch===this.targetEpoch&&distSq(q,p)<674**2){
      const gap=range(f,q)
      if(gap<88){
        x=f.x+f.vx;z=f.z+f.vz;y=f.y+39
        this.rethink=Math.min(this.rethink,t+.16)
      }else{
        const lead=clamp(gap*.003,.19,1.34)
        x=q.x+q.vx*lead;z=q.z+q.vz*lead;y=q.y+q.vy*.5+17*delta
        this.speed=clamp(q.speed+(gap-163)*.25,99,212)
      }
    }else this.speed=Math.max(this.speed,moving+17)
    this.yaw=Math.atan2(x-f.x,f.z-z);this.altitude=y+delta*6
  }
}
