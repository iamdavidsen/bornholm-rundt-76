import type {XZ} from '../math'
import {distSq} from '../math'
import type {BattlePoint,Side} from './battleTypes'
import type {Sectors} from './sectors'
import {enemy,sign} from './armature'

export const headquarters=(side:Side)=>side==='human'?3:10
const sides=['human','alien'] as const
type Route={path:number[];distance:number}
export const linked=(p:BattlePoint,side:Side)=>p.owner===side&&p.supplied===true
export const openTo=(p:BattlePoint,side:Side)=>p.attackable?.[side]===true
export const border=(p:BattlePoint)=>!!(p.attackable?.human&&p.attackable.alien)
export function district(points:BattlePoint[],at:XZ){
  let nearest=points[0],distance=Infinity
  for(const q of points){
    const d=distSq(at,q)
    if(d<distance){nearest=q;distance=d}
  }
  return nearest
}
function count(bits:number){
  let n=0
  while(bits){n++;bits&=bits-1}
  return n
}

/** The thirteen sectors fit in one word. Supply travels only on the 23
 * actual road connections, never across an unconnected map boundary.
 * Rebuild once per ownership change, independently of flag iteration order. */
export class Frontline {
  private roads:number[]
  private held={human:-1,alien:-1}
  private online={human:0,alien:0}
  private routes={human:new Map<number,Route>(),alien:new Map<number,Route>()}
  private readonly points:BattlePoint[]
  revision=0
  constructor(private land:Sectors){
    this.points=land.points
    this.roads=this.points.map(q=>q.links.reduce((m,i)=>m|1<<i,0))
    for(const side of sides)this.points[headquarters(side)].base=side
    for(const q of this.points){q.changedAt=0;q.attackable={human:false,alien:false}}
    this.refresh()
  }
  private flood(side:Side,owned:number){
    let result=0,next=1<<headquarters(side)
    while(next){
      const bit=next&-next
      result|=bit
      next=((next^bit)|this.roads[31-Math.clz32(bit)])&owned&~result
    }
    return result
  }
  refresh(){
    let human=0,alien=0
    for(const q of this.points){
      // Older saves allowed both teams to lose their last launch site.
      if(q.base){q.owner=q.base;q.capture=sign(q.base)}
      if(q.owner==='human')human|=1<<q.id
      if(q.owner==='alien')alien|=1<<q.id
    }
    if(this.held.human===human&&this.held.alien===alien)return false
    this.held.human=human
    this.held.alien=alien
    for(const side of sides){
      this.routes[side].clear()
      const fed=this.online[side]=this.flood(side,this.held[side])
      for(const q of this.points){
        if(q.owner===side)q.supplied=!!(fed&1<<q.id)
        else if(q.owner==='neutral')q.supplied=false
        q.attackable![side]=q.base?q.base===side:!!(fed&(this.roads[q.id]|1<<q.id))
      }
    }
    this.revision++
    return true
  }
  income(side:Side){return count(this.online[side])}

  /** Count the other flags disconnected if the enemy neutralises this
   * junction, or recovered if it is taken. Newly gained ground is separate. */
  stakes(q:BattlePoint,side:Side){
    const {cut,restore}=this.affected(q,side)
    return {cut:count(cut),restore:count(restore)}
  }
  private affected(q:BattlePoint,side:Side){
    const foe=enemy(side),bit=1<<q.id
    const cut=!q.base&&linked(q,foe)?this.online[foe]&~bit&~this.flood(foe,this.held[foe]&~bit):0
    const restore=q.owner!==side&&openTo(q,side)?this.flood(side,this.held[side]|bit)&~bit&~this.online[side]:0
    return {cut,restore}
  }

  /** A junction can break enemy supply at neutral and reopen ours at
   * full control. Report those in sequence and only while reachable. */
  outlook(q:BattlePoint,side:Side){
    if(q.base||q.id>=this.points.length||!openTo(q,side))return
    const guard=linked(q,side)
    if(guard&&!border(q))return
    const {cut,restore}=this.affected(q,guard?enemy(side):side)
    const bits=cut||restore
    if(!bits)return
    // A held junction may isolate an enemy pocket even when all of
    // our own posts have a second supply road.
    const action=guard?(cut?'defend':'isolate'):cut?'cut':'restore'
    const sectors=this.points.filter(p=>bits&1<<p.id)
    return {action,sectors,labels:sectors.map(p=>p.label).join(' · ')} as const
  }

  /** Search backwards. An operation stops at the cheapest supplied
   * launch site. A physical column uses only supplied intermediate
   * posts and can withdraw from an exposed first post. */
  private path(side:Side,goal:number,from?:number){
    const id=from===undefined?goal:10000+from*100+goal,cached=this.routes[side].get(id)
    if(cached)return cached
    const target=this.points[goal]
    if(!target||target.base===enemy(side))return
    const cost=this.points.map(()=>Infinity),parent=this.points.map(()=>-1)
    cost[goal]=0
    let done=0
    for(;;){
      let current=-1,least=Infinity
      for(const i of this.points.keys()){
        if(!(done&1<<i)&&cost[i]<least){current=i;least=cost[i]}
      }
      if(current<0)return
      done|=1<<current
      const p=this.points[current]
      if(from===undefined?linked(p,side):current===from){
        const path:number[]=[]
        for(let i=current;i>=0;i=parent[i])path.push(i)
        const route={path,distance:least}
        this.routes[side].set(id,route)
        return route
      }
      for(const next of p.links){
        const q=this.points[next]
        if(done&1<<next||next!==from&&(q.base===enemy(side)||from!==undefined&&!linked(q,side)))continue
        // Every possible road trip on Bornholm is shorter than the
        // penalty for taking an extra flag. An isolated ally is free.
        const score=least+(from===undefined&&q.owner!==side?100000:0)+this.land.path(current,next).at(-1)!.s
        if(score<cost[next]){cost[next]=score;parent[next]=current}
      }
    }
  }
  route(side:Side,goal:number):readonly number[]{
    return this.path(side,goal)?.path??[]
  }
  convoy(side:Side,from:number,goal:number){
    if(!linked(this.points[from],side)||!openTo(this.points[goal],side))return
    return this.path(side,goal,from)?.path
  }
  /** Both orders and mid-road turnarounds use exactly the same costs.
   * Do not turn back into an exposed post to save a few seconds. */
  leg(side:Side,from:number,goal:number){
    if(from===goal)return {distance:0,next:goal}
    const path=this.path(side,goal,from)
    return path&&{distance:path.distance,next:path.path[1]}
  }

  next(side:Side,goal:number){
    const route=this.route(side,goal)
    return this.points[route[1]??route[0]]
  }
}
