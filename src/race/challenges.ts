import {FIXED_DT as dt,type Car} from '../drive/physics'
import {clamp,distSq,ease,sat,type XZ} from '../math'
import {subline,type Network,type Road} from '../world/network'
import {project,sample,type RouteSample} from './line'

export type ChallengeKind='speed'|'drift'
export interface ChallengeDef {
  id:string
  name:string
  kind:ChallengeKind
  /** Integer km/h at a speed trap, points in a drift zone. */
  targets:readonly [number,number,number]
  note:string
}
interface Location extends ChallengeDef {
  way:number
  from:string
  centre:number
  span:number
  reverse?:boolean
}

// Each pair of timing gates sits on a single uninterrupted road. Either end
// is a valid entry. The suggested approach is the one with the better run-up.
export const challengeDefs:readonly Location[]=[
  {id:'arnager',kind:'speed',name:'Arnager Straight',way:0,from:'arnager',centre:365,span:36,reverse:true,
    targets:[145,190,230],note:'Use the long coastal approach from the airfield. Stay straight through both yellow gates.'},
  {id:'hellig',kind:'speed',name:'Helligdommen',way:0,from:'dondal',centre:780,span:36,
    targets:[115,160,190],note:'Build speed on the climb out of Døndalen. Keep a little road in reserve for the next bend.'},
  {id:'nordland',kind:'speed',name:'Northbound',way:8,from:'vestbro',centre:830,span:36,
    targets:[125,170,210],note:'Head for Klemensker. Open the throttle early and let the car settle between the hedges.'},
  {id:'braende',kind:'speed',name:'Brændesgård',way:41,from:'ibs',centre:180,span:36,reverse:true,
    targets:[80,105,130],note:'Take the gravel road towards Ibsker. A clean line through the trees beats wheelspin.'},
  {id:'vysteby',kind:'drift',name:'Vysteby Switch',way:48,from:'vysteby',centre:355,span:224,reverse:true,
    targets:[220,560,930],note:'Link the two hillside bends. Ease off between them and catch the tail as the road changes direction.'},
  {id:'bolster',kind:'drift',name:'Bolsterbjerg',way:53,from:'bolster',centre:410,span:232,reverse:true,
    targets:[210,490,840],note:'Set the rear loose before the first forest bend. Feed power back in as the road opens.'},
  {id:'paradis',kind:'drift',name:'Paradise Hills',way:20,from:'elle',centre:810,span:238,
    targets:[150,390,690],note:'Use the loose gravel to carry a slide between the gates. Leave room for the second turn.'},
  {id:'klitten',kind:'drift',name:'Dune Line',way:34,from:'raghammer',centre:315,span:238,reverse:true,
    targets:[170,460,760],note:'Start on the beach side. Carry a shallow slide through the wide gravel curves.'}
]

export function starsFor(def:ChallengeDef,score:number){
  return Number(score>=def.targets[0])+Number(score>=def.targets[1])+Number(score>=def.targets[2])
}

export interface Challenge extends ChallengeDef,XZ {
  heading:number
  line:RouteSample[]
  length:number
  road:string
  route:Road
  start:number
  end:number
  approach:XZ & {heading:number}
}
export interface ChallengeResult {site:Challenge,score:number}

function measure(net:Network,def:Location):Challenge {
  const road=net.ways[def.way]?.find(r=>r.a===def.from)
  const start=def.centre-def.span/2,end=start+def.span
  if(!road||start<40||end>road.length-40)throw Error('Missing road for '+def.id)
  const line=subline(road.line,start,end)
  const midpoint=sample(road.line,def.centre)
  const runUp=def.kind==='speed'?820:160
  const entry=sample(road.line,def.reverse?Math.min(road.length-32,end+runUp):Math.max(32,start-runUp))
  const approach={x:entry.x,z:entry.z,heading:entry.heading+(def.reverse?Math.PI:0)}
  return {...def,x:midpoint.x,z:midpoint.z,heading:midpoint.heading,line,length:line.at(-1)!.s,
    road:road.name,route:road,start,end,approach}
}

export function challengeDestination(site:Challenge){
  return {x:site.approach.x,z:site.approach.z,name:site.name,challenge:site.id}
}

type Phase='idle'|'approach'|'live'|'result'|'lost'
type Fault='Off course'|'Collision'|'Turned back'|'Spin'|'Stopped'|'Missed gate'
const onTrack=(c:Car)=>c.surface==='asphalt'||c.surface==='gravel'

/** Free-roam timing and judging. Reads solved body and tyre state at 120 Hz.
 * The owner clears this on a reset, fast travel, car swap or mode change. */
export class Challenges {
  readonly sites:Challenge[]
  phase:Phase='idle'
  site:Challenge|null=null
  fault:Fault|null=null
  score=0
  progress=0
  remaining=0
  direction=1
  bonus=0
  best=false
  visible=0
  angle=0
  multiplier=1
  private lastCar?:Car
  private x=0
  private z=0
  private speed=0
  private last=0
  private high=0
  private elapsed=0
  private travelled=0
  private stalled=0
  private airborne=0
  private points=0
  private chain=0
  private grace=0
  private scan=0

  constructor(net:Network){this.sites=challengeDefs.map(def=>measure(net,def))}

  clear(){
    this.site=null
    this.phase='idle'
    this.lastCar=undefined
    this.fault=null
    this.score=this.progress=this.remaining=this.visible=this.bonus=this.angle=0
    this.elapsed=this.travelled=this.stalled=this.airborne=this.points=this.chain=this.grace=this.scan=0
    this.last=this.high=0
    this.multiplier=1
    this.best=false
  }
  award(best:boolean,bonus:number){
    if(this.phase!=='result')return
    this.best=best
    this.bonus=bonus
    if(bonus>0)this.visible=4.2
  }
  private drop(fault:Fault){
    if(this.phase!=='live'){this.clear();return null}
    this.fault=fault
    this.phase='lost'
    this.visible=1.65
    return null
  }
  private find(c:Car){
    if(c.forwardSpeed<3||!c.grounded||!onTrack(c))return
    for(const site of this.sites){
      const notice=site.kind==='speed'?180:128
      if(distSq(site,c)>(site.length*.5+notice+8)**2)continue
      const p=project(site.route.line,c.x,c.z,(site.start+site.end)*.5,site.length*.5+notice+9)
      const direction=p.s<site.start?1:-1
      const distance=direction===1?site.start-p.s:p.s-site.end
      // Require a genuine run-in. Spawning on a beam, cutting in from the
      // verge or reversing up the road never arms an immediate score.
      if(distance<5||distance>notice||p.distance>site.route.width*.5||
         Math.cos(c.heading-p.heading)*direction<.53)continue
      this.site=site
      this.direction=direction
      this.phase='approach'
      this.visible=1
      this.remaining=distance
      this.last=-distance
      return
    }
  }

  private slide(c:Car,metres:number,ground:boolean){
    const slip=Math.abs(c.slip)
    const rear=(Math.abs(c.wheels[2].angle)+Math.abs(c.wheels[3].angle))*.5
    const sliding=ground&&metres>0&&c.speed>7&&slip>.105&&slip<1.17&&rear>.108&&
      (c.yawRate*c.slip<-.012||c.steer*c.slip>.008)
    if(sliding){
      this.chain+=metres
      this.grace=.95
      this.angle=Math.round(slip*180/Math.PI)
      this.multiplier=1+Math.min(.6,this.chain/120)
      // Award distance under oversteer. A linked transition keeps the chain
      // alive but earns no points while the car is straight or airborne.
      const control=ease((slip-.105)/.31)*(1-ease((slip-.85)/.32))
      this.points+=metres*(2+16*control)*(.62+.67*sat((c.speed-7)/17))*this.multiplier
      this.score=Math.floor(this.points)
    }else{
      this.angle=0
      this.grace=Math.max(0,this.grace-dt)
      if(!this.grace){this.chain=0;this.multiplier=1}
    }
  }

  tick(c:Car):ChallengeResult|null {
    const step=Math.hypot(c.x-this.x,c.z-this.z)
    // A replacement body or a discontinuity cannot carry a run into the
    // next frame, even when a caller did not explicitly clear the meter.
    if(this.lastCar!==c||step>Math.max(c.speed,this.speed)*dt+.18)this.clear()
    this.lastCar=c
    this.x=c.x
    this.z=c.z
    this.speed=c.speed
    if(this.phase==='result'||this.phase==='lost'){
      if((this.visible-=dt)<=0)this.clear()
      return null
    }
    if(!this.site){
      if((this.scan-=dt)<=0){this.scan=.08;this.find(c)}
      return null
    }
    const site=this.site,trap=site.kind==='speed'
    const hint=this.direction===1?site.start+this.last:site.end-this.last
    const p=project(site.route.line,c.x,c.z,hint,15)
    const pos=this.direction===1?p.s-site.start:site.end-p.s
    const advance=pos-this.last,prior=this.last
    this.last=pos
    if(c.impact>2.65)return this.drop('Collision')
    if(!onTrack(c)||p.distance>site.route.width*.5-.08)return this.drop('Off course')
    if(c.forwardSpeed<-.25||c.gear<0||this.high-pos>1.1&&this.phase==='live')return this.drop('Turned back')
    const facing=Math.cos(c.heading-p.heading)*this.direction
    if(facing<(trap?.76:.05)||Math.abs(c.slip)>1.3)return this.drop('Spin')
    let grounded=0
    for(const wheel of c.wheels)if(wheel.grounded)grounded++
    const planted=grounded>=2&&c.grounded
    this.airborne=planted?0:this.airborne+dt
    if(this.airborne>.14)return this.drop('Missed gate')
    this.stalled=c.forwardSpeed<2?this.stalled+dt:0
    if(this.stalled>1.15)return this.drop('Stopped')
    if(this.phase==='approach'){
      this.remaining=-pos
      if(pos<0)return null
      if(prior>=0||advance<=0||!planted||c.forwardSpeed<4)return this.drop('Missed gate')
      this.phase='live'
    }
    // Interpolate both beams inside the fixed tick. Projecting the position
    // onto the authored road makes the judge independent of rendering rate.
    const finished=pos>=site.length
    const fraction=prior<0?sat(pos/advance):finished?sat((site.length-prior)/advance):1
    const metres=clamp(pos-this.high,0,Math.min(step*1.1,site.length-this.high))
    this.high=clamp(Math.max(this.high,pos),0,site.length)
    this.elapsed+=dt*fraction
    this.travelled+=step*fraction
    this.progress=this.high/site.length
    this.remaining=site.length-this.high
    if(trap){
      this.score=this.elapsed>0?Math.round(3.6*Math.min(this.high,this.travelled)/this.elapsed):0
    }else this.slide(c,metres,planted)
    if(!finished)return null
    if(!planted||advance<=0||this.travelled<site.length*(trap?.96:.91))return this.drop('Missed gate')
    this.phase='result'
    this.visible=this.score?3.2:1.75
    return this.score?{site,score:this.score}:null
  }
}
