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
        // Two separate turning arcs can intersect even at a 40° fork.
        // Queue before abrupt changes of road, leaving smooth bends open.
        if (Math.abs(turn) > .65) {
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
  car: Car
  /** Along-road gap, lateral position and progress rate in the frame of the route. */
  gap: number
  side: number
  speed: number
  /** Estimated loss of forward speed in m/s before the next manoeuvre. */
  braking: number
  width: number
  length: number
  /** Lateral position a fraction of a second ahead, in the same road frame. */
  projected: number
  parked: boolean
  passSide: number
  /** Passing-line costs shared by all candidate lanes for this observation. */
  pressure: number
  clearance: number
}

// Signed lateral clearance to the car's swept path. Check both ends of a
// merge, including a driver crossing all the way through the chosen lane.
function clearance(t: Traffic, side: number) {
  const delta = side - t.side, next = side - t.projected
  return (delta * next < 0 ? 0 : Math.min(Math.abs(delta), Math.abs(next))) - t.width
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
  private readonly attack: number
  private readonly cornerBias: number
  private readonly paceAssist: number
  private readonly brakeAhead: number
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
  private opponent?: Car
  private passSide = 0
  private blockedApex = false
  private lateTurn = 0
  private speedLimit = Infinity
  private waiting = false
  private queueUntil = 0
  private clearBehind = true
  private initial = true

  constructor(line: Route, gridIndex: number, difficulty = .55, ground?: Ground, identity = gridIndex,
              private readonly rival = gridIndex === 0, private readonly preparedRS = false, paceFactor = 1) {
    this.line = line
    this.gridIndex = gridIndex
    this.difficulty = sat(difficulty)
    const plan = notes.get(line)
    this.notes = plan && plan.ground === ground ? plan : new PaceNotes(line, ground)
    notes.set(line, this.notes)
    // Keep an individual driver's lines, braking and reactions when the
    // starting order changes. Teammates have no shared decisions or pace.
    const n = identity + 1
    this.phase = n * 2.39996323
    this.preference = Math.sin(this.phase) * .68
    // More aggressive drivers pull out earlier and change lanes faster.
    // Late brakers favour corners, early brakers carry more straight-line pace.
    this.attack = Math.sin(this.phase * 1.674 + .695)
    const approach = Math.cos(this.phase * .851)
    const relaxed = 1 - this.difficulty
    this.cornerBias = (.058 - .023 * relaxed ** 2) * approach
    this.brakeAhead = .23 - .05 * approach
    // Keep one skilled rival even on Touring, with a gentler midfield.
    const variation = Math.cos(2.1 * this.phase)
    const touring = relaxed ** 3
    this.skill = paceFactor * (rival ? .757 + .014 * touring + .202 * this.difficulty :
      .615 + .021 * touring + .42 * this.difficulty - .112 * this.difficulty ** 2 + variation * .020)
    this.paceAssist = relaxed ** 1.65
    this.launchDelay = this.preparedRS ? .13 - .08 * this.difficulty : .11 + .12 * relaxed + .085 * (1 + Math.cos(this.phase))
  }

  /** Call after returning the car to a safe point on the road. */
  reset(progress: number) {
    this.needsReset = false
    this.opponent = undefined
    this.passSide = 0
    this.initial = true
    this.lastProgress = progress
    this.queueUntil = 0
    this.stalled = this.lost = this.reverse = this.avoidIn = this.evade = 0
    this.offset = this.lane = this.targetSpeed = 0
    this.speedLimit = Infinity
    this.waiting = false
    this.controls.brake = this.controls.throttle = this.controls.steer = 0
    this.controls.handbrake = false
  }

  /** Refresh nearby traffic at 12 Hz in road coordinates, including cars just behind. */
  private observe(car: Car, s: number, cars: readonly Car[], side: number, ideal: number, room: number,
                  edge: number, junction?: Junction, branch = 0) {
    let count = 0
    let target: Traffic | undefined
    const toCorner = junction ? junction.s - s : Infinity
    this.blockedApex = false
    this.lateTurn = 0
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
      const t = this.traffic[count++] ??= {
        gap: 0, side: 0, speed: 0, braking: 0, width: 0, length: 0, projected: 0, car: other,
        pressure: 0, clearance: 0, parked: false, passSide: 0
      }
      t.car = other
      t.gap = gap
      t.side = p.offset
      const cos = Math.cos(p.heading), sin = Math.sin(p.heading)
      t.speed = other.vx * sin - other.vz * cos
      const across = other.vx * cos + other.vz * sin
      const drift = Math.sign(across) * Math.max(0, Math.abs(across) - .15)
      t.projected = t.side + clamp(drift * .64, -.98, .98)
      // A spinning or sideways car can occupy more than twice its normal
      // lane width. Reserve room for the corners, not only the wheel tracks.
      const h = other.heading - p.heading
      const facing = Math.cos(h), c = Math.abs(facing), a = Math.abs(Math.sin(h))
      t.width = (car.spec.width + other.spec.width * c + other.spec.length * a) * .5
      t.length = (car.spec.length + other.spec.length * c + other.spec.width * a) * .5
      // Brake lights are visible before the closing speed becomes large.
      // Project a short part of the observed deceleration while still in
      // the same lane. No knowledge of the opponent's next control input.
      t.braking = gap > 0 && gap < t.length + 3 + .8 * car.speed && t.speed > 2 &&
          other.brake > .48 && other.longitudinal < -3 && facing > .91 && clearance(t, side) < .3 ?
        .39 * Math.min(10, -other.longitudinal) * sat((other.brake - .48) / .35) : 0
      const closing = car.speed - t.speed + t.braking
      const slow = t.speed < .55 * car.speed
      const reach = 11 + car.speed * .32 + Math.max(0, closing) * (2.43 + .19 * this.attack)
      // Stick with the current pass until the rear bumper is clear. Otherwise
      // select the nearest reachable rival ahead, irrespective of team or grid.
      const withinReach = gap < 13 + car.speed * .34 + Math.max(0, closing) * 2.5
      const nearer = !target || (target.car !== this.opponent && gap < target.gap)
      if (withinReach && gap > -t.length - 1.8 && (gap < t.length + 2 || car.speed > t.speed - .6) &&
          (other === this.opponent || (gap > 0 && nearer))) target = t
      if (gap > -t.length - 2 && (slow || (t.braking > 2.65 && !junction)) && clearance(t, side) < 1.7)
        room = Math.max(room, Math.min(t.width + .61, edge - .62))

      // Wait behind moving traffic at a tight turn. For a stopped vehicle,
      // pass inside a blocked apex or turn later into a blocked exit. Use
      // actual speed, since the along-road component vanishes in a spin.
      t.parked = other.speed < 1 && (this.elapsed > 3 || car.speed > 5)
      t.passSide = 0
      if (junction && t.parked) {
        const fromApex = gap - toCorner
        if (fromApex > 3 && fromApex < 22) {
          this.lateTurn = .9 + 1.82 * junction.severity
          room = Math.min(edge - .28, 3.12)
        }
        if (fromApex >= -13 && fromApex <= 3) this.blockedApex = true
        if (fromApex > -32 && fromApex < 22 && (fromApex > -13 || Math.abs(t.side) < .65)) {
          const inside = fromApex >= -16 && fromApex <= 3
          t.passSide = Math.sign(junction.turn) * (inside ? 1 : -1)
        }
      }

      t.pressure = 0
      if (gap > reach || gap < -7 - Math.max(0, -closing) * .5) continue
      if (!t.parked && junction && toCorner < 82 && toCorner > -2) {
        if (gap > t.length + 1.4) continue
        // A safely trailing car in a hairpin queue must not force this
        // driver across the exit lane. Leave half a second for a closing car.
        if (junction.severity > .5 && gap < -t.length - 1.4 - .5 * Math.max(0, -closing)) continue
      }
      const urgency = gap < -t.length && closing > 0 ? .62 :
        Math.max(slow ? .72 : 0, sat((reach - gap) / Math.max(4, reach - 7)))
      t.pressure = (14 + 35 * urgency) * urgency
      t.clearance = slow ? .56 : .76
    }
    if (target?.car !== this.opponent || (toCorner < 68 && !target?.parked)) {
      this.opponent = undefined
      this.passSide = 0
    }
    // Price several passing lines, penalising crossing in front of an overlapping car.
    // The change penalty makes a driver commit to one side until clear.
    let best = Infinity, chosen = ideal
    for (let i = -5; i <= 6; i++) {
      const candidate = i === 6 ? clamp(ideal, -room, room) : i * room * .2
      let cost = .54 * (candidate - ideal) ** 2 + .34 * (candidate - this.lane) ** 2
      // Avoid overtaking back across the exit lane in a fork or merge.
      // A parked car can still be passed on either side.
      if (branch && !target?.parked)
        cost += 56 * Math.abs(branch) * sat((2.25 - Math.sign(branch) * candidate) * .5)
      for (let j = 0; j < count; j++) {
        const t = this.traffic[j]
        if (!t.pressure) continue
        if ((candidate - t.side) * t.passSide < 0) cost += 50
        if (this.passSide && t === target && (candidate - t.side) * this.passSide <= 0) cost += 18
        const crossing = (candidate - t.side) * (side - t.side) < 0
        if (crossing && Math.abs(t.gap) < t.length + 2.5) cost += 160
        const free = clearance(t, candidate)
        cost += sat((t.clearance - free) / .95) * t.pressure
        if (t.gap < t.length + 1 && free < 0) cost += 42 * -free
      }
      if (cost < best) {
        best = cost
        chosen = candidate
      }
    }
    if (target && (toCorner > 68 || target.parked) && target.gap > 0 && clearance(target, chosen) > .3) {
      this.opponent = target.car
      this.passSide = Math.sign(chosen - target.side)
    }
    this.lane = chosen
    this.speedLimit = Infinity
    this.evade = 0
    this.waiting = false
    this.clearBehind = true
    for (let j = 0; j < count; j++) {
      const t = this.traffic[j]
      if (t.parked && Math.abs(t.gap - toCorner) < 22) {
        const distance = Math.max(0, toCorner - 12, -toCorner - 8)
        this.speedLimit = Math.min(this.speedLimit, Math.sqrt(3.5 ** 2 + 9 * distance))
      }
      const overlap = clearance(t, side)
      if (t.gap <= 0) {
        if (t.gap > -10 && overlap < .65) this.clearBehind = false
        continue
      }
      // A late left turn can start with a swing right. Reserve braking
      // distance for that closing speed even while the next lane is free.
      if (branch > .65 && !t.parked && t.side < 1 && t.side > -2.45) {
        const passingSpeed = Math.max(3, t.speed) + 12
        this.speedLimit = Math.min(this.speedLimit,
          Math.sqrt(passingSpeed ** 2 + 11 * Math.max(0, t.gap - t.length - 4)))
      }
      // Form a queue for the very tight junctions. A second lane on approach
      // does not imply room for two independent turning arcs at the apex.
      const queue = !t.parked && toCorner < 82 && toCorner > -2 && t.gap < toCorner + 12
      const passing = !queue && clearance(t, chosen) > .27
      if (passing && overlap > .35) continue
      // At walking pace the route projection can jump from the approach
      // to the exit. Check the actual separation before stopping mid-turn.
      if (t.parked && this.lateTurn && passing && toCorner < 5 &&
          Math.hypot(car.x - t.car.x, car.z - t.car.z) > t.length + .5) continue
      // When running up on a much slower car with a clear lane beside it,
      // turn in immediately and leave grip for steering under braking.
      const closing = car.speed - t.speed + t.braking * 1.5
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
      const aheadSpeed = Math.max(0, t.speed - t.braking)
      if (space > 0) {
        this.speedLimit = Math.min(this.speedLimit, Math.sqrt(aheadSpeed ** 2 + 11 * space))
      } else {
        this.speedLimit = Math.min(this.speedLimit, Math.max(0, aheadSpeed + .85 * space))
      }
    }
  }

  update(car: Car, progress: number, cars: readonly Car[], playerProgress: number, dt = FIXED_DT, branch = 0): DriveInput {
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
    // Hold each side a little longer on wide Touring starts. The pole
    // sitter can move out first. Pro drivers race for the first bend.
    if (this.initial) this.gridSide = this.elapsed === 0 && speed < 1 ? Math.sign(side) : 0
    const launch = this.gridSide && cars.length >= 4 ? sat(1 - this.difficulty * .55) *
      sat((15 - 9 * this.difficulty - this.elapsed) / 3) * sat((here.width - 9.5) / 1.5) : 0
    this.elapsed += dt
    this.stalled += dt
    if (s > this.lastProgress + 2.4) {
      this.lastProgress = s
      this.stalled = 0
      this.queueUntil = 0
    }
    this.lost = Math.abs(side) > margin + 6 ? this.lost + dt : 0
    // A leader can pull away before the car behind has left reverse
    // and covered 2.4 m. Keep its queue timeout while it is moving,
    // allowing a brief pause to change direction. A real jam still expires.
    const queued = this.waiting || this.elapsed < this.queueUntil
    if (queued && (this.waiting || speed > .35)) this.queueUntil = this.elapsed + .7
    if (this.stalled > (queued ? 12 : 5.8) || this.lost > 2.6) this.needsReset = true

    // A small pace adjustment at lower difficulty keeps a scattered field in sight.
    const spacing = clamp(cars.length * .5 - this.gridIndex, -10, 10) * 4
    const gap = clamp((playerProgress - progress + spacing) / 120, -1, .65)
    const pace = this.skill + .135 * gap * this.paceAssist
    const preview = Math.max(5.3, speed * .74)
    const aimS = s + preview
    const i = lineIndex(this.line, aimS)
    const far = lineIndex(this.line, aimS + 22 + speed * .36)
    const apex = clamp(this.notes.bend[i] * 34, -1, 1)
    const entry = clamp(this.notes.bend[far] * 36, -1, 1)
    // The full road is available on an open straight. A centred GT
    // needs about three metres to pass cleanly, even at racing speed.
    // Keep a larger reserve where the bend already uses the tyre grip.
    const turnLoad = Math.max(Math.abs(this.notes.bend[i]), Math.abs(this.notes.bend[far])) * speed * speed
    const straight = sat((7 - turnLoad) / 5)
    const room = Math.min(Math.max(2.95 * launch, 2.34 + .96 * Math.max(straight, sat((33 - speed) / 28))), margin)
    if (this.initial) {
      this.lastProgress = s
      this.lane = this.offset = clamp(side, -room, room)
      this.initial = false
    }
    let ideal = this.preference + .66 * apex - .78 * entry +
      .17 * Math.sin(s * .019 + this.phase)
    if (launch && this.gridIndex > 0) ideal += (this.gridSide * 2.95 - ideal) * launch
    if (this.gridSide && cars.length === 2) ideal += (this.gridSide * 1.8 - ideal) * sat((5.5 - this.elapsed) / 3)
    const junction = this.notes.junction[here.index]
    if (junction) {
      const { turn, severity } = junction
      const entry = -Math.sign(turn) * room * (.22 + .73 * severity)
      const approach = sat((55 - (junction.s - s)) / 19) * sat((junction.s + 8 - s) / 15)
      ideal += (entry - ideal) * approach
    }
    // At legal forks, choose a lane for the exit before braking. Traffic
    // avoidance can still override it, including a stationary obstruction.
    if (branch) ideal = ideal * (1 - Math.abs(branch)) + branch * 2.75
    this.avoidIn -= dt
    if (this.avoidIn <= 0) {
      this.observe(car, s, cars, side, ideal, room, edge, junction, branch)
      this.avoidIn += 1 / 12
    }
    const slew = 2.88 + .5 * this.attack + 18 * this.evade
    this.offset += clamp((this.lane - this.offset) * (2.45 + 7 * this.evade), -slew, slew) * dt
    const limit = Math.max(room, Math.min(edge - .68, Math.abs(this.lane)))
    this.offset = clamp(this.offset, -limit, limit)

    const sideSpeed = car.vx * cos + car.vz * sin
    const steerAt = this.lateTurn && junction && junction.s - s > this.lateTurn ?
      Math.min(junction.s - .2, aimS) : aimS - speed * .24 * this.evade
    // When braking and steering together, the tyres need time to arrest
    // lateral momentum. Start unwinding before reaching the escape line.
    const changing = sat((Math.abs(sideSpeed) - .28) / 1.55)
    const damping = Math.max(.44 * this.evade, .31 * changing)
    const unwind = sat((speed - 21) / 10) * clamp(sideSpeed * damping, -1.6, 1.6)
    const aim = sample(this.line, steerAt, this.offset - unwind)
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
    const plan = this.notes.speed(lineIndex(this.line, s + speed * this.brakeAhead), damp, rain)
    const technical = 1 - 2 * sat((plan - 20) / 30)
    // Leave grip for the exit, especially when power goes through a lightly
    // loaded rear axle. Sand also needs a little reserve for line corrections.
    const rear = car.spec.drive === 'RWD' ? Math.max(0, car.spec.front - .49) : 0
    const cap = .95 - rear * sat((56 - plan) / 20)
    // At walking speed every driver needs the same care at the apex.
    // A prepared RS on the uninterrupted coast road can brake at 8.3 m/s²
    // and hold 10.44 m/s² at the Pro apex. No reference to player progress.
    const linePace = this.preparedRS ? .89 + .19 * this.difficulty - .11 * rain :
      Math.min(cap, pace + this.cornerBias * technical * sat((plan - 7) / 13))
    const sand = this.notes.surface[here.index] === 'sand' ? .93 : 1
    this.targetSpeed = Math.min(plan * linePace * sand, this.speedLimit)
    if (conditions && (conditions.mist || rain || conditions.night)) {
      // Drivers can read the next reflectors farther ahead with experience.
      // Combine low contrast and short lamp reach as overlapping sight limits.
      // On a clear night this allows ~260–330 m to react and brake instead
      // of forcing every class down to fog pace on unbroken straights.
      const {mist, night} = conditions
      const haze = .008 * mist ** 1.5 + .0021 * rain
      const dark = (.0022 - .00085 * this.difficulty) * night ** 3
      // In daylight a Pro can read the painted edge farther through spray.
      // Return to normal sight distance while there is still ample room to
      // brake before a bend. Traffic and the wet grip plan remain binding.
      const readAhead = this.difficulty === 1 && rain && plan > 52 &&
          this.notes.surface[here.index] === 'asphalt' ?
        .29 * rain * sat((plan - 52) / 12) * sat(1 - 2 * night) * sat((.8 - mist) * 4) : 0
      const sight = (1 + readAhead) / (1 / 600 + Math.sqrt(haze * haze + dark * dark))
      const decel = 6.7 * weatherGrip('asphalt', damp, rain)
      const safe = Math.sqrt(2 * decel * sight + (.5 * decel) ** 2) - .5 * decel
      this.targetSpeed = Math.min(this.targetSpeed, safe * (.8 + .2 * pace))
    }
    // Lift before running wide. Slamming the brakes at the road edge
    // would ask the tyres for maximum stopping and cornering at once.
    const danger = sat((Math.abs(side + .53 * sideSpeed) - edge + .96) / 1.6)
    if (danger) this.targetSpeed = Math.min(this.targetSpeed, Math.max(12, speed - .2 - 1.55 * danger))
    if (Math.abs(bearing) > .95) this.targetSpeed = Math.min(this.targetSpeed, 6)
    if (speed > 8 && Math.abs(car.slip) > .21) this.targetSpeed = Math.min(this.targetSpeed, speed * .8)
    if (junction && (this.blockedApex || Math.abs(junction.turn) > 1.22)) {
      const { turn, exit, severity } = junction
      const toCorner = junction.s - s
      const turnIn = this.lateTurn || 6.7 + 2.7 * severity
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
      const pedalLimit = this.rival ? 1 : .83 + this.difficulty * .38
      // On loose ground an unloaded driven rear axle can run out of side
      // force during corner exit before wheelspin alone would trigger TC.
      const traction = here.surface === 'gravel' && car.spec.drive === 'RWD' ?
        Math.max(sat((Math.abs(car.slip) - .025) / .07), sat((Math.abs(curvature) * speed * speed - 1.6) / 4)) : 0
      const slide = car.spec.drive === 'RWD' ? sat((Math.abs(car.slip) - .052) / .084) : 0
      cmd.throttle = Math.min(pedalLimit, 1 - .66 * traction, 1 - .52 * slide, sat(.17 + delta * .46))
      cmd.brake = Math.min(1 - .5 * this.evade, sat((-delta - .32) * .41))
      if (this.targetSpeed < 1 && speed < .65) {
        cmd.throttle = cmd.brake = 0
        cmd.handbrake = true
      }
    }
    return cmd
  }
}
