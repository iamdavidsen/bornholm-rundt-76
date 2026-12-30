import type {Campaign} from './gameplay'
import type {BattlePoint} from './battleTypes'
import {distSq,type XZ} from '../math'
import {project,sample,type RouteSample} from '../race/line'
import {district,linked} from './lines'

/** In a vehicle, the compass points at the flag while the radar shows a
 * drivable approach. Avoid a shortcut across an unrelated enemy district
 * when a friendly convoy route exists. No road constrains the player. */
export function driveLine(c:Campaign,destination:BattlePoint){
  const {p,roads,war}=c
  const from=district(war.points,p)
  const relay=war.crossings.find(q=>q===destination)
  const goal=relay?.source[p.side]??destination.id
  const way=war.lines.convoy(p.side,from.id,goal)
  const direct=roads.navigate(p,destination)
  if(!way||way.length<2)return direct
  let safe=true
  for(let i=0;i<direct.length;i+=9){
    const q=district(war.points,direct[i])
    if(q.id!==goal&&!linked(q,p.side)){safe=false;break}
  }
  if(safe)return direct

  const line:RouteSample[]=[]
  const append=(segment:RouteSample[],begin=0)=>{
    for(let i=begin;i<segment.length;i++){
      const v=segment[i],last=line.at(-1),d=last?Math.sqrt(distSq(v,last)):0
      if(!last||d>.1)line.push({...v,s:last?last.s+d:0})
    }
  }
  for(let i=1;i<way.length;i++){
    const leg=war.land.path(way[i-1],way[i])
    if(i>1){append(leg);continue}
    const near=project(leg,p.x,p.z,0,Infinity)
    if(near.distance>32)append(roads.navigate(p,sample(leg,near.s)))
    append(leg,near.index)
  }
  if(relay)append(roads.navigate(war.points[goal],relay))
  return line.length>=2?line:direct
}

export class Approach {
  private at=-1
  private revision=-1
  private position:XZ={x:0,z:0}
  private goal?:BattlePoint
  private line:RouteSample[]=[]
  private s=0
  guide(c:Campaign){
    const {p,war,time}=c,q=c.waypoint
    if(!q||p.ride==='jet'||p.ride==='fighter'||p.glide||p.swim||distSq(p,q)<126**2)return
    let near=this.line.length>1?project(this.line,p.x,p.z,this.s,146):undefined
    const off=near&&near.distance>24
    if(q!==this.goal||war.lines.revision!==this.revision||time<this.at||
        near&&near.distance>165&&distSq(this.position,p)>165**2||
        time>this.at+1.12&&(off||this.line.length<2)&&distSq(this.position,p)>15**2){
      this.line=driveLine(c,q)
      this.s=0;this.at=time;this.goal=q;this.revision=war.lines.revision
      this.position.x=p.x;this.position.z=p.z
      near=this.line.length>1?project(this.line,p.x,p.z,0,Infinity):undefined
    }
    if(!near)return
    this.s=near.s
    return {head:sample(this.line,near.s),line:this.line}
  }
}
