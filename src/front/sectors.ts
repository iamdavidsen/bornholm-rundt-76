import {angle,distSq,type XYZ,type XZ} from '../math'
import {sample,type RouteSample} from '../race/line'
import {airfield} from '../world/airfield'
import {enclosed} from '../world/enclosures'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {BattlePoint,BattlePose,Side,UnitKind} from './battleTypes'
import {kit,sign} from './armature'

/** Actual junctions in the island road graph. New routes are only built for
 * adjoining sectors. Opposing columns use opposite sides of the same road. */
const sectors:[name:string,node:string,radius:number,links:number[]][]=[
  ['Hammershus','slot',68,[1,5]],
  ['Hasle','hasle',59,[2,4]],
  ['Rønne','torv',60,[3,4,6]],
  ['Rønne Airfield','airfield',78,[7]],
  ['Klemensker','klem',65,[5,6]],
  ['Rø','roskole',70,[6,8,9]],
  ['Almindingen','dal',71,[7,9,10]],
  ['Aakirkeby','aak',64,[11,12]],
  ['Gudhjem','gud',61,[9,10]],
  ['Østerlars','oster',65,[10]],
  ['Svaneke','svaneke',60,[11]],
  ['Nexø','havn',61,[12]],
  ['Dueodde','due',72,[]]
]
export const home=(side:Side)=>side==='human'?[0,1,2,3,4]:[8,9,10,11,12]
const gridWidth=41

function anchor(net:Network,node:string){
  if(node==='airfield')return airfield.entrance
  const [x,z]=net.data.nodes[node]
  return {x,z}
}

/** A graph small enough to cache the two-way road arcs and reuse them
 * even if ownership of every post changes. No dependence on render LOD. */
export class Sectors {
  readonly points:BattlePoint[]=[]
  private readonly routes:{distance:number,next:number}[][]=[]
  private readonly paths=new Map<number,RouteSample[]>()
  private readonly via=new Int16Array(gridWidth**2)
  private readonly queue=new Int16Array(gridWidth**2)
  constructor(readonly island:Island,net:Network,readonly obstacles:Obstacles){
    const anchors=sectors.map(([,node])=>anchor(net,node))
    for(const [id,[name,,radius,links]] of sectors.entries()){
      // Put the flag beside the road. An interactive marker must never be
      // embedded in a wall, in open water, or across a traffic lane.
      const centre=id===3?airfield.pos(-100,-108):anchors[id]
      const p=this.stand(centre,13,Math.PI*.72*id,1.35,0,undefined,true)
      const owner=id<5?'human':id>=8?'alien':'neutral'
      this.points.push({...p,id,label:String.fromCharCode(65+id),name,radius,links:links.slice(),owner,
        capture:owner==='neutral'?0:sign(owner),contested:false,human:0,alien:0})
    }
    for(const [a,[,,,links]] of sectors.entries())for(const b of links){
      this.points[b].links.push(a)
      const line=net.navigate(anchors[a],anchors[b])
      const end=line.at(-1)!.s
      this.paths.set(a*100+b,line)
      this.paths.set(b*100+a,line.slice().reverse().map(v=>({...v,s:end-v.s})))
    }
    const routes=this.routes
    for(const a of this.points){
      routes.push(this.points.map(b=>({next:b.id,distance:a===b?0:
        a.links.includes(b.id)?this.path(a.id,b.id).at(-1)!.s:Infinity})))
    }
    for(const via of this.points.keys())for(const row of routes)for(const to of this.points.keys()){
      const distance=row[via].distance+routes[via][to].distance
      if(distance<row[to].distance)row[to]={distance,next:row[via].next}
    }
  }
  towards(from:number,to:number){return this.routes[from][to]}
  path(a:number,b:number,previous=-1):RouteSample[]{
    const path=this.paths.get(a*100+b)
    if(!path)throw Error('Unlinked ground sectors '+a+' → '+b)
    if(previous<0||previous===a||previous===b)return path
    // Keep the approach to a town junction when an arriving column gets
    // new orders. Starting at the next road would cut across the houses.
    const key=(previous+1)*10000+a*100+b,known=this.paths.get(key)
    if(known)return known
    const before=this.path(previous,a),end=before.at(-1)!.s
    if(distSq(sample(before,end-9),sample(path,9))<1){
      this.paths.set(key,path);return path
    }
    // Keep a longer tail for a mixed patrol. Its slowest member can still
    // be several bends back when the leader reaches the next junction.
    const joined:RouteSample[]=[]
    for(const v of before)if(v.s>=end-530&&v.s<end-.1)joined.push({...v,s:v.s-end})
    for(const v of path)joined.push(v)
    this.paths.set(key,joined)
    return joined
  }

  /** Fits a track or foot envelope on dry ground, including the two ends of
   * long vehicles. Width is the body's half width. */
  open(x:number,z:number,r=.41,heading=0,half=0){
    const {island,obstacles}=this
    const h=island.height(x,z)
    if(h<=island.waterline(x,z)+.45||obstacles.at(x,z,r))return false
    if(half>0){
      const a=(half-r)*Math.sin(heading),b=(half-r)*Math.cos(heading)
      const u=x+a,v=z-b,w=x-a,q=z+b
      const front=island.height(u,v),back=island.height(w,q)
      if(front<=island.waterline(u,v)+.45||back<=island.waterline(w,q)+.45||
          Math.abs(front-back)>half*.82||obstacles.at(u,v,r)||obstacles.at(w,q,r))return false
    }
    return true
  }
  fits(p:XZ,kind:UnitKind,heading:number,margin=0){
    const k=kit[kind]
    return this.open(p.x,p.z,k.radius+margin,heading,k.length*.5)
  }

  /** A guard leaving its post may have a solid courtyard between it and
   * the road. Search a small area on foot, only for an obstructed join.
   * Return the furthest reachable bend. Walking still checks every step
   * against moving units and scenery, including newly fallen trees. */
  footDetour(p:XZ,to:XZ,r:number,blocked?:(x:number,z:number)=>boolean){
    const dx=to.x-p.x,dz=to.z-p.z
    const clear=(x:number,z:number)=>{
      const n=Math.ceil(Math.hypot(x,z)/.65)
      if(n>80)return false
      for(let i=1;i<=n;i++){
        const a=p.x+x*i/n,b=p.z+z*i/n
        if(!this.open(a,b,r)||blocked?.(a,b))return false
      }
      return true
    }
    if(clear(dx,dz))return
    const {via,queue}=this
    // Refine the same fixed grid beside a hull. A gap between tracks
    // and masonry may be only one soldier wide, even on a broad road.
    const width=gridWidth,c=width>>1,root=c*width+c,spacing=blocked?1.14:1.6
    via.fill(0);via[root]=root;queue[0]=root
    let tail=1,closest=dx*dx+dz*dz,choice=root
    for(let i=0;i<tail&&closest>1.3;i++){
      const cell=queue[i],x=cell%width,z=Math.floor(cell/width)
      if(!x||!z||x===width-1||z===width-1)continue
      for(let k=0;k<4;k++){
        const id=cell+(k===0?1:k===1?-1:k===2?width:-width)
        if(via[id])continue
        const a=(id%width-c)*spacing,b=(Math.floor(id/width)-c)*spacing
        if(!this.open(p.x+a,p.z+b,r+.24)||blocked?.(p.x+a,p.z+b)){via[id]=-1;continue}
        via[id]=cell;queue[tail++]=id
        const d=(a-dx)**2+(b-dz)**2
        if(d<closest){closest=d;choice=id}
      }
    }
    for(let id=choice;id!==root;id=via[id]){
      const a=(id%width-c)*spacing,b=(Math.floor(id/width)-c)*spacing
      if(clear(a,b))return {x:p.x+a,z:p.z+b}
    }
  }

  /** Search alternating sides of the desired direction before giving up
   * the desired distance. The repeated angles never require map sampling. */
  stand(p:XZ,r:number,bearing:number,radius:number,heading:number,kind?:UnitKind,offRoad=false):XYZ{
    const half=kind?kit[kind].length*.5:0
    const {island,obstacles}=this
    let best=Infinity,bx=p.x,bz=p.z
    const trapped=enclosed(obstacles,p.x,p.z)
    for(let i=0;i<(trapped?80:64);i++){
      const a=bearing+((i%16+1)>>1)*(i%2?.392699:-.392699)
      const d=i<16?r:i<32?r*.67:i<48?r+6:i<64?Math.max(2,r*.31):32
      const x=p.x+d*Math.sin(a),z=p.z-d*Math.cos(a)
      if(enclosed(obstacles,x,z)||!this.open(x,z,radius,heading,half))continue
      const slope=Math.abs(island.height(x+1.5,z)-island.height(x-1.5,z))+
        Math.abs(island.height(x,z+1.5)-island.height(x,z-1.5))
      const weight=slope*2+Math.abs(angle(a-bearing))+.14*Math.abs(d-r)+
        (offRoad&&island.shoulder(x,z)<2?7:0)
      if(weight<best){best=weight;bx=x;bz=z}
      if(weight<.6)break
    }
    return {x:bx,y:island.height(bx,bz),z:bz}
  }

  /** Aligned side offsets narrow at junctions. Fit checks happen on the
   * world colliders again during driving, since trees can be knocked down. */
  lane(path:RouteSample[],s:number,kind:UnitKind){
    const p=sample(path,s,2.08)
    if(!this.fits(p,kind,p.heading,.07))return sample(path,s)
    return p
  }

  /** Sample two longitudinal ends and the sides of each tracked vehicle.
   * Pitch is positive up, roll is positive when the right track is higher. */
  conform(p:BattlePose&{pitch:number,roll:number},kind:UnitKind){
    const {radius:r,length}=kit[kind],f=length*.36
    if(!f){p.y=this.island.height(p.x,p.z);return}
    const a=Math.sin(p.heading),b=Math.cos(p.heading),island=this.island
    const l=island.height(p.x-b*r,p.z-a*r),h=island.height(p.x+b*r,p.z+a*r)
    const front=island.height(p.x+a*f,p.z-b*f),back=island.height(p.x-a*f,p.z+b*f)
    p.pitch=Math.atan((front-back)/(f*2))
    p.roll=Math.atan((h-l)/(r*2))
    p.y=Math.max((front+back+l+h)*.25,island.height(p.x,p.z)-.04)
  }
}
