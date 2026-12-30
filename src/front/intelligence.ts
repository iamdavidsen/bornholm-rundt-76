import {distSq,type XZ} from '../math'
import type {BattlePlayer,BattlePoint,BattleView,Side} from './battleTypes'
import {alive,enemy} from './armature'
import {initiative} from './columns'
import type {Campaign} from './gameplay'

/** These are the same opening reinforcements as the physical columns.
 * Once the clock starts, the live map replaces this estimate. */
const approaches={
  human:['Take Rø to open the road to Gudhjem.','Hold Almindingen to protect the road to Rønne.','Take Aakirkeby for the roads to Nexø and Dueodde.'],
  alien:['Take Rø for the northern road to Hammershus.','Take Almindingen, then Rønne to cut northern supply.','Hold Aakirkeby to block the road from the airfield.']
}
export function opening(c:Pick<Campaign,'seed'|'started'>,side:Side,q?:BattlePoint){
  if(c.started||!q||q.owner!=='neutral'||q.id<5||q.id>7)return
  const tempo=initiative(c.seed,side,q.id)
  const title=tempo>0?'Main push':tempo<0?'Intercept':'Flank'
  const lead=tempo>0?'Your second wave is close.':tempo<0?'Stop their main push.':'Attack from the flank.'
  const tone=tempo>0?side:tempo<0?enemy(side):'neutral'
  return {title,tone,instruction:lead+' '+approaches[side][q.id-5]} as const
}

/** Intelligence is deliberately coarser than spotting. A report names
 * a fight or landing zone, never an aim point through cover. */
export interface Contact extends XZ {
  kind:'landing'|'fire'|'contact'
  eta:number
}
export function activity(war:BattleView,at:XZ,radius=220){
  const force={human:0,alien:0,firing:0,armour:0}
  for(const a of war.units){
    if(!alive(a)||a.state==='parked'||distSq(a,at)>radius**2)continue
    force[a.side]++
    if(a.vehicle)force.armour++
    if(war.time-a.lastShot<4)force.firing++
  }
  return force
}

export function bulletin(war:BattleView,p:BattlePlayer):Contact|undefined{
  const driving=p.ride!=='foot'
  let flight,best=Infinity
  for(const d of war.drops){
    if(d.side===p.side||d.eta-war.time>8)continue
    const r=distSq(p,d.destination)
    if(r>(driving?390:205)**2||r>=best)continue
    flight=d;best=r
  }
  if(flight)return {kind:'landing',x:flight.destination.x,z:flight.destination.z,eta:flight.eta}
  let source,nearby=false,closest=52**2,local
  best=750**2
  for(const a of war.units){
    if(a.side===p.side||!alive(a)||a.state==='parked')continue
    const d=distSq(p,a)
    if(d<140**2)nearby=true
    if(d<closest){local=a;closest=d}
    if(d>=best||war.time-a.lastShot>5)continue
    source=a;best=d
  }
  // A vanishing drop marker is easy to miss between buildings. Give
  // nearby radar contacts a coarse compass bearing, never a world mark.
  if(local){
    if(closest<18**2)return
    return {kind:'contact',x:Math.round(local.x/16)*16,z:Math.round(local.z/16)*16,eta:0}
  }
  // Don't send someone already in a local fight to a distant skirmish
  // during a lull. The order and objective remain on their compass.
  if(!source||best<66**2||nearby&&best>210**2)return
  return {kind:'fire',x:Math.round(source.x/40)*40,z:Math.round(source.z/40)*40,eta:0}
}

export function mission(war:BattleView,side:Side){
  const a=war.offensive
  if(!a)return
  const q=war.points[a.point]
  if(q.attackable&&!q.attackable[a.side])return
  const inbound=war.time<a.eta
  const hold=q.owner===a.side&&q.supplied!==false&&!inbound
  const action=side===a.side?hold?'Secure':'Attack':q.attackable&&!q.attackable[side]?'Reconnect':hold?'Retake':'Defend'
  const seconds=hold?4-a.held:(inbound?a.eta:a.until)-war.time
  const clock=Math.max(1,Math.ceil(seconds))+'s'
  return {q,action,inbound,hold,clock,side:a.side,overtime:hold&&war.time>=a.until,plan:a.plan}
}
