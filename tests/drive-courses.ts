/**
 * Deterministic, black-box driving exercises. Distances are metres, the initial
 * bearing is north (-Z), and the simulation always advances at its native rate.
 * Steering and pedals go through the public controller, including all assists.
 */
import { Car, FIXED_DT as dt, type Body, type DriveInput, type Ground, type Surface } from '../src/drive/physics'

export const radToDeg = 180 / Math.PI
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
export const ticks = (time: number) => Math.round(time / dt)
export const flat = (surface: Surface): Ground => () => ({ height: 0, surface })
export const road = flat('asphalt')
export const controls = (throttle = 0, steer = 0, brake = 0, handbrake = 0): DriveInput =>
  ({ throttle, steer, brake, handbrake })
export const idle = controls(), gas = controls(1), stop = controls(0, 0, 1)
export function start(body: Body, kmh = 0, g = road, heading = 0, x = 0, z = 0) {
  const car = new Car(body)
  car.reset(x, z, heading, g, kmh / 3.6)
  return car
}

export function simulate(c: Car, input: DriveInput, time: number, g = road) {
  for (let i = 0; i < ticks(time); i++) c.step(input, g, dt)
}
export const bearing = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
export const slipAngle = (c: Car) => Math.abs(Math.atan2(c.sideSpeed, c.forwardSpeed) * radToDeg)

// The straight-line tests have no curves or changes of grade.
export function launch(body: Body, g = road, time = 90) {
  const c = start(body, 0, g)
  let t50 = Infinity, t100 = Infinity, t160 = Infinity, v10 = 0, vmax = 0, lastGear = c.gear
  let shifts = 0, lateShifts = 0, worstDrop = 0, last = 0
  for (let i = 1; i <= ticks(time); i++) {
    c.step(gas, g, dt)
    const v = c.forwardSpeed * 3.6
    if (v >= 50) t50 = Math.min(t50, i * dt)
    if (v >= 100) t100 = Math.min(t100, i * dt)
    if (v >= 160) t160 = Math.min(t160, i * dt)
    if (i === ticks(10)) v10 = v
    if (c.gear !== lastGear) {
      shifts++
      if (i > ticks(60)) lateShifts++
      lastGear = c.gear
    }
    vmax = Math.max(vmax, v)
    worstDrop = Math.max(worstDrop, last - v)
    last = v
  }
  return { t50, t100, t160, v10, vmax, terminal: last, shifts, lateShifts, worstDrop, lateral: c.x }
}

export function braking(body: Body, g = road, kmh = 100) {
  const c = start(body, kmh, g)
  let time = Infinity, distance = Infinity, reverse = Infinity, roll = 0
  for (let i = 1; i <= ticks(15); i++) {
    c.step(stop, g, dt)
    if (c.forwardSpeed < 0.1 && !Number.isFinite(time)) {
      time = i * dt
      distance = -c.z
    }
    if (c.forwardSpeed < -0.5) {
      reverse = i * dt
      break
    }
    roll = Math.max(roll, Math.abs(c.roll) * radToDeg)
  }
  return { time, distance, reverseDelay: reverse - time, lateral: c.x, roll }
}

export function steering(body: Body, kmh: number, steer: number, duration: number, g = road) {
  const c = start(body, kmh, g)
  const turn = controls(0, steer)
  let response = Infinity, slip = 0, yaw = 0, maxRoll = 0, apex = 0, speedLoss = 0
  for (let i = 1; i <= ticks(duration + 1.5); i++) {
    c.step(i <= ticks(duration) ? turn : idle, g, dt)
    if (Math.abs(c.yawRate) > 0.5 / radToDeg) response = Math.min(response, i * dt)
    slip = Math.max(slip, slipAngle(c))
    yaw = Math.max(yaw, Math.abs(c.yawRate) * radToDeg)
    maxRoll = Math.max(maxRoll, Math.abs(c.roll) * radToDeg)
    if (i === ticks(duration)) {
      apex = c.heading * radToDeg
      speedLoss = kmh - c.speed * 3.6
    }
  }
  return { response, yaw, slip, maxRoll, apex, speedLoss, x: c.x, heading: c.heading * radToDeg,
    residualYaw: Math.abs(c.yawRate) * radToDeg, residualSlip: slipAngle(c) }
}

export type Device = 'keys' | 'pad' | 'slowKeys'
export interface Course {
  name: string
  kmh: number
  spacing: number
  amplitude: number
  ground: Ground
}

export const courses: Course[] = [
  { name: 'slalom', kmh: 65, spacing: 35, amplitude: 2.4, ground: road },
  { name: 'sweeper', kmh: 115, spacing: 70, amplitude: 3, ground: road },
  { name: 'loose', kmh: 65, spacing: 43, amplitude: 2.4, ground: flat('gravel') },
]

// A preview driver chases the centre of ten alternating gates. The same
// controller drives every model. Key drivers use 100 or 200 ms presses, no
// partially engaged pedals and no direct steering writes.
export function slalom(body: Body, course: Course, device: Device) {
  const { kmh, spacing, amplitude, ground } = course
  const pad = device === 'pad'
  const gates = 10, entry = 1.5 * kmh / 3.6, end = spacing * gates
  const target = (s: number) => amplitude * (1 - Math.cos(Math.PI * clamp(s, 0, end) / spacing))
  const c = start(body, kmh, ground, 0, 0, entry)
  const cadence = ticks(pad ? 1 / 30 : device === 'slowKeys' ? 0.2 : 0.1)
  let cmd = idle, peak = 0, peakSlip = 0, peakGate = 0, error2 = 0, count = 0
  let min = Infinity, sum = 0, passed = 0, changes = 0, switches = 0, lastDir = 0
  let elapsed = 0
  for (let i = 0; i < ticks(3 + 2 * end / (kmh / 3.6)); i++) {
    const s = -c.z
    if (s >= end && passed === gates) break
    if (i % cadence === 0) {
      const v = Math.max(6, c.speed)
      const preview = pad ? 0.71 : device === 'slowKeys' ? 0.94 : 0.82
      const look = preview * v
      const angle = bearing(Math.atan2(target(s + look) - c.x, look) - c.heading)
      const lateral = (angle - 0.11 * c.yawRate) * 2 * v / preview
      const steering = pad ? clamp(lateral / 9.5, -1, 1) : Math.abs(lateral) < 2.3 ? 0 : Math.sign(lateral)
      const delta = kmh / 3.6 - c.speed
      const throttle = pad ? clamp(0.18 + delta * 0.65) : Number(delta > 0)
      if (s >= 0 && steering !== cmd.steer) changes++
      if (s >= 0 && steering && lastDir && Math.sign(steering) !== lastDir) switches++
      if (steering) lastDir = Math.sign(steering)
      cmd = controls(throttle, steering)
    }
    c.step(cmd, ground, dt)
    if (s < 0) continue
    const err = Math.abs(c.x - target(-c.z))
    if (-c.z >= (passed + 1) * spacing) {
      passed++
      peakGate = Math.max(peakGate, err)
    }
    peak = Math.max(peak, err)
    peakSlip = Math.max(peakSlip, slipAngle(c))
    error2 += err * err
    min = Math.min(min, c.speed * 3.6)
    sum += c.speed * 3.6
    elapsed += dt
    count++
  }
  return { passed, rms: Math.sqrt(error2 / count), peak, peakGate, peakSlip, min, mean: sum / count,
    steerChangesPerSec: changes / elapsed, directionChanges: switches }
}

// Full power after a deliberate handbrake entry should reward throttle control
// on the rear-drive cars. Lifting must restore normal grip for a novice.
export function powerSlide(body: Body, steering: number, g = road) {
  const c = start(body, 75, g)
  simulate(c, controls(0.6, 1), 0.3, g)
  simulate(c, controls(0, 1, 0, 1), 0.5, g)
  const sustain = controls(1, steering)
  let drifting = 0, max = 0
  for (let i = 0; i < ticks(3); i++) {
    c.step(sustain, g, dt)
    if (slipAngle(c) > 12 && c.forwardSpeed > 7) drifting += dt
    max = Math.max(max, slipAngle(c))
  }
  const heldSlip = slipAngle(c)
  const speed = c.speed * 3.6
  let settled = Infinity, stable = 0
  for (let i = 0; i < ticks(2); i++) {
    c.step(idle, g, dt)
    stable = Math.abs(c.yawRate) < 8 / radToDeg && slipAngle(c) < 4 ? stable + 1 : 0
    if (stable >= ticks(0.5)) settled = Math.min(settled, (i + 1 - stable) * dt)
  }
  return { steering, drifting, max, heldSlip, speed, settled }
}

// Abruptly reverse a full key press at speed, panic-brake, and release the
// controls. No countersteer or special recovery command is available.
export function avoidance(body: Body, g = road) {
  const c = start(body, 120, g)
  let peakSlip = 0, peakYaw = 0, peakHeading = 0
  const right = controls(1, 1), left = controls(0, -1, 1)
  for (let i = 0; i < ticks(3); i++) {
    c.step(i < ticks(0.5) ? right : i < ticks(1.1) ? left : idle, g)
    peakSlip = Math.max(peakSlip, slipAngle(c))
    peakYaw = Math.max(peakYaw, Math.abs(c.yawRate) * radToDeg)
    peakHeading = Math.max(peakHeading, Math.abs(c.heading) * radToDeg)
  }
  return { peakSlip, peakYaw, peakHeading, finalSlip: slipAngle(c),
    finalYaw: Math.abs(c.yawRate) * radToDeg, exitSpeed: c.speed * 3.6 }
}

// Enter the same bend with and without a short handbrake pull. Measure slip
// from the velocity vector rather than depending on the visual skid effect.
export function drift(body: Body, handbrake: boolean, recover: boolean, g = road) {
  const c = start(body, 75, g)
  let peakSlip = 0, peakYaw = 0, maxHeading = 0, settled = Infinity, stable = 0, skid = 0
  let cmd = idle
  for (let i = 0; i < ticks(4); i++) {
    if (i % ticks(0.1) === 0) {
      if (i < ticks(0.3)) cmd = controls(0.45, 0.65)
      else if (i < ticks(0.6)) cmd = controls(0, 0.75, 0, Number(handbrake))
      else if (recover) {
        const correction = Math.atan2(c.sideSpeed, c.forwardSpeed) * 2.3 - c.yawRate * 0.32
        cmd = controls(0.4, clamp(correction, -1, 1))
      } else cmd = idle
    }
    c.step(cmd, g, dt)
    peakSlip = Math.max(peakSlip, slipAngle(c))
    peakYaw = Math.max(peakYaw, Math.abs(c.yawRate) * radToDeg)
    maxHeading = Math.max(maxHeading, Math.abs(c.heading) * radToDeg)
    if (c.skid > 0.5) skid += dt
    if (i >= ticks(0.6)) {
      if (Math.abs(c.yawRate) < 8 / radToDeg && slipAngle(c) < 4) stable++
      else stable = 0
      if (stable >= ticks(0.5)) settled = Math.min(settled, (i + 1 - stable) * dt - 0.6)
    }
  }
  return { peakSlip, peakYaw, maxHeading, settled, skid, exitSpeed: c.speed * 3.6,
    finalSlip: slipAngle(c), finalYaw: Math.abs(c.yawRate) * radToDeg }
}
