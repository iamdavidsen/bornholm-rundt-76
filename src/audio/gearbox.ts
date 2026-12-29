import type { Car } from '../drive/physics'
import {clamp,sat} from '../math'
import {dryClips} from './bank'
import {filter,gain,type Banks} from './voices'

/** Output shaft speed expressed as a fraction of redline in the current
 * gear. Read the actual driven hubs, also available on the replay tape. */
export function shaftSpeed(car:Car){
  if(!car.gear)return 0
  const {split,radius,gears}=car.spec
  const link=split+(1-split)*(1-sat(car.handbrake))
  if(!link)return 0
  const share=split/link
  const [fl,fr,rl,rr]=car.wheels
  const axle=((fl.omega+fr.omega)*share+(rl.omega+rr.omega)*(1-share))*.5
  const limit=car.gear>0?gears[car.gear-1]:car.body==='sprint'?-36:-43
  return axle*radius*3.6/limit
}

/** A locked axle doesn't need a full intake blip on the way down. */
export function blipDemand(car:Car) {
  if(car.shiftTime<=0||car.gear<1)return 0
  return sat((shaftSpeed(car)-car.rpm/car.spec.redline)/.129)
}

/** A light, short-throw linkage answers higher and faster than the
 * long lever and heavy casing on the pickup. */
export function selectorPitch(car:Car){
  const {setup,mass}=car.spec
  return (.168/(setup?.shift??.168))**.54*(1160/mass)**.32
}

/** A short cut of the film's steel friction, tuned to the shafts coming
 * together. Follow the actual clutch window. Only one transient for the
 * featured gearbox, with no background reader or extra download. */
export function engage(bus:AudioNode,banks:Banks,car:Car,at:number,
  rate:number,scale:number,strength:number,variation:number) {
  if(!car.shiftTime||strength<.02)return
  const ctx=bus.context
  const [start,count]=dryClips.scrape
  const on=at+.4*car.shiftTime/scale
  const duration=clamp((.033+.34*car.shiftTime)/scale,.032,.17)
  const pitch=clamp(.81*rate,.36,1.58)
  const offset=start/32000+.055+variation*(count/32000-.14-duration*pitch)
  const band=filter(bus,clamp((720+1370*sat(shaftSpeed(car)))*rate,320,4800),'bandpass',.72)
  const level=gain(band,0)
  level.gain.setValueAtTime(0,on)
  level.gain.linearRampToValueAtTime(strength,on+.005)
  level.gain.linearRampToValueAtTime(strength*.58,on+.38*duration)
  level.gain.exponentialRampToValueAtTime(.00001,on+duration)
  const source=ctx.createBufferSource()
  source.buffer=banks[0]
  source.playbackRate.value=pitch
  source.connect(level)
  source.start(on,offset,(duration+.005)*pitch)
}
