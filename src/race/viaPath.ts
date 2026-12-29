import type {XZ} from '../math'
import type {Road,Snap} from '../world/network'
import type {Arc,Path} from './pinRace'

type Anchor={arc:Arc,s:number,extra:number}
interface Stop extends XZ {node?:string; snap:Snap}

/** A pin on a junction can be approached from any of its legal roads.
 * Interior pins have to be crossed on the actual road in either direction. */
export function stopAt(snap:Snap):Stop{
  const {road,s}=snap
  if(Math.min(s,road.length-s)>65)return {x:snap.x,z:snap.z,snap}
  const head=s<road.length*.5
  const p=head?road.line[0]:road.line.at(-1)!
  return {x:p.x,z:p.z,node:head?road.a:road.b,snap}
}
const index=(a:Arc)=>2*a.road.id+Number(!a.forward)
interface State{
  arc:Arc
  previous?:State
  start:number
  rank:number
  cost:number
  score:number
  turn:number
  finish?:number
}

/** Search the whole ordered race, including how each road is entered.
 * Greedy point-to-point routing can strand the field at the second pin
 * with no way out except back through oncoming traffic. */
export function* orderedPaths(arcs:Arc[],starts:Anchor[],targets:Anchor[],stops:Stop[],
  loop:boolean,price:(r:Road)=>number,depth=3):Generator<Path>{
  const marks=arcs.map(a=>{
    const hits:{rank:number,s:number}[]=[]
    for(const [rank,p] of stops.entries()){
      if(p.node){
        if(p.node===(a.forward?a.road.b:a.road.a))hits.push({rank,s:a.road.length})
      }else if(p.snap.road===a.road)hits.push({rank,s:a.forward?p.snap.s:a.road.length-p.snap.s})
    }
    return hits.sort((a,b)=>a.s-b.s)
  })
  const open:State[]=[]
  function push(q:State){
    let lo=0,hi=open.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(open[mid].score>=q.score)lo=mid+1
      else hi=mid
    }
    open.splice(lo,0,q)
  }
  function advance(id:number,rank:number,begin:number,end:number){
    for(const m of marks[id]){
      if(m.s<begin||m.s>end)continue
      if(m.rank!==rank)return -1
      rank++
    }
    return rank
  }
  // Backwards cost to finish the ordered route, ignoring only the ban
  // on revisiting roads. A branch without a legal exit can be pruned
  // before spending the map's frame budget on all its approaches.
  const length=arcs.map(a=>a.road.length*price(a.road))
  const terminal=loop?starts:targets
  const rest=Array.from({length:stops.length+1},()=>new Float64Array(arcs.length).fill(Infinity))
  const changes=marks.flatMap((m,i)=>m.length?[i]:[])
  for(let rank=stops.length;rank>=0;rank--){
    const costs=rest[rank],work:number[]=[]
    function offer(id:number,cost:number){
      if(costs[id]<=cost)return
      costs[id]=cost
      work.push(id)
    }
    for(const to of terminal){
      const id=index(to.arc)
      if(advance(id,rank,0,to.s)===stops.length)offer(id,to.s*price(to.arc.road)+(loop?0:2*to.extra))
    }
    for(const id of changes){
      const stage=advance(id,rank,0,Infinity)
      if(stage<0)continue
      for(const {arc,turn} of arcs[id].next)
        offer(id,length[id]+47*turn*turn+rest[stage][index(arc)])
    }
    // The graph stores each road as two opposite arcs. Reversing
    // both arcs of a transition preserves its allowed turn angle.
    for(let i=0;i<work.length;i++){
      const id=work[i]
      for(const {arc,turn} of arcs[id^1].next){
        const prev=index(arc)^1
        if(marks[prev].length===0)offer(prev,length[prev]+47*turn*turn+costs[id])
      }
    }
  }
  // Keep alternative histories at a junction, but bound work for
  // impossible requests which would need the same town twice.
  const done=new Uint8Array(arcs.length*rest.length*starts.length)
  const slot=(id:number,rank:number,start:number)=>((start*rest.length+rank)*arcs.length)+id
  function enter(arc:Arc,start:number,turn:number,previous?:State){
    const first=starts[start],begin=previous?0:first.s
    const base=previous?previous.cost+47*turn*turn:first.extra
    const id=index(arc),rank=previous?.rank??0,unit=price(arc.road)
    const close=!!previous&&arc===first.arc
    if(!close){
      const node=arc.forward?arc.road.a:arc.road.b
      for(let t=previous;t;t=t.previous){
        if(t.arc.road===arc.road)return
        if(!loop&&!t.previous&&first.s>=105)continue
        if(node===(t.arc.forward?t.arc.road.a:t.arc.road.b))return
      }
    }
    function finish(s:number,extra:number){
      if(s<begin||advance(id,rank,begin,s)!==stops.length)return
      const cost=base+(s-begin)*unit+extra
      push({arc,previous,start,rank,cost,score:cost,turn,finish:s})
    }
    if(loop){
      if(close)finish(first.s,0)
    }else{
      for(const to of targets)if(arc===to.arc&&(!close||to.s<first.s-150))finish(to.s,2*to.extra)
    }
    if(close)return
    const stage=advance(id,rank,begin,arc.road.length)
    if(stage<0||done[slot(id,stage,start)]>=depth)return
    const cost=base+(arc.road.length-begin)*unit
    let score=Infinity
    for(const edge of arc.next)
      score=Math.min(score,cost+47*edge.turn**2+rest[stage][index(edge.arc)])
    if(score===Infinity)return
    push({arc,previous,start,rank:stage,cost,score,turn})
  }
  starts.forEach((start,i)=>enter(start.arc,i,0))
  while(open.length){
    const t=open.pop()!
    if(t.finish!==undefined){
      const begin=starts[t.start].s,end=t.finish,legs:Arc[]=[]
      let length=end-t.arc.road.length-begin,narrowest=Infinity,sharpest=0
      for(let p:State|undefined=t;p;p=p.previous){
        length+=p.arc.road.length
        sharpest=Math.max(sharpest,p.turn)
        narrowest=Math.min(narrowest,p.arc.road.width)
        legs.push(p.arc)
      }
      yield {legs:legs.reverse(),begin,end,cost:t.cost,length,sharpest,narrowest}
      continue
    }
    if(done[slot(index(t.arc),t.rank,t.start)]++>=depth)continue
    for(const {arc,turn} of t.arc.next)enter(arc,t.start,turn,t)
  }
}
