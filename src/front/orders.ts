import type {XYZ} from '../math'
import {distSq} from '../math'
import type {Battle} from './battle'
import type {BattlePlayer,BattlePoint,Crossing,Side} from './battleTypes'
import type {Actor} from './combat'
import {alive,enemy} from './armature'
import {headquarters,linked,openTo} from './lines'
import {bearing} from './movement'

/** Rejoin the current link after a death. A different road to the same
 * town may already have troops on a transmitter, even when the shortest
 * road has none. Explicit transmitter orders stay on their own road. */
export function insertion(w:Battle,side:Side,goal:BattlePoint){
  const relay=w.orderedRelay(side)
  if(relay)return w.canSpawn(side,relay.id)?relay.id:relay.source[side]
  return launch(w,side,goal)
}

/** Preview a push without replacing an order. Keep the whole road on
 * the map even if a friendly assault already lets us join at its first
 * neutral flag. Only the automatic return above is bound to an existing
 * relay order. A town push can start from another supplied road. */
export function approachTo(w:Battle,side:Side,goal:BattlePoint){
  if(w.points[goal.id]!==goal||goal.base||w.canSpawn(side,goal.id))return
  const route=w.lines.route(side,goal.id),next=w.lines.next(side,goal.id)
  if(!next||route.length<2)return
  const id=launch(w,side,next)
  if(id===undefined||!w.canSpawn(side,id))return
  const site=w.post(id)
  if(!site)return
  const source=w.crossings.find(q=>q===site)?.source[side]??id
  return {site,next,route:site===next||source===route[0]?route:[source,...route.slice(1)]}
}

function launch(w:Battle,side:Side,goal:BattlePoint){
  if(w.canSpawn(side,goal.id))return goal.id
  const start=w.points[w.lines.route(side,goal.id)[0]]
  if(!start)return
  const other=enemy(side)
  let choice=start,best=Math.sqrt(distSq(start,goal))
  for(const q of w.crossings){
    if(q.source[other]!==goal.id||!w.canSpawn(side,q.id))continue
    // Keep an established foothold on the assigned road. Elsewhere
    // prefer a substantially closer relay or one already under fire.
    if(q.source[side]===start.id)return q.id
    const cost=Math.sqrt(distSq(q,goal))+95-Math.min(3,situation(w,side,q).enemies)*66
    if(cost<best){best=cost;choice=q}
  }
  if(choice!==start||situation(w,side,start).enemies)return choice.id

  // If the shortest approach is deserted, join a fight at the mouth
  // of another supplied road. Bound the detour to a short drive.
  const shortest=w.land.path(start.id,goal.id).at(-1)!.s
  let pressure=0
  for(const id of goal.links){
    const q=w.points[id]
    if(q===start||!linked(q,side)||w.land.path(id,goal.id).at(-1)!.s>shortest+380)continue
    const {friends,enemies}=situation(w,side,q)
    if(friends>=2&&enemies>=2&&enemies>pressure){choice=q;pressure=enemies}
  }
  return choice.id
}

/** In a local fight you lead the soldiers beside you. A remote order
 * belongs to a platoon at that front, so the soldiers defending your
 * position don't have to walk across the entire island. */
export function detachment(w:Battle,side:Side,at:XYZ,post?:BattlePoint){
  let best=Infinity,unit:Actor|undefined
  const remote=post&&distSq(at,post)>265**2?post:undefined
  for(const a of w.units){
    if(a.squad<0||!alive(a)||a.side!==side||a.state==='parked')continue
    let d=distSq(remote??at,a)
    if(remote){
      const team=w.squads[a.squad]
      if(!team.mobile&&d>(remote.radius+84)**2)d+=790**2
      if(team.point===remote.id)d*=.78
      if(team.transport>=0&&alive(w.units[team.transport]))d*=.77
    }
    if(d<best){best=d;unit=a}
  }
  return {unit,best}
}

/** An order can draw one finite reserve fireteam per link. The flight
 * takes off at a supplied junction and lands on the approach, never
 * inside a capture zone. The player can see and intercept it in transit. */
export function approach(w:Battle,side:Side,q:BattlePoint,relay:Crossing|undefined,v:BattlePlayer|undefined,watch=false){
  if(q.base&&!relay||!openTo(q,side)||!relay&&linked(q,side)&&!q[enemy(side)])return
  const source=relay?.source[side]??(q.owner===side?
    w.lines.convoy(side,q.id,headquarters(side))?.[1]:w.lines.route(side,q.id)[0])
  if(source===undefined||!linked(w.points[source],side))return
  const road=relay??w.bridges.between(source,q.id)
  const target=road&&road.owner!==side?road:q
  if(target.base)return
  const at=road?.owner===side?road.stage[side]:w.points[source]
  if(w.drops.some(d=>d.side===side&&distSq(target,d.destination)<130**2))return
  const angle=bearing(target,at)
  for(const delta of [0,.38,-.38,.69,-.69,1.04,-1.04]){
    const h=angle+delta
    const site=target===road?road.stage[side]:w.land.stand(target,q.radius+(watch?17:31),h,1.2,h+Math.PI)
    const span=distSq(site,target)
    if(span<(target.radius+15)**2||span>114**2||!w.land.open(site.x,site.z,1.12)||
        v&&v.hp>0&&distSq(site,v)<29**2||
        w.drops.some(d=>distSq(site,d.destination)<24**2)||
        w.units.some(u=>alive(u)&&distSq(site,u)<(u.vehicle?13:7)**2))continue
    const destination={x:site.x,y:site.y,z:site.z},sweep={x:target.x,y:target.y,z:target.z}
    const origin={x:at.x,y:at.y+147,z:at.z}
    const seconds=4.5+Math.sqrt(distSq(origin,site))/(road?.owner===side?248:211)
    return {side,source,origin,seconds,destination,approach:bearing(site,target),sweep,relay:target===road?road:undefined}
  }
}

/** Real flight and unit counts for this link. A squad at another town
 * never increments the local force. */
export function situation(w:Battle,side:Side,q:BattlePoint){
  const other=enemy(side),forces={friends:0,enemies:0,incoming:0,eta:Infinity}
  const radius=q.id>=w.points.length?144:240
  for(const u of w.units)if(alive(u)&&u.state!=='parked'&&distSq(q,u)<radius**2){
    if(u.side===side)forces.friends++
    else if(u.side===other)forces.enemies++
  }
  for(const d of w.drops)if(d.side===side&&distSq(q,d.destination)<radius**2){
    forces.incoming++
    forces.eta=Math.min(forces.eta,d.eta-w.time)
  }
  return forces
}
