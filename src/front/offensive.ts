import {distSq} from '../math'
import type {Intercept} from './reaction'
import type {Transfer} from './records'
import {bearing} from './movement'
import type {BattlePlayer,BattlePoint,Offensive,Side} from './battleTypes'
import type {Group} from './movement'
import type {Sectors} from './sectors'
import {enemy} from './armature'

interface Wave {g:Group;from:number;remaining:number;seconds:number}
interface Plan {objective:Offensive;waves:Wave[]}

/** Commit finite reserve units to a recently secured front. The attacker
 * needs to take the flag and hold it. Route choices favour friendly supply
 * but the final approach always uses a valid link. */
export function counterattack(land:Sectors,groups:Group[],p:BattlePlayer|undefined,
    now:number,last:number,random:()=>number):Plan|undefined{
  const {points}=land
  let best=-Infinity,target:BattlePoint|undefined
  const ready=groups.filter(g=>!g.alive&&g.readyAt<=now)
  const possible=(side:Side)=>ready.some(g=>g.side===side)
  for(const q of points){
    if(q.owner==='neutral'||!possible(enemy(q.owner)))continue
    const front=q.links.some(i=>points[i].owner!==q.owner)
    const range=p?.hp?Math.sqrt(distSq(p,q)):Infinity
    // Nearby action gets priority without repeatedly raiding a single
    // quiet town. Never pick based on the player's score or health.
    const weight=(q.id===last?-9:0)+(front?2:0)+(q.contested?1:0)+random()*1.7+
      (range<185?7:range<450?4:range<900?2:0)+Math.min(1.7,q[q.owner]*.19)
    if(weight>best){best=weight;target=q}
  }
  if(!target||target.owner==='neutral')return
  const defender=target.owner,side=enemy(defender),point=target.id
  const lanes=target.links.map(id=>({id,rank:(points[id].owner===side?2:0)+random()}))
    .sort((a,b)=>b.rank-a.rank)
  const waves:Wave[]=[]
  const commit=(team:Side,armour:boolean,index:number,remaining:number,seconds:number)=>{
    const g=ready.find(g=>g.side===team&&(g.transport>=0)===armour)
    if(!g)return
    const from=lanes[index%lanes.length].id
    const length=land.path(from,point).at(-1)!.s
    waves.push({g,from,remaining:Math.min(length*.8,remaining),seconds})
  }
  const eta=8.9+random()*3.7
  const roll=last===-1?0:random()
  const plan=roll<.4?'siege':roll<.72&&ready.some(g=>g.side===side&&g.transport>=0)?'armour':'flank'
  if(plan==='armour'){
    commit(side,true,0,target.radius+31+random()*28,eta)
    commit(side,false,lanes.length-1,target.radius+19,eta+5.9+random()*2)
  }else{
    commit(side,false,0,target.radius+22+random()*14,eta)
    commit(side,true,1,target.radius+45+random()*32,eta+(plan==='siege'?4.4:2.1+random()*5))
  }
  if(target[defender]<10)commit(defender,false,lanes.length-1,36+random()*21,eta+3.1)
  const arrival=now+waves[0].seconds
  // The siege has an early flank and a second commitment. A shorter
  // assault keeps its reserves until the vanguard can report contact.
  const supportAt=arrival+(plan==='siege'?1.1:10+random()*5)
  return {objective:{side,point,born:now,eta:arrival,until:arrival+41,held:0,plan,supportAt,waves:0},waves}
}

/** Pick a dry, unoccupied landing on a different shoulder of the battle.
 * The troops then cross open ground into the flag radius on foot. */
export function flank(land:Sectors,q:BattlePoint,a:Offensive,side:Side,
    p:BattlePlayer|undefined,drops:Transfer[]):Intercept|undefined{
  const attack=a.side===side
  const road=q.links.find(i=>land.points[i].owner===a.side)??q.links[0]
  const h=bearing(q,land.points[road])+(attack?0:Math.PI)+(a.waves===2?-.86:.91)
  const radius=q.radius+(attack?23:14)
  for(const delta of [0,.62,-.52,1.22,-1.28]){
    const angle=h+delta
    const site=land.stand(q,radius,angle,1.32,angle)
    const sq=distSq(q,site)
    if(sq<(q.radius+4)**2||sq>108**2||!land.open(site.x,site.z,1.32)||
        p&&p.hp>0&&distSq(site,p)<35**2||drops.some(d=>distSq(site,d.destination)<32**2))continue
    const sweep=land.stand(q,21,angle,1.05,angle)
    if(!land.open(sweep.x,sweep.z,1.05)||distSq(sweep,site)>113**2)continue
    return {side,approach:bearing(site,q),destination:site,sweep,seconds:attack?7.2:8.6}
  }
}
