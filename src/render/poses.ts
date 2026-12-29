import type {Car} from '../drive/physics'
import type {Corner} from '../drive/wheel'
import type {VehicleSpec} from './vehicles'
import type {Island} from '../world/terrain'
import {seatWheels} from './suspension'
import {angle,mix,sat} from '../math'

/** One stable render identity per physical car. A 60 Hz display rounding
 * timestamps to tenths of milliseconds can receive 1, 3, 2 physics steps
 * instead of 2, 2, 2. Interpolate the last two completed solver states at
 * the actual presentation time. Camera, tyres, body, spray, lights and
 * contacts share the same sample. No writes back to the solver. */
const chassis=['x','y','z','pitch','roll','steer','speed','forwardSpeed','yawRate','slip','tow'] as const
const wheel=['x','y','z','spin','steer','offset'] as const
function clone<T extends object>(source:T):T{
  return Object.assign(Object.create(Object.getPrototypeOf(source)),source)
}
class History{
  readonly pose:Car
  private readonly rig:{wheels:Corner[]}
  private readonly states=new Float64Array(chassis.length+1+4*wheel.length)
  stamp=-1
  constructor(car:Car){
    this.rig={wheels:car.wheels.map(clone)}
    this.pose=Object.assign(clone(car),this.rig)
  }
  save(car:Car,stamp:number){
    this.stamp=stamp
    const a=this.states
    let i=0
    for(const k of chassis)a[i++]=car[k]
    a[i++]=car.heading
    for(const w of car.wheels)for(const k of wheel)a[i++]=w[k]
  }
  sample(car:Car,alpha:number,stamp:number){
    const p=this.pose,a=this.states
    // Recovery, teleport, late culling entry, or a fresh race grid.
    const blend=this.stamp===stamp&&Math.abs(car.x-a[0])+Math.abs(car.z-a[2])<2.8&&
      Math.abs(car.y-a[1])<1.6&&Math.abs(angle(car.heading-a[chassis.length]))<.31
    Object.assign(p,car,this.rig)
    let i=0
    if(blend){
      for(const k of chassis)p[k]=mix(a[i++],car[k],alpha)
      p.heading=car.heading-(1-alpha)*angle(car.heading-a[i++])
    }
    for(let j=0;j<4;j++){
      const src=car.wheels[j],w=Object.assign(this.rig.wheels[j],src)
      if(blend)for(const k of wheel)w[k]=mix(a[i++],src[k],alpha)
    }
    return p
  }
}

export class RenderPoses{
  constructor(private road?:Pick<Island,'height'>){}
  private readonly history=new WeakMap<Car,History>()
  private stamp=0
  private alpha=0
  private generation=-1
  private get(car:Car){
    let h=this.history.get(car)
    if(!h)this.history.set(car,h=new History(car))
    return h
  }
  /** Just before the last solver step this frame. */
  remember(player:Car,rivals:readonly {car:Car}[],generation:number){
    this.stamp++
    this.generation=generation
    this.get(player).save(player,this.stamp)
    for(const {car} of rivals)if(car!==player)this.get(car).save(car,this.stamp)
  }
  present(fraction:number,generation:number){
    if(this.generation!==generation){this.stamp++;this.generation=generation}
    this.alpha=sat(fraction)
  }
  view(car:Car,spec?:VehicleSpec){
    const pose=this.get(car).sample(car,this.alpha,this.stamp)
    if(this.road&&spec)seatWheels(pose,this.road,spec.wheels)
    return pose
  }
}
