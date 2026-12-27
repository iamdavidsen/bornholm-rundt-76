import { FIXED_DT, steeringLock, stormGrip, weatherGrip, wetGrip,
  type Car, type DriveInput, type Ground, type Surface } from '../drive/physics'
import { angle as wrap, clamp, sat } from '../math'
import { lineIndex, project, sample, type RouteSample } from './line'

type Route = readonly RouteSample[]
interface Junction {
  s: number
  turn: number
  exit: number
  severity: number
}

/**
 * Cache braking envelopes per route, shared by every driver. Tangents measured
 * over a single short segment are noisy, so estimate curvature from a wider
 * chord on each side. Record abrupt junctions separately for earlier turn-in.
 */
class PaceNotes {
  private readonly dry: Float32Array
  private readonly wet: Float32Array
  private readonly storm: Float32Array
  readonly bend: Float32Array
  readonly surface: Surface[] = []
  readonly junction: (Junction | undefined)[] = []

  constructor(line: Route, readonly ground?: Ground) {
    const n = line.length
    this.dry = new Float32Array(n)
    this.wet = new Float32Array(n)
    this.storm = new Float32Array(n)
    this.bend = new Float32Array(n)
    // Sample the material under the route. Gravel pace hints also cover
    // cross-country courses that run over fields, sand and road crossings.
    const height = ground ? Float32Array.from(line, (p, i) => {
      const patch = ground(p.x, p.z)
      this.surface[i] = patch.surface
      return patch.height
    }) : undefined
    for (let i = n - 1; i >= 0; i--) {
      const p = line[i]
      const a = sample(line, p.s - 8), b = sample(line, p.s + 8)
      const incoming = Math.atan2(p.x - a.x, a.z - p.z)
      const outgoing = Math.atan2(b.x - p.x, p.z - b.z)
      const angle = i === 0 || i === n - 1 ? 0 : wrap(outgoing - incoming)
      const curvature = 4 * Math.sin(angle * .5) / Math.max(8, b.s - a.s)
      this.bend[i] = curvature
      if (i > 0 && i < n - 1) {
        const entry = Math.atan2(p.x - line[i - 1].x, line[i - 1].z - p.z)
        const exit = Math.atan2(line[i + 1].x - p.x, p.z - line[i + 1].z)
        const turn = wrap(exit - entry)
        if (Math.abs(turn) > 1.22) {
          const severity = sat((Math.abs(turn) - 1.45) / 1.25)
          const junction = { s: p.s, turn, exit, severity }
          for (let j = lineIndex(line, p.s - 98); j < n && line[j].s < p.s + 14; j++)
            this.junction[j] = junction
        }
      }
      // Work back from every apex using v² = u² + 2as. Reserve tyre force for steering.
      const loose = p.surface === 'gravel'
      // Vertical curvature unloads the suspension over a crest. Combine that
      // loss of normal force with horizontal curvature, and brake sooner downhill.
      let crest = 0, grade = 0
      if (height && i >= 3 && i + 3 < n) {
        const ahead = Math.max(.01, line[i + 3].s - p.s)
        const back = Math.max(.01, p.s - line[i - 3].s)
        const rise = (height[i] - height[i - 3]) / back
        const fall = (height[i + 3] - height[i]) / ahead
        grade = clamp((rise + fall) * .5, -.2, .2)
        crest = clamp(2 * (rise - fall) / (ahead + back) - .00018, 0, .009)
      }
      const surface = this.surface[i] ??= p.offRoad ?? p.surface
      const resist = Math.max(.001, Math.abs(curvature) + .72 * crest)
      const speedAt = (speed: Float32Array, grip: number) => {
        const corner = (loose ? 5.25 : 8.95) * grip / resist
        const approach = i === n - 1 ? Infinity : speed[i + 1] ** 2 +
          2 * ((loose ? 4.7 : 7.1) * grip + Math.min(0, grade * 9.81)) * (line[i + 1].s - p.s)
        speed[i] = Math.sqrt(Math.min((loose ? 44 : 68) ** 2, corner, approach))
      }
      speedAt(this.dry, 1)
      speedAt(this.wet, Math.fround(wetGrip[surface]))
      speedAt(this.storm, Math.fround(stormGrip[surface]))
    }
  }

  // Braking energy varies linearly with grip. Blend squared speeds at
  // the current look-ahead point, without rebuilding plans every frame.
  speed(i: number, damp: number, rain: number) {
    if (!damp) return this.dry[i]
    const wet = this.wet[i] ** 2
    const film = wet + rain * (this.storm[i] ** 2 - wet)
    const dry = this.dry[i] ** 2
    return Math.sqrt(dry + damp * (film - dry))
  }
}

const notes = new WeakMap<Route, PaceNotes>()

interface Traffic {
  /** Along-road gap, lateral position and progress rate in the frame of the route. */
  gap: number
  side: number
  speed: number
  width: number
  length: number
}

/**
 * A driver only emits controller inputs. It cannot change a car's position, velocity,
 * acceleration or tyre grip. Distances are metres along the full, unrolled course.
 * Use once per tick, then feed the returned controls into Car.step.
 */
export class Driver {
  readonly line: Route
  readonly difficulty: number
  readonly skill: number
  targetSpeed = 0
  offset = 0
  needsReset = false

  private readonly notes: PaceNotes
  private readonly preference: number
  private readonly phase: number
  private readonly gridIndex: number
  private readonly controls: DriveInput = {
    steer: 0, steerResponse: 0, throttle: 0, brake: 0, handbrake: false, cornerHelp: 0, stability: 1
  }
  private readonly traffic: Traffic[] = []
  private readonly launchDelay: number
  private gridSide = 0
  private elapsed = 0
  private lastProgress = 0
  private stalled = 0
  private lost = 0
  private reverse = 0
  private reverseSteer = 0
  private avoidIn = 0
  private evade = 0
  private lane = 0
  private speedLimit = Infinity
  private waiting = false
  private clearBehind = true
  private initial = true

  constructor(line: Route, gridIndex: number, difficulty = .55, ground?: Ground) {
    this.line = line
    this.gridIndex = gridIndex
    this.difficulty = sat(difficulty)
    const plan = notes.get(line)
    this.notes = plan && plan.ground === ground ? plan : new PaceNotes(line, ground)
    notes.set(line, this.notes)
    // Deterministic field: neither the grid slot nor model alone decides the pace.
    const n = gridIndex + 1
    this.phase = n * 2.39996323
    this.preference = Math.sin(this.phase) * .68
    // The pole sitter is the head-to-head rival. Keep one skilled driver at
    // the front even on Touring, with a gentler pace through the midfield.
    const rival = gridIndex === 0
    const variation = Math.cos(2.1 * this.phase)
    this.skill = rival ? .757 + .202 * this.difficulty :
      .615 + .42 * this.difficulty - .112 * this.difficulty ** 2 + variation * .036
    this.launchDelay = .08 + .12 * (1 - this.difficulty) + .07 * (1 + Math.cos(this.phase)) + .01 * n
  }

  /** Call after returning the car to a safe point on the road. */
  reset(progress: number) {
    this.needsReset = false
    this.initial = true
    this.lastProgress = progress
    this.stalled = this.lost = this.reverse = this.avoidIn = this.evade = 0
    this.offset = this.lane = this.targetSpeed = 0
    this.speedLimit = Infinity
    this.waiting = false
    this.controls.brake = this.controls.throttle = this.controls.steer = 0
    this.controls.handbrake = false
  }

  /** Refresh nearby traffic at 12 Hz in road coordinates, including cars just behind. */
  private observe(car: Car, s: number, cars: readonly Car[], side: number, ideal: number, room: number,
                  edge: number, junction?: Junction) {
    let count = 0, obstruction = false
    const toCorner = junction ? junction.s - s : Infinity
    for (const other of cars) {
      if (car === other) continue
      const dx = other.x - car.x, dz = other.z - car.z
      const d2 = dx * dx + dz * dz
      // Only extend the traffic search for a potential obstruction. At
      // 180 km/h a stationary car 72 m away is already inside braking distance.
      const horizon = other.speed < car.speed * .55 ? Math.max(72, car.speed * 2.4) : 72
      if (d2 > horizon * horizon || Math.abs(car.y - other.y) > 3 + .24 * Math.sqrt(d2)) continue
      const p = project(this.line, other.x, other.z, s, horizon + 13)
      let gap = p.s - s
      if (p.s <= this.line[0].s) {
        const first = this.line[0]
        gap += Math.min(0, (other.x - first.x) * Math.sin(p.heading) - (other.z - first.z) * Math.cos(p.heading))
      }
      if (gap < -14 || gap > horizon || Math.abs(p.offset) > room + 4) continue
      const t = this.traffic[count++] ??= { gap: 0, side: 0, speed: 0, width: 0, length: 0 }
      t.gap = gap
      t.side = p.offset
      t.speed = other.vx * Math.sin(p.heading) - other.vz * Math.cos(p.heading)
      t.width = (car.spec.width + other.spec.width) * .5
      t.length = (car.spec.length + other.spec.length) * .5
      if (gap > 0 && t.speed < .55 * car.speed && Math.abs(t.side - side) < t.width + .4)
        obstruction = true
    }
    if (obstruction) room = Math.max(room, Math.min(2.85, edge - .68))
    // Price several passing lines, penalising crossing in front of an overlapping car.
    // The change penalty makes a driver commit to one side until clear.
    let best = Infinity, chosen = ideal
    for (let i = -5; i <= 6; i++) {
      const candidate = i === 6 ? clamp(ideal, -room, room) : i * room * .2
      let cost = .54 * (candidate - ideal) ** 2 + .34 * (candidate - this.lane) ** 2
      for (let j = 0; j < count; j++) {
        const t = this.traffic[j]
        const closing = car.speed - t.speed
        const reach = 11 + car.speed * .27 + Math.max(0, closing) * 2.1
        if (t.gap > reach || t.gap < -7 - Math.max(0, -closing) * .5) continue
        if (toCorner < 82 && toCorner > -2) {
          if (t.gap > t.length + 1.4) continue
          // A safely trailing car in a hairpin queue must not force this
          // driver up the inside, across the oncoming exit lane. Keep a
          // half-second margin for a rival still closing from behind.
          if (junction && junction.severity > .5 && t.gap < -t.length - 1.4 - .5 * Math.max(0, -closing)) continue
        }
        const crossing = (candidate - t.side) * (side - t.side) < 0
        if (crossing && Math.abs(t.gap) < t.length + 2.5) cost += 160
        const clearance = Math.abs(candidate - t.side) - t.width
        const urgency = sat((reach - t.gap) / Math.max(4, reach - 7))
        const blocker = sat((.85 - clearance) / .95)
        cost += blocker * (14 + 35 * urgency) * urgency
        if (t.gap < t.length + 1 && clearance < 0) cost += 42 * -clearance
      }
      if (cost < best) {
        best = cost
        chosen = candidate
      }
    }
    this.lane = chosen
    this.speedLimit = Infinity
    this.evade = 0
    this.waiting = false
    this.clearBehind = true
    for (let j = 0; j < count; j++) {
      const t = this.traffic[j]
      const overlap = Math.abs(t.side - side) - t.width
      if (t.gap <= 0) {
        if (t.gap > -10 && overlap < .65) this.clearBehind = false
        continue
      }
      // Form a queue for the very tight junctions. A second lane on approach
      // does not imply room for two independent turning arcs at the apex.
      const queue = toCorner < 82 && toCorner > -2 && t.gap < toCorner + 12
      const passing = !queue && Math.abs(t.side - chosen) - t.width > .27
      if (overlap > .46 && passing) continue
      // When running up on a much slower car with a clear lane beside it,
      // turn in immediately and leave grip for steering under braking.
      const closing = car.speed - t.speed
      if (passing && closing > 5) {
        const time = Math.max(0, t.gap - t.length) / closing
        this.evade = Math.max(this.evade, sat((closing - 5) / 8) * sat((2.1 - time) * 1.3))
      }
      if (passing && overlap > .06 && Math.abs(t.speed) < .6 && car.speed < 3) {
        this.speedLimit = Math.min(this.speedLimit, 2.6)
        continue
      }
      if (t.gap < 11 && t.speed < 4) this.waiting = true
      const margin = passing ? 1.15 : (queue ? 1.8 : 1.65) + car.speed * .18
      const space = t.gap - t.length - margin
      if (overlap > .16 && !passing && space < 0) {
        // Two abreast: drop back smoothly, instead of a panic stop that
        // propagates through the entire grid. Keep rolling in the open lane.
        const yieldSpeed = Math.max(2.2, t.speed + Math.max(-3.2, .71 * space))
        this.speedLimit = Math.min(this.speedLimit, yieldSpeed)
        continue
      }
      if (space > 0) {
        this.speedLimit = Math.min(this.speedLimit, Math.sqrt(Math.max(0, t.speed) ** 2 + 11 * space))
      } else {
        this.speedLimit = Math.min(this.speedLimit, Math.max(0, t.speed + .85 * space))
      }
    }
  }

  update(car: Car, progress: number, cars: readonly Car[], playerProgress: number, dt = FIXED_DT): DriveInput {
    const cmd = this.controls
    const here = sample(this.line, progress)
    const dx = car.x - here.x, dz = car.z - here.z
    const cos = Math.cos(here.heading), sin = Math.sin(here.heading)
    const side = dx * cos + dz * sin
    const s = here.s + (progress <= this.line[0].s ?
      Math.min(0, dx * sin - dz * cos) : 0)
    const speed = car.speed
    // At speed even a modest lane change can use up the lateral grip
    // needed for the bend. Leave a margin outside the two passing lines.
    const edge = (here.width - car.spec.width) * .5
    const margin = Math.max(.25, edge - .68 - .65 * sat((speed - 23) / 22))
    // On wide Touring grids have the midfield hold their starting side
    // through the launch. This leaves space to pass as the field brakes
    // for the first bend. The pole sitter can take the racing line.
    if (this.initial) this.gridSide = this.elapsed === 0 && speed < 1 ? Math.sign(side) : 0
    const launch = this.gridSide && cars.length >= 4 ? sat(1 - this.difficulty / .45) *
      sat((16 - this.elapsed) / 4) * sat((here.width - 9.5) / 1.5) : 0
    const room = Math.min(Math.max(2.95 * launch, 1.95 + 1.35 * sat((33 - speed) / 28)), margin)
    this.elapsed += dt
    if (this.initial) {
      this.lastProgress = s
      this.lane = this.offset = clamp(side, -room, room)
      this.initial = false
    }
    this.stalled += dt
    if (s > this.lastProgress + 2.4) {
      this.lastProgress = s
      this.stalled = 0
    }
    this.lost = Math.abs(side) > margin + 6 ? this.lost + dt : 0
    if (this.stalled > (this.waiting ? 12 : 5.8) || this.lost > 2.6) this.needsReset = true

    // A small pace adjustment at lower difficulty keeps a scattered field in sight.
    const spacing = clamp(cars.length * .5 - this.gridIndex, -10, 10) * 5.3
    const gap = clamp((playerProgress - progress + spacing) / 120, -1, .65)
    const pace = this.skill + .135 * gap * (1 - this.difficulty) ** 1.65
    const preview = Math.max(5.3, speed * .74)
    const aimS = s + preview
    const i = lineIndex(this.line, aimS)
    const far = lineIndex(this.line, aimS + 22 + speed * .36)
    const apex = clamp(this.notes.bend[i] * 34, -1, 1)
    const entry = clamp(this.notes.bend[far] * 36, -1, 1)
    let ideal = this.preference + .66 * apex - .78 * entry +
      .17 * Math.sin(s * .019 + this.phase)
    if (launch && this.gridIndex > 0) ideal += (this.gridSide * 2.95 - ideal) * launch
    const junction = this.notes.junction[here.index]
    if (junction) {
      const { turn, severity } = junction
      const entry = -Math.sign(turn) * room * (.22 + .73 * severity)
      const approach = sat((55 - (junction.s - s)) / 19) * sat((junction.s + 8 - s) / 15)
      ideal += (entry - ideal) * approach
    }
    this.avoidIn -= dt
    if (this.avoidIn <= 0) {
      this.observe(car, s, cars, side, ideal, room, edge, junction)
      this.avoidIn += 1 / 12
    }
    const slew = 2.55 + 18 * this.evade
    this.offset += clamp((this.lane - this.offset) * (2.45 + 7 * this.evade), -slew, slew) * dt
    const limit = Math.max(room, Math.min(edge - .68, Math.abs(this.lane)))
    this.offset = clamp(this.offset, -limit, limit)

    const steerAt = aimS - speed * .24 * this.evade
    const aim = sample(this.line, steerAt, this.offset)
    // Continue through the finish instead of aiming back at the last sample.
    const beyond = Math.max(0, steerAt - aim.s)
    const tx = aim.x + beyond * Math.sin(aim.heading) - car.x
    const tz = aim.z - beyond * Math.cos(aim.heading) - car.z
    const bearing = wrap(Math.atan2(tx, -tz) - car.heading)
    const angle = wrap(bearing - car.yawRate * .092 - car.slip * .65)
    const curvature = 2 * Math.sin(clamp(angle, -1.57, 1.57)) / Math.max(3, Math.hypot(tx, tz))
    const steering = Math.atan(car.spec.wheelbase * curvature) + .0021 * curvature * speed * speed
    const lock = steeringLock(car.spec.wheelbase, speed)
    // The controller already meters engine power. Compensate for the variable
    // ratio near centre, especially when making small corrections at speed.
    const normalized = steering / lock
    const weight = (.085 + .41 * sat((speed - 14) / 22)) * (1 - sat(Math.abs(normalized)))
    cmd.steer = clamp(normalized * 1.028 / (1 - weight), -1, 1)

    const conditions = this.notes.ground?.conditions
    const damp = conditions?.damp ?? car.wheels[0].damp
    const rain = conditions?.rain ?? car.wheels[0].rain
    const plan = this.notes.speed(lineIndex(this.line, s + speed * .23), damp, rain)
    this.targetSpeed = Math.min(plan * pace, this.speedLimit)
    if (conditions && (conditions.mist || rain || conditions.night)) {
      // Half-contrast distance from the atmosphere, with a shorter reach
      // under lamps. Allow half a second to react before using the brakes.
      const {mist, night} = conditions
      const sight = 1 / (1 / 600 + .008 * mist ** 1.5 + .0021 * rain + .0057 * night ** 3)
      const decel = 6.7 * weatherGrip('asphalt', damp, rain)
      const safe = Math.sqrt(2 * decel * sight + (.5 * decel) ** 2) - .5 * decel
      this.targetSpeed = Math.min(this.targetSpeed, safe * (.8 + .2 * pace))
    }
    // Lift before running wide. Slamming the brakes at the road edge
    // would ask the tyres for maximum stopping and cornering at once.
    const sideSpeed = car.vx * cos + car.vz * sin
    const danger = sat((Math.abs(side + .53 * sideSpeed) - edge + .96) / 1.6)
    if (danger) this.targetSpeed = Math.min(this.targetSpeed, Math.max(12, speed - .2 - 1.55 * danger))
    if (Math.abs(bearing) > .95) this.targetSpeed = Math.min(this.targetSpeed, 6)
    if (speed > 8 && Math.abs(car.slip) > .21) this.targetSpeed = Math.min(this.targetSpeed, speed * .8)
    if (junction) {
      const { turn, exit, severity } = junction
      const toCorner = junction.s - s
      const turnIn = 6.7 + 2.7 * severity
      const apexSpeed = 6.45 - 3.15 * severity
      const toGo = wrap(exit - car.heading) * Math.sign(turn)
      if (toGo > .42 && toCorner > -12) {
        const grip = Math.fround(weatherGrip(this.notes.surface[here.index], damp, rain))
        const approach = Math.sqrt(grip * (apexSpeed ** 2 + 11 * Math.max(0, toCorner - turnIn - 2.3)))
        this.targetSpeed = Math.min(this.targetSpeed, approach)
        if (toCorner < turnIn) cmd.steer = Math.sign(turn)
      }
    }

    // Try one short, deliberate reverse manoeuvre before asking race control for a reset.
    const timeout = this.waiting ? 3.5 : 1.65
    if (this.clearBehind && this.stalled > timeout && this.stalled < timeout + .35 &&
        this.reverse === 0 && speed < 1.5) {
      this.reverse = 1.47
      this.reverseSteer = Math.abs(cmd.steer) > .35 ? -Math.sign(cmd.steer) : Math.sign(side || this.preference)
    }
    cmd.handbrake = false
    if ((this.elapsed < this.launchDelay && speed < 1) || this.needsReset) {
      cmd.handbrake = true
      cmd.brake = cmd.throttle = 0
    } else if (this.reverse > 0) {
      this.reverse -= dt
      cmd.steer = this.reverseSteer
      cmd.brake = 1
      cmd.throttle = 0
    } else {
      this.reverse = 0
      const delta = this.targetSpeed - car.forwardSpeed
      const pedalLimit = this.gridIndex === 0 ? 1 : .83 + this.difficulty * .38
      // On loose ground an unloaded driven rear axle can run out of side
      // force during corner exit before wheelspin alone would trigger TC.
      const traction = here.surface === 'gravel' && car.spec.drive === 'RWD' ?
        Math.max(sat((Math.abs(car.slip) - .025) / .07), sat((Math.abs(curvature) * speed * speed - 1.6) / 4)) : 0
      cmd.throttle = Math.min(pedalLimit, 1 - .66 * traction, sat(.17 + delta * .46))
      cmd.brake = Math.min(1 - .5 * this.evade, sat((-delta - .32) * .41))
      if (this.targetSpeed < 1 && speed < .65) {
        cmd.throttle = cmd.brake = 0
        cmd.handbrake = true
      }
    }
    return cmd
  }
}
