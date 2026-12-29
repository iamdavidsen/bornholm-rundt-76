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
    const forward=Math.abs(car.forwardSpeed)
    if(car.grounded)for(let i=this.offset;i<this.offset+2;i++){
      const w=car.wheels[i]
      if(!w.grounded||w.surface!=='asphalt'||w.load<4)continue
      const slip=sat(w.slip),motion=w.scrubbing
      if(!slip&&motion<.31)continue
      const pressure=clamp(w.load/w.rest,.04,2)
      const effort=Math.sqrt(w.fx*w.fx+w.fy*w.fy)/(w.load*w.adhesion*car.spec.grip)
      // The tread shears and starts to whisper before a tyre loses
      // adhesion. Only sliding rubber can produce the higher note.
      const warning=ease((effort-.448)/.56)*ease((motion-.31)/1.44)
      const scrub=sat(motion/6)
      const spin=clamp((Math.abs(w.tread)-forward)/8,-1,1)*scrub
      const lock=Math.max(0,-spin)
      const noise=Math.max(.46*warning,slip**.69)*(1+.17*lock)
      const note=ease((slip-.047)/.584)*(.84+.16*scrub)
      const energy=.5*pressure**.62*(1-.33*Math.max(w.damp,wet))**2
      brush+=energy*noise*noise
      howl+=energy*note*note
      const stress=energy*(noise*noise+note*note)
      side+=(i%2?1:-1)*stress
      pitch+=stress*(.058*scrub+.087*spin-.029*(pressure-1))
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
