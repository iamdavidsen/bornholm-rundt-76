import {distSq,type XYZ} from '../math'
import {sample,type RouteSample} from '../race/line'
import {airfield} from '../world/airfield'
import type {Network} from '../world/network'
import type {Obstacle,Obstacles} from '../world/obstacles'
import type {Island} from '../world/terrain'
import {Sectors} from './sectors'

/** Actual dimensions of the solid part of each post. Antennas, flags
 * and narrow outriggers do not stop a shell flying over the parapet. */
export const footprints={
  trench:[4.12,1.14,1.02],
  barricade:[3.8,.92,.89],
  stores:[2.98,1.87,1.46],
  bivouac:[5.6,4.36,2.52],
  spire:[4.36,3.8,2.73]
} as const
export type Work=keyof typeof footprints
export interface Post extends XYZ {
  kind:Work
  sector:number
  /** Three Y rotation. The front (+Z) faces the carriageway. */
  yaw:number
  radius:number
  mast:boolean
  road:number
  /** Search azimuth in world space. On the coast it faces out to sea. */
  watch?:number
}
const {sin,cos,abs,hypot}=Math

/** The same field survey serves both physics and rendering. Leave the
 * entire lane, verges, landing strips, town centres and relay bays clear.
 * Use the real road graph, including the remote gravel roads. */
export function planPosts(land:Sectors,net:Network){
  const {island,points,obstacles}=land
  const posts:Post[]=[]
  function offer(line:RouteSample[],s:number,side:number,offset:number,kind:Work,mast:boolean){
    const [w,d]=footprints[kind],radius=hypot(w,d)*.5
    const a=sample(line,s),c=cos(a.heading),u=sin(a.heading)
    const gap=(a.width*.5+d*.5+offset)*side
    const x=a.x+c*gap,z=a.z+u*gap
    if(airfield.contains(x,z)||island.shoulder(x,z)<d*.5+1.6||obstacles.at(x,z,radius+.49))return
    // Breakable lamps and benches are indexed separately from walls.
    // Leave the field signs clear of their standing footprints.
    for(const f of obstacles.furniture.nearby(x,z,radius+.84)){
      if((x-f.position.x)**2+(z-f.position.z)**2<(radius+.89)**2)return
    }
    const y=island.height(x,z)
    if(y<island.waterline(x,z)+.48)return
    let best=Infinity,sector=0
    for(const p of points){
      const r=(x-p.x)**2+(z-p.z)**2
      // Keep the entire footprint clear of the deployment corridor,
      // including the first few metres an operative can see down it.
      const clearance=p.id===3?81:p.owner==='neutral'?27:p.radius-9
      if(r<(clearance+radius)**2)return
      if(r<best){best=r;sector=p.id}
    }
    for(const p of posts)if((x-p.x)**2+(z-p.z)**2<(radius+p.radius+1.53)**2)return
    const yaw=-a.heading-side*Math.PI*.5
    // A broad flat foundation is essential on cambered roads. Include
    // the midpoints so the long edge never bridges a ditch or a fork.
    for(const i of [-.5,0,.5])for(const j of [-.5,0,.5]){
      const X=x+i*w*cos(yaw)+j*d*sin(yaw),Z=z-i*w*sin(yaw)+j*d*cos(yaw)
      if(abs(island.height(X,Z)-y)>.149||island.shoulder(X,Z)<1.56||airfield.contains(X,Z))return
    }
    const p={x,y,z,kind,sector,radius,yaw,mast,road:abs(gap)}
    posts.push(p)
    return p
  }
  function checkpoint(line:RouteSample[],s:number,side:number,kind:Work){
    const site=offer(line,s,side,2.12,kind,true)
    if(!site)return false
    offer(line,s+5.7,-side,2.24,kind==='trench'?'barricade':'trench',false)
    if(kind==='trench')offer(line,s-6.3,side,3.41,'stores',false)
    return true
  }
  for(const p of points){
    const camp:Work=p.id>=8?'spire':'bivouac'
    let found=false
    for(const id of p.links){
      const line=land.path(p.id,id)
      for(let j=0;j<20;j++){
        const s=27+(j>>1)*5.4,side=(j+p.id+id)%2?1:-1
        if(checkpoint(line,s,side,(p.id+id)%3?'trench':'barricade'))break
      }
      if(!found)for(let j=0;j<48;j++){
        const s=49+(j>>1)*5.72,side=(j+p.id)%2?1:-1
        const work=offer(line,s,side,8+(j%3)*3.1,camp,true)
        if(!work)continue
        offer(line,s-5.31,side,5.1,'stores',false)
        offer(line,s+3,side,2.26,'trench',false)
        found=true
        break
      }
    }
  }
  // Way stations along unoccupied stretches. Shared links through the
  // same village do not multiply their furniture.
  for(const road of net.roads){
    const span=road.kind==='gravel'?560:409
    for(let s=road.length*.5%span;s<road.length;s+=span){
      if(s<45||s>road.length-45)continue
      const a=sample(road.line,s)
      if(posts.some(p=>distSq(p,a)<176**2))continue
      for(let j=0;j<14;j++){
        const pos=s+((j>>1)-3)*8,side=(j+road.id)%2?1:-1
        if(checkpoint(road.line,pos,side,road.id%3?'barricade':'trench'))break
      }
    }
  }
  // The headlands and operations tents keep a search crew. Work from
  // actual shoreline samples so each beam follows its own section of coast.
  const lights:Post[]=[]
  for(const p of posts)if(p.mast){
    let d=214**2,heading:number|undefined
    for(const bank of net.coast){
      const gap=distSq(bank,p)
      if(gap<d){d=gap;heading=Math.atan2(bank.x-p.x,bank.z-p.z)}
    }
    if(heading===undefined&&p.kind!=='bivouac'&&p.kind!=='spire')continue
    if(lights.some(q=>distSq(p,q)<198**2))continue
    p.watch=heading??p.yaw
    lights.push(p)
  }
  return posts
}

const active=new WeakMap<Obstacles,Post[]>()
export function fieldPosts(walls:Obstacles){return active.get(walls)}

/** Temporary combat cover. Keep existing obstacles, ids and bucket
 * arrays intact so driving and later matches resume on the same island. */
export function mobilise(island:Island,net:Network,walls:Obstacles){
  if(active.has(walls))return ()=>{}
  const posts=planPosts(new Sectors(island,net,walls),net)
  const first=walls.count,added=new Set<Obstacle>(),touched=new Set<number>()
  active.set(walls,posts)
  for(const p of posts){
    const [w,d,h]=footprints[p.kind]
    const o=walls.add('wall',p.x,p.y-.18,p.z,w,d,p.yaw,h+.18)
    added.add(o)
    const r=o.radius+4
    for(let x=(p.x-r)>>5;x<=(p.x+r)>>5;x++)for(let z=(p.z-r)>>5;z<=(p.z+r)>>5;z++)touched.add(x+1024*z)
  }
  return ()=>{
    if(active.get(walls)!==posts)return
    active.delete(walls)
    for(const id of touched){
      const list=walls.bins.get(id)
      if(!list)continue
      let i=0
      for(const item of list)if(!added.has(item))list[i++]=item
      list.length=i
      if(!i)walls.bins.delete(id)
    }
    if(walls.count===first+added.size)walls.count=first
  }
}
