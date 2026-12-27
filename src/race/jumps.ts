import type {Career} from '../profile'
import {FIXED_DT as dt,type Car} from '../drive/physics'

/** Tape measure for free roam and the airfield. The suspension solver supplies
 * lift-off and touchdown. Wait for the landing to settle before crediting it,
 * so skips cannot join two jumps and resetting mid-air never pays. */
export class Jumps {
  private ready=0
  private settling=0
  private valid=false
  metres=0
  seconds=0
  visible=0
  status:'flight'|'landing'|'test'|'jump'|'best'|'car'='flight'
  bonus=0
  clear(){
    this.ready=this.settling=this.visible=this.metres=this.seconds=this.bonus=0
    this.valid=false
    this.status='flight'
  }
  tick(c:Car,dry:number,career:Career|null){
    if(this.visible>0)this.visible=Math.max(0,this.visible-dt)
    const clean=dry>.1&&c.impact<2.8
    if(this.settling>0){
      this.settling+=dt
      this.valid&&=clean
      if(this.valid&&this.settling>=.16&&c.grounded&&c.wheels.filter(w=>w.grounded).length>=2){
        if(career){
          const {best,carBest,bonus}=career.recordJump(this.metres)
          this.status=best?'best':carBest?'car':'jump'
          this.bonus=bonus
        }else this.status='test'
        this.visible=this.bonus?3.2:2
        this.ready=.16
        this.settling=0
      }else if(!this.valid||this.settling>.63){
        this.visible=this.settling=0
      }
      return
    }
    const duration=c.landedAfter||c.airTime
    if(!duration){
      if(c.grounded)this.ready=clean?Math.min(.2,this.ready+dt):0
      return
    }
    // A lip can unload the suspension for just a frame before true lift-off.
    // Do not make that momentary skip disqualify the following flight.
    if(duration<=dt+.0001)this.valid=this.ready>=.12
    if(duration>=.12)this.ready=0
    this.valid&&=clean
    if(!this.valid||duration<.2||c.flightMetres<4)return
    this.seconds=duration
    this.metres=c.flightMetres
    this.status=c.landedAfter?'landing':'flight'
    this.bonus=0
    this.visible=.35
    if(c.landedAfter)this.settling=dt
  }
}

