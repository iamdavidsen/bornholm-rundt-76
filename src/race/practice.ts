import {type Car,FIXED_DT as dt} from '../drive/physics'
import {airfield} from '../world/airfield'
import {TAU,distance,mix} from '../math'

const hundred=100/3.6
const {u:line,length:sprintLength,halfWidth}=airfield.sprint

/** The launch strip and skidpad are part of the free world. Read the solved
 * body every physics tick. No assists, rewards or changes to career records. */
export class Practice {
  state:'idle'|'ready'|'launch'|'finish'|'spin'|'result'='idle'
  visible=0
  metres=0
  seconds=0
  split=0
  speed=0
  turns=0
  peak=0
  private sweep=0
  private grace=0
  private direction=0
  reset(c:Car){
    const poised=c.speed<.1&&distance(c,airfield.strip)<.2&&Math.cos(c.heading-airfield.strip.heading)>.995
    this.state=poised?'ready':'idle'
    this.visible=this.metres=this.seconds=this.split=this.speed=0
    this.endSpin()
  }
  private endSpin(){
    this.sweep=this.direction=this.grace=this.peak=this.turns=0
    if(this.state==='spin'||this.state==='result'){this.state='idle';this.visible=0}
  }
  tick(c:Car,throttle:number){
    if(this.state==='finish'){
      this.visible=Math.max(0,this.visible-dt)
      if(!this.visible)this.state='idle'
      return
    }
    if(this.state==='ready'||this.state==='launch'){
      const {u,v}=airfield.uv(c.x,c.z)
      const now=u-line
      // Starting from a roll, going backwards, a crash or a shortcut
      // invalidates this start. R places the car on the exact line again.
      if(now<-.12||Math.abs(v-airfield.center)>halfWidth||c.forwardSpeed<-.25||c.impact>2.8||
         this.seconds>45||this.state==='ready'&&now>.24){
        this.state='idle'
        this.visible=0
        return
      }
      if(this.state==='ready'){
        if(throttle<.03)return
        this.state='launch'
      }
      // Interpolate both sensor crossings between samples, including the
      // trap speed. Changes of frame rate cannot change either reading.
      const t=now>=sprintLength?(sprintLength-this.metres)/(now-this.metres):1
      const speed=mix(this.speed,c.speed,t)
      if(!this.split&&speed>=hundred)this.split=this.seconds+dt*(hundred-this.speed)/(c.speed-this.speed)
      this.seconds+=dt*t
      this.metres=Math.min(now,sprintLength)
      this.speed=speed
      this.visible=1
      if(now>=sprintLength){
        this.visible=5.5
        this.state='finish'
      }
      return
    }
    // A wide, grippy circle or a single handbrake flick is not a donut.
    // Require sustained oversteer and accumulate yaw in just one direction.
    const yaw=c.yawRate,slip=Math.abs(c.slip)
    const drifting=throttle>.12&&c.grounded&&c.impact<2.8&&c.speed>1.1&&c.speed<16.5&&
      slip>.245&&Math.abs(yaw)>.74&&yaw*c.slip<0&&distance(c,airfield.pad)<154
    if(this.state==='result'){
      this.visible-=dt
      // A new attempt starts even while the last score is fading.
      if(drifting||this.visible<=0)this.endSpin()
      else return
    }
    if(!drifting){
      if(this.state==='spin'&&(this.grace-=dt)<=0){
        if(this.turns>=1){this.state='result';this.visible=1.65}
        else this.endSpin()
      }
      return
    }
    const sign=Math.sign(yaw)
    if(sign!==this.direction)this.endSpin()
    this.state='spin'
    this.grace=.48
    this.direction=sign
    this.sweep+=Math.abs(yaw)*dt
    this.turns=this.sweep/TAU
    this.peak=Math.max(this.peak,slip)
    if(this.turns>=.55)this.visible=this.grace
  }
}
