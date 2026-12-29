import {angle,clamp} from '../math'
import {SPECS,weatherGrip} from '../drive/spec'
import {sample,type RouteSample} from './line'
import {pacePlan,PACE_STEP,type Bend,type PacePlan} from './pace'
import type {Session} from './session'

type Plan=Pick<PacePlan,'limit'|'next'>
type Traffic=Pick<Session,'player'|'entrants'>
export interface BrakeCue {
  bend:Bend|undefined
  brake:boolean
  /** Slower cars have brought the braking point forward. */
  traffic?:boolean
  /** First direction to keep on screen while calling a linked corner. */
  first?:Bend
  /** Keep an announced corner legible after the driver slows down. */
  held?:boolean
}

export const BRAKE_RATIO=1.02
// The card refreshes at 10 Hz. Budget for glancing up, releasing the
// throttle and pressing the brake. Never look through a late apex to an
// unrestricted straight and give a driver at turn-in the all-clear.
function preview(s:number,v:number){return s+v*.45+1}
export function brakeLimit(plan:Plan,s:number,v:number){
  return Math.min(plan.limit(s),plan.limit(preview(s,v)))
}

const kinks=new WeakMap<readonly RouteSample[],Bend[]>()
/** Short bends can require braking at speed despite having
 * too little total angle to warrant a sign. Find them once in the fixed
 * road geometry. Merge the tiny ripples in a long, sweeping corner. */
function shortBends(line:readonly RouteSample[]){
  const cached=kinks.get(line)
  if(cached)return cached
  const road=pacePlan(line),list:Bend[]=[]
  const end=line.at(-1)?.s??0
  for(let s=40;s<end-22;s+=PACE_STEP){
    const speed=road.limit(s)
    if(speed>road.limit(s-PACE_STEP)||speed>=road.limit(s+PACE_STEP))continue
    if(speed>Math.max(road.limit(s-80),road.limit(s-50))-3.5)continue
    const named=road.next(s-36,0,78)
    if(named)continue
    const delta=angle(sample(line,s+12).heading-sample(line,s-12).heading)
    if(Math.abs(delta)<.047)continue
    const last=list.at(-1)
    if(last&&s-last.s<72){
      if(speed>=last.speed)continue
      list.pop()
    }
    list.push({s,speed,direction:Math.sign(delta),angle:Math.abs(delta)})
  }
  kinks.set(line,list)
  return list
}

// A red card requires a continuous braking zone up to the target.
// Otherwise the exit of one corner can light the next card in error.
function braking(plan:Plan,look:number,v:number,bend:Bend){
  // Round-off in a 5 km/h advisory is no reason to stab the brakes.
  if(v<=Math.max(bend.speed*1.04,bend.speed+1.4))return false
  if(look<bend.s&&v<=BRAKE_RATIO*plan.limit(look))return false
  // Align to the route samples, so advancing a metre cannot move the
  // whole search off a short crest between two linked turns.
  for(let t=Math.ceil(look/PACE_STEP)*PACE_STEP;t<bend.s;t+=PACE_STEP){
    if(v<=BRAKE_RATIO*plan.limit(t))return false
  }
  return true
}

export function brakeCue(line:readonly RouteSample[],plan:Plan,s:number,v:number):BrakeCue{
  const bend=plan.next(s,v),look=preview(s,v)
  if(v<=BRAKE_RATIO*brakeLimit(plan,s,v)&&(!bend||bend.s>look))return {bend,brake:false}
  const range=clamp(6.25*v,104,436)
  const target=bend??plan.next(s,v,range)
  for(const kink of shortBends(line)){
    if(kink.s<s-3)continue
    if(kink.s>=(target?.s??s+range))break
    const speed=plan.limit(kink.s)
    if(v<=Math.max(speed*1.06,speed+2))continue
    const turn={...kink,speed}
    if(braking(plan,look,v,turn))return {bend:turn,brake:true}
  }
  // Keep the immediate direction while the braking point for a much
  // tighter second corner moves in front of the current apex.
  if(bend&&bend.s<=look){
    const next=plan.next(bend.s+6,v,range)
    if(next&&next.speed<bend.speed*.8&&braking(plan,look,v,next)){
      return {first:bend.s>s?bend:undefined,bend:next,brake:true}
    }
  }
  if(target&&braking(plan,look,v,target))return {bend:target,brake:true}
  return {bend,brake:false}
}

// A hairpin queue can put the first obstacle well before the apex. Work
// in road coordinates so cars on the return leg and valid overtakes don't
// light the card. Only the warning changes, never the driver's inputs.
function closingOnQueue(line:readonly RouteSample[],race:Traffic,bend:Bend,s:number,v:number,previous?:number){
  if(bend.speed>11||bend.angle<1.82||bend.s<s+8||bend.s>s+92||v<9||v<bend.speed+2.6)return
  const player=race.player,car=player.car
  if(player.hiddenFor||player.finish||!car.grounded||car.forwardSpeed<8||Math.abs(car.slip)>.33)return
  const here=sample(line,s)
  const side=(car.x-here.x)*Math.cos(here.heading)+(car.z-here.z)*Math.sin(here.heading)
  if(Math.abs(side)>here.width*.5+.5||Math.cos(car.heading-here.heading)<.75)return
  const tyre=car.wheels[0]
  const grip=weatherGrip(car.surface,tyre.damp,tyre.rain)*car.spec.grip/SPECS.gt.grip
  const decel=grip*(car.surface==='asphalt'?7.5:5.45*car.spec.loose)
  for(const entry of race.entrants){
    const along=entry.s-s
    if(entry===player||entry.hiddenFor||entry.finish||along<3||along>76||entry.s>bend.s+3)continue
    const other=entry.car
    if(!other.grounded||Math.abs(other.y-car.y)>1.65+.14*along)continue
    const road=sample(line,entry.s),cos=Math.cos(road.heading),sin=Math.sin(road.heading)
    const lateral=(other.x-road.x)*cos+(other.z-road.z)*sin
    const width=(other.spec.width+car.spec.width)*.5
    const held=entry.id===previous
    if(Math.abs(lateral)>road.width*.5+.25||Math.abs(lateral-side)>width+(held?.72:.42))continue
    const closing=v-Math.max(0,other.vx*sin-other.vz*cos)
    if(closing<(held?2:2.8))continue
    // Measure bumper clearance against reaction distance and the distance
    // to shed relative speed. Give an existing warning a little hysteresis.
    const gap=along-(car.spec.length+other.spec.length)*.5
    const reserve=.72*closing+closing*closing/(2*decel)+.15*v+1.6
    if(gap<=reserve+(held?3:0))return entry.id
  }
}

/** One per display. Release the red warning as soon as the driver is
 * on pace. Retain the target, so the turn does not disappear behind
 * traffic or get replaced by an unrelated direction before turn-in. */
export class BrakeGuide {
  private line?:readonly RouteSample[]
  private previous?:Bend
  private following?:number
  private s=0
  update(line:readonly RouteSample[],plan:Plan,s:number,v:number,race?:Traffic):BrakeCue{
    const cue=brakeCue(line,plan,s,v)
    const forward=this.line===line&&s>=this.s-2
    const last=forward?this.previous:undefined
    const held=forward&&s<this.s+15?this.following:undefined
    this.line=line
    this.s=s
    this.following=race&&!cue.brake&&cue.bend?closingOnQueue(line,race,cue.bend,s,v,held):undefined
    if(this.following!==undefined){
      this.previous=undefined
      return {...cue,brake:true,traffic:true}
    }
    if(!cue.brake&&last&&s<=last.s+3&&v>4&&(!cue.bend||cue.bend.s>last.s+6)){
      return {bend:{...last,speed:plan.limit(last.s)},brake:false,held:true}
    }
    this.previous=cue.brake?cue.bend:undefined
    return cue
  }
}
