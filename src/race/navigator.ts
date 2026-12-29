import {angle,clamp} from '../math'
import {BRAKE_RATIO,brakeCue} from './brakeGuide'
import {lineIndex,sample,type RouteSample} from './line'
import {pacePlan,type Bend} from './pace'
import type {Session} from './session'

type Side='left'|'right'
export type PacePhrase=Side|`tight ${Side}`|`hairpin ${Side}`|`turn ${Side}`
/** Absolute race seconds and unrolled course metres, including later laps.
 * The optional second voice take supplies its own "then". */
export interface PaceCall {
  elapsed:number
  phrase:PacePhrase
  at:number
  next?:PacePhrase
  secondAt?:number
}
type Plan=Pick<ReturnType<typeof pacePlan>,'limit'>
const warning=3.1

// The player chooses their line between open-country flags. Custom
// routes do not retain the road legs needed to distinguish junctions.
export function canCall(event:Session['event']):boolean{
  return event.kind!=='cross'&&event.special?.kind!=='pin'
}

// A road crossing has a sharp change in direction at one actual vertex.
// A long continuous arc can turn just as far without leaving its road.
function junction(line:readonly RouteSample[],b:Bend){
  for(let i=Math.max(1,lineIndex(line,b.s-6));i<line.length-1&&line[i].s<=b.s+6;i++){
    const a=line[i-1],p=line[i],z=line[i+1]
    if(angle(Math.atan2(z.x-p.x,p.z-z.z)-Math.atan2(p.x-a.x,a.z-p.z))*b.direction>.31)return true
  }
  return false
}

function phrase(line:readonly RouteSample[],b:Bend,canTurn:boolean):PacePhrase{
  const side=b.direction<0?'left':'right'
  if(b.angle>1.8)return `hairpin ${side}`
  if(canTurn&&junction(line,b))return `turn ${side}`
  if(b.angle>1.3||b.angle>.76&&b.speed<24)return `tight ${side}`
  return side
}
function necessary(b:Bend,name:PacePhrase,v:number){
  if(name.startsWith('turn ')||name.startsWith('hairpin '))return true
  const gap=v-b.speed
  if(b.angle<.54)return gap>Math.max(9,b.speed*.29)
  if(b.angle<.93)return gap>Math.max(4,b.speed*.13)
  return gap>1.6||b.angle>1.20
}

// Look ahead to the car's braking point, not just the centre of the turn.
// The whole stretch to the target must require slowing, so braking for
// another corner upstream cannot trigger an unrelated call down the road.
function ready(plan:Plan,b:Bend,s:number,v:number,approach:number,lead=warning){
  const reach=s+lead*.5*(v+approach)+.45*approach+1
  if(reach>=b.s)return true
  if(approach<=b.speed+1.4)return false
  for(let q=reach;q<b.s;q+=8)if(BRAKE_RATIO*plan.limit(q)>approach)return false
  return true
}
// The two apexes may be far apart but the driver needs to slow for
// the second one almost immediately. Approximate the difference in
// braking distances at 7 m/s². Keep separate calls across slow corners.
function linked(first:Bend,second:Bend,approach:number){
  const gap=second.s-first.s
  if(gap>Math.min(190,5.5*first.speed+7))return false
  if(first.direction===second.direction&&second.speed>first.speed*.70)return false
  const v=Math.min(first.speed,approach)
  const difference=(v*v-second.speed*second.speed)/14
  return gap-Math.max(0,difference)<2.5*v+8
}

/** Optional radio calls for marked race courses. Never drives the car.
 * Call with active=false on pause, replay or mute to drop stale audio. */
export class Navigator{
  private race?:Session
  private last=0
  private resets=0
  private through=0
  private due=0

  update(race:Session|null|undefined,active:boolean):PaceCall|undefined{
    if(!race){this.race=undefined;return}
    const elapsed=race.elapsed
    if(race!==this.race||elapsed<this.last-.05){
      this.race=race
      this.resets=race.resets
      this.through=-Infinity
      this.due=Math.max(1.1,elapsed+.6)
    }
    if(race.resets!==this.resets){
      this.resets=race.resets
      this.due=Math.max(this.due,elapsed+1.1)
      this.through=-Infinity
    }
    this.last=elapsed
    if(!active){this.due=Math.max(this.due,elapsed+.25);return}
    if(elapsed<this.due)return
    this.due=elapsed+.1
    const {event,player}=race,{s,car:c}=player,v=c.speed
    if(s<this.through||race.result||race.missed||race.wrongWay||race.offCourse||player.hiddenFor||player.finish||
        !canCall(event)||v<7||!c.grounded||c.handbrake>.1||
        c.controls.reverse||c.forwardSpeed<6||Math.abs(c.slip)>.37)return
    if(c.brake>.1&&c.longitudinal<-.6)return
    const line=race.guidance,here=sample(line,s)
    if(Math.cos(c.heading-here.heading)<.64||Math.hypot(c.x-here.x,c.z-here.z)>here.width*.5+3)return

    const wheel=c.wheels[0],road=pacePlan(line,wheel.damp,wheel.rain,c.spec)
    const banks=event.special?.kind==='crossring'
    const turns=banks?pacePlan(event.line,wheel.damp,wheel.rain,c.spec):road
    const signs=banks?event.line:line
    // Both exits are legal. Never call a mandatory turn beyond an open
    // choice, even as the second half of a linked call.
    const until=race.split&&player.way==='open'?race.split.fork-8:Infinity
    const canTurn='legs' in event&&event.legs.length>1
    // Allow a short acceleration out of a bend. A gear change or a small
    // airborne landing spike must not imply several seconds of full thrust.
    const {power,mass,cdA}=c.spec
    const thrust=(power*910/v-.61*cdA*v*v)/mass
    const approach=v+2.45*clamp(c.longitudinal,0,clamp(thrust,1,4))
    const range=Math.min(570,55+approach*8.6)
    // Tiny bends usually need no commentary. Some fast approaches
    // (notably First Light's finish) need real braking for a short kink.
    const peek=!banks&&v>19?brakeCue(line,road,s+warning*.5*(v+approach),approach):undefined
    const cue=peek?.brake?peek.bend:undefined
    const kink=cue&&cue.angle>=.17&&cue.angle<.395&&approach>cue.speed+10?cue:undefined
    let at=Math.max(s+6,this.through+6),before:Bend|undefined
    for(let i=0;i<5;i++){
      const named=turns.next(at,v,range)
      const b=kink&&kink.s>=at&&(!named||kink.s<named.s)?kink:named
      if(!b||b.s>s+range||b.s>=until)return
      if(cue&&cue.angle<.395&&cue.s<b.s-65&&cue.s>=at)return
      at=b.s+6
      // Too late to finish speaking before turn-in.
      if(b.s-s<Math.max(19,1.8*v))return
      const name=phrase(signs,b,canTurn)
      if(!necessary(b,name,approach)){before=b;continue}
      if(ready(road,b,s,v,v,.62))return
      // The advisory may find a short crest on the same broad curve as
      // the next named corner. Don't let it hide the following junction.
      let next=turns.next(at,v,190)
      if(b===kink&&next&&next.direction===b.direction&&next.s-b.s<65)
        next=turns.next(next.s+6,v,190)
      const pair=next&&next.s<until&&linked(b,next,approach)&&
        necessary(next,phrase(signs,next,canTurn),Math.min(approach,b.speed+8))?next:undefined
      if(!ready(road,b,s,v,approach)&&!(pair&&ready(road,pair,s,v,approach)))return
      let first=b,second=pair
      // Never contradict a nearer direction still in front of the car.
      const current=brakeCue(line,road,s,v)
      const near=current.first??current.bend
      if(before&&before.direction!==b.direction&&!near)return
      if(before&&before.s===near?.s&&linked(before,b,approach)&&before.s-s>1.4*v){
        first=before
        second=b
      }
      if(near&&near.direction!==first.direction&&near.s>s&&near.s<first.s)return
      const call:PaceCall={elapsed,phrase:phrase(signs,first,canTurn),at:first.s}
      if(second){
        call.next=phrase(signs,second,canTurn)
        call.secondAt=second.s
      }
      this.through=second?.s??first.s
      this.due=elapsed+(second?4.7:3.35)
      return call
    }
  }
}
