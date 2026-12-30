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
  roster:UnitKind[]
}
export const founders=30
export const originalUnits=110
/** Keep the extra mobile units after the original formation slots so
 * existing orders, squads already in the field and aircraft keep their ids. */
export const extraPatrols=5
/** Each army concentrates its first reinforcements on one approach,
 * screens another and keeps a regular column on the third. Rotate the
 * six possible pairings independently of the recommended player start.
 * Only approach distances change. The lead crews are always on station. */
export function initiative(seed:number,side:Side,point:number){
  const turn=Math.abs(seed+Math.floor(seed/6))%6
  const guard=5+turn%3
  const choir=5+(turn+(turn>=3?1:2))%3
  if(point===guard)return side==='human'?1:-1
  if(point===choir)return side==='alien'?1:-1
  return 0
}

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
  // Each attack has a road back to its own territory. The same formation
  // indices and hulls survive across the older, dispersed campaign saves.
  const avenues={
    human:[[0,5],[2,6],[3,7],[4,5],[4,6],[3,7]],
    alien:[[8,5],[9,6],[11,7],[9,5],[10,6],[12,7]]
  }
  const route=(side:Side,i:number)=>avenues[side][Math.abs(i+(seed|0))%6]
  const index={human:0,alien:0}
  for(const p of points){
    const owner=p.owner
    if(owner==='neutral'){
      for(const side of ['human','alien'] as const){
        const from=p.links.find(i=>points[i].owner===side)!
        const tempo=initiative(seed,side,p.id)
        const distance=tempo>0?98:tempo<0?140:112
        out.push({wing:'vanguard',side,from,point:p.id,distance,roster:force(side,6)})
      }
    }else{
      out.push({wing:'defenders',side:owner,from:p.id,point:p.id,distance:0,roster:force(owner,5)})
      const side=enemy(owner),i=index[side]++
      const [from,point]=route(side,i)
      const tempo=initiative(seed,side,point)
      const distance=tempo>0?(i<3?121:142):tempo<0?200+i*9:159+i*12
      out.push({wing:'assault',side,from,point,distance,roster:force(side,5)})
    }
  }

  // One outgoing column on each friendly trunk road. The rest form a
  // sequence of echelons behind the lead vehicles along the three axes.
  // Never seed two hostile patrols together in an uncontested rear area.
  const links=points.flatMap(p=>p.links.filter(q=>q>p.id).map(q=>({
    a:p.id,b:q,length:land.path(p.id,q).at(-1)!.s
  }))).sort((a,b)=>a.length-b.length||a.a-b.a||a.b-b.b)
  // Armoured squad IDs are stable save slots. Assign each side's home
  // roads separately. Sorting all roads together used to leave a different
  // number of vehicles at home and send four tanks to the same junction.
  const posts=(side:Side)=>{
    const home=links.filter(({a,b})=>points[a].owner===side&&points[b].owner===side)
    return {armour:home.slice(0,2),foot:home.slice(2),vehicles:0,infantry:0}
  }
  const patrol={human:posts('human'),alien:posts('alien')}
  const frontier=(id:number)=>points[id].links.filter(i=>points[i].owner==='neutral').length
  for(let index=0;index<links.length;index++){
    for(const side of ['human','alien'] as const){
      const armour=index%4===0
      const lead=armour?side==='human'?'tank':'skimmer':undefined
      const pool=patrol[side],trunk=(armour?pool.armour:pool.foot).shift()
      let from:number,point:number,distance:number
      if(trunk){
        const {a,b,length}=trunk
        const outward=frontier(a)<frontier(b)||frontier(a)===frontier(b)&&index%2
        from=outward?a:b;point=outward?b:a
        distance=length*(.32+.08*(index%5))
      }else{
        // Each armoured wave covers all three approaches before doubling
        // up. The stagger leaves room to brake behind the lead vehicle.
        const i=armour?pool.vehicles++:pool.infantry++
        const [start,end]=route(side,i)
        from=start;point=end
        const reach=land.path(from,point).at(-1)!.s
        distance=Math.min(reach*.85,armour?685+i*64:263+Math.floor(i/6)*205+i*6)
      }
      out.push({wing:'road',side,from,point,distance,roster:force(side,5,lead)})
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
