import type {Event as RaceEvent} from '../race/events'
import {sample} from '../race/line'

/** One true lap, north up. Route geometry stays independent of the GPS
 * zoom level. A filled pip is the start and an open ring is the finish. */
export function routeBadge(event:RaceEvent){
  const pts=Array.from({length:193},(_,i)=>sample(event.line,event.lapLength*i/192))
  const xs=pts.map(p=>p.x),zs=pts.map(p=>p.z)
  const x=Math.min(...xs),z=Math.min(...zs)
  const w=Math.max(...xs)-x,h=Math.max(...zs)-z
  const factor=Math.min(78/Math.max(1,w),48/Math.max(1,h))
  const path=pts.map(p=>[(50+(p.x-x-w/2)*factor).toFixed(1),(35+(p.z-z-h/2)*factor).toFixed(1)])
  const [sx,sy]=path[0],[ex,ey]=path.at(-1)!
  return `<svg class="route-badge" viewBox="0 0 100 70" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M${path.join(' ')}" stroke-linecap="round" stroke-linejoin="round" stroke-width="4"/>
    <circle cx="${sx}" cy="${sy}" r="6" fill="currentColor" stroke="#092130" stroke-width="1.5"/>
    ${event.laps?'':`<circle cx="${ex}" cy="${ey}" r="5.1" fill="#092130" stroke-width="3"/>`}</svg>`
}
