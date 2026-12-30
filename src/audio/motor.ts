import type { Car } from '../drive/physics'
import { Afterfire, echoDelay } from '../drive/exhaust'
import { clamp, ease, random, sat, TAU } from '../math'
import { motors } from './bank'
import { blipDemand, engage, selectorPitch, shaftSpeed } from './gearbox'
import { treadPitch } from './grip'
import { passTime } from './roadside'
import { tapePitch, trackside, trackLevel, type CameraEar } from './trackside'
import { Layer, filter, gain, move, pan, shot, type Banks, type Clip } from './voices'

// Body resonance, axle mesh order and overrun character. The engine bands
// themselves are edited at the actual crank speed of each of the ten cars.
const timbre = {
  gt:[72,33,1.13,1],rs:[64,33,.91,1],rally:[81,29,1.23,1],wedge:[66,33,.99,1],
  dune:[85,27,1.03,1.08],pickup:[56,22,.80,.81],sprint:[91,38,1.33,1.07],
  muscle:[59,26,.76,.95],arrow:[76,41,1.16,1.17],estate:[69,31,.94,.92]
} as const
// Firing pulses per two revolutions, trim in dB and engine braking level.
// The wedge has an exceptionally strong octave above its V8 note, so the
// correction follows that harmonic (16) and leaves the eight underneath.
const exhaust = {
  gt:     [6,6.4,.132],   rs:    [8,2.1,.139], rally: [4,1.3,.118],
  wedge:  [16,-8.7,.132], dune:  [4,1.8,.121], pickup:[8,1.6,.147],
  sprint: [4,1.1,.114],   muscle:[8,3.8,.158], arrow: [12,4.6,.116],
  estate: [5,1.4,.124]
} as const
// Intake tract centre at mid revs, resonance at open throttle, transient
// bite, outlet X positions in metres and the first spark recording.
// Twin tips on the same side stay there. Single pipes use one position.
const intake = {
  gt:     [ 815,2.4,3.8,[-.531,.531],2],  rs:    [ 624,2.6,3.4,[-.519,-.376],3],
  rally:  [1330,3.9,4.6,[-.447,-.304],0], wedge: [ 468,3.8,4.1,[-.582,.582],5],
  dune:   [ 421,3.3,3.5,[.503],4],        pickup:[ 358,2.2,2.6,[-.779,.779],3],
  sprint: [1250,2.7,4.4,[-.427],1],       muscle:[ 446,3.2,3.7,[-.55,.55],4],
  arrow:  [1230,2.15,4.7,[-.355,.355],1], estate:[ 569,1.7,2.3,[-.535,-.402],0]
} as const
const shifts = ['shift0', 'shift1', 'shift2', 'shift3'] as const
const sparks = ['pop0', 'pop1', 'pop2', 'pop3', 'pop4', 'pop5'] as const
const orders = [1,2,4] as const

/** Geometric (frequency-ratio) crossfade between neighbouring crank recordings. */
export function weights(rpm: number, track: number, bands: readonly (readonly [string, number])[]) {
  const centre = bands[track][1]
  const step = rpm > centre ? 1 : -1
  const side = track + step
  // The six open-throttle layers and two overrun layers fade independently.
  if (side < 0 || side >= bands.length || (side < 6) !== (track < 6)) return 1
  const edge = bands[side][1]
  if (step > 0 ? rpm >= edge : rpm <= edge) return 0
  return Math.cos(Math.log(rpm / centre) / Math.log(edge / centre) * Math.PI * .5)
}

/** A read-only pose for tests and fixed-step car snapshots. Speeds are metres/second. */
type Pose = Pick<Car, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>
export function bearing(listener: Pose | CameraEar, car: Pose, heading: number) {
  const x = car.x - listener.x, z = car.z - listener.z, y = car.y - listener.y
  const distance = Math.max(.25, Math.sqrt(x*x + y*y + z*z))
  const right = (x * Math.cos(heading) + z * Math.sin(heading)) / distance
  const front = (x * Math.sin(heading) - z * Math.cos(heading)) / distance
  const receding = ((car.vx-listener.vx)*x + (car.vy-(listener.vy??0))*y + (car.vz-listener.vz)*z) / distance
  const factor = clamp(343 / (343 + receding), .73, 1.36)
  return { distance, right, front, receding, factor }
}

/** A nearby strike is heard across the width of the car. A centre
 * impulse or an old world-space contact carries no direction. */
export function impactPan(car: Car, heading: number, cabin: boolean) {
  const x = car.impactX - car.x, z = car.impactZ - car.z
  const distance = Math.hypot(x, z)
  if (!car.impactStamp || distance < .3 || distance > car.contactRadius + 2) return
  const across = x * Math.cos(heading) + z * Math.sin(heading)
  return (cabin ? .48 : .62) * clamp(across / Math.max(car.spec.width * .5, distance * .7), -1, 1)
}

function flywheel(bus: AudioNode, at: number, hz: number) {
  const amp = gain(bus, 0), osc = bus.context.createOscillator()
  osc.frequency.value = hz
  osc.connect(amp)
  osc.start(at)
  return { amp, osc }
}

/**
 * Each motor has six overlapping exhaust layers. The player also has two
 * off-throttle takes, body resonance and straight-cut transmission whine.
 * The crank phases persist across shifts, even for inaudible bands.
 */
export class Motor {
  private readonly profile
  private readonly loops: Layer[]
  private readonly throat: BiquadFilterNode
  private readonly bulkhead?: BiquadFilterNode
  private readonly intake?: BiquadFilterNode
  private readonly manifold?: BiquadFilterNode
  private readonly pipe: GainNode
  private readonly far: BiquadFilterNode
  private readonly bus: GainNode
  private readonly position: StereoPannerNode
  private readonly outlets?: GainNode
  private readonly shaft?: ReturnType<typeof flywheel>[]
  private readonly scrub?: Layer
  private readonly draft?: Layer
  private spray?: Layer
  private grit?: Layer
  private delay=0
  private turbo?: ReturnType<typeof flywheel>
  private release?: Layer
  private surge=0
  private readonly ignition:Afterfire
  private attack=0
  private spread=0
  private rear=0
  private readonly random: () => number
  private readonly phase: number
  private readonly bias: number
  private readonly linkage: number
  private readonly tread: number
  private readonly hero: boolean
  private prevImpact: number
  private revMatch = 0
  private downshift = false
  private exhaustLoad = 0
  private lastKnock = -1
  private nextPass = 0
  private previous: number
  private oldX: number
  private oldZ: number

  constructor(readonly car: Car, bus: AudioNode, private banks: Banks, at: number, seed: number, hero: boolean | 'trackside' = false) {
    this.hero = !!hero
    // Keep the crank offsets stable while varying the order of small
    // mechanical details between cars on the same sequence of controls.
    const phase = random(3974 + seed * 263)
    this.random = random(car.spec.redline + seed * 263)
    this.phase = phase() * TAU
    this.bias = hero ? 1 : .98 + .04 * phase()
    this.linkage=selectorPitch(car)
    this.tread=hero===true?1:.5*(treadPitch(car,0)+treadPitch(car,2))
    this.previous = at
    this.oldX = car.x
    this.oldZ = car.z
    this.ignition = new Afterfire(car)
    this.prevImpact = car.impact
    this.profile = motors[car.body]
    this.position = pan(bus)
    this.bus = gain(this.position, 0)
    // Keep the crank path mono. A temporary stereo source before its
    // panner would switch the centre from equal-power mono to stereo and
    // change the whole motor level by 3 dB on the first exhaust pop.
    this.bus.channelCountMode='explicit'
    this.bus.channelCount=1
    this.far = filter(this.bus, 14900)
    if(hero){
      const [order,trim]=exhaust[car.body]
      this.manifold=filter(this.far,car.rpm*order/120,'peaking',trim<0?4.1:2.2)
      this.intake=filter(this.manifold,intake[car.body][0],'peaking',1.22)
      // Only the driver's exhaust crosses the bulkhead. Shaft vibration,
      // the selector and ignition cracks have their own direct paths.
      if (hero === true) this.bulkhead = filter(this.intake, 400, 'highshelf')
    }
    this.throat = filter(this.bulkhead ?? this.intake ?? this.far, 3900)
    this.pipe = gain(this.throat, 0)
    this.loops = this.profile.slice(0, hero ? 8 : 6).map(([name, rpm]) =>
      new Layer(banks, name, this.pipe, at, car.rpm * this.bias / rpm, phase() * .96))
    // At trackside we keep all eight exhaust bands on the featured car,
    // replacing transmission and cabin detail with external tyre sound.
    if (hero === true) {
      this.outlets=gain(bus,1)
      this.shaft = [1,2,4,30].map(order => flywheel(this.far, at, car.rpm / 120 * order))
      if(car.body==='estate'){
        this.turbo=flywheel(this.far,at,930)
        const air=filter(this.far,2160,'bandpass',1)
        this.release=new Layer(banks,'wind',air,at,1.7)
      }
    } else {
      this.scrub = new Layer(banks, 'squeal', this.far, at, 1, phase())
      this.draft = new Layer(banks, 'paving', this.far, at, 1, phase())
    }
  }

  private fx(key: Clip, at: number, level: number, pitch: number, side?:number) {
    const target=side===undefined ? this.far : this.outlets ?? this.far
    shot(target, this.banks, key, at+this.delay, level, pitch, side)
  }

  /** One crack at ignition cut, then occasionally a second outlet fires. */
  private pop(at:number,pitch:number,speed:number){
    const {event,level,echo,outlet}=this.ignition
    const [,,,pipes,start]=intake[this.car.body]
    const first=(event-1+start)%sparks.length
    const side=(i:number)=>this.outlets?this.rear+this.spread*pipes[i%pipes.length]:undefined
    this.fx(sparks[first],at,level,pitch,side(outlet))
    if(echo){
      this.fx(sparks[(first+4)%sparks.length],at+echoDelay/speed,level*echo,
        pitch*(.92+.19*this.random()),side(1-outlet))
    }
  }

  private mechanical(at: number, dt: number, n: number, doppler: number, cabin: boolean, speed: number, heading: number) {
    const car = this.car
    const {gear,throttle,event}=this.ignition
    const change = car.gear !== gear
    const lift = this.ignition.lifting(car)
    const pitch = doppler * timbre[car.body][2]
    if(this.turbo){
      const pressure=car.transmission.boost
      if(change||lift)this.surge=Math.max(this.surge,pressure*pressure)
      this.surge*=Math.exp(-dt*9.3)
      this.release!.set(at,.39*this.surge,(1.34+.69*pressure)*doppler,.009,.057)
      move(this.turbo.osc.frequency,(880+1820*pressure+440*n)*doppler,at,.069)
      move(this.turbo.amp.gain,.0074*pressure*pressure*(cabin?.78:1),at,.035)
    }
    if (change) {
      const up = car.gear > gear
      const moving = car.gear > 0 && gear > 0
      const click = this.hero ? (cabin ? .337 : .229) : .082
      const tone=this.linkage*doppler*(.956+.092*this.random())
      const sample=(event+intake[car.body][4]+(up?0:2))%shifts.length
      this.fx(shifts[sample],at,click*(moving?.75+.19*n+.14*throttle:.46),tone)
      if(moving&&this.hero){
        const force=(cabin?.284:.198)*ease((n-.18)/.47)*(.52+.48*throttle)
        engage(this.far,this.banks,car,at+this.delay,tone,speed,force,(event*.398+this.phase/TAU)%1)
      }
      this.downshift=moving&&!up
      this.revMatch=0
    }
    if(this.ignition.step(car,dt,this.hero)){
      const tone=change?.91+.18*this.random():1.02+this.random()*.17
      this.pop(at+this.ignition.delay/speed,pitch*tone,speed)
    }
    const hit = car.impact
    if (hit > Math.max(1.05, this.prevImpact * 1.12) && at - this.lastKnock > .205) {
      this.lastKnock = at
      const level = .057 + .80 * sat((hit - .8) / 18) ** .68
      const sound = hit > 11 ? 'crash' : hit > 3.8 ? 'bang' : 'bump1'
      // The player's stereo outlets bypass the mono crank path. Rivals
      // and trackside cameras already pan the whole car at its bearing.
      const side = this.outlets ? impactPan(car, heading, cabin) : undefined
      this.fx(sound, at, level * (this.hero ? 1 : .82), doppler * (1.08 - .17 * this.random()), side)
      if (hit > 6 && car.speed > 5)
        this.fx('scrape', at + .037, level * .28, doppler * (.91 + this.random() * .37), side)
    }
    this.prevImpact = hit
  }

  private resonance(at: number, rpm: number, level: number, load: number, cabin: boolean, doppler: number, dip:number) {
    if (!this.shaft) return
    const centre = timbre[this.car.body][0]
    for (let i=0; i<3; i++) {
      const tone = this.shaft[i]
      const f = rpm * orders[i] / 120
      const peak = Math.exp(-.5 * ((f-centre)/22)**2) * ease((f - 28)/17)
      move(tone.osc.frequency, f, at, .018)
      move(tone.amp.gain, level * peak * (.041 + load * .019) * (cabin ? 1.19 : 1), at)
    }
    const mesh = this.shaft[3], reverse = this.car.gear < 0
    const gearOrder = reverse ? 17 : timbre[this.car.body][1]
    // Let wheelspin drive the gear note and let the clutch interrupt it.
    // A stationary car revving on the grid has no loaded teeth in mesh.
    const shaft=clamp(Math.abs(shaftSpeed(this.car)),0,1.27)
    const teeth=shaft*this.car.spec.redline*gearOrder/120
    const depth=reverse?.014:(cabin?.0076:.0039)*this.linkage
    const roll=ease((shaft-.088)/.38)*(.37+.63*shaft)*(.45+.55*load)*(1-.91*dip)
    move(mesh.osc.frequency, teeth*doppler*(1+.0021*Math.sin(at*33)),at,.014)
    move(mesh.amp.gain,depth*roll,at,dip>.15?.006:.018)
  }

  update(at: number, listener: CameraEar, heading: number, cabin: boolean, replayRate=0,fieldGain=1) {
    const car = this.car
    const dt = clamp(at-this.previous, .001, .14)
    // A restart or teleport is not a gear change, impact or sudden lift.
    if (at-this.previous > .44 || (car.x-this.oldX)**2 + (car.z-this.oldZ)**2 > (11+dt*85)**2) {
      this.ignition.reset(car)
      this.prevImpact = car.impact
      this.revMatch = 0
      this.downshift = false
      this.attack = 0
      this.exhaustLoad = 0
    }
    this.previous = at
    this.oldX = car.x
    this.oldZ = car.z
    let level = 1, doppler = replayRate ? tapePitch(replayRate) : 1, hz = 15100
    if (this.scrub && this.draft) {
      const replay = replayRate ? trackside(listener, car, replayRate) : undefined
      const b = replay ?? bearing(listener, car, heading)
      doppler = b.factor
      const tail = sat((Math.sin(car.heading)*(car.x-listener.x)
        - Math.cos(car.heading)*(car.z-listener.z))/b.distance)
      const volume = replay ? trackLevel(b.distance, this.hero) :
        .79 * (1 - ease((b.distance - 71)/67)) / (1 + (b.distance/9.7)**1.39)
      level = volume * (.87 + .21 * tail)
      // Keep the rush of an oncoming or rapidly passing car even when
      // a cluster is driving alongside the player at the same speed.
      if(fieldGain<1)level*=fieldGain+(1-fieldGain)*ease((Math.abs(b.receding)-4)/19)
      hz = (12900 - 4290 * sat(-b.front)) / (1 + b.distance * .029)
      if (cabin) level *= .63
      move(this.position.pan, clamp(1.14 * b.right,-.958,.958), at, .021)
      const slip = car.grounded && car.surface === 'asphalt' ? car.skid : 0
      let wet = 0, grit = 0
      if (car.grounded) for (const w of car.wheels) {
        if(w.wet && w.grounded) wet += w.damp*(w.surface === 'asphalt' ? .25 : w.surface === 'gravel' ? .084 : 0)
        if(replay && w.grounded && w.surface!=='asphalt')
          grit += w.surface==='gravel'?.25:w.surface==='rock'?.18:.105
      }
      if(replay){
        this.delay=Math.min(.14,replay.delay/replayRate)
        if(grit && !this.grit)this.grit=new Layer(this.banks,'gravel',this.far,at,1,this.phase/TAU)
        this.grit?.set(at,grit*(.25*sat(car.speed/22)+.12*car.skid),(.56+car.speed/42)*doppler)
      }
      this.scrub.set(at, (.282 - .079*wet) * ease(slip), .89 * doppler * this.tread * (1+.19*slip))
      // Keep the passage of a wet tyre attached to its own car, including
      // occlusion by the driver's cabin, direction and Doppler.
      if(wet && !this.spray)this.spray=new Layer(this.banks,'spray',this.far,at,1,this.phase/TAU)
      this.spray?.set(at, wet*.23*sat(car.speed/34)**.78, (.70+.57*sat(car.speed/52))*doppler)
      const gust = sat(Math.abs(b.receding) / 31) * (1 - ease((b.distance - 2)/14))
      this.draft.set(at, .19 * gust + .052 * sat(car.speed/40), 1.27 * doppler)
      if (at >= this.nextPass && b.distance < 25) {
        const cross = passTime(car.x-listener.x, car.z-listener.z, car.vx-listener.vx, car.vz-listener.vz)
        if (cross) {
          const miss = replay ? Math.hypot(cross.distance, car.y+.55-listener.y) : cross.distance
          const power = ease((cross.speed-14)/41) * (1-ease((miss-2)/9))
          const rate = (.84 + sat(cross.speed/77) * .72) * (replay?.speed??1)
          this.fx(b.right<0 ? 'rush0' : 'rush1', at+Math.max(0,cross.time/(replayRate||1)-.14/rate), power*.52,rate)
          this.nextPass = at+.56
        }
      }
    }
    move(this.bus.gain, level, at, this.hero ? .022 : .035)
    move(this.far.frequency, hz, at, .052)

    const n = sat(car.rpm/car.spec.redline)
    const limiter = ease((n-.984)/.016) * ease((car.throttle-.7)/.3)
    const cut = limiter * ease(.5 + .68 * Math.sin(at * TAU * (car.body === 'rs' ? 16.4 : 18.7)))
    const shake = .0028 * Math.sin(at * 48.21 + this.phase) +
      (.0023 + .011 * ease((1900-car.rpm)/900)) * Math.sin(at * 12.05 + this.phase)
    const rpm = clamp(car.rpm * this.bias * (1 + shake - .007 * cut), 770, Math.max(car.spec.redline*1.04,8500))
    const throttle = car.throttle
    const speed = replayRate || 1
    const elapsedRace = dt*speed
    const kick = sat((throttle-this.ignition.throttle)/elapsedRace/8)
    this.attack=Math.max(kick,this.attack*Math.exp(-elapsedRace*9.6))
    if(this.outlets){
      this.spread=Math.cos(car.heading-heading)*(cabin?.15:.46)
      this.rear=Math.sin(heading-car.heading)*(cabin?.18:.56)
    }
    this.mechanical(at,elapsedRace,n,doppler,cabin,speed,heading)
    // Let the intake close as the plates synchronise. The truck has
    // a longer shift, a racing box takes up load much earlier.
    const shift=(car.spec.setup?.shift??.168)*(this.downshift?.8:1)
    const dip=ease(car.shiftTime/(.54*shift))
    const demand=this.downshift?blipDemand(car):0
    const blip=this.revMatch=Math.max(demand,this.revMatch*Math.exp(-elapsedRace/.047))
    const load = Math.max(.57*blip, throttle * (1-.87*dip))
    // Keep a little exhaust pressure between brief pedal corrections.
    // From full load it drains in .43 s, sooner from partial throttle.
    // Intake, ignition and gear noise follow the actual pedal.
    let pipeLoad = load
    if (this.shaft) {
      if (!car.grounded || car.gear <= 0 || car.shiftTime > 0 || car.brake > .04 || car.handbrake > .04) {
        this.exhaustLoad = 0
      } else {
        this.exhaustLoad = Math.max(load, this.exhaustLoad - 2.35 * elapsedRace)
        // The GT loses more of its intake rasp on a brief lift.
        const retain = (car.body === 'gt' ? .64 : .36) * ease((n-.32)/.34) * ease((car.speed-9)/12)
        pipeLoad += retain * (this.exhaustLoad - load)
      }
    }
    const body = (.42 + .58 * Math.sqrt(n)) * (.448 + .552 * pipeLoad**.58)
    const idle = .102 * ease((2100-car.rpm)/1050)
    // Keep a little more engine braking above the road rush when the
    // butterflies close. No additional sample readers are required.
    const drag = (this.hero?exhaust[car.body][2]:.089)*ease((n-.26)/.44)*(1-pipeLoad)**2
    const voice = (.967 * body + idle + drag + .072 * car.brake + .074*this.attack + .032*blip)
      * (1-.39*dip*(1-blip)) * (1-.29*cut) * (car.grounded ? 1 : .86)
    let levelTrim=1
    if(this.manifold){
      const [order,trim]=exhaust[car.body]
      const db=trim*ease((n-.34)/.35)*(.44+.56*load)
      move(this.manifold.frequency,rpm*doppler*order/120,at,.018)
      move(this.manifold.gain,db,at,.027)
      // Compensate part of the change in overall level under load.
      levelTrim-=db*(db<0?.033:.008)
    }
    // The top RS take has a bright swell every 130 engine cycles.
    // Keep the adjacent take in the mix at sustained high load, with
    // room for the original throttle attack and the playback bandwidth.
    let sustain = 0
    if (this.shaft && car.body === 'rs' && rpm > this.profile[4][1]) {
      const bandwidth = this.bus.context.sampleRate * this.profile[4][1] / (2 * rpm * doppler)
      sustain = ease((n-.80)/.16) * ease((load-.45)/.42) * (1-.75*this.attack) * ease((bandwidth-6500)/3900)
      levelTrim *= 1-.008*sustain
    }
    move(this.pipe.gain, voice*levelTrim, at, dip > .25 ? .009 : .018)
    if (this.bulkhead) {
      // Leave the lower firing orders in the chassis. A shelf takes the
      // edge off the sustained rasp while preserving the upper harmonics.
      // The buggy's open cage lets more of its rear engine through.
      const loss = car.body === 'dune' ? 3.2 : 5.75
      const opening = cabin ? Math.max(this.attack, .7 * blip) : 0
      // The faster lower take brings up the upper mids. Keep the
      // original cabin cutoff and shade just the top end outside.
      if (car.body === 'rs') move(this.bulkhead.frequency, cabin ? 400 : 2340, at, .044)
      const shade = cabin ? -loss*(1-.73*opening) - .78*sustain : -2.25*sustain
      move(this.bulkhead.gain, shade, at, opening > .1 ? .017 : .048)
    }
    const freq = 1940 + 1050*n + pipeLoad * (4610 + 5490*n)
    move(this.throat.frequency, Math.min(this.bus.context.sampleRate*.46,freq*timbre[car.body][3]), at, .027)
    if(this.intake) {
      const [centre,open,bite]=intake[car.body]
      const note=centre*(.76+.44*n+.09*load)
      const lift=(open*load*(.75+.25*n)+bite*this.attack)*(.65+.35*n)-.54
      move(this.intake.frequency,note*doppler,at,.036)
      move(this.intake.gain,lift,at,this.attack>.2?.008:.039)
    }
    this.resonance(at,rpm*doppler,voice,load,cabin,doppler,dip)
    const coast = this.hero ? .89 * ease((rpm-1520)/1160) * (1-pipeLoad)**1.25 : 0
    // At high revs the GT's intake masks its six-cylinder firing note.
    // Bring back the third take under load, after its normal crossfade.
    // The cockpit already favours the lower orders, so it needs less.
    let carry = 0
    if (this.shaft && car.body === 'gt' && load && rpm > this.profile[3][1]) {
      // Available source bandwidth falls in fast replay and at low output
      // rates. Back off before upper harmonics fold into the engine note.
      const bandwidth = this.bus.context.sampleRate * this.profile[2][1] / (2 * rpm * doppler)
      carry = (cabin ? .119 : .195) * load * ease((rpm - this.profile[3][1]) / 1250)
        * ease((bandwidth - 5000) / 4000)
    }
    // Allow for the extra energy through the tuned exhaust peak.
    const trim = carry ? Math.sqrt(1 - 2.78 * carry * carry) : 1
    // Both RS layers follow the same shaft speed. Their squared gains
    // still sum to one throughout the normal upper crossfade.
    const top = sustain ? weights(rpm,5,this.profile)*(1-.56*sustain) : 0
    const under = sustain ? Math.sqrt(Math.max(0,1-top*top)) : 0
    for (let j = 0; j < this.loops.length; j++) {
      const taper = j < 6 ? Math.sqrt(1-coast*coast) : coast
      const main = sustain && j===4 ? under : sustain && j===5 ? top : weights(rpm,j,this.profile)
      const weight = taper * (carry && j === 2 ? carry : main * trim)
      const speed = rpm * doppler / this.profile[j][1]
      this.loops[j].set(at, weight, speed, .018, dip ? .010 : .019)
    }
  }

  /** Let the timing camera hear the driver's exhaust recede under the
   * shutter. Tap the live engine before cabin filtering and gear noise. */
  finish(bus: AudioNode, at: number) {
    const speed = this.car.speed
    if (speed <= 7) return
    const air = filter(pan(bus), 4300)
    const level = gain(air, 0)
    this.throat.connect(level)
    move(level.gain, .453*ease((speed-7)/15), at, .006)
    move(level.gain, 0, at+.015, .272)
    move(level.gain, 0, at+.742, .116)
    move(air.frequency, 1030, at, .21)
    const factor = 343/(343+Math.min(83,speed))
    const glide = .032+1.63/Math.max(14,speed)
    for (const layer of this.loops) layer.depart(at, factor, glide, at+1.4)
    return level
  }

  stop(at: number) {
    move(this.bus.gain, 0, at, .015)
    if(this.outlets)move(this.outlets.gain,0,at,.01)
    for (const layer of this.loops) layer.stop(at+.145)
    this.scrub?.stop(at+.145)
    this.draft?.stop(at+.145)
    this.spray?.stop(at+.145)
    this.grit?.stop(at+.145)
    this.release?.stop(at+.145)
    this.turbo?.osc.stop(at+.145)
    for (const tone of this.shaft ?? []) tone.osc.stop(at+.145)
  }
}
