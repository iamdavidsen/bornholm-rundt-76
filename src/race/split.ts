import type {Leg,Network} from '../world/network'
import {subline} from '../world/network'
import type {Event as RaceEvent,Gate} from './events'
import {sample} from './line'
import {sat} from '../math'

export type SplitWay='tarmac'|'gravel'
export const splitSpacing=5.8
export type SplitRoute=Pick<RaceEvent,'line'|'length'|'gates'>&{
  turn:'left'|'right'
  merge:number
}
export interface SplitPlan {
  /** Physical metres from the grid to the fork, common to both lines. */
  fork:number
  /** Indices of the first branch gate and first common gate after the merge. */
  first:number
  shared:number
  tarmac:SplitRoute
  gravel:SplitRoute
}

const approach:Leg[]=[[20,'junction119','elle'],[23,'elle','cross113']]
const paved:Leg[]=[[23,'cross113','ibsr'],[22,'ibsr','ibs']]
const cut:Leg[]=[[41,'cross113','ibs',true]]
const coast:Leg[]=[[22,'ibs','listed'],[0,'listed','svaneke',true]]

/** Møllevej forks left onto the unsealed shortcut to Ibsker. The long
 * road carries speed to Neksøvej. Both rejoin before the turn at Listed.
 * Each line uses its own true arc length for braking, timing and recovery. */
export function splitEvent(net:Network):RaceEvent{
  const start=100,end=230
  const fork=net.course(approach).at(-1)!.s-start
  const common=[130,237,366,467,573,655]
  const final=[40,210,356,500,594,758]
  function route(legs:Leg[],turn:SplitRoute['turn'],posts:number[]):SplitRoute{
    const full=net.course([...approach,...legs,...coast])
    const line=subline(full,start,full.at(-1)!.s-end)
    const length=line.at(-1)!.s
    const merge=fork+net.course(legs).at(-1)!.s
    const marks=[...common,...posts.map(s=>fork+s),...final.map(s=>merge+s),length]
    const gates:Gate[]=marks.map(s=>{
      const p=sample(line,s),finish=s===length
      return {...p,radius:p.width*.5+(finish?3:5),finish,lap:1}
    })
    return {turn,line,merge,length,gates}
  }
  // Keep the first two exits close enough to see from the junction.
  // Pair the rest by measured travel time, not equal distance: the
  // asphalt carries speed until the sharp turn onto Neksøvej.
  const tarmac=route(paved,'right',[120,392,594,759,880,1070,1270,1460])
  const gravel=route(cut,'left',[54,125,240,415,535,653,765,901])
  const plan:SplitPlan={fork,first:common.length,shared:tarmac.gates.length-final.length-1,tarmac,gravel}
  const {line,length,gates}=tarmac
  return {id:'split',name:'Split Second',kind:'sprint',place:'Paradisbakkerne',prize:5900,field:6,
    description:'Turn left onto the Brændesgård gravel or stay on the fast road. The field rejoins at Ibsker for the run through Listed to Svaneke.',
    start,end,legs:[...approach,...paved,...coast],special:{kind:'split',plan},
    line,length,gates,lapLength:length,marker:sample(line,0)}
}

/** Grid left takes the shortcut, right stays on Møllevej. P5 leaves
 * the other lane free on a late start. Keep both leading teams
 * represented even when the player actually drives #7 or #33. */
export function splitGrid(player:number){
  return [player===0?4:0,player===1?6:1,player===2?5:2,player===30?31:30,player,player===3?7:3]
}

export type SplitChoice=SplitWay|'open'

/** Set the invited drivers' pace on the grid. The longer paved leg has
 * a decisive speed advantage in the dry. In poor visibility the normal
 * braking sight limit already removes it. No elapsed time or live gaps. */
export function splitPace(way:SplitChoice,tier:number,mist:number){
  if(way==='open'||!tier)return 1
  const trim=tier===2?(way==='tarmac'?.075:.025):way==='tarmac'?.045:0
  return 1-trim*sat((.55-mist)*3.2)
}

/** Separate braking lines before the left turn and hold opposing sides
 * until both roads straighten out at Ibsker. Drivers still avoid traffic. */
export function splitSide(plan:SplitPlan,way:SplitChoice|undefined,s:number){
  if(!way||way==='open')return 0
  const fork=s-plan.fork,merge=s-plan[way].merge
  const strength=Math.max(
    sat((fork+200)/78)*sat((43-fork)/34),
    sat((merge+129)/65)*sat((108-merge)/57))
  return way==='gravel'?-strength:strength
}

/** Match the paired sector posts on both roads. This is classification
 * distance only. Never feed an interpolated station to the chassis,
 * its braking notes, recovery or a checkpoint beam. */
export function station(plan:SplitPlan,s:number,way?:SplitChoice,goal?:SplitChoice){
  if(s<=plan.fork||(way==='gravel')===(goal==='gravel'))return s
  const from=way==='gravel'?plan.gravel:plan.tarmac
  const to=goal==='gravel'?plan.gravel:plan.tarmac
  if(s>=from.merge)return s-from.merge+to.merge
  let a=plan.fork,b=a
  for(let i=plan.first;i<plan.shared;i++){
    const end=from.gates[i].s,other=to.gates[i].s
    if(s<=end)return b+(s-a)/(end-a)*(other-b)
    a=end;b=other
  }
  return b+(s-a)/(from.merge-a)*(to.merge-b)
}
