import {damp,ease,sat} from '../math'
import type {Car} from './physics'

interface Runner {car:Car,hiddenFor:number,finish:number}

/** Aerodynamic shelter in the velocity frame of the car ahead. The wake
 * spreads a little with distance and decays over a few car lengths. A
 * square-backed truck displaces more air than a little two-door sprint. */
function shelter(car:Car,leader:Car){
  const dx=leader.x-car.x,dz=leader.z-car.z
  if(dx*dx+dz*dz>50**2||!leader.grounded||leader.forwardSpeed<16||
     leader.forwardSpeed<leader.speed*.94)return 0
  const x=leader.vx/leader.speed,z=leader.vz/leader.speed
  const along=dx*x+dz*z
  const gap=along-(car.spec.length+leader.spec.length)*.5
  if(gap<0||gap>=44)return 0
  const across=Math.abs(dx*z-dz*x)
  const width=leader.spec.width*.5+car.spec.width*.4+.022*gap
  if(across>=width)return 0
  const alignment=(car.vx*x+car.vz*z)/car.speed
  if(alignment<=.945)return 0
  // Follow the slope so two cars on a climb still share the same air.
  const rise=Math.abs(leader.y-car.y-along*(car.pitch+leader.pitch)*.5)
  const height=1.35+.05*gap
  if(rise>=height)return 0
  const speed=Math.min(car.speed,leader.speed)
  const reach=30+14*ease((speed-23)/22)
  const body=sat(.58+.315*leader.spec.cdA)
  return body*ease((speed-16)/18)*ease(1-gap/reach)*ease((alignment-.945)/.052)*
    ease((1-across/width)/.88)*ease((1-rise/height)/.73)
}

/** Call once before integrating any chassis. Both drivers and AI use the
 * strongest single wake. Cars returning under ghost protection are excluded. */
export function updateTow(field:readonly Runner[],dt:number){
  for(const entry of field){
    const c=entry.car
    if(entry.finish||entry.hiddenFor>0||!c.grounded||c.forwardSpeed<16||
       c.forwardSpeed<c.speed*.94){
      c.tow=0
      continue
    }
    let best=0
    for(const lead of field){
      if(lead===entry||lead.finish||lead.hiddenFor>0)continue
      best=Math.max(best,shelter(c,lead.car))
    }
    if(!best&&c.tow<.0001)c.tow=0
    else c.tow=damp(c.tow,best,best>c.tow?6.2:11,dt)
  }
}
