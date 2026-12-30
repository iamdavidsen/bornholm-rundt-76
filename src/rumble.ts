import type {Car} from './drive/physics'

const road=1,slide=2,kerb=3,shift=4,landing=5,impact=6,shot=7
const limit=(v:number)=>Math.max(0,Math.min(1,v))
const ignore=()=>{}
function dual(pad:Gamepad) {
  try {
    if(!pad.connected||pad.mapping!=='standard')return
    const motor=pad.vibrationActuator as GamepadHapticActuator & {effects?:readonly string[]}
    if(!motor||typeof motor.playEffect!=='function'||typeof motor.reset!=='function')return
    if(motor.effects&&!motor.effects.includes('dual-rumble'))return
    return motor
  } catch {return}
}

/** Sample after collisions at 120 Hz, then send at most one short pulse
 * per picture. Physics remains independent of controller support. */
export class Rumble {
  private motor?:GamepadHapticActuator
  private readonly failed=new WeakSet<GamepadHapticActuator>()
  private index=-1
  private id=''
  private command=0
  private clock=-Infinity
  private coast=0
  private playing=false
  private end=0
  private after=0
  private last=0
  private car?:Car
  private x=0
  private z=0
  private gear=0
  private bite=0
  private stamp=0
  private hit=0
  private air=false
  private sliding=false
  private edge=0
  private follow=-1
  private grip=0
  private grain=0
  private tread=0
  private readonly loads=new Float32Array(4)
  private kind=0
  private strong=0
  private weak=0
  private ms=0

  private pulse(kind:number,strong:number,weak:number,ms:number) {
    if(kind<this.kind||kind===this.kind&&strong+weak<=this.strong+this.weak)return
    this.kind=kind
    this.strong=strong
    this.weak=weak
    this.ms=ms
  }

  sample(car:Car) {
    if(!this.motor)return
    const fresh=car!==this.car||car.impactStamp<this.stamp||Math.abs(car.x-this.x)+Math.abs(car.z-this.z)>8
    this.x=car.x
    this.z=car.z
    if(fresh){
      this.quiet()
      this.car=car
      this.edge=this.bite=this.grip=this.kind=this.tread=this.grain=0
      this.follow=-1
      this.sliding=false
      this.last=this.after=0
    }
    const hit=car.impact
    if(!fresh&&car.impactStamp!==this.stamp&&hit>Math.max(1.05,this.hit*1.12)){
      const punch=limit((hit-1)/18)
      this.pulse(impact,.16+.64*Math.sqrt(punch),.15+.37*punch,54+58*punch)
    }
    this.stamp=car.impactStamp
    this.hit=hit
    if(!fresh&&car.landedAfter>.04&&car.landing>.9){
      // A brief skip at a rough crest can close as quickly as a jump.
      // Let the time in the air determine how much weight it carries.
      const weight=.52+.48*limit((car.landedAfter-.045)/.17)
      const punch=limit((car.landing-.85)/9)
      this.edge=28
      this.follow=-1
      this.pulse(landing,weight*(.18+.54*Math.sqrt(punch)),.13+.20*punch,31+weight*(23+53*punch))
    }

    // The gearbox selects the new ratio with the clutch open. Kick at
    // clutch take-up, and leave reverse selection and resets quiet.
    if(!fresh&&this.gear!==car.gear)
      this.bite=this.gear>0&&car.gear>0?car.shiftTime*.51:0
    this.gear=car.gear
    this.air=!car.grounded
    if(this.bite>0&&car.shiftTime<=this.bite){
      this.bite=0
      if(!this.air&&car.speed>5){
        const torque=Math.max(car.throttle,.55*car.brake)
        this.pulse(shift,.14+.17*torque,.07+.08*torque,39+15*torque)
      }
    }

    // An absolute wheel load also rises on smooth bends. The abrupt
    // change in load catches a kerb, including between video frames.
    let rough=0,bump=0,slip=0,corner=-1
    for(let i=0;i<4;i++){
      const w=car.wheels[i],load=w.grounded?w.load/w.rest:0
      if(load>1.45&&load-this.loads[i]>bump){
        bump=load-this.loads[i]
        corner=i
      }
      this.loads[i]=load
      if(!load)continue
      if(w.surface!=='asphalt'){
        const grit=w.surface==='gravel'?.82:w.surface==='grass'?.49:w.surface==='sand'?.29:.96
        rough+=grit*Math.min(1.25,load)*.25
      }
      if(i>=2)slip=Math.max(slip,w.slip*limit((w.scrubbing-.75)/5)*limit(load*1.4))
    }
    if(this.edge>0)this.edge--
    if(this.grip>0)this.grip--
    if(this.air||fresh||car.speed<2.8){
      if(this.kind<landing)this.kind=0
      this.sliding=slip>.19
      this.tread=0
      return
    }
    // Give the other axle its own tap only if the wheel on that side
    // travels one wheelbase. Reject rapid rebounds on rough ground.
    const ticks=32-this.edge
    const pair=corner>=0&&corner===this.follow&&ticks>=9&&Math.abs(ticks*car.speed/120-car.spec.wheelbase)<.68
    if(bump>.58&&(!this.edge||pair)){
      this.follow=pair?-1:(corner^2)
      this.edge=32
      const kick=limit((bump-.58)/3)
      this.pulse(kerb,.092+.19*kick,.15+.25*kick,28+14*kick)
    }
    if(slip<.16)this.sliding=false
    if(slip>.35&&!this.sliding){
      this.sliding=true
      if(!this.grip){
        this.pulse(slide,.078+.09*slip,.155+.18*slip,33+15*slip)
        this.grip=62
      }
    }
    // Uneven spacing by loaded distance. No motor runs continuously,
    // even on gravel or with the handbrake held.
    if(!rough)this.tread=0
    else {
      this.tread+=car.speed*rough/(120*(1.8+.105*car.speed))
      if(this.tread>.82+.55*this.grain){
        this.tread=0
        this.grain=(this.grain+.618034)%1
        const grain=limit(rough*(.35+.51*limit(car.speed/30)+.27*this.grain)+bump*.24)
        this.pulse(road,.043*grain,.068+.16*grain,25+10*grain)
      }
    }
  }

  /** Only the active pad is eligible. A neutral driving pad can feel
   * a landing or collision for four seconds after a pedal is released.
   * Infantry supplies a single normalized recoil impulse per picture. */
  flush(pad:Gamepad|null|undefined,strength:number,now:number,active:boolean,recoil=0) {
    const motor=pad&&strength>0&&Number.isFinite(strength)&&Number.isFinite(now)?dual(pad):undefined
    if(!pad||!motor||this.failed.has(motor)){this.stop();return}
    if(motor!==this.motor||pad.index!==this.index||pad.id!==this.id||now<this.clock||now-this.clock>250){
      this.stop()
      if(!active)return
      this.motor=motor
      this.index=pad.index
      this.id=pad.id
    }
    this.clock=now
    if(active)this.coast=now+4000
    else if(now>=this.coast){this.stop();return}
    if(now>=this.end)this.playing=false
    if(active&&recoil>0){
      const kick=limit(recoil)
      this.pulse(shot,.095+.52*kick,.216+.241*kick,21+kick*59)
    }
    const kind=this.kind
    this.kind=0
    if(!active||this.air){
      if(this.last<landing)this.quiet()
      if(kind<landing)return
    }
    if(!kind||now<this.after&&kind<=this.last)return
    const duration=Math.round(this.ms),gain=limit(strength)
    if(!Number.isFinite(this.strong+this.weak+duration))return
    this.end=now+duration
    this.after=this.end+(kind===shot?21:kind>=landing?112:kind===kerb?26:56)
    this.last=kind
    this.playing=true
    const command=++this.command
    const fail=()=>{
      // A superseded or disconnected pad may settle its promise late.
      if(command!==this.command||motor!==this.motor)return
      this.failed.add(motor)
      this.stop()
    }
    try {
      void motor.playEffect('dual-rumble',{duration,startDelay:0,
        strongMagnitude:this.strong*gain,weakMagnitude:this.weak*gain}).catch(fail)
    } catch {fail()}
  }

  private quiet(){
    if(!this.playing)return
    this.playing=false
    this.command++
    try {void this.motor?.reset().catch(ignore)} catch {}
  }
  stop(){
    this.quiet()
    this.motor=this.car=undefined
    this.id=''
    this.kind=this.last=this.after=0
  }
}
