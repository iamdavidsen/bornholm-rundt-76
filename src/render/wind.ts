import {uniform} from 'three/tsl'
import {clamp} from '../math'

/** One island wind. Integrate time instead of multiplying the clock by
 * wind speed, so a change of weather never jumps to a new wave phase. */
export const gust=uniform(1)
export const windPhase=uniform(0)
let last=0
export function updateWind(time:number,wind:number){
  const dt=clamp(time-last,0,.1)
  last=time
  windPhase.value+=dt*(.53+wind*1.93)
  const t=windPhase.value
  gust.value=(.42+1.86*wind)*(.942+.115*Math.sin(t*.548)+.069*Math.sin(t*1.387))
}
