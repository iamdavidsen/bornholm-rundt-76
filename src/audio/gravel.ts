import type {Car} from '../drive/physics'
import {clamp,ease,random,sat} from '../math'
import {dryClips} from './bank'
import {gain,pan} from './voices'

/** One fan of stones at a time. Predict where it will meet the follower,
 * then test the car's actual position there. Pulling out can avoid a hit. */
export class StoneWake {
  private readonly rand=random(17741)
  private after=0
  private due=0
  private x=0
  private y=0
  private z=0
  private strength=0
  private last=0
  level=0
  side=0

  read(at:number,car:Car,others:readonly Car[],rate=1){
    this.level=0
    const dt=at-this.last
    this.last=at
    const listening=car.grounded&&car.forwardSpeed>4&&rate>0&&others.length>0
    if(!listening||dt>.18||dt<0){
      this.due=0
      this.after=at
      if(!listening)return
    }
    if(at<this.after||at<this.due)return
    const c=Math.cos(car.heading),s=Math.sin(car.heading),nose=car.spec.length*.36
    if(this.due){
      this.due=0
      const x=this.x-car.x,z=this.z-car.z,across=x*c+z*s
      const height=this.y-car.y-nose*car.pitch
      if(Math.abs(x*s-z*c-nose)<2.1&&height>-.10&&height<1.6){
        const hit=this.strength*(1-ease((Math.abs(across)-car.spec.width*.43)/.92))
        if(hit>.12){
          this.level=hit
          this.side=clamp(across/car.spec.width*1.3,-.87,.87)
          this.after=at+.056+.54*this.rand()**2
          return
        }
      }
    }

    // Only loaded rear tyres can throw gravel. Use the same backward
    // kick as the visible stones, including the effect of wheelspin.
    this.after=at+.032
    this.strength=.12
    for(const lead of others){
      if(lead===car||!lead.grounded||lead.forwardSpeed<4)continue
      const dx=lead.x-car.x,dz=lead.z-car.z
      if(dx*dx+dz*dz>20*20||dx*s-dz*c<3||lead.vx*car.vx+lead.vz*car.vz<.44*lead.speed*car.speed)continue
      for(let j=2;j<4;j++){
        const w=lead.wheels[j]
        if(!w.grounded||w.surface!=='gravel'||w.load<4)continue
        const speed=Math.min(48,lead.speed)
        const spin=Math.min(20,Math.abs(w.tread-lead.forwardSpeed))
        const kick=1+.14*speed+.21*spin
        const vx=-Math.sin(lead.heading)*kick,vz=Math.cos(lead.heading)*kick
        const x=w.x-car.x,z=w.z-car.z
        const flight=(x*s-z*c-nose)/(car.forwardSpeed-vx*s+vz*c)
        if(flight<.018||flight>.50)continue
        const side=(x+(vx-car.vx)*flight)*c+(z+(vz-car.vz)*flight)*s
        const aim=1-ease((Math.abs(side)-.79)/(1.02+flight*(1+w.slip)))
        const power=Math.sqrt(sat(w.load/w.rest))*(1-.55*w.damp)*(.66+.26*w.slip+.08*sat(spin/6))
        const strength=aim*power*(.35+.65*ease((car.speed+speed-10)/44))*(1-.54*ease((flight-.24)/.28))
        if(strength<=this.strength)continue
        this.strength=strength
        this.due=at+flight/rate
        this.x=w.x+vx*flight
        this.z=w.z+vz*flight
        this.y=w.y+.07+flight*(2.5+.033*speed+w.slip-4.905*flight)
      }
    }
  }
}

const strikes=[dryClips.chip0,dryClips.chip1,dryClips.chip2,dryClips.chip3,dryClips.chip5,
  dryClips.chip0,dryClips.chip2,dryClips.chip4,dryClips.chip3]

/** A short, irregular fan of chips hits the metalwork together. Use only
 * the first strike of each recording. The sound bank stays read-only. */
export function rattle(bus:AudioNode,bank:AudioBuffer,at:number,side:number,strength:number,rnd:()=>number){
  const pitch=.80+.36*rnd()
  const volume=gain(pan(bus,side),.625*Math.sqrt(strength))
  const hits=3+Math.floor(rnd()*3)
  let t=0
  for(let n=0;n<hits;n++){
    const source=strikes[Math.floor(rnd()*strikes.length)]
    const rate=1.02+.55*rnd()
    const power=(n===0?.81:(.25+.75*rnd())*(1-.077*n))*(source===dryClips.chip4?.42:1)
    const start=at+t/pitch,end=start+.035/pitch
    const node=gain(volume,0)
    node.gain.setValueAtTime(0,start)
    node.gain.linearRampToValueAtTime(power,start+.002/pitch)
    node.gain.setValueAtTime(power,start+.013/pitch)
    node.gain.linearRampToValueAtTime(0,end)
    const src=bus.context.createBufferSource()
    src.buffer=bank
    src.playbackRate.value=pitch*rate
    src.connect(node)
    src.start(start,source[0]/32000+.014)
    src.stop(end)
    t+=.002+(.011+.006*n)*rnd()
  }
}
