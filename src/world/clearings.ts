import {airfield} from './airfield'
import {distance,mix} from '../math'
import {makeEvents} from '../race/events'
import type {Network} from './network'

type Reserved=(x:number,z:number)=>boolean
const cache=new WeakMap<Network,Reserved>()

/** Keep structures and trees out of cross-country races and the airfield.
 * Crop cover, ground height, traction and the road network are untouched. */
export function fieldClearings(net:Network):Reserved{
  const existing=cache.get(net)
  if(existing)return existing
  const cells=new Map<number,{x:number,z:number,r2:number}[]>()
  function mark(x:number,z:number,r:number){
    const p={x,z,r2:r*r}
    for(let i=(x-r)>>5;i<=(x+r)>>5;i++)for(let j=(z-r)>>5;j<=(z+r)>>5;j++){
      const k=i+j*1024
      let list=cells.get(k)
      if(!list)cells.set(k,list=[])
      list.push(p)
    }
  }
  for(const event of makeEvents(net)){
    if(event.kind!=='cross')continue
    for(const p of event.line)mark(p.x,p.z,p.width*.5+3.75)
    // A driver looking at the next gate can take a tighter line through
    // a sweeper. Leave space here for a pair of cars, too.
    let prev=event.marker
    for(const gate of event.gates){
      const n=Math.ceil(distance(prev,gate)/3)
      for(let j=1;j<n;j++)mark(mix(prev.x,gate.x,j/n),mix(prev.z,gate.z,j/n),6)
      prev=gate
    }
  }
  const contains:Reserved=(x,z)=>{
    if(airfield.contains(x,z))return true
    const points=cells.get((x>>5)+(z>>5)*1024)
    if(points)for(const p of points)if((x-p.x)**2+(z-p.z)**2<p.r2)return true
    return false
  }
  cache.set(net,contains)
  return contains
}
