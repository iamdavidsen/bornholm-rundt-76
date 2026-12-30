import {angle,distSq,ease,mix,type XYZ} from '../math'
import type {BattleDrop,BattleExtra,Side,VehicleKind} from './battleTypes'
import type {Transfer} from './records'
import type {Campaign} from './gameplay'
import type {Island} from '../world/terrain'

const {min,max,sin,cos,PI}=Math
export const transportId=12000
export const airliftHp=312
export const transportName=(side:Side)=>side==='human'?'Havørn':'Canticle'
export type Landing=XYZ & {flight:BattleDrop,kind?:VehicleKind,yaw:number,reverse:boolean}

/** Match Battle.deploy's lane once for each transfer. Air routes and
 * ground routes usually meet at an angle. With the symmetric doors,
 * the pilot never has to turn more than a quarter turn on approach. */
export function approach(c:Pick<Campaign,'war'|'island'>,d:Transfer):Landing{
  const {squads,units,land}=c.war
  const group=squads[d.squad],vehicle=units[group.transport]
  const kind=vehicle&&vehicle.hp>0&&vehicle.squad!==group.id?undefined:vehicle?.kind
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


export interface ApproachPose extends XYZ {heading:number;pitch:number;roll:number}

/** The map icon eases into a low stationary hover as the cargo doors
 * open. The render and combat hit volume use the very same flight path. */
export function arrivalPose(pad:Landing,time:number,island:Island,pos:ApproachPose){
  const d=pad.flight,age=time-d.eta
  const flight=max(0,-age-1.42),hover=ease((age+3.872)/2.453)
  const u=ease(flight/3.26)
  pos.x=mix(pad.x,d.x,u)
  pos.z=mix(pad.z,d.z,u)
  const y=mix(pad.y+12.36,d.y+14.28,ease((-age-1.119)/2.73))
  pos.y=max(y,island.height(pos.x,pos.z)+11+18*(1-hover))+.121*sin(time*2.86+d.id)
  pos.heading=d.heading+pad.yaw*hover
  pos.pitch=.172*sin(min(PI,flight*1.289))-.069*(1-hover)
  pos.roll=(d.id%2?1:-1)*.241*sin(min(PI,flight*1.056))
  return pos
}

class Hull implements BattleExtra {
  readonly airborne=true
  readonly transport=true
  readonly side:Side
  readonly id:number
  readonly epoch:number
  readonly pad:Landing
  readonly defence
  readonly box
  private previous=-1
  radius=6.7
  x=0;y=0;z=0;vx=0;vy=0;vz=0
  heading=0;pitch=0;roll=0
  constructor(private readonly c:Campaign,private readonly d:Transfer){
    this.pad=approach(c,d)
    this.side=d.side
    this.id=transportId+d.squad
    this.epoch=d.id
    this.box={width:10.9,length:d.side==='alien'?15.6:18.3,height:5.4,heading:d.heading,pitch:0,roll:0}
    this.defence={get hull(){return d.integrity??1},decoy:false,warn(){}}
  }
  update(){
    const t=this.c.time
    if(t===this.previous)return
    const {x,y,z}=this,dt=t-this.previous
    arrivalPose(this.pad,t,this.c.island,this)
    if(this.previous>=0&&dt>0&&dt<.2){
      this.vx=(this.x-x)/dt;this.vy=(this.y-y)/dt;this.vz=(this.z-z)/dt
    }else this.vx=this.vy=this.vz=0
    this.box.heading=this.heading;this.box.pitch=this.pitch;this.box.roll=this.roll
    this.previous=t
  }
  hit(power:number,_from?:XYZ,source?:number){
    if(this.radius<=0||this.c.time>=this.d.eta)return false
    this.d.integrity=Math.max(0,this.defence.hull-power/airliftHp)
    if(this.d.integrity>0)return false
    this.radius=0
    return this.c.war.intercept(this.d,this,source)
  }
}

/** Only an inbound military lift is carrying a squad. It has a stable
 * address per squad and a new epoch on every trip. Once the load touches
 * down the crew fights on the ground and the empty transport pulls away. */
export class Airbridge {
  private readonly hulls=new WeakMap<Transfer,Hull>()
  populate(c:Campaign){
    for(const d of c.war.drops){
      if(d.integrity===0||d.eta<=c.time||distSq(c.p,d)>1450**2&&distSq(c.p,d.destination)>1450**2)continue
      let body=this.hulls.get(d)
      if(!body)this.hulls.set(d,body=new Hull(c,d))
      body.update()
      if(distSq(c.p,body)<1150**2)c.war.extra.push(body)
    }
  }
}
