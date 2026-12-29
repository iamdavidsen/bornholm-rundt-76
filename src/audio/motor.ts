import type { Car } from '../drive/physics'
import { clamp, ease, random, sat, TAU } from '../math'
import { motors } from './bank'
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
const shifts = ['shift0', 'shift1', 'shift2', 'shift3'] as const
const sparks = ['pop0', 'pop1', 'pop2', 'pop3', 'pop4', 'pop5'] as const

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
 * One set of buffer readers lives for the lifetime of the car, including shifts.
 */
export class Motor {
  private readonly profile
  private readonly loops: Layer[]
  private readonly throat: BiquadFilterNode
  private readonly pipe: GainNode
  private readonly far: BiquadFilterNode
  private readonly bus: GainNode
  private readonly position: StereoPannerNode
  private readonly shaft?: ReturnType<typeof flywheel>[]
  private readonly scrub?: Layer
  private readonly draft?: Layer
  private spray?: Layer
  private grit?: Layer
  private delay=0
  private turbo?: ReturnType<typeof flywheel>
  private release?: Layer
  private surge=0
  private readonly random: () => number
  private readonly phase: number
  private readonly bias: number
  private readonly hero: boolean
  private prevGear: number
  private prevLoad: number
  private prevImpact: number
  private liftPeak = 0
  private revMatch = -1
  private lastLift = -1
  private lastKnock = -1
  private nextPass = 0
  private event = 0
  private previous: number
  private oldX: number
  private oldZ: number

  constructor(readonly car: Car, bus: AudioNode, private banks: Banks, at: number, seed: number, hero: boolean | 'trackside' = false) {
    this.hero = !!hero
    this.random = random(3974 + seed * 263)
    this.phase = this.random() * TAU
    this.bias = hero ? 1 : .98 + .04 * this.random()
    this.previous = at
    this.oldX = car.x
    this.oldZ = car.z
    this.prevGear = car.gear
    this.prevLoad = car.throttle
    this.prevImpact = car.impact
    this.profile = motors[car.body]
    this.position = pan(bus)
    this.bus = gain(this.position, 0)
    this.far = filter(this.bus, 14900)
    this.throat = filter(this.far, 3900)
    this.pipe = gain(this.throat, 0)
    this.loops = this.profile.slice(0, hero ? 8 : 6).map(([name, rpm]) =>
      new Layer(banks, name, this.pipe, at, car.rpm * this.bias / rpm, this.random() * .96))
    // At trackside we keep all eight exhaust bands on the featured car,
    // replacing transmission and cabin detail with external tyre sound.
    if (hero === true) {
      this.shaft = [1,2,4,30].map(order => flywheel(this.far, at, car.rpm / 120 * order))
      if(car.body==='estate'){
        this.turbo=flywheel(this.far,at,930)
        const air=filter(this.far,2160,'bandpass',1)
        this.release=new Layer(banks,'wind',air,at,1.7)
      }
    } else {
      this.scrub = new Layer(banks, 'squeal', this.far, at, 1, this.random())
      this.draft = new Layer(banks, 'paving', this.far, at, 1, this.random())
    }
  }

  private fx(key: Clip, at: number, level: number, pitch: number) {
    shot(this.far, this.banks, key, at+this.delay, level, pitch)
  }

  private mechanical(at: number, dt: number, n: number, doppler: number, cabin: boolean) {
    const car = this.car
    const change = car.gear !== this.prevGear
    const hot = n > .48 && car.gear > 0
    const lift = this.liftPeak > .61 && car.throttle < .20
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
      const up = car.gear > this.prevGear
      const moving = car.gear > 0 && this.prevGear > 0
      const click = this.hero ? (cabin ? .327 : .211) : .093
      this.fx(shifts[this.event % 4], at, click * (moving ? 1 : .48),
        doppler * (.95 + .17 * this.random()))
      if (moving && !up) this.revMatch = at
      if (moving && hot && (this.hero || this.random() > .31)) {
        const main = (up ? .382 + .157 * this.prevLoad : .374) * (this.hero ? 1 : .74)
        this.fx(sparks[this.event % 6], at + .023, main, pitch * (.88 + .20 * this.random()))
        if (this.hero && this.random() > .40)
          this.fx(sparks[(this.event + 4) % 6], at + .123, main * .38, pitch * 1.07)
      }
      this.event++
      this.lastLift = at
      this.liftPeak = 0
    } else if (lift && hot && this.hero && at - this.lastLift > .47) {
      this.lastLift = at
      this.liftPeak = 0
      const level = .068 + .185 * n
      this.fx(sparks[(this.event + 2) % 6], at + .044, level, pitch * (1.07 + this.random() * .23))
      if (n > .72 && this.random() < .72)
        this.fx(sparks[(this.event + 5) % 6], at + .104 + this.random() * .09, level * .67, pitch)
      this.event++
    }
    const hit = car.impact
    if (hit > Math.max(1.05, this.prevImpact * 1.12) && at - this.lastKnock > .205) {
      this.lastKnock = at
      const level = .057 + .80 * sat((hit - .8) / 18) ** .68
      const sound = hit > 11 ? 'crash' : hit > 3.8 ? 'bang' : 'bump1'
      this.fx(sound, at, level * (this.hero ? 1 : .82), doppler * (1.08 - .17 * this.random()))
      if (hit > 6 && car.speed > 5)
        this.fx('scrape', at + .037, level * .28, doppler * (.91 + this.random() * .37))
    }
    this.liftPeak = Math.max(car.throttle, this.liftPeak * Math.exp(-dt * 2.8))
    this.prevGear = car.gear
    this.prevLoad = car.throttle
    this.prevImpact = hit
  }

  private resonance(at: number, rpm: number, n: number, level: number, load: number, cabin: boolean) {
    if (!this.shaft) return
    const order = [1,2,4]
    const centre = timbre[this.car.body][0]
    for (let i=0; i<3; i++) {
      const tone = this.shaft[i]
      const f = rpm * order[i] / 120
      const peak = Math.exp(-.5 * ((f-centre)/22)**2) * ease((f - 28)/17)
      move(tone.osc.frequency, f, at, .018)
      move(tone.amp.gain, level * peak * (.041 + load * .019) * (cabin ? 1.19 : 1), at)
    }
    const mesh = this.shaft[3], reverse = this.car.gear < 0
    const gearOrder = reverse ? 17 : timbre[this.car.body][1]
    const roll = ease(this.car.speed / (reverse ? 4 : 15))
    move(mesh.osc.frequency, rpm * gearOrder / 120 * (1 + .0021 * Math.sin(at*33)), at, .018)
    move(mesh.amp.gain, (reverse ? .014 : cabin ? .0052 : .0027) * roll * (.36 + .64*n) * (.44+.56*load), at)
  }

  update(at: number, listener: CameraEar, heading: number, cabin: boolean, replayRate=0) {
    const car = this.car
    const dt = clamp(at-this.previous, .001, .14)
    // A restart or teleport is not a gear change, impact or sudden lift.
    if (at-this.previous > .44 || (car.x-this.oldX)**2 + (car.z-this.oldZ)**2 > (11+dt*85)**2) {
      this.prevGear = car.gear
      this.prevImpact = car.impact
      this.prevLoad = car.throttle
      this.liftPeak = 0
      this.revMatch = -1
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
      this.scrub.set(at, (.282 - .079*wet) * ease(slip), .89 * doppler * (1+.19*slip))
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
    const dip = ease(car.shiftTime/.092)
    const throttle = car.throttle
    const kick = sat((throttle-this.prevLoad)/dt/8)
    this.mechanical(at,dt,n,doppler,cabin)
    // On a downshift the driveline brings the shaft up to the lower gear's
    // measured speed. Open the intake briefly during that actual rise.
    const elapsed = at-this.revMatch
    const blip = ease(elapsed/.062) * ease((.272-elapsed)/.201)
    const load = Math.max(.73*blip, throttle * (1-.87*dip))
    const body = (.42 + .58 * Math.sqrt(n)) * (.448 + .552 * load**.58)
    const idle = .102 * ease((2100-car.rpm)/1050)
    const voice = (.99 * body + idle + .093 * car.brake + .116 * kick + .032*blip)
      * (1-.39*dip*(1-blip)) * (1-.29*cut) * (car.grounded ? 1 : .86)
    move(this.pipe.gain, voice, at, dip > .25 ? .009 : .018)
    const freq = 1940 + 1050*n + load * (4610 + 5490*n)
    move(this.throat.frequency, Math.min(this.bus.context.sampleRate*.46,freq*timbre[car.body][3]), at, .027)
    this.resonance(at, rpm*doppler, n, voice, load, cabin)
    const coast = this.hero ? .78 * ease((rpm-1520)/1160) * (1-load)**1.42 : 0
    for (let j = 0; j < this.loops.length; j++) {
      const taper = j < 6 ? Math.sqrt(1-coast*coast) : coast
      const weight = weights(rpm, j, this.profile) * taper
      const speed = rpm * doppler / this.profile[j][1]
      this.loops[j].set(at, weight, speed, .018, dip ? .010 : .019)
    }
  }

  stop(at: number) {
    move(this.bus.gain, 0, at, .015)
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
