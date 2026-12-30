import type {BattlePoint,BattleScore,Side} from './battleTypes'
import {enemy} from './armature'
import {type Frontline,linked,openTo} from './lines'

export const battleLimit=4500,campaignLimit=18000
export const controlSectors=9,controlSeconds=90
export const longWar=(s:BattleScore)=>s.limit===campaignLimit
export const controlWin=(s:BattleScore)=>!!(s.winner&&s.control?.side===s.winner&&s[s.winner]<s.limit)
export const countdown=(s:BattleScore,now:number)=>s.control&&!s.winner?
  Math.max(0,Math.ceil(controlSeconds-(now-s.control.since))):0

/** Find the road junction whose loss would do the most damage. A
 * real supply cut matters more than a conveniently empty flag. Use
 * pressure on the ground to break ties and avoid flickering orders. */
function weakLink(points:BattlePoint[],lines:Frontline,leading:Side,prior?:number){
  const assault=enemy(leading)
  let point=-1,best=-Infinity
  for(const q of points){
    if(q.base||!linked(q,leading)||!openTo(q,assault))continue
    const weight=lines.stakes(q,assault).cut*10+Math.min(3,q[assault]*.72)-Math.min(3,q[leading]*.27)+
      (q.id===prior?1.55:0)
    if(weight>best){best=weight;point=q.id}
  }
  // A neutral buffer can separate the two armies. The relief force
  // has to capture that approach before it can contest a linked town.
  if(point<0)for(const q of points){
    if(q.owner==='neutral'&&openTo(q,assault)&&openTo(q,leading))return q.id
  }
  return point
}

/** One continuous hold, measured on the game clock. Pausing, changing
 * teams or reloading a save cannot add time or reset the losing side. */
export function control(s:BattleScore,points:BattlePoint[],lines:Frontline,time:number){
  if(!longWar(s)||s.winner)return
  const side=lines.income('human')>=controlSectors?'human':lines.income('alien')>=controlSectors?'alien':undefined
  if(!side){
    if(s.control)delete s.control
    return
  }
  const old=s.control
  const point=weakLink(points,lines,side,old?.point)
  if(old&&old.side===side)old.point=point
  else s.control={side,since:time,point}
  return s.control
}
