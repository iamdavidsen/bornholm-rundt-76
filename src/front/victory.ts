import type {BattlePoint,BattleScore,Side} from './battleTypes'
import {enemy} from './armature'
import {type Frontline,linked,openTo} from './lines'

export const battleLimit=4500,campaignLimit=18000
export const controlSectors=9,controlSeconds=90
export const lateBreak=(seconds?:number)=>seconds!==undefined&&seconds<=30
export const longWar=(s:BattleScore)=>s.limit===campaignLimit
export const controlWin=(s:BattleScore)=>!!(s.winner&&s.control?.side===s.winner&&s[s.winner]<s.limit)
export const countdown=(s:BattleScore,now:number)=>s.control&&!s.winner?
  Math.max(0,Math.ceil(controlSeconds-(now-s.control.since))):0

/** Choose a target that can break the hold. At exactly nine posts,
 * losing any one is enough. Beyond that, favour a junction that cuts
 * the surplus. Then prefer troops already contesting a flag. */
function weakLink(points:BattlePoint[],lines:Frontline,leading:Side,prior?:number){
  const assault=enemy(leading),excess=lines.income(leading)-controlSectors
  let point=-1,best=-Infinity
  for(const q of points){
    if(q.base||!linked(q,leading)||!openTo(q,assault))continue
    const cut=lines.stakes(q,assault).cut
    const leverage=10*Math.min(cut,excess)+.45*Math.min(2,cut)+3*(1-Math.abs(q.capture))
    const weight=leverage+Math.min(3,q[assault]*.72)-Math.min(3,q[leading]*.27)+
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
