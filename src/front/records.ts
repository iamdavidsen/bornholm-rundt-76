import type {XYZ} from '../math'
import {founders} from './columns'
import type {Offensive,BattleCommand,BattleDrop,BattlePoint,BattleScore} from './battleTypes'
import type {Actor,Round} from './combat'
import type {Group} from './movement'
import type {Report} from './search'
import {kit,vehicle} from './armature'

export interface Transfer extends BattleDrop {remaining:number;sweep?:XYZ}
export interface BattleSave {
  version:1;cycle:number;fraction:number;serial:number;supply:number;sequence:number
  mounted:number;score:BattleScore;command?:BattleCommand
  nextAttack?:number;offensive?:Offensive;lastPoint?:number
  nextRally?:{human:number;alien:number}
  heard?:Report
  nextResponse?:number;rallies?:{squad:number,site:XYZ}[]
  points:Pick<BattlePoint,'owner'|'capture'|'contested'|'human'|'alien'>[]
  squads:Group[];units:Actor[];drops:Transfer[];shots:{slot:number,round:Round}[]
}

const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)
const index=(n:number,size:number)=>Number.isInteger(n)&&n>=0&&n<size
const team=(n:string)=>n==='human'||n==='alien'
const states=['moving','aiming','cover','reload','idle','dead','mounted','parked','aboard']
const orders=['guard','advance','patrol','assist','reserve']
const xyz=(p:{x:number,y:number,z:number})=>p&&finite(p.x)&&finite(p.y)&&finite(p.z)

/** Verify every mandatory numeric cursor before accepting a save. Static
 * roads, spawn points, geometry and fleet identities come from this build. */
function shape(row:unknown,base:unknown):boolean{
  if(typeof base==='number')return finite(row)
  if(!base||typeof base!=='object')return typeof row===typeof base
  if(!row||typeof row!=='object'||Array.isArray(row)!==Array.isArray(base))return false
  const keys=Object.keys(base)
  return keys.length===Object.keys(row).length&&keys.every(k=>Object.hasOwn(row,k)&&
    shape((row as Record<string,unknown>)[k],(base as Record<string,unknown>)[k]))
}
export function validRecord(data:unknown,points:BattlePoint[],squads:Group[],units:Actor[],
    initialCount:number,rounds:Round[],score:BattleScore):data is BattleSave{
  const a=data as BattleSave
  if(!a||a.version!==1||!Number.isSafeInteger(a.cycle)||a.cycle<0||!finite(a.fraction)||
      a.fraction<-.00001||a.fraction>1/60||!Number.isSafeInteger(a.sequence)||
      !Number.isSafeInteger(a.serial)||!Number.isSafeInteger(a.supply))return false
  if(!a.score||a.score.limit!==score.limit||!finite(a.score.human)||!finite(a.score.alien)||
      a.score.human<0||a.score.alien<0||a.score.winner!==undefined&&!team(a.score.winner))return false
  if(!Array.isArray(a.points)||a.points.length!==points.length||
     !Array.isArray(a.squads)||a.squads.length!==squads.length||
     !Array.isArray(a.units)||a.units.length<initialCount||a.units.length>initialCount+512||
     !Array.isArray(a.shots)||a.shots.length>rounds.length||
     !Array.isArray(a.drops)||a.drops.length>squads.length)return false
  if(a.nextResponse!==undefined&&(!finite(a.nextResponse)||a.nextResponse<0))return false
  const n=a.heard
  if(n!==undefined&&(!n||!finite(n.x)||!finite(n.z)||!team(n.side)||!finite(n.at)||n.at<0||
      n.at>a.cycle/60+1e-6||!finite(n.reach)||n.reach<=0||n.reach>160))return false
  if(a.nextRally!==undefined&&(!a.nextRally||!finite(a.nextRally.human)||!finite(a.nextRally.alien)||
      a.nextRally.human<0||a.nextRally.alien<0))return false
  if(a.rallies!==undefined){
    if(!Array.isArray(a.rallies)||a.rallies.length>squads.length)return false
    const seen=new Set<number>()
    for(const r of a.rallies){
      if(!r||!index(r.squad,squads.length)||r.squad<founders||seen.has(r.squad)||!xyz(r.site)||
        Math.max(Math.abs(r.site.x),Math.abs(r.site.z),Math.abs(r.site.y))>16000)return false
      seen.add(r.squad)
    }
  }
  const validPoint=(id:number)=>index(id,points.length)
  for(const p of a.points)if(!p||!(team(p.owner)||p.owner==='neutral')||typeof p.contested!=='boolean'||
    !finite(p.capture)||Math.abs(p.capture)>1||!index(p.human,10000)||!index(p.alien,10000))return false
  if(a.lastPoint!==undefined&&a.lastPoint!==-1&&!validPoint(a.lastPoint))return false
  if(a.nextAttack!==undefined&&(!finite(a.nextAttack)||a.nextAttack<0))return false
  const push=a.offensive
  if(push!==undefined&&(!push||!validPoint(push.point)||!team(push.side)||!finite(push.born)||
      !finite(push.eta)||!finite(push.until)||!finite(push.held)||push.held<0||
      push.born>push.eta||push.eta>=push.until||push.held>4||
      push.contributor!==undefined&&!team(push.contributor)||
      push.effort!==undefined&&(!finite(push.effort)||push.effort<0||push.effort>1)||
      push.plan!==undefined&&!['armour','flank','siege'].includes(push.plan)||
      push.supportAt!==undefined&&(!finite(push.supportAt)||push.supportAt<push.born||push.supportAt>push.until)||
      push.waves!==undefined&&!index(push.waves,3)))return false
  const q=a.command
  if(q!==undefined&&(!q||!index(q.squad,squads.length)||q.side!==squads[q.squad].side||
    !(q.point===-1||validPoint(q.point))||!finite(q.until)||!['guard','advance','assist'].includes(q.mode)))return false
  for(const [i,g] of a.squads.entries()){
    const s=squads[i]
    if(!shape(g,s)||g.id!==i||g.side!==s.side||g.mobile!==s.mobile||g.transport!==s.transport||
       g.members.some((uid,j)=>uid!==s.members[j])||!orders.includes(g.order)||
       !validPoint(g.point)||!validPoint(g.from)||g.from!==g.point&&!points[g.from].links.includes(g.point)||
       !(g.previous===-1||g.previous===g.from||points[g.from].links.includes(g.previous)))return false
  }
  if(a.mounted!==-1&&!index(a.mounted,a.units.length))return false
  for(const [i,u] of a.units.entries()){
    if(!shape(u,units[0])||u.id!==i||!team(u.side)||!Object.hasOwn(kit,u.kind)||!states.includes(u.state)||
      u.vehicle!==vehicle(u.kind)||u.maxHp!==kit[u.kind].hp||u.hp<0||u.hp>u.maxHp||
      u.crouch<0||u.crouch>1||u.epoch<0||u.moveAt>a.cycle/60+1e-6||u.moveAt<a.cycle/60-1&&
        u.state!=='dead'&&u.state!=='parked'&&u.state!=='mounted')return false
    if(i<initialCount?u.kind!==units[i].kind:!u.vehicle)return false
    if(u.squad===-1?!u.vehicle:!index(u.squad,squads.length)||
      !squads[u.squad].members.includes(i)||u.side!==squads[u.squad].side)return false
    if((a.mounted===i)!==(u.state==='mounted')||u.state==='mounted'&&!u.vehicle)return false
    if(u.state==='aboard'){
      const v=a.units[u.carrier]
      if(!v||!v.vehicle||u.vehicle||u.squad!==v.squad||v.hp<=0)return false
    }
  }
  const slots=new Set<number>()
  for(const s of a.shots){
    if(!s||!index(s.slot,rounds.length)||slots.has(s.slot)||!shape(s.round,rounds[0])||!s.round.live||
      !Object.hasOwn(kit,s.round.kind)||!team(s.round.side)||!index(s.round.source,a.units.length))return false
    slots.add(s.slot)
  }
  const ids=new Set<number>(),crews=new Set<number>()
  for(const d of a.drops){
    if(!d||!xyz(d)||!xyz(d.origin)||!xyz(d.destination)||
    d.sweep!==undefined&&(!xyz(d.sweep)||Math.hypot(d.sweep.x-d.destination.x,d.sweep.z-d.destination.z)>115)||
    !index(d.squad,squads.length)||!validPoint(d.point)||d.side!==squads[d.squad].side||
    !['deck','ronne','portal'].includes(d.from)||!finite(d.heading)||!finite(d.remaining)||
    d.integrity!==undefined&&(!finite(d.integrity)||d.integrity<=0||d.integrity>1)||
    !Number.isSafeInteger(d.id)||d.id<1||ids.has(d.id)||crews.has(d.squad)||
    !finite(d.born)||!finite(d.eta)||d.eta<=d.born)return false
    ids.add(d.id);crews.add(d.squad)
  }
  return true
}

/** Expand a smaller formation roster without invalidating the
 * driver's parked vehicles or redirecting a projectile at a new infantryman.
 * Caller validates both the old record and the merged result. */
export function expand(old:BattleSave,fresh:BattleSave,originalUnits:number):BattleSave{
  const a=structuredClone(old),now=a.cycle/60,offset=fresh.units.length-originalUnits
  const remap=(id:number)=>id>=originalUnits&&id<a.units.length?id+offset:id
  a.mounted=remap(a.mounted)
  for(const u of a.units){
    u.id=remap(u.id)
    u.target=remap(u.target);u.attacker=remap(u.attacker);u.carrier=remap(u.carrier)
  }
  for(const {round} of a.shots){
    round.source=remap(round.source)
    round.target=remap(round.target)
  }
  const reinforcements=fresh.units.slice(originalUnits)
  for(const u of reinforcements)if(u.hp>0){
    u.moveAt+=now;u.nextShot+=now;u.readAt+=now;u.born=now
  }
  const newSquads=fresh.squads.slice(old.squads.length)
  for(const g of newSquads)if(g.reconsider)g.reconsider+=now
  a.squads.push(...newSquads)
  a.units.splice(originalUnits,0,...reinforcements)
  if(old.squads.length===founders)a.rallies=fresh.rallies
  a.nextResponse??=now+3
  return a
}
