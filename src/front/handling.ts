import {clamp} from '../math'

/** Shoulder travel where the marksman optic is seated against the eye.
 * The remaining motion brings the etched reticle into focus. */
export const scopeSeat=.72

/** A pump reload runs on one clock for the magazine, hand and audio. */
export const tube={
  start:.16,cycle:.333,finish:.247,
  duration(rounds:number){return this.start+this.cycle*rounds+this.finish},
  rounds(duration:number){return clamp(Math.round((duration-this.start-this.finish)/this.cycle),1,8)},
  progress(seconds:number){return Math.max(0,(seconds-this.start)/this.cycle)}
}

/** Angular displacement and speed about one axis. A shot moves the
 * sight immediately, peaks a few ticks later, then settles without an
 * oscillation. Exact critically damped integration at any step length. */
export class KickAxis {
  offset=0
  private speed=0
  clear(){
    this.offset=this.speed=0
  }
  impulse(amount:number,rate:number){
    this.offset+=amount*.63
    this.speed+=amount*rate*1.35
  }
  settle(rate:number,dt:number){
    if(!this.speed&&!this.offset)return
    const b=this.speed+rate*this.offset,e=Math.exp(-rate*dt)
    this.offset=(this.offset+b*dt)*e
    this.speed=(this.speed-b*rate*dt)*e
    if(Math.abs(this.speed)+Math.abs(this.offset)<1e-6)this.clear()
  }
  /** Paying down existing lift by hand must also cancel the matching
   * spring return. Only the excess input moves the resting point. */
  counter(motion:number){
    if(motion*this.offset>=0)return motion
    const paid=Math.sign(this.offset)*Math.min(Math.abs(this.offset),Math.abs(motion))
    this.speed*=1-paid/this.offset
    this.offset-=paid
    return motion+paid
  }
}
