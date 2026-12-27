import type { CarSpec } from './spec'

/** Wheel speeds are positive travelling forward, in rad/s. */
type Shaft = { readonly omega: number; readonly grounded: boolean }

const RPM = 30 / Math.PI
const idle = 1000 / RPM
const normalUpshift = .82
const sat = (x: number) => Math.min(1, Math.max(0, x))
const limit = (x: number, cap: number) => Math.max(-cap, Math.min(cap, x))

// Each motor has a broad torque peak. Its location, height and clutch take-up
// are fractions of redline speed or rated torque. Flywheel inertia includes
// the crankshaft and input shaft (kg m²), viscous coupling is in Nm per rad/s.
const setups = {
  gt:    { final: 3.91, eta: .92,  inertia: .158, peak: .65, rise: .156, takeUp: .76, start: .35, viscous: 17 },
  rs:    { final: 4.12, eta: .925, inertia: .120, peak: .71, rise: .133, takeUp: .62, start: .39, viscous: 11 },
  rally: { final: 4.38, eta: .885, inertia: .132, peak: .62, rise: .180, takeUp: .98, start: .42, viscous: 19 },
  wedge: { final: 3.54, eta: .91,  inertia: .205, peak: .59, rise: .192, takeUp: .75, start: .32, viscous: 23 },
  dune:  { final: 4.86, eta: .915, inertia: .106, peak: .591,rise: .18,  takeUp: .709,start: .372,viscous: 21 },
  pickup:{ final: 4.56, eta: .875, inertia: .292, peak: .492,rise: .239, takeUp: .928,start: .29, viscous: 32 },
  sprint:{ final: 4.78, eta: .935, inertia: .081, peak: .73, rise: .124, takeUp: .71, start: .444,viscous: 8 },
  muscle:{ final: 3.42, eta: .915, inertia: .272, peak: .517,rise: .246, takeUp: .571,start: .304,viscous: 35 },
  arrow: { final: 3.64, eta: .919, inertia: .119, peak: .748,rise: .118, takeUp: .65, start: .421,viscous: 18 },
  estate:{ final: 3.96, eta: .891, inertia: .166, peak: .607,rise: .212, takeUp: .94, start: .395,viscous: 22 }
}

/**
 * Five-speed transaxle. The chassis owns tyre forces and wheel integration.
 * The only output to the wheels is signed shaft torque, never a target speed.
 */
export class Powertrain {
  rpm = 1000
  gear = 1
  shiftTime = 0
  readonly torque = new Float64Array(4)
  private readonly motor: typeof setups.gt
  boost = 0
  private readonly ratios = new Float64Array(6)
  private readonly redline: number
  private readonly rated: number
  private clutch = 0
  private shiftDuration = 0
  private downshift = false
  private holdTime = 0
  private limiterTime = 0
  private earlyUpshift = false
  private launchCut = false
  /** Drivers can hold any forward ratio. The clutch and automatic reverse
   * remain active, and a downshift that would overspeed the motor is blocked. */
  manual = false
  private outputSpeed = 0

  constructor(readonly spec: CarSpec) {
    const m = this.motor = setups[spec.engine]
    this.redline = spec.redline / RPM
    // Rated wheel power already includes the losses between crank and hubs.
    this.rated = 1000 * spec.power / (this.redline * m.eta)
    const k = this.redline * spec.radius * 3.6 / m.final
    this.ratios[0] = -k / (spec.engine==='sprint'?36:43)
    for (let i = 1; i <= 5; i++) this.ratios[i] = k / spec.gears[i - 1]
  }

  /** Rotational energy at the crank, in joules. */
  get flywheelEnergy() {
    return .5 * this.motor.inertia * (this.rpm / RPM) ** 2
  }

  private reduction() {
    return this.motor.final * this.ratios[Math.max(0, this.gear)]
  }

  reset(forwardSpeed: number) {
    this.outputSpeed = forwardSpeed
    this.gear = forwardSpeed < 0 ? -1 : 1
    while (this.gear > 0 && this.gear < 5 && forwardSpeed * 3.6 > .96 * this.spec.gears[this.gear - 1])
      this.gear++
    this.rpm = Math.max(1000, Math.min(this.spec.redline, forwardSpeed * this.reduction() * RPM / this.spec.radius))
    this.clutch = sat((this.rpm - 1000) / 400)
    this.torque.fill(0)
    this.shiftTime = this.holdTime = this.shiftDuration = this.limiterTime = 0
    this.downshift = this.launchCut = this.earlyUpshift = false
    this.boost = 0
  }

  private engage(direction:1|-1, early = false){
    this.gear += direction
    this.downshift = direction < 0
    this.earlyUpshift = early
    this.shiftDuration = this.spec.setup ? this.spec.setup.shift*(this.downshift?.8:1) : this.downshift ? .132 : .168
    this.clutch = 0
    this.shiftTime = this.shiftDuration
    this.holdTime = this.shiftDuration + .14
    this.limiterTime = 0
  }

  /** Only handle one edge of a shift key. The next integration step sees
   * an open clutch and no discontinuity in crank or axle speed. */
  shift(direction:1|-1, forwardSpeed:number){
    const target=this.gear+direction
    if(this.gear<1 || this.shiftTime>0 || target<1 || target>5 || forwardSpeed<-.5)return false
    const predicted=Math.max(forwardSpeed,this.outputSpeed)*3.6
    if(direction<0 && predicted>this.spec.gears[target-1]*.994)return false
    this.engage(direction)
    return true
  }

  private select(dt: number, speed: number, outputSpeed: number, gas: number, reverse: boolean, contact: boolean) {
    this.holdTime = Math.max(0, this.holdTime - dt)
    this.shiftTime = Math.max(0, this.shiftTime - dt)
    if (reverse !== (this.gear < 0)) {
      this.gear = reverse ? -1 : 1
      this.shiftTime = this.clutch = this.holdTime = this.limiterTime = 0
    }
    this.outputSpeed = outputSpeed
    if (this.manual || reverse) this.earlyUpshift = false
    if (this.manual || reverse || !contact || this.holdTime > 0) {
      this.limiterTime = 0
      return
    }
    const { gears, redline } = this.spec
    const kmh = speed * 3.6
    // Road speed gates the tachometer so a spinning wheel cannot select fifth.
    // A sustained run on the limiter during a slide warrants an earlier
    // change, but a brief flare on a bump should not interrupt the drive.
    const progress = kmh / gears[this.gear - 1]
    this.limiterTime = this.rpm > .978 * redline && gas > .62 ? this.limiterTime + dt : 0
    if (this.gear < 5 && (progress >= .963 || (progress > .70 && this.limiterTime >= .075) ||
        (progress > normalUpshift && this.rpm > .964 * redline && gas > .25))) {
      this.engage(1, progress < normalUpshift)
    } else if (this.gear > 1) {
      // Wheelspin can prompt an upshift at 70% of the lower gear's range.
      // Restoring grip there used to trigger the full-throttle kickdown at
      // 76%. Keep the ordinary 67% coast threshold until speed catches up.
      const lower = gears[this.gear - 2]
      if (kmh >= normalUpshift * lower) this.earlyUpshift = false
      if (kmh >= (.67 + (this.earlyUpshift ? 0 : .092 * gas)) * lower) return
      // Forward chassis speed falls during a slide even when driven wheels
      // are still spinning quickly. Do not select a gear that would overrev
      // the engine or kick down while the current gear is breaking traction.
      if (outputSpeed * 3.6 > .89 * lower ||
          (gas > .35 && outputSpeed - speed > Math.max(1.6, .18 * speed))) return
      this.engage(-1)
    }
  }

  /** Advance the free crank with combustion and pumping losses. */
  private freeCrank(omega: number, fraction: number, pedal: number, dt: number) {
    const m = this.motor
    const offset = (fraction - m.peak) / (1 - m.peak)
    const curve = 1 + m.rise * (1 - offset * offset)
    const drag = .052 + .064 * fraction + .094 * fraction * fraction
    // A single large turbo, driven by exhaust flow. Pressure can carry
    // through an upshift but the manifold empties when the driver lifts.
    let fill=1
    if(this.spec.engine==='estate'){
      const demand=sat((fraction-.218)/.297)*sat(pedal*1.21)
      this.boost+=(demand-this.boost)*(1-Math.exp(-dt*(demand>this.boost?2.45+5.25*fraction:8.8)))
      // At small pedal openings the throttle plate is the bottleneck.
      fill=1-(.15+.12*pedal)*(1-this.boost)
    }
    const combustion = this.rated * (pedal * curve * fill - (1 - pedal) * drag)
    return Math.max(idle, omega + combustion * dt / m.inertia)
  }

  /** Open clutch at the starting line. A hysteretic ignition cut holds
   * launch revs. Keep real crank momentum when the driver drops the clutch. */
  stage(dt: number, pedal: number) {
    this.clutch = 0
    this.torque.fill(0)
    const threshold = this.motor.start + .214
    const omega = this.rpm / RPM, fraction = omega / this.redline
    if (fraction >= threshold) this.launchCut = true
    if (fraction < threshold - .026) this.launchCut = false
    this.rpm = this.freeCrank(omega, fraction, this.launchCut ? 0 : sat(pedal), dt) * RPM
    return this.rpm
  }

  step(dt: number, wheels: readonly Shaft[], forwardSpeed: number, throttle: number,
       brake: number, handbrake: number, reverse: boolean) {
    if (!(dt > 0)) return
    const m = this.motor
    const fl = wheels[0], fr = wheels[1], rl = wheels[2], rr = wheels[3]
    const front = this.spec.split, rear = (1 - front) * (1 - sat(handbrake))
    const connected = front + rear
    const share = connected > 0 ? front / connected : 0
    const contact = (front > 0 && (fl.grounded || fr.grounded)) || (rear > 0 && (rl.grounded || rr.grounded))
    const pedal = sat(throttle) * sat(1 - brake * 4)
    const frontSpeed = (fl.omega + fr.omega) * .5, rearSpeed = (rl.omega + rr.omega) * .5
    const output = frontSpeed * share + rearSpeed * (1 - share)
    this.select(dt, forwardSpeed, output * this.spec.radius, pedal, reverse, contact)
    const ratio = this.reduction()
    const hub = ratio * output
    const omega = this.rpm / RPM, fraction = omega / this.redline
    const phase = this.shiftTime > 0 ? 1 - this.shiftTime / this.shiftDuration : 1
    const launch = this.gear <= 1

    // Open the clutch at rest. During launch, slipping plates meter the
    // initial torque as the motor builds revs, then close as speeds converge.
    const rolling = sat((hub - idle) / (idle * .36))
    const pressure = Math.max(rolling, pedal) * connected * sat((phase - .45) / .55)
    // Take up the free travel quickly, then feed in the last third of the
    // pressure slowly as the flywheel and gearbox synchronize after a shift.
    const rate = launch ? 5.2 : .5 + 12.5 * sat((.70 - this.clutch) / .046)
    this.clutch += limit(pressure - this.clutch, dt * rate)
    this.clutch = Math.min(this.clutch, pressure)
    const bite = launch ? sat((hub / this.redline - m.start) / .25) : 1
    const initial = reverse ? .30 : m.takeUp
    const capacity = this.clutch * this.rated * (initial + (1.42 - initial) * bite)

    // Torque falls on either side of the peak. The throttle is cut between
    // gears and blipped on downshifts, without teleporting flywheel speed.
    let gas = pedal * (reverse ? .34 : 1) * sat((phase - .60) / .40)
    if (this.shiftTime > 0 && this.downshift)
      gas = Math.max(gas, sat((hub - omega) / (this.redline * .10)))
    if (!launch) {
      // Keep ignition cut while the flywheel is running ahead of the
      // gearbox. At part throttle the plates synchronize more gently.
      const excess = (omega - hub) / this.redline
      gas *= sat(1 - (excess - .018 - .037 * pedal) / (.025 + .165 * pedal))
    }
    if (launch)
      gas *= 1 - sat((fraction - m.start) / .085) * sat((m.start + .035 - hub / this.redline) / .07)
    gas *= sat((.998 - fraction) / .028)
    const free = this.freeCrank(omega, fraction, gas, dt)

    // Friction impulse to match the free crank to the gearbox, limited by
    // available clutch pressure. Use the lightest unloaded wheel inertia as a
    // conservative bound. A tyre in contact can only slow synchronization.
    // On overrun the losses oppose power flowing from wheels to crank.
    const efficiency = free >= hub ? m.eta : 1 / m.eta
    const wheelInverse = .5 * (share * share + (1 - share) ** 2) / 1.04
    const inverse = 1 / m.inertia + ratio * ratio * efficiency * wheelInverse
    // The automatic clutch opens at idle and slips on excessive overrun,
    // preventing an engine stall or a violent axle lock on a missed downshift.
    const available = (free - idle) * m.inertia / dt
    // During an upshift at light throttle a fully clamped dry clutch
    // would send the crank's stored energy to the axle in a burst.
    // Meter only positive torque, keeping coast-side coupling intact.
    const feed = launch ? capacity : this.rated * Math.max(.025, pedal * (.82 + .60 * pedal))
    const clutchTorque = Math.min(feed, available, Math.max(-.42 * this.rated,
      limit((free - hub) / (dt * inverse), capacity)))
    this.rpm = Math.max(1000, Math.min(this.spec.redline, (free - clutchTorque * dt / m.inertia) * RPM))
    const drive = clutchTorque * ratio * efficiency

    // Equal/opposite viscous torques oppose speed differences. Each axle
    // conserves its torque, including the centre coupling on the rally car.
    const centre = front > 0 && rear > 0 ?
      limit((this.spec.engine==='pickup'?42:this.spec.engine==='estate'?18:30) * (frontSpeed - rearSpeed), 55 + .26 * Math.abs(drive)) * sat(1 - handbrake) : 0
    const frontTorque = drive * share - centre, rearTorque = drive - frontTorque
    const lockF = front > 0 ? limit(m.viscous * (fl.omega - fr.omega), 35 + .21 * Math.abs(frontTorque)) : 0
    const lockR = rear > 0 ? limit(m.viscous * (rl.omega - rr.omega), 45 + .25 * Math.abs(rearTorque)) : 0
    this.torque[0] = frontTorque * .5 - lockF
    this.torque[1] = frontTorque * .5 + lockF
    this.torque[2] = rearTorque * .5 - lockR
    this.torque[3] = rearTorque * .5 + lockR
  }
}
