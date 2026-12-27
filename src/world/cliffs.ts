import {sample,type RouteSample} from '../race/line'
import type {Network} from './network'

/** These are also the stations read by the offline film-surface baker. */
export interface Cut {
  line:RouteSample[]
  start:number
  end:number
  side:number
  rise:number
  quarry:boolean
}
export function cuttings(net:Network):Cut[]{
  const quarry=net.course([[12,'vstop','vangby']])
  const coast=net.course([[0,'hammer','vangby']])
  const cuts:Cut[]=[]
  function cut(line:RouteSample[],start:number,end:number,side:number,rise:number){
    cuts.push({line,start,end,side,rise,quarry:line===quarry})
  }
  cut(quarry,54,270,-1,12)
  cut(quarry,363,529,1,7.9)
  cut(quarry,419,595,-1,8.5)
  cut(coast,211,329,-1,8)
  cut(coast,650,760,-1,12)
  cut(coast,861,1007,-1,9.5)
  cut(coast,1090,1186,-1,9.5)
  return cuts
}

/** Use the tangent across several survey samples. A single polyline segment
 * would cause the upper rim to take little sideways steps on every bend. */
export function section(cut:Cut,s:number){
  const {line,side}=cut
  const p=sample(line,s),a=sample(line,s-4),b=sample(line,s+4)
  const angle=Math.atan2(b.x-a.x,a.z-b.z)
  const dx=side*Math.cos(angle),dz=side*Math.sin(angle)
  const x=p.x+dx*p.width*.5,z=p.z+dz*p.width*.5
  const foot=5.59+.42*Math.sin(s*.097+side)+.25*Math.sin(s*.217)
  return {x,z,dx,dz,angle,foot}
}
