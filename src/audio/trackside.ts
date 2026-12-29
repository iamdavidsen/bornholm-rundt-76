import type { Car } from '../drive/physics'
import type { Listener } from '../race/airspace'
import { clamp, ease, sat } from '../math'
import { soundSpeed } from './acoustics'
import { Layer, gain, move, type Banks, type Stage } from './voices'

/** Replay camera motion, measured in metres per race second. */
export type CameraEar = Listener & {vy?: number, tripod?: boolean, tripodHeading?: number, cockpit?: boolean}
type Source = Pick<Car, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>

/** The stereo pair stays on its stand as a long lens pans past. */
export function micHeading(ear:CameraEar, heading=ear.heading) {
  return ear.tripod ? ear.tripodHeading ?? heading : heading
}

/** Keep crank bands recognisable in slow motion and fast-forward. */
export const tapePitch=(rate:number)=>clamp(rate,.25,3)**(rate<1?.67:.26)

/** Where was the car when the sound arriving at this camera set out?
 * For the short path to a roadside mic, use the local tangent. Solving
 * |r - v t| = c t also works immediately after seeking to a new shot,
 * without carrying position samples over from the previous camera. */
export function trackside(ear: CameraEar, car: Source, rate: number) {
  const {vx,vy,vz}=car
  const x=car.x-ear.x, y=car.y+.55-ear.y, z=car.z-ear.z
  const d2=x*x+y*y+z*z, dot=x*vx+y*vy+z*vz
  const gap=Math.max(1,soundSpeed**2-vx*vx-vy*vy-vz*vz)
  const delay=d2/(Math.sqrt(dot*dot+gap*d2)+dot||1)
  const distance=Math.max(.5,delay*soundSpeed)
  const dx=(x-vx*delay)/distance, dy=(y-vy*delay)/distance, dz=(z-vz*delay)/distance
  const source=vx*dx+vy*dy+vz*dz, listener=ear.vx*dx+(ear.vy??0)*dy+ear.vz*dz
  const heading=micHeading(ear),c=Math.cos(heading),s=Math.sin(heading)
  // A camera tracking the car has no Doppler shift even at top speed.
  const factor=clamp((soundSpeed+listener)/Math.max(1,soundSpeed+source),.72,1.37)
  const speed=tapePitch(rate)
  return {distance, right:dx*c+dz*s, front:dx*s-dz*c, receding:source-listener,
    factor:factor*speed, speed, delay}
}

/** A distant overhead shot still carries the lead engine. Thin out the
 * chasing pack first, then leave room for the sound of the island. */
export function trackLevel(distance: number, hero: boolean) {
  if(hero)return 1.09/(1+(distance/24)**1.39)**.62
  return .69*(1-ease((distance-75)/63))/(1+(distance/16)**1.46)**.73
}

/** Open-air stereo ambience. There is no windscreen, cabin resonance
 * or road rumble from the driver's seat at the trackside microphone. */
export class TracksideAir {
  private readonly bus: GainNode
  private readonly wind: Layer
  private readonly wash: Layer
  constructor(stage: Stage, private banks: Banks, at: number) {
    this.bus=gain(stage.world,1)
    this.wind=new Layer(banks,'wind',this.bus,at,.83,.31)
    this.wash=new Layer(banks,'downfall',this.bus,at,banks[2]?1:.81,.17)
  }
  update(at: number, car: Car, ear: CameraEar) {
    const height=ease((ear.y-car.y-7)/40)
    const pace=sat(Math.hypot(ear.vx,ear.vz)/62)
    let rain=0
    for (const w of car.wheels) rain+=w.rain*.25
    this.wind.set(at,.036+.051*height+.049*pace,.82+.17*pace,.12)
    this.wash.set(at,(this.banks[2]?.123:.094)*sat(rain)**.73,undefined,.092)
  }
  stop(at:number){
    move(this.bus.gain,0,at,.012)
    this.wind.stop(at+.12)
    this.wash.stop(at+.12)
  }
}
