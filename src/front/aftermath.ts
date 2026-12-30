import * as T from 'three/webgpu'
import type {Architecture,ArchitecturePlacement} from '../render/architecture'
import {distSq} from '../math'
import type {BattleHistory,Moment} from './history'
import type {Campaign} from './gameplay'
import {masonry,weathered} from './scorch'

interface RecordOfBattle {
  losses:Uint8Array
  roads:Moment[]
}
interface Readout {
  sampled:number
  latest?:Moment
  record:RecordOfBattle
}
const records=new WeakMap<BattleHistory,Readout>()
const empty:RecordOfBattle={losses:new Uint8Array(),roads:[]}

/** The saved timeline only knows strategic outcomes. A first, possibly
 * unopposed, occupation has a light footprint. Losing an owned town
 * carries more weight. A supply cut or a checkpoint alone leaves no mark. */
export function aftermath(c:Campaign):RecordOfBattle{
  if(!c.history)return empty
  const cached=records.get(c.history),t=c.time
  if(cached&&t>=cached.sampled&&t-cached.sampled<.62)return cached.record
  const timeline=c.history.series()
  const index=timeline.length-(timeline.at(-1)?.kind==='current'?2:1)
  const latest=timeline[index]
  if(cached&&cached.latest===latest&&t>=cached.sampled){
    cached.sampled=t
    return cached.record
  }
  const losses=new Uint8Array(c.war.points.length),roads:Moment[]=[]
  for(let i=index;i>=0;i--){
    const m=timeline[i]
    if((m.kind==='capture'||m.kind==='neutral')&&m.point>=0&&m.point<losses.length){
      losses[m.point]=Math.min(5,losses[m.point]+(m.kind==='capture'?1:2))
    }else if(m.kind==='relay'&&m.personal&&roads.length<16){
      if(!roads.some(r=>m.road!==undefined&&m.road===r.road||distSq(m,r)<32*32))roads.push(m)
    }
  }
  // Old saves and sites whose first change has rolled off the timeline.
  for(const p of c.war.points)if(p.changedAt&&p.changedAt<=t&&!losses[p.id])losses[p.id]=p.owner==='neutral'?2:1
  const record={losses,roads}
  records.set(c.history,{sampled:t,latest,record})
  return record
}

const homes=/^(house[1-6]|bakery|inn|apotek|boghandel|radio|vaerksted|keramik|fisk|stadsgaard|vognport|altan|farm)$/
interface Home {x:number;z:number;id:number;chance:number}
interface Affected {id:number;rank:number}

/** The same addresses remember the same battle regardless of frustum,
 * renderer and instance slot. Only plots near a recorded site qualify.
 * A later struggle spreads outwards along the same streets. */
export class Aftermath{
  private blocks=new Map<number,Home[]>()
  private affected=new Map<number,number>()
  private record?:RecordOfBattle
  private layer?:T.MeshStandardNodeMaterial
  constructor(private buildings:Architecture,placements:readonly ArchitecturePlacement[],private plate?:T.Texture){
    placements.forEach((p,id)=>{
      if(p.passage||!homes.test(p.frontage??p.name))return
      const phase=Math.sin(p.x*3.77+p.z*1.72)*23214.11
      const key=Math.floor(p.x/128)+Math.floor(p.z/128)*1024
      const block=this.blocks.get(key)??[]
      block.push({id,x:p.x,z:p.z,chance:phase-Math.floor(phase)})
      this.blocks.set(key,block)
    })
  }
  clear(){
    for(const id of this.affected.keys())this.buildings.wear?.(id,0)
    if(this.affected.size)this.buildings.streetLayer?.()
    this.affected.clear()
    this.record=undefined
  }
  /** One real, visible street batch is sufficient to prime the shared
   * alternative material. Defer at sea, in open country or while the
   * plate loads. A damaged preview already warmed its own streets. */
  prime(compile:(street:T.InstancedMesh)=>void){
    const plate=this.plate
    if(this.layer||this.affected.size||!plate?.image)return
    this.buildings.streetLayer?.(base=>{
      const street=this.buildings.group.children.find(o=>
        o instanceof T.InstancedMesh&&o.visible&&o.count>0&&o.material===base)
      if(street instanceof T.InstancedMesh){
        this.layer=weathered(base,plate)
        street.material=this.layer
        try{compile(street)}finally{street.material=base}
      }
      return base
    })
  }
  update(c:Campaign){
    if(!this.buildings.wear)return
    const record=aftermath(c)
    if(record===this.record)return
    this.record=record
    const next=new Map<number,number>()
    const mark=(site:{x:number;z:number},radius:number,weight:number,limit:number)=>{
      const near:Affected[]=[]
      const left=Math.floor((site.x-radius)/128),right=Math.floor((site.x+radius)/128)
      const top=Math.floor((site.z-radius)/128),bottom=Math.floor((site.z+radius)/128)
      for(let z=top;z<=bottom;z++)for(let x=left;x<=right;x++){
        const block=this.blocks.get(x+z*1024)
        if(!block)continue
        for(const h of block){
          const d2=distSq(h,site)
          if(d2>radius*radius)continue
          const rank=Math.sqrt(d2)*(.72+h.chance*.8)+h.chance*17
          if(rank<radius)near.push({id:h.id,rank})
        }
      }
      near.sort((a,b)=>a.rank-b.rank||a.id-b.id)
      for(let i=0;i<Math.min(limit,near.length);i++){
        const {id,rank}=near[i]
        const grade=weight>=3&&i<weight*1.6&&rank<radius*.42?3:
          weight>=2&&i<weight*3&&rank<radius*.68?2:1
        next.set(id,Math.max(grade,next.get(id)??0))
      }
    }
    for(const p of c.war.points){
      const weight=record.losses[p.id]
      if(weight)mark(p,p.radius*(.68+weight*.207),weight,3+weight*6)
    }
    for(const road of record.roads)mark(road,48,1,4)
    if(next.size&&!this.affected.size)this.buildings.streetLayer?.(base=>this.layer??=weathered(base,this.plate??=masonry()))
    if(!next.size&&this.affected.size)this.buildings.streetLayer?.()
    for(const id of this.affected.keys())if(!next.has(id))this.buildings.wear(id,0)
    for(const [id,level] of next)if(this.affected.get(id)!==level)this.buildings.wear(id,level)
    this.affected=next
  }
}
