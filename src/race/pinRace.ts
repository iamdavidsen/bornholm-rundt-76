import {angle,distance,type XZ} from '../math'
import {subline,type Network,type Road,type Snap} from '../world/network'
import type {Obstacles} from '../world/obstacles'
import type {Island} from '../world/terrain'
import {sample,type RoutePoint,type RouteSample} from './line'

export const grids=[2,6,10,20] as const
export type PinField=typeof grids[number]
export type PinStyle='quick'|'scenic'
export interface PinRoute {
  style:PinStyle
  line:RouteSample[]
  length:number
  marker:RoutePoint
  finish:RoutePoint
  maxField:PinField
  /** Length on loose surfaces, in metres. */
  gravel:number
  from:string
  to:string
}
export interface PinRoutes {
  quick?:PinRoute
  scenic?:PinRoute
  reason?:'near'|'unsafe'
}

// A node alone is insufficient as a search state. Arriving at a junction
// on a different road can turn a hairpin into a straight run through it.
interface Arc {
  road:Road
  forward:boolean
  next:{arc:Arc,turn:number}[]
}
interface Label {
  arc:Arc
  previous?:Label
  begin:number
  cost:number
}
interface Path {
  legs:Arc[]
  begin:number
  end:number
  cost:number
  length:number
  sharpest:number
  narrowest:number
}
const graphs=new WeakMap<Network,Arc[]>()
const quickCost={main:1,coast:1.025,country:1.09,street:1.28,gravel:1.34}
const scenicCost={main:1.1,coast:.71,country:.87,street:1.06,gravel:.92}

function heading(a:Arc,s:number){
  const p=sample(a.road.line,a.forward?s:a.road.length-s)
  return p.heading+(a.forward?0:Math.PI)
}

function graph(net:Network){
  const existing=graphs.get(net)
  if(existing)return existing
  const arcs:Arc[]=net.roads.flatMap(road=>[true,false].map(forward=>({road,forward,next:[]})))
  for(const a of arcs){
    const l=a.road.length
    for(const exit of net.graph.get(a.forward?a.road.b:a.road.a)!){
      if(exit.edge===a.road)continue
      const b=arcs[2*exit.edge.id+Number(!exit.forward)]
      const turn=Math.abs(angle(heading(b,0)-heading(a,l)))
      const sweep=Math.abs(angle(heading(b,12)-heading(a,l-12)))
      if(turn<2&&sweep<2.1)a.next.push({arc:b,turn})
    }
  }
  graphs.set(net,arcs)
  return arcs
}

/** Close to a junction, allow the grid or line to be on an adjoining road.
 * This avoids a tiny first leg, or a switchback metres before the finish. */
function anchors(net:Network,arcs:Arc[],snap:Snap,finish:boolean){
  const list:{arc:Arc,s:number,extra:number}[]=[]
  for(const forward of [true,false]){
    const arc=arcs[2*snap.road.id+Number(!forward)]
    const s=forward?snap.s:snap.road.length-snap.s
    list.push({arc,s,extra:0})
    if(s>96)continue
    for(const edge of net.graph.get(forward?snap.road.a:snap.road.b)!){
      if(edge.edge===snap.road)continue
      const next=arcs[2*edge.edge.id+Number(edge.forward===finish)]
      list.push({arc:next,s:finish?next.road.length:0,extra:s})
    }
  }
  return list
}

function search(net:Network,src:Snap,dst:Snap,yaw:number|undefined,duel:boolean,used?:Set<Road>,penalty=1){
  const arcs=graph(net)
  const prices=(e:Road)=>used?scenicCost[e.kind]*(used.has(e)?penalty:1):quickCost[e.kind]
  const targets=anchors(net,arcs,dst,true)
  const labels=new Map<Arc,Label>(),open=new Set<Arc>(),paths:Path[]=[]
  function offer(arc:Arc,begin:number,cost:number,previous?:Label){
    const old=labels.get(arc)
    if(old&&old.cost<=cost)return
    // With turn restrictions, an unconstrained shortest path can go round
    // a block, then return down the same road into the oncoming field.
    // Reject it before it can replace a legitimate approach to this road.
    const node=arc.forward?arc.road.a:arc.road.b
    for(let t=previous;t;t=t.previous){
      if(t.arc.road===arc.road)return
      // The untraversed end behind a partial first leg is not a junction
      // on this course. Require clearance from the starting grid instead.
      if((t.previous||t.begin<60)&&(t.arc.forward?t.arc.road.a:t.arc.road.b)===node)return
    }
    labels.set(arc,{arc,begin,cost,previous})
    open.add(arc)
  }
  for(const {arc,s,extra} of anchors(net,arcs,src,false)){
    const align=yaw===undefined?0:14*(1-Math.cos(heading(arc,s)-yaw))
    // A map pin can legitimately point back down the road. An invitation
    // to race a car you're following must launch in the same direction.
    if(duel&&(align>6||extra>18))continue
    offer(arc,s,extra*2+align+(arc.road.length-s)*prices(arc.road))
  }
  while(open.size){
    let best:Label|undefined
    for(const arc of open){
      const label=labels.get(arc)!
      if(!best||label.cost<best.cost)best=label
    }
    const last=best!,a=last.arc
    open.delete(a)
    for(const target of targets){
      if(a!==target.arc||target.s<=last.begin)continue
      const legs:Arc[]=[]
      let sharpest=0,narrowest=Infinity,length=target.s-a.road.length,begin=0
      for(let t:Label|undefined=last;t;t=t.previous){
        begin=t.begin
        length+=t.arc.road.length-begin
        narrowest=Math.min(narrowest,t.arc.road.width)
        if(t.previous)sharpest=Math.max(sharpest,Math.abs(angle(heading(t.arc,0)-
          heading(t.previous.arc,t.previous.arc.road.length))))
        legs.push(t.arc)
      }
      const cost=last.cost-(a.road.length-target.s)*prices(a.road)+target.extra*2
      paths.push({legs:legs.reverse(),begin,end:target.s,cost,length,sharpest,narrowest})
    }
    for(const next of a.next){
      const e=next.arc.road
      offer(next.arc,0,last.cost+e.length*prices(e)+47*next.turn**2,last)
    }
  }
  return paths.sort((a,b)=>a.cost-b.cost)
}

function join(path:Path){
  const line:RouteSample[]=[]
  let start=0
  for(const {road,forward} of path.legs){
    for(let i=line.length?1:0;i<road.line.length;i++){
      const p=road.line[forward?i:road.line.length-1-i]
      line.push({x:p.x,z:p.z,width:p.width,surface:p.surface,s:start+(forward?p.s:road.length-p.s)})
    }
    start+=road.length
  }
  return line
}

// RaceDay places a 0.83 m wide tower on each shoulder. Verify both posts
// and the whole carriageway, including the offset cars on the starting grid.
function gantry(island:Island,obstacles:Obstacles,p:RoutePoint){
  const r=p.width*.5+.81,dx=r*Math.cos(p.heading),dz=r*Math.sin(p.heading)
  const y=island.height(p.x,p.z)
  for(const side of [-1,1]){
    const x=p.x+side*dx,z=p.z+side*dz,h=island.height(x,z)
    if(h<island.waterline(x,z)+.1||Math.abs(h-y)>.85||obstacles.at(x,z,.65))return false
  }
  return true
}

function finishAt(line:RouteSample[],path:Path,dst:Snap,island:Island,obstacles:Obstacles){
  const total=line.at(-1)!.s
  const entry=total-path.legs.at(-1)!.road.length
  for(let i=0;i<=44;i++){
    const s=entry+path.end+Math.ceil(i*.5)*(i%2?-4:4)
    if(s<entry+18||s>total-22||s<Math.max(510,path.begin+415))continue
    const p=sample(line,s)
    if(distance(p,dst)>92)continue
    if(Math.abs(angle(sample(line,s-26).heading-p.heading))>.48||
       Math.abs(angle(sample(line,s+18).heading-p.heading))>.36)continue
    if(gantry(island,obstacles,p))return s
  }
}

function gridAt(line:RouteSample[],path:Path,src:Snap,end:number,island:Island,obstacles:Obstacles,duel:boolean){
  let best=Infinity,begin=0,maxField:PinField=2
  // A roadside challenge only needs two slots. Keep the driver's slot as
  // close as possible to the spot where they accepted the challenge.
  const offset=duel?3:10
  const approach=duel?heading(path.legs[0],path.begin):0
  for(let i=0;i<=48;i++){
    const s=path.begin-offset+Math.ceil(i*.5)*(i%2?4:-4)
    if(s<8||end-s<500||distance(sample(line,s),src)>98)continue
    const start=sample(line,s)
    if(duel&&Math.cos(approach-start.heading)<.62)continue
    let side=0
    for(const field of grids){
      if(duel&&field>2)break
      if(field===20&&(end-s<2400||path.narrowest<9.3||path.sharpest>1.55||start.width<10.1))break
      if(field===10&&(end-s<1050||path.sharpest>1.81||start.width<9.2))break
      if(field===6&&start.width<7.9)break
      const front=3+(field-1)*3.94
      const arch=front+(field===2?12.42:6.96)
      let clear=true
      for(;side<=arch+(field===2?21:36);side+=4){
        const p=sample(line,s+side)
        if(Math.abs(angle(p.heading-start.heading))>(field===2?.77:.57)||
           Math.abs(angle(sample(line,s+side+6).heading-p.heading))>(field===2?.23:.2)||
           Math.abs(island.height(p.x,p.z)-island.height(start.x,start.z))>.17*side+.16){
          clear=false
          break
        }
      }
      if(!clear||!gantry(island,obstacles,sample(line,s+arch)))break
      const cost=Math.abs(s+offset-path.begin)+(duel?0:field===2?110:field===6?42:field===10?22:0)
      if(cost<best){best=cost;begin=s;maxField=field}
    }
    if(best===0)break
  }
  if(best<Infinity)return {begin,maxField}
}

// On stretches of Kystvejen with continuous guardrail, reserve space for
// the towers inside the rail. Taper the usable race width for the drivers.
function shoulder(line:RouteSample[],centre:number){
  for(const p of line){
    const reserve=Math.max(0,2.25-.04*Math.max(0,Math.abs(p.s-centre)-140))
    p.width=Math.min(p.width,Math.max(7.5,p.width-reserve))
  }
}

function build(net:Network,island:Island,obstacles:Obstacles,src:Snap,dst:Snap,path:Path,style:PinStyle,duel=false):PinRoute|undefined{
  const road=join(path)
  let end=finishAt(road,path,dst,island,obstacles)
  if(end===undefined){
    shoulder(road,path.begin+path.length)
    end=finishAt(road,path,dst,island,obstacles)
  }
  if(end===undefined)return
  let grid=gridAt(road,path,src,end,island,obstacles,duel)
  if(!grid||duel&&Math.abs(grid.begin-path.begin)>32){
    shoulder(road,path.begin+45)
    grid=gridAt(road,path,src,end,island,obstacles,duel)
  }
  if(!grid)return
  const line=subline(road,grid.begin,end)
  const length=line.at(-1)!.s
  if(length<500)return
  let gravel=0
  for(let i=0;i<line.length;i++){
    const p=line[i]
    if(obstacles.at(p.x,p.z,3.2)||island.height(p.x,p.z)<island.waterline(p.x,p.z)+.4)return
    if(i&&p.surface==='gravel')gravel+=p.s-line[i-1].s
  }
  const marker=sample(line,0),finish=sample(line,length)
  return {style,line,length,marker,finish,maxField:grid.maxField,gravel,
    from:net.town(marker).name,to:net.town(finish).name}
}

/** Plan on demand, independent of the career, current weather or random state. */
export function pinRoutes(net:Network,island:Island,obstacles:Obstacles,
                          origin:XZ & {heading?:number},target:XZ,mode:'all'|'duel'='all'):PinRoutes{
  if(![origin.x,origin.z,target.x,target.z].every(Number.isFinite))return {reason:'unsafe'}
  const src=net.nearest(origin.x,origin.z),dst=net.nearest(target.x,target.z)
  if(distance(src,dst)<240)return {reason:'near'}
  const routes=search(net,src,dst,origin.heading,mode==='duel')
  if(routes.length&&routes[0].length<500)return {reason:'near'}
  for(const path of routes){
    const quick=build(net,island,obstacles,src,dst,path,'quick',mode==='duel')
    if(!quick)continue
    if(mode==='duel')return {quick}
    // Price roads used by the direct course higher for a second search.
    // A real alternative must replace a substantial stretch in both directions.
    const used=new Set(path.legs.map(l=>l.road))
    const seen=new Set<string>()
    for(const penalty of [1.75,2.4,4]){
      for(const alt of search(net,src,dst,origin.heading,false,used,penalty)){
        if(alt.length<path.length*.95||alt.length>Math.min(path.length*2.35,path.length*1.72+650))continue
        const ids=alt.legs.map(l=>l.road.id).join(',')
        if(seen.has(ids))continue
        seen.add(ids)
        let shared=0
        for(const [i,l] of alt.legs.entries()){
          if(used.has(l.road))shared+=l.road.length-(i===0?alt.begin:0)-
            (i===alt.legs.length-1?l.road.length-alt.end:0)
        }
        if(Math.min(path.length,alt.length)-shared<Math.max(300,path.length*.23))continue
        const scenic=build(net,island,obstacles,src,dst,alt,'scenic')
        if(scenic&&scenic.length>quick.length)return {quick,scenic}
      }
    }
    return {quick}
  }
  return {reason:'unsafe'}
}
