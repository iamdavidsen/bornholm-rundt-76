import { weatherGrip, type CarSpec, type Surface, type Wheel } from './spec'
import { clamp, sat } from '../math'

const G = 9.81
// Longitudinal and lateral friction coefficients, stiffness of the contact
// patch relative to dry asphalt, rolling resistance in m/s² and deformation
// loss in 1/m. Each tyre sees its own surface, including split-grip braking.
export const GROUND = {
  asphalt: { x: 1.073, y: 1.106, shear: 1,   roll: .146, sink: 0,       sliding: .89, optimum:.105 },
  gravel:  { x: .785,  y: .802,  shear: .62, roll: .39,  sink: .00085, sliding: .90, optimum:.17  },
  // Dry stubble and pasture, packed coastal sand, and exposed bedrock.
  // Deformation consumes power with speed. Sustained fast driving is possible
  // on firm fields, but a soft beach still takes more power to cross.
  grass:   { x: .699,  y: .630,  shear: .51, roll: .46,  sink: .00112, sliding: .885,optimum:.195 },
  sand:    { x: .604,  y: .540,  shear: .42, roll: .745, sink: .00181, sliding: .865,optimum:.23  },
  rock:    { x: .694,  y: .701,  shear: .57, roll: .455, sink: .00107, sliding: .815,optimum:.19  }
} satisfies Record<Surface, object>

const shrink = (momentum:number, maxBrake:number) =>
  momentum > maxBrake ? momentum - maxBrake : momentum < -maxBrake ? momentum + maxBrake : 0

/**
 * Brush tyre force divided by the unsaturated spring force. The polynomial
 * is the integral over the sticking/sliding regions of a parabolic contact
 * patch. After full sliding, friction fades towards the kinetic coefficient.
 */
function brush(q: number, kinetic: number) {
  if (q < 3) return 1 - q * (1 / 3 - q / 27)
  const d = q - 3
  return (kinetic + (1 - kinetic) / (1 + .21 * d * d)) / q
}

/** Independent unsprung mass, wheel spin and transient contact patch. SI units.
 * hub is the hub height minus the tyre's loaded radius. The visible wheel
 * always rests on the surface, even while the tyre deflects under load. */
export class Corner implements Wheel {
  x = 0; y = 0; z = 0
  offset = 0; spin = 0; steer = 0; slip = 0
  surface: Surface = 'asphalt'
  damp = 0
  rain = 0
  get wet() { return this.damp > 0 }
  set wet(value: boolean) { this.damp = value ? 1 : 0; this.rain = 0 }
  get adhesion() { return weatherGrip(this.surface, this.damp, this.rain) }
  grounded = true
  height = 0; rate = 0
  load = 0
  hub = 0; hubVy = 0; compression = 0; springForce = 0
  omega = 0
  ratio = 0; angle = 0
  fx = 0; fy = 0
  normalFx = 0; normalFy = 0
  longitudinal = 0; lateral = 0
  /** Effective angular momentum change about the local axle, Nm. */
  spinTorque = 0
  brakeTorque = 0
  driveTorque = 0
  tread = 0
  scrubbing = 0
  readonly front:boolean
  readonly arm:number
  readonly wt:number
  readonly rest:number
  readonly unsprung:number
  readonly sprung:number
  readonly inertia:number
  readonly spring:number
  readonly damper:number
  readonly bar:number
  readonly sidewall:number
  readonly carcass:number
  readonly treadRate:number
  readonly hanging:number
  readonly bump:number
  private shearX = 0; private shearY = 0
  private previousRate = 0

  constructor(readonly right:number, readonly forward:number, readonly weight:number, readonly spec:CarSpec) {
    this.front = forward > 0
    this.arm = forward - (spec.front - .5) * spec.wheelbase
    this.wt = spec.mass * weight
    this.rest = this.wt * G
    const gravel = spec.drive === 'AWD'
    const tuning=spec.setup, axle=this.front?0:1
    this.unsprung = this.wt * (tuning?.unsprung??(gravel ? .147 : .131))
    this.sprung = this.wt - this.unsprung
    this.inertia = clamp((10.4 + (spec.mass - 960) * .0049) * spec.radius ** 2, 1.04, tuning?2.36:1.32)
    this.spring = spec.spring * this.sprung
    this.damper = (tuning?.damper??1.22) * Math.sqrt(this.spring * this.sprung)
    this.bar = this.spring * (tuning?tuning.bar[axle]:spec.drive==='RWD' && spec.front>.45 ? (this.front?.09:.11) : this.front ? (gravel ? .064 : .125) : (gravel ? .045 : .066))
    this.sidewall = tuning?.sidewall??(gravel ? 176000 : 211000) * (spec.width / 1.84)
    this.treadRate = tuning?.tread[axle]??(this.front ? 16.9 : 19.7)
    this.carcass = 2 * .132 * Math.sqrt(this.sidewall * this.unsprung)
    this.hanging = this.sprung * G / this.spring
    this.bump = tuning?.bump??(gravel ? .114 : .081)
  }

  reset(speed:number) {
    this.y = this.hub = this.height
    this.hubVy = this.previousRate = this.rate = this.compression = this.steer = this.offset = this.spin = 0
    this.shearX = this.shearY = this.slip = this.scrubbing = this.ratio = this.angle = 0
    this.fx = this.fy = this.normalFx = this.normalFy = this.longitudinal = this.lateral = 0
    this.spinTorque = this.driveTorque = this.brakeTorque = 0
    this.load = this.rest
    this.springForce = this.sprung * G
    this.tread = speed
    this.omega = speed / this.spec.radius
    this.grounded = true
  }

  /** Positive travel compresses the spring. Bump and rebound have separate damping.
   * The axle bar reacts only to the difference between the two wheel travels. */
  springLoad(mountVy:number,otherTravel:number) {
    const d = this.compression, velocity = this.hubVy - mountVy
    const compression = Math.max(0, d - this.bump)
    const droop = Math.min(0, d + this.hanging + .029)
    const stop = this.spring * (compression * (4 + 66 * compression) + 7 * droop)
    const digressive = 1 - .38 * sat((Math.abs(velocity) - .36) / 1.7)
    const damper = this.damper * velocity * (velocity > 0 ? .88 : 1.09 + .75 * sat((d - .03) / .06)) * digressive
    const hit = Math.max(0, velocity - 1.3)
    // The hydraulic stop dissipates landing energy before it can return
    // through the springs. An unloaded airborne wheel contributes no road force.
    const landing = this.sprung * hit * hit * (7.5 + 23 * sat((d + .04) / .126))
    const force = this.sprung * G + this.spring * d + this.bar * (d - otherTravel) + damper + stop + landing
    this.springForce = clamp(force, -this.sprung * 88, this.sprung * 730)
    return this.springForce
  }

  vertical(dt:number) {
    const penetration = this.height - this.hub + this.rest / this.sidewall
    const closing = this.rate - this.hubVy
    this.load = penetration <= 0 ? 0 : Math.max(0, this.sidewall * penetration + this.carcass * closing)
    this.hubVy += ((this.load - this.springForce) / this.unsprung - G) * dt
    // A pneumatic tyre has finite sidewall travel. Enforce the rim clearance
    // with an inelastic unilateral contact impulse at the end of compression.
    const clearance = this.hub - this.height + .041
    // Only a sustained rise can push the rim upwards. Projecting another
    // full step of terrain motion at a kerb would launch the wheel off it.
    const rise = Math.max(0, Math.min(this.rate, this.previousRate))
    const limit = Math.min(rise, -clearance / dt)
    this.previousRate = this.rate
    if(this.hubVy < limit && penetration > 0) {
      this.load += (limit - this.hubVy) * this.unsprung / dt
      this.hubVy = limit
    }
    this.grounded = this.load > 4
    this.hub += this.hubVy * dt
  }

  /** Resolve the wheel in its own frame. Integrate angular velocity from
   * drive torque, friction brakes, and the reaction from the contact patch.
   * Unlike a kinematic wheel, angular speed is never prescribed by road speed. */
  resolve(dt:number, u:number, v:number, driveNm:number, serviceNm:number, hand:number, escNm:number, spinAllowed=0) {
    const spec = this.spec, r = spec.radius, moi = this.inertia
    const co = Math.cos(this.steer), si = Math.sin(this.steer)
    const vx = u * co + v * si, vy = v * co - u * si
    const wheelSpeed = this.omega * r
    const speed = Math.abs(vx)
    const ref = Math.max(1.7, speed, Math.abs(wheelSpeed) * .37)
    const old = this.omega
    this.ratio = (wheelSpeed - vx) / ref
    this.angle = Math.atan2(vy, Math.max(speed, 1.9))
    const material = GROUND[this.surface]
    // Both axes share the reduced friction ellipse. Keep the tread spring
    // stiffness, so peak force and the slip at which it occurs fall together.
    const adhesion = this.adhesion
    const tyre = spec.grip * (this.surface === 'asphalt' ? 1 : spec.loose) * adhesion
    const optimum = material.optimum * adhesion
    const loadRatio = Math.min(3.2, this.load / this.rest)
    const contact = this.rest * loadRatio * (1.095 - .095 * loadRatio) * tyre
    const peakX = material.x * contact
    const peakY = material.y * contact
    const momentum = old * moi + driveNm * dt
    const driveSlip = Math.sign(driveNm) * this.ratio
    const brakeSlip = -Math.sign(vx) * this.ratio

    // Anti-lock valves meter hydraulic torque. The cable-operated handbrake
    // bypasses ABS. A spinning driven wheel can also be braked individually.
    const valve = sat(1.08 - (brakeSlip - optimum * .67) * 4.7)
    const steerReserve = sat(Math.abs(this.angle) * material.shear * 8.2)
    const absCap = peakX * r * (1.044 - .34 * steerReserve * steerReserve)
    const absBrake = Math.min(serviceNm, absCap) * valve
    const traction = driveNm * vx >= 0 && Math.abs(driveNm) > 27 ?
      sat((driveSlip - optimum) * 5.4) * Math.abs(driveNm) * .56 : 0
    const brake = (speed < 2.4 ? serviceNm : absBrake) + hand * 2800 + escNm + traction*(1-spinAllowed)
    this.driveTorque = driveNm
    this.brakeTorque = brake
    if (!this.grounded) {
      this.omega = shrink(momentum, brake * dt) / moi
      this.fx = this.fy = this.longitudinal = this.lateral = 0
      this.slip = this.scrubbing = this.shearX = this.shearY = 0
    } else {
      // Rolling relaxation lengths model how tread stress builds and unwinds.
      // Solve angular slip implicitly with a linearised friction stiffness, so
      // the wheel can smoothly pass through zero at low speeds without chatter.
      const kx = 21.3 * material.shear / (material.x * tyre)
      const ky = this.treadRate * clamp(1-.15*(loadRatio-1),.68,1.12) * material.shear / (material.y * tyre)
      const length = (.205 + .073 * loadRatio) * (this.surface === 'asphalt' ? 1 : 1.26)
      const sx = dt / (.82 * length + dt * ref)
      // A spinning tyre replaces tread in the patch even at walking pace.
      // Renew both components of the shear strain at the same rolling speed.
      const sy = dt / (1.26 * length + dt * Math.max(ref, 2.25))
      const residual = this.shearX * (1 - sx * ref) - sx * vx
      this.shearY += sy * (-vy - Math.max(ref, 2.25) * this.shearY)
      const y = ky * this.shearY
      const previous = kx * this.shearX
      const linear = kx * peakX * brush(Math.sqrt(previous * previous + y * y), material.sliding)
      const predicted = shrink(momentum - dt * r * linear * residual, brake * dt) /
        (moi + dt * r * r * linear * sx)
      this.shearX = residual + sx * predicted * r
      const x = kx * this.shearX
      const slip = Math.sqrt(x * x + y * y)
      const saturation = brush(slip, material.sliding)
      this.fx = peakX * x * saturation
      this.fy = peakY * y * saturation
      this.omega = shrink(momentum - this.fx * r * dt, brake * dt) / moi
      this.longitudinal = co * this.fx - si * this.fy
      this.lateral = si * this.fx + co * this.fy
      this.scrubbing = Math.hypot(wheelSpeed - vx, vy)
      this.slip = sat((slip - .97) * .43) * sat((this.scrubbing - .52) / 2.4)
    }
    this.spinTorque = (this.omega - old) * moi / dt
    this.tread = this.omega * r
    this.spin -= .5 * (old + this.omega) * dt
  }
}
