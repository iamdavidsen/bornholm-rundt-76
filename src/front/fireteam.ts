import {distSq,type XZ} from '../math'
import {alive,kit} from './armature'
import type {BattlePoint} from './battleTypes'
import {nobody,type Actor} from './combat'
import {bearing,type Group} from './movement'
import type {Sectors} from './sectors'
import {advance} from './shelter'

type Goal=Pick<BattlePoint,'owner'|'radius'|'x'|'y'|'z'|'contested'>
const gunner=(u:Actor)=>u.kind==='heavy'||u.kind==='brute'
const wing=(g:Group)=>(g.id+g.point)%2?1:-1

/** A scout can report a contact to the soldiers and vehicle in its
 * immediate section. Return the original sighting, never a live actor.
 * The observation expires independently of whoever relays it. */
export function contact(units:Actor[],g:Group,u:Actor,now:number){
  let last=now-4.8,report
  for(const id of g.members){
    const a=units[id]
    if(a.squad!==g.id||a.lastSeen<=last||!alive(a)||distSq(u,a)>65**2||
        !a.watch.x&&!a.watch.z||distSq(a.watch,u)>155**2)continue
    report=a.watch;last=a.lastSeen
    if(a===u&&a.target!==nobody)break
  }
  return report
}

/** Alternate the two elements of the surviving section every bound.
 * Heavy weapons join the rear element and advance alongside it on
 * the next switch. A lone survivor must still get into the circle. */
function roles(units:Actor[],g:Group,u:Actor,now:number){
  let n=0,rank=0,covering=false,heavy=0
  for(const id of g.members){
    const a=units[id]
    if(a.squad!==g.id||!alive(a)||distSq(a,u)>55**2)continue
    if(a!==u&&a.target!==nobody&&a.reloadEnd<=now)covering=true
    if(a.vehicle)continue
    if(gunner(a)){
      if(a===u)rank=heavy
      heavy++
    }else{
      if(a===u)rank=n
      n++
    }
  }
  if(gunner(u))rank+=n
  const period=2.75+(g.id%4)*.17,phase=(now+g.id*1.713)/period
  const clock=Math.floor(phase)
  const half=Math.ceil((n+heavy)/2)
  const first=rank<half
  const move=first===(clock%2===0)
  return {rank,move,covering,size:n+heavy,remaining:(clock+1-phase)*period}
}

function hold(u:Actor,until:number,duck:boolean){
  u.toX=u.x;u.toZ=u.z;u.stopAt=until
  u.wantDuck=duck&&u.kind!=='drone'?1:0
  u.watch.run=false
}

/** A bound has a fixed destination until the next handover. This is
 * important on corners where a changing target would swing a whole
 * formation across the street between two perception updates. */
export function push(land:Sectors,units:Actor[],g:Group,u:Actor,goal:Goal,report:XZ,now:number,
    lane?:XZ,patrol=false){
  const fresh=u.target!==nobody,dist=distSq(u,goal),r=goal.radius
  const urgent=goal.contested||goal.owner!==u.side
  const assault=urgent&&dist>(r*.59)**2
  const close=distSq(u,report)<17**2
  const {move,remaining,size,covering,rank}=roles(units,g,u,now)
  const masked=u.watch.masked>now
  const brace=fresh&&size>1&&!move&&u.kind!=='drone'&&u.reloadEnd<=now&&
    !masked&&(covering||!assault||close)
  if(brace){
    hold(u,now+Math.max(.42,remaining),!close||u.watch.pinned>now)
    return
  }
  const edge=wing(g),sign=rank%2?edge:-edge
  const direction=lane??(assault||dist>r*r?goal:report)
  const angle=bearing(u,direction)
  const behind=dist>(r*.81)**2
  const reach=Math.sqrt(distSq(u,direction))
  const advanceToFlag=!!lane||assault||behind
  // Leave the road axis to the hull. The outer rifleman hooks round
  // the contact while the inner file closes directly on the objective.
  const hook=rank%2||u.kind==='drone'
  let across=sign*(hook?8.7:3.4),forward=advanceToFlag?Math.min(17,reach):Math.min(10,reach-11)
  if(!advanceToFlag&&fresh){
    const holdLine=goal.owner===u.side&&!goal.contested&&!patrol
    if(holdLine)forward=Math.min(forward,3)
    if(close)forward=Math.min(forward,0)
    if(gunner(u))forward=Math.min(forward,1)
  }
  if(u.watch.pinned>now)across*=1.24
  if(lane)across*=.56
  if(masked&&!move){across=sign*3.6;forward=advanceToFlag?3:0}
  const s=Math.sin(angle),c=Math.cos(angle)
  let x=u.x+s*forward+c*across,z=u.z-c*forward+s*across
  // Leave the sentries on the flag. On re-entry to a defended town
  // keep enough room for both elements to contest it simultaneously.
  if(!lane&&!patrol&&dist<r*r){
    const length=Math.hypot(x-goal.x,z-goal.z)
    if(length>r*.84){
      x=goal.x+(x-goal.x)*r*.84/length
      z=goal.z+(z-goal.z)*r*.84/length
    }
  }
  advance(land,u,{x,z},now)
  u.watch.run=true
  u.wantDuck=0
  u.stopAt=now+Math.min(Math.max(remaining,.76),advanceToFlag?2.36:1.55)
}

/** Without contact, converge on separate files well inside a hostile
 * objective. Home defenders screen the most exposed approaches and
 * change posts as the neighbouring sectors change hands. */
export function occupy(land:Sectors,g:Group,u:Actor,goal:Goal,now:number,patrol:boolean){
  const rank=g.members.indexOf(u.id)
  const urgent=goal.owner!==u.side||goal.contested
  const distance=distSq(u,goal)
  const joining=distance>(goal.radius*(urgent?.61:.91))**2
  const span=goal.radius
  const cycle=Math.floor(now/8.4)
  const arc=(rank-(g.members.length-1)*.5)*.39*wing(g)
  let yaw=bearing(goal,u)
  if(!joining&&!patrol){
    const q=land.points[g.point],inbound=q.links.filter(i=>land.points[i].owner!==g.side)
    const roads=inbound.length?inbound:q.links
    if(roads.length)yaw=bearing(goal,land.points[roads[(g.id+rank+Math.floor(cycle/2))%roads.length]])
  }
  const sweep=Math.sin(cycle*1.75+g.id+rank)*.38
  const distanceToPost=span*(urgent?.18+rank%3*.11:patrol?.33+rank%3*.19:.56+rank%3*.11)
  const h=yaw+(joining?arc*.53:arc+sweep)
  const spot=land.stand(goal,distanceToPost,h,kit[u.kind].radius+.09,h)
  // A perimeter watch needs short, reachable legs. Don't try to cross
  // a complete city block or a fortification between two scenic posts.
  const leg=distSq(spot,u),watch=!joining&&!patrol&&!urgent
  if(watch&&leg>8**2){
    const step=8/Math.sqrt(leg)
    spot.x=u.x+(spot.x-u.x)*step
    spot.z=u.z+(spot.z-u.z)*step
  }
  advance(land,u,spot,now)
  u.wantDuck=0;u.watch.run=urgent&&joining
  u.stopAt=now+(joining?2.3+rank%3*.33:watch?3.6+rank*.32:3.5+rank*.17)
}
