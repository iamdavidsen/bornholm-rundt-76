import type {XZ} from '../math'
import {distance} from '../math'
import {project, sample,type Projection, type RouteSample} from '../race/line'

export type RoadKind='coast'|'country'|'street'|'main'|'gravel'
type Points=Record<string,[number,number]>
export interface Atlas {
  width:number
  height:number
  nodes: Points
  shore: number[]
  towns: Points
  sites: Points
  edges:{a:string,b:string,width:number,way:number,kind:RoadKind,name:string,p:number[]}[]
}
export interface Road {
  id:number
  a:string
  b:string
  name:string
  kind:RoadKind
  way:number
  width:number
  line:RouteSample[]
  start:number
  length:number
  xmin:number
  xmax:number
  zmin:number
  zmax:number
}
export type Snap=Projection & {road:Road,x:number,z:number}
export type Leg=readonly [way:number,from:string,to:string,reverse?:boolean]
type Link={edge:Road,to:string,forward:boolean}
type Graph=Map<string,Link[]>

function append(list:RouteSample[],p:RouteSample) {
  const end=list[list.length-1], length=end?distance(end,p):0
  if(end && length<.1)return
  list.push({x:p.x,z:p.z,width:p.width,surface:p.surface,s:(end?.s??0)+length})
}
function section(out:RouteSample[],line:RouteSample[],from:number,to:number){
  const a=sample(line,from), b=sample(line,to)
  append(out,a)
  if(from<to)for(let i=a.index+1;i<=b.index;i++)append(out,line[i])
  else for(let i=a.index;i>b.index;i--)append(out,line[i])
  append(out,b)
}
function chain(out:RouteSample[],road:Road,forward:boolean){
  if(forward)for(const p of road.line)append(out,p)
  else for(let j=road.line.length-1;j>=0;j--)append(out,road.line[j])
}
export function subline(line:RouteSample[],from:number,to:number){
  const v:RouteSample[]=[]
  section(v,line,from,to)
  return v
}
export class Network {
  readonly roads:Road[]=[]
  readonly ways:Road[][]=[]
  readonly graph:Graph=new Map()
  readonly towns:Array<XZ & {name:string}>
  readonly coast:XZ[]=[]
  constructor(readonly data:Atlas){
    this.towns=Object.entries(data.towns).map(([name,[x,z]])=>({name,x,z}))
    for(let i=0;i<data.shore.length;i+=2)this.coast.push({x:data.shore[i]*.1,z:data.shore[i+1]*.1})
    for(const {a,b,name,way,kind,width,p} of data.edges){
      const line:RouteSample[]=[]
      let xmin=Infinity,xmax=-Infinity,zmin=Infinity,zmax=-Infinity
      for(let j=0;j<p.length;j+=2){
        const x=p[j]*.01,z=p[j+1]*.01
        xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);zmin=Math.min(zmin,z);zmax=Math.max(zmax,z)
        append(line,{x,z,s:0,width,surface:kind==='gravel'?'gravel':'asphalt'})
      }
      const list=this.ways[way]??=[]
      const prev=list.at(-1)
      const edge:Road={id:this.roads.length,a,b,name,way,kind,width,line,length:line[line.length-1].s,
        start:prev?prev.start+prev.length:0,xmin,xmax,zmin,zmax}
      list.push(edge)
      this.roads.push(edge)
      if(!this.graph.has(a))this.graph.set(a,[])
      if(!this.graph.has(b))this.graph.set(b,[])
      this.graph.get(a)!.push({edge,to:b,forward:true})
      this.graph.get(b)!.push({edge,to:a,forward:false})
    }
  }
  static async load(){
    const r=await fetch('./world/routes.json')
    if(!r.ok)throw new Error('Cannot load the island roads.')
    return new Network(await r.json())
  }
  town(p:XZ){
    let best=this.towns[0], d=Infinity
    for(const t of this.towns){const d2=distance(t,p);if(d2<d){best=t;d=d2}}
    return best
  }
  nearest(x:number,z:number):Snap {
    let best:Snap|undefined
    let d=Infinity
    for(const e of this.roads){
      if(x<e.xmin-d||x>e.xmax+d||z<e.zmin-d||z>e.zmax+d)continue
      const pos=project(e.line,x,z,0,Infinity)
      if(pos.distance<d){
        const p=sample(e.line,pos.s)
        best={road:e,x:p.x,z:p.z,...pos}
        d=pos.distance
      }
    }
    return best!
  }
  /** Walk the authored roads in order, never using a different road as a shortcut. */
  course(legs:readonly Leg[]){
    const out:RouteSample[]=[]
    let last=''
    for(const [way,from,to,reverse] of legs){
      if(last && last!==from)throw new Error('Disconnected course at '+from)
      const a=this.ways[way]
      let key=from
      for(let i=0;i<a.length;i++){
        const edge=a.find(e=>(reverse?e.b:e.a)===key)
        if(!edge)break
        chain(out,edge,!reverse)
        key=reverse?edge.a:edge.b
        if(key===to)break
      }
      if(key!==to)throw new Error('No road '+way+' from '+from+' to '+to)
      last=to
    }
    return out
  }
  /** Dijkstra from both ends of a partially traversed road. The return and outward
   * trips are both possible. A modest dirt penalty keeps GPS instructions fast. */
  navigate(origin:XZ,target:XZ){
    const src=this.nearest(origin.x,origin.z), dst=this.nearest(target.x,target.z)
    const cost=(e:Road)=>e.kind==='gravel'?1.26:e.kind==='street'?1.14:1
    const a=src.road, b=dst.road
    const dist=new Map<string,number>([[a.a,src.s*cost(a)],[a.b,(a.length-src.s)*cost(a)]])
    const prev=new Map<string,{key:string,link:Link}>()
    const unvisited=new Set(this.graph.keys())
    while(unvisited.size){
      let key='',d=Infinity
      for(const q of unvisited){
        const w=dist.get(q)??Infinity
        if(w<d){d=w;key=q}
      }
      if(!key)break
      unvisited.delete(key)
      for(const link of this.graph.get(key)!){
        const total=d+link.edge.length*cost(link.edge)
        if(total<(dist.get(link.to)??Infinity)){
          dist.set(link.to,total)
          prev.set(link.to,{key,link})
        }
      }
    }
    const l=(dist.get(b.a)??Infinity)+cost(b)*dst.s
    const r=(dist.get(b.b)??Infinity)+cost(b)*(b.length-dst.s)
    if(a===b && Math.abs(src.s-dst.s)*cost(a)<=Math.min(l,r))return subline(a.line,src.s,dst.s)
    let key=l<=r?b.a:b.b
    const links:Link[]=[]
    while(prev.has(key)){
      const p=prev.get(key)!
      links.push(p.link);key=p.key
    }
    const route=subline(a.line,src.s,key===a.a?0:a.length)
    for(const link of links.reverse())chain(route,link.edge,link.forward)
    section(route,b.line,l<=r?0:b.length,dst.s)
    return route
  }
}
