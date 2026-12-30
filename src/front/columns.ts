import {distSq,type XYZ} from '../math'
import {sample} from '../race/line'
import type {Sectors} from './sectors'
import type {Side,UnitKind,VehicleKind} from './battleTypes'
import {enemy} from './armature'

export type Wing='defenders'|'assault'|'road'|'vanguard'|'reserve'|'relief'
export interface Column {
  wing:Wing
  side:Side
  from:number
  point:number
  distance:number
  anchor?:XYZ
  roster:UnitKind[]
}
export const founders=30
export const originalUnits=110
/** Keep the extra mobile units after the original formation slots so
 * existing orders, squads already in the field and aircraft keep their ids. */
export const extraPatrols=5
const force=(side:Side,n:number,vehicle?:VehicleKind):UnitKind[]=>{
  const team:UnitKind[]=side==='human'?['rifle','heavy','rifle','rifle','rifle','heavy']:
    ['hunter','brute','hunter','drone','hunter','drone']
  return vehicle?[vehicle,...team.slice(0,n-1)]:team.slice(0,n)
}

/** The original 30 squads retain their identities. Keep the rest in a
 * fixed order too, including the reserve slots carried aboard shuttles. */
export function columns(land:Sectors,seed:number){
  const out:Column[]=[]
  const points=land.points
  for(const p of points){
    const owner=p.owner
    if(owner==='neutral'){
      for(const side of ['human','alien'] as const){
        const from=p.links.find(i=>points[i].owner===side)!
        out.push({wing:'vanguard',side,from,point:p.id,distance:112,roster:force(side,6)})
      }
    }else{
      out.push({wing:'defenders',side:owner,from:p.id,point:p.id,distance:0,roster:force(owner,5)})
      // Even the original home sectors have an exposed flank. Alternate
      // the approach between campaigns, never the number of people.
      const side=enemy(owner),from=p.links[Math.abs((seed|0)+p.id)%p.links.length]
      out.push({wing:'assault',side,from,point:p.id,distance:153+p.id%3*26,roster:force(side,5)})
    }
  }

  // The graph shares stretches between several sectors. Stagger the road
  // battles onto the least covered stretch of each actual lane, away from
  // town squares and the other columns. Short links get the first choice.
  const fronts:XYZ[]=points.slice()
  const links=points.flatMap(p=>p.links.filter(q=>q>p.id).map(q=>({
    a:p.id,b:q,length:land.path(p.id,q).at(-1)!.s
  }))).sort((a,b)=>a.length-b.length||a.a-b.a||a.b-b.b)
  for(const [index,{a,b,length}] of links.entries()){
    const line=land.path(a,b)
    let choice=length*.5,best=-Infinity
    for(let i=0;i<13;i++){
      const s=length*(.20+i*.05)
      const p=sample(line,s),d=Math.min(...fronts.map(q=>distSq(p,q)))
      const score=Math.sqrt(d)-Math.abs(s-length*.5)*.084
      if(score>best){choice=s;best=score}
    }
    const {x,z}=sample(line,choice)
    const anchor={x,z,y:land.island.height(x,z)}
    fronts.push(anchor)
    for(const side of ['human','alien'] as const){
      const forward=(points[b].owner!=='human'&&points[a].owner!=='alien')===(side==='human')
      const from=forward?a:b,point=forward?b:a
      const armour=index%4===0
      const lead=armour?side==='human'?'tank':'skimmer':undefined
      const margin=Math.min(118,49+index%4*22)
      const distance=Math.min(length-24,(forward?length-choice:choice)+margin)
      out.push({wing:'road',side,from,point,distance,anchor,roster:force(side,5,lead)})
    }
  }
  const patrols=(n:number)=>{
    for(const side of ['human','alien'] as const){
      const from=side==='human'?3:10
      for(let i=0;i<n;i++)out.push({wing:'reserve',side,from,point:from,distance:0,roster:force(side,5)})
    }
  }
  patrols(7)
  // Combined arms for counterattacks. Two pairs on each side so one
  // engagement can still be winding down when another breaks out.
  for(const side of ['human','alien'] as const){
    const from=side==='human'?2:11
    for(let i=0;i<4;i++){
      const armour=i%2===0?side==='alien'?'skimmer':i?'aa':'tank':undefined
      out.push({wing:'relief',side,from,point:from,distance:0,roster:force(side,6,armour)})
    }
  }
  patrols(extraPatrols)
  return out
}
