import type { Body, Car } from '../drive/physics'
import {clamp,ease,sat} from '../math'
import {Layer,move,pan,type Banks} from './voices'

/** Shift the film tyres to each car's actual wheel size and stiffness.
 * The light front scrub runs above the heavier rear breakaway note. */
export function treadPitch(car:Car,offset:0|2){
  const {spec}=car,w=car.wheels[offset]
  return (.332/spec.radius)**.66 * (w.sidewall/217880)**.16 *
    (w.treadRate/(offset?19.7:16.9))**.35 * (spec.grip/1.05)**.31 *
    (spec.spring/106)**.086 * (offset?.94:1.04)
}

/** Read the real wheel state. No synthetic pan or squeal from steering
 * angle alone. The same fields are present on a replay's recorded hubs. */
export class AxleSlip {
  brush=0
  howl=0
  pan=0
  bend=0
  constructor(private offset:0|2){}
  read(car:Car,wet=0){
    let brush=0,howl=0,side=0,pitch=0
    if(car.grounded)for(let i=this.offset;i<this.offset+2;i++){
      const w=car.wheels[i]
      if(!w.grounded||w.surface!=='asphalt'||w.load<4)continue
      const slip=sat(w.slip),motion=w.scrubbing
      if(!slip&&motion<.35)continue
      const pressure=clamp(w.load/w.rest,.04,2)
      const force=Math.sqrt(w.fx*w.fx+w.fy*w.fy)
      const effort=force/(w.load*w.adhesion*car.spec.grip)
      // Countersteering in a slide can align a wheel with its own path
      // while the whole car travels sideways. Measure speed along the
      // rolling direction, as Corner.resolve does at the contact patch.
      const u=car.forwardSpeed-car.yawRate*w.right
      const forward=Math.abs(w.steer ? u*Math.cos(w.steer)
        +(car.sideSpeed+car.yawRate*w.arm)*Math.sin(w.steer) : u)
      const tread=Math.abs(w.tread)
      const spin=clamp((tread-forward)/Math.max(3,.32*forward),-1,1)*sat(motion*.36)
      const lock=Math.max(0,-spin)
      // Under braking a wheel still turning against the road force
      // produces a lower scrub. A locked tyre can sing freely again.
      const rolling=w.fx*w.tread<0 ? sat(tread/6)*Math.abs(w.fx)/(force+45) : 0
      const warning=ease((effort-.46)/.51)*ease((motion-.35)/1.05)
      const slide=sat(motion*(.4+.6*effort)*.125)
      const noise=(Math.max(.77*warning,slip*(1.5-.5*slip))+.15*warning*(1-slip))*(1+.17*lock)
      const note=ease((slip-.047)/.65)*(.75+.25*slide)*(1-.415*rolling)
      // Let the final grab of the brakes fade at walking pace. A spinning
      // driven wheel still makes sound even with the chassis at rest.
      const patch=ease((Math.max(car.speed,tread)-.73)/4.5)*(1-.33*Math.max(w.damp,wet))
      // At rest each tyre supplies half the axle energy. Blend linear
      // and square-root weighting to soften load transfer.
      const energy=.5*(.75*Math.sqrt(pressure)+.25*pressure)*patch*patch
      const rub=energy*noise*noise,tone=energy*note*note
      brush+=rub
      howl+=tone
      const stress=rub+tone
      side+=(i%2?1:-1)*stress
      pitch+=stress*(.116*sat(motion/12)+.165*spin-.041*(pressure-1)-.027-.038*rolling)
    }
    this.brush=Math.sqrt(brush)
    this.howl=Math.sqrt(howl)
    this.pan=.59*side/Math.max(.093,brush+howl)
    this.bend=pitch/Math.max(.032,brush+howl)
  }
}

/** Separate, phase-offset axle recordings. Both pairs use virtual
 * playback when quiet. A locked rear tyre can keep dragging while
 * steering correction returns the front pair to clean rolling. */
export class TyreVoice {
  private readonly head:StereoPannerNode
  private readonly scrub:Layer
  private readonly squeal:Layer
  private readonly slip:AxleSlip
  private model?:Body
  tone=1
  private grit=0
  constructor(bus:AudioNode,banks:Banks,at:number,private offset:0|2){
    this.slip=new AxleSlip(offset)
    this.head=pan(bus)
    this.scrub=new Layer(banks,'rubber',this.head,at,1,offset?.61:.10)
    this.squeal=new Layer(banks,'squeal',this.head,at,1,offset?.34:.86)
  }
  update(at:number,car:Car,wet:number,along:number,across:number){
    if(this.model!==car.body){
      this.model=car.body
      this.tone=treadPitch(car,this.offset)
      this.grit=sat((car.spec.loose-1)/.45)
    }
    const slip=this.slip
    slip.read(car,wet)
    const side=along*slip.pan+across*(this.offset?-.37:.37)
    move(this.head.pan,side,at,.036)
    const pitch=this.tone*(.883+.072*sat(car.speed/44)+slip.bend)
    // Knobbly tyres favour coarse tread rub. Road and race compounds
    // sing more clearly when a loaded tyre gives up its grip.
    this.scrub.set(at,slip.brush*(.233+.055*this.grit),
      pitch*(.901+.096*slip.brush),.018,.046)
    this.squeal.set(at,slip.howl*(.341-.121*this.grit),
      pitch*(1.021+.042*slip.howl),.022,.038)
  }
  stop(at:number){
    this.scrub.stop(at)
    this.squeal.stop(at)
  }
}
