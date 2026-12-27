/** A single loaded island and repeatable keyboard inputs for the road tests and benchmark. */
import { Car, FIXED_DT as dt, type Body, type DriveInput } from '../src/drive/physics'
import { project, sample, type RouteSample } from '../src/race/line'
import { angle } from '../src/math'
import { world } from './world'

const { events, island, network } = world()
const radToDeg = 180 / Math.PI
const ticks = (time: number) => Math.round(time / dt)
const heading = (ax: number, az: number, bx: number, bz: number) => Math.atan2(bx - ax, az - bz)
export type Solver = { name: string; Model: typeof Car; help?: number }

// Use a circle through three points instead of taking finite differences of
// the headings of the roughly 3 m long, centimetre-quantised road segments.
export function curve(line: RouteSample[], s: number) {
  const a = sample(line, s - 9), p = sample(line, s), b = sample(line, s + 9)
  const turn = angle(heading(p.x, p.z, b.x, b.z) - heading(a.x, a.z, p.x, p.z))
  return Math.hypot(b.x - a.x, b.z - a.z) / (2 * Math.sin(turn))
}

export function bend(id: string, near: number, runIn: number) {
  const event = events.find(e => e.id === id)!
  const line = event.line
  let s = near
  for (let i = near - 7; i <= near + 7; i++)
    if (Math.abs(curve(line, i)) < Math.abs(curve(line, s))) s = i
  const signed = curve(line, s), sign = Math.sign(signed), radius = Math.abs(signed)
  const p = sample(line, s)
  const name = id + '-' + (sign > 0 ? 'R' : 'L') + s
  const speeds = p.surface === 'asphalt' ? [60, 80, 100, 120, 140] : [45, 60, 75, 90, 110]
  return { name, line, sign, radius, s, runIn, speeds, width: p.width, surface: p.surface, title: event.name }
}

type Bend = ReturnType<typeof bend>
export type Pedal = 'W' | 'lift' | 'S600' | 'S900'
type Launch = 'roam' | 'fresh' | 'grid'
type Trial = { speed: number; delay: number } |
  { launch: Launch; pressAt: number; tap: number; pedal: Pedal }

function spawn(mode: Launch) {
  const event = events.find(e => e.id === 'fyr')!
  if (mode === 'grid') {
    // Solo recreation of the player's normal First Light grid slot.
    const slot = Math.floor(event.field * .52)
    return sample(event.line, 3 + (event.field - slot - 1) * 3.94, slot % 2 ? 1.75 : -1.75)
  }
  const p = event.marker, before = mode === 'fresh' ? 19 : 14
  const near = network.nearest(p.x - before * Math.sin(p.heading), p.z + before * Math.cos(p.heading))
  const h = near.heading + (Math.cos(near.heading - p.heading) < 0 ? Math.PI : 0)
  return { s: -before, x: near.x + Math.cos(h) * 1.57, z: near.z + Math.sin(h) * 1.57, heading: h }
}
const starts = { roam: spawn('roam'), fresh: spawn('fresh'), grid: spawn('grid') }

export function run({ name: solver, Model, help }: Solver, body: Body, road: Bend, trial: Trial, adjust = false) {
  const { line, sign } = road
  const launch = 'launch' in trial
  const start = launch ? starts[trial.launch] : sample(line, road.s - road.runIn, -sign)
  const c = new Model(body).reset(start.x, start.z, start.heading, island.ground, launch ? 0 : trial.speed / 3.6)
  const pedal = launch ? trial.pedal : 'W'
  const cmd: DriveInput & { cornerHelp?: number } = { throttle: 1, steer: 0, brake: 0, handbrake: false }
  if (help != null) cmd.cornerHelp = help
  let s = start.s, firstTap = -1, press = -1, atApex = -1
  let pressKmh: number | null = null, pressS: number | null = null
  let apexKmh: number | null = null, apexMiss: number | null = null, apexHeading: number | null = null
  let apexRoll: number | null = null, edgeS: number | null = null, radius: number | null = null
  let edge: 'wide' | 'cut' | null = null
  let exitMiss: number | null = null, headingLag: number | null = null
  let distance = 0, rotation = 0, lockedTicks = 0, force = 0, earlyTurn = 0
  let peakRoll = 0, peakOut = 0, peakIn = 0, preClear = true
  let followingTicks = 0, followingOnRoad = 0, followingError = 0
  const deadline = ticks(launch ? 15 : 9)
  const trace: number[][] = []
  let changes = 0, down = 0, ticksTurning = 0
  const capture = launch && trial.launch === 'roam' && trial.tap === .125 && [95, 105, 115].includes(trial.pressAt)

  for (let i = 0; i < deadline; i++) {
    if (launch && firstTap < 0 && s >= 23) firstTap = i
    if (press < 0 && (launch ? s >= trial.pressAt : i >= ticks(trial.delay))) {
      press = i
      pressKmh = c.speed * 3.6
      pressS = s
    }
    const before = atApex < 0
    const elapsed = i - press
    const previousSteer = cmd.steer
    if (press < 0) {
      cmd.steer = launch && firstTap >= 0 && i < firstTap + ticks(trial.tap) ? sign : 0
    } else {
      cmd.throttle = Number(!before || pedal === 'W')
      cmd.brake = Number(before && (pedal === 'S600' && elapsed < ticks(.6) ||
                                    pedal === 'S900' && elapsed < ticks(.9)))
      const hold = adjust ? elapsed < ticks(.4) : before || i - atApex < ticks(.15)
      const sinceHold = adjust ? elapsed - ticks(.4) : i - atApex - ticks(.15)
      if (hold) cmd.steer = sign
      else if (sinceHold % ticks(.2) === 0) {
        // No partial steering, speed planner or faster-than-human key taps.
        const aim = sample(line, s + Math.max(10, .7 * c.speed))
        const error = angle(heading(c.x, c.z, aim.x, aim.z) - c.heading - .12 * c.yawRate)
        cmd.steer = Math.abs(error) < .048 ? 0 : Math.sign(error)
      }
      if (before) {
        if (previousSteer !== cmd.steer && elapsed > 0) changes++
        if (cmd.steer === sign) down++
        ticksTurning++
      }
    }

    const oldCourse = Math.atan2(c.vx, -c.vz)
    c.step(cmd, island.ground, dt)
    const course = Math.atan2(c.vx, -c.vz)
    const dCourse = sign * angle(course - oldCourse)
    const p = project(line, c.x, c.z, s, 32)
    const width = sample(line, p.s).width
    const relativeYaw = angle(c.heading - p.heading)
    // Project the whole body rectangle onto the road normal, not just the CG.
    const hull = (c.spec.width * Math.abs(Math.cos(relativeYaw)) +
                  c.spec.length * Math.abs(Math.sin(relativeYaw))) * .5
    const miss = -sign * p.offset
    const clear = Math.abs(miss) + hull <= width * .5
    if (!Number.isFinite(p.s + miss + c.speed + c.roll)) throw Error('Non-finite path ' + solver + ' ' + road.name)
    s = p.s
    if (launch && s < 10) continue
    if (capture && i % ticks(.1) === 0) trace.push([i * dt, s, c.speed * 3.6, cmd.steer,
      cmd.throttle, cmd.brake, miss, angle(course - p.heading) * radToDeg, c.roll * radToDeg])
    if (before) {
      peakOut = Math.max(peakOut, miss)
      peakIn = Math.min(peakIn, miss)
      if (!clear && edge === null) {
        edgeS = s
        edge = miss > 0 ? 'wide' : 'cut'
        if (press < 0) preClear = false
      }
      if (press >= 0 && !edge) {
        // Use the velocity vector, not chassis yaw, to measure actual path
        // curvature. Exclude initial steering buildup and all shoulder travel.
        if (elapsed < ticks(.35)) earlyTurn += dCourse
        if (elapsed >= ticks(.35) && elapsed < ticks(1.35)) {
          rotation += dCourse
          distance += c.speed * dt
          force += c.speed * dCourse / 9.81
          lockedTicks++
        }
        // Remove road bank to compare actual body lean across different sites.
        const [fl, fr, rl, rr] = c.wheels
        const bank = Math.atan((fr.height + rr.height - fl.height - rl.height) / (2 * c.spec.track))
        peakRoll = Math.max(peakRoll, sign * (c.roll - bank) * radToDeg)
      }
      if (s >= road.s) {
        atApex = i
        apexMiss = miss
        apexKmh = c.speed * 3.6
        apexHeading = -sign * angle(course - p.heading) * radToDeg
        apexRoll = sign * c.roll * radToDeg
      }
    } else {
      followingTicks++
      followingOnRoad += Number(clear)
      followingError += miss * miss
      if (s >= road.s + 32) {
        exitMiss = miss
        headingLag = -sign * angle(course - p.heading) * radToDeg
        break
      }
    }
    // A trajectory already several metres off the road is a failed attempt.
    // Avoid interpreting re-projection onto unrelated roads as a successful exit.
    if (Math.abs(miss) > width * .5 + 9 || Math.abs(relativeYaw) > 1.5) break
  }
  if (lockedTicks >= ticks(.22) && rotation > .005) radius = distance / rotation
  const cleanApex = atApex >= 0 && !edge
  const cleanExit = cleanApex && exitMiss !== null && followingTicks === followingOnRoad
  return {
    solver, body, road: road.name, ...trial, adjust, pressS, pressKmh, edge, edgeS, preClear,
    cleanApex, cleanExit, peakOut, peakIn, apexKmh, apexMiss, apexHeading, apexRoll,
    radius, measuredFor: lockedTicks * dt, g: radius ? force / (lockedTicks * dt) : null,
    earlyTurn: earlyTurn * radToDeg, peakRoll, exitMiss, headingLag,
    followRms: followingTicks ? Math.sqrt(followingError / followingTicks) : null,
    followOnRoad: followingTicks ? followingOnRoad / followingTicks : null,
    changes, keyDown: ticksTurning ? down / ticksTurning : 0,
    trace: capture ? trace : undefined
  }
}

export type Row = ReturnType<typeof run>
