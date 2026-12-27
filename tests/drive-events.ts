import { collideCars, FIXED_DT as dt, type Body, type Car, type Ground } from '../src/drive/physics'
import { controls, flat, gas, idle, radToDeg as deg, road, simulate, start, stop, ticks } from './drive-courses'

export function reverse(body: Body) {
  const c = start(body)
  simulate(c, stop, 5)
  const backwards = -c.forwardSpeed * 3.6
  simulate(c, controls(0, 0.65, 1), 0.65)
  const turn = c.heading * deg
  let change = Infinity
  for (let i = 1; i <= ticks(6); i++) {
    c.step(gas, road)
    if (c.forwardSpeed > 0.5) change = Math.min(change, i * dt)
  }
  return { backwards, turn, change, forwards: c.forwardSpeed * 3.6 }
}

export function simultaneous(body: Body) {
  const both = controls(1, 0, 1)
  const c = start(body, 95)
  simulate(c, both, 5)
  const bothAtSpeed = c.speed * 3.6
  c.reset(0, 0, 0)
  simulate(c, both, 3)
  const bothAtRest = c.speed * 3.6
  const normal = start(body)
  simulate(normal, gas, 10)
  c.reset(0, 0, 0)
  for (let i = 0; i < ticks(10); i++) {
    c.step(controls(1, 0, 0, Number(i % ticks(0.5) < ticks(0.1))), road)
  }
  return { bothAtSpeed, bothAtRest, handbrakeBoost: (c.speed - normal.speed) * 3.6 }
}

export function splitGrip(body: Body) {
  const split: Ground = x => ({ height: 0, surface: x < 0 ? 'asphalt' : 'grass' })
  const c = start(body, 90, split)
  simulate(c, stop, 2, split)
  const yaw = c.heading * deg
  const shift = c.x
  const left = c.wheels[0].surface
  const seam: Ground = (_, z) => ({ height: 0, surface: Math.floor(-z / 3) % 2 ? 'asphalt' : 'gravel' })
  c.reset(0, 0, 0, seam, 95 / 3.6)
  simulate(c, gas, 4, seam)
  return { yaw, shift, left, seamYaw: c.heading * deg, seamX: c.x, seamSpeed: c.speed * 3.6 }
}

export function slope(body: Body) {
  const hill: Ground = (_, z) => ({ height: -0.15 * z, surface: 'gravel' })
  const side: Ground = x => ({ height: 0.15 * x, surface: 'grass' })
  const up = start(body, 0, hill), across = start(body, 0, side)
  simulate(up, idle, 4, hill)
  simulate(across, idle, 4, side)
  const rollback = up.z
  const parked = start(body, 0, hill)
  simulate(parked, controls(0, 0, 0, 1), 4, hill)
  simulate(up, gas, 5, hill)
  return { rollback, handbrakeMove: Math.hypot(parked.x, parked.z),
    lateralSlide: across.x, ascent: up.forwardSpeed * 3.6, pitch: up.pitch * deg }
}

// Symmetric 1.6 m crest over a 20 m base. Height and gradient are continuous.
// A 90 km/h approach is fast enough to unload the suspension near the lip.
const crest: Ground = (_, z) => {
  const d = Math.max(0, 10 - Math.abs(35 + z))
  const height = d < 8 ? d * d * 0.02 : 1.6 - 0.08 * (10 - d) ** 2
  return { height, surface: 'gravel' }
}
export function jump(body: Body, kmh = 90) {
  const c = start(body, kmh, crest)
  let height = 0, lowest = 0, highestPitch = 0, speedChange = 0, land = 0, airborne = 0
  let inAir = 0, hops = 0, avgG = 0, gravSamples = 0, peakAirYaw = 0, bounce = 0
  for (let i = 0; i < ticks(6); i++) {
    const { vy, speed, grounded } = c
    const inFlight = !grounded && c.y - crest(c.x, c.z).height > 0.5 && c.vy > 0
    c.step(inFlight ? controls(1, 1) : idle, crest, dt)
    const clearance = c.y - crest(c.x, c.z).height
    height = Math.max(height, clearance)
    lowest = Math.min(lowest, clearance)
    highestPitch = Math.max(highestPitch, Math.abs(c.pitch) * deg)
    speedChange = Math.max(speedChange, Math.abs(c.speed - speed) * 3.6)
    if (!c.grounded) {
      inAir += dt
      if (!grounded) {
        avgG += (vy - c.vy) / dt
        gravSamples++
        peakAirYaw = Math.max(peakAirYaw, Math.abs(c.yawRate) * deg)
      }
      airborne = Math.max(airborne, inAir)
      if (hops > 0) bounce = Math.max(bounce, inAir)
    } else {
      if (inAir > 0.04) hops++
      inAir = 0
    }
    land = Math.max(land, c.landing)
  }
  return { height, lowest, highestPitch, speedChange, land, airborne, hops, bounce,
    gravity: avgG / Math.max(1, gravSamples), peakAirYaw, departure: c.speed * 3.6,
    finalY: c.y, finalVy: c.vy, settled: c.grounded }
}

function energy(c: Car) {
  return 0.5 * c.spec.mass * (c.speed ** 2 + c.inertia * c.yawRate ** 2)
}

export function impact(body: Body) {
  const c = start(body, 100)
  c.contact(0, 1, 0.18)
  const rebound = c.vz * 3.6
  const push = c.z
  const before = energy(c)
  c.contact(0, 1, 0.05)
  const delta = energy(c) - before
  const sliding = start(body, 90, road, Math.PI * 0.415)
  const tangent = sliding.vx
  const e0 = energy(sliding)
  sliding.contact(0, 1, 0.08, 1.5, -0.6)
  const a = start(body, 80)
  const b = start('rally', 30, road, Math.PI)
  b.reset(0.4, -(a.spec.length + b.spec.length) / 2 + 0.35, Math.PI, road, 30 / 3.6)
  const e1 = energy(a) + energy(b)
  const mom = a.spec.mass * a.vz + b.spec.mass * b.vz
  const closure = collideCars(a, b)
  const after = energy(a) + energy(b)
  const momError = a.spec.mass * a.vz + b.spec.mass * b.vz - mom
  const again = collideCars(a, b)
  return { rebound, push, delta, tangentFraction: sliding.vx / tangent,
    glancingEnergy: energy(sliding) / e0, closure, again, carEnergy: after / e1, momError }
}

// The same seed, reset and input history must produce the same state. The route
// includes uneven ground, surface changes, oversteer and braking while turning.
const rough: Ground = (x, z) => ({
  height: Math.sin(x / 8) * 0.8 + Math.sin(z / 18) * 1.9 + Math.cos(x * 0.7 - z * 0.8) * 0.045,
  surface: (['asphalt', 'gravel', 'grass', 'rock', 'sand'] as const)[Math.floor(Math.abs(z + x * 0.3) / 53) % 5]
})

export function replay(body: Body) {
  const c = start(body)
  function run() {
    c.reset(12654, -21567, 1.1, rough, 100 / 3.6)
    let seed = 1981
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    let peak = 0, maxRoll = 0, maxPitch = 0, maxLoad = 0, peakSpin = 0, valid = true, cmd = gas
    for (let i = 0; i < ticks(90); i++) {
      if (i % ticks(0.4) === 0) {
        const braking = random() < 0.13
        cmd = controls(braking ? 0 : 1, random() * 2 - 1, Number(braking), Number(random() < 0.055))
      }
      c.step(cmd, rough)
      peak = Math.max(peak, c.speed * 3.6)
      maxRoll = Math.max(maxRoll, Math.abs(c.roll) * deg)
      maxPitch = Math.max(maxPitch, Math.abs(c.pitch) * deg)
      peakSpin = Math.max(peakSpin, Math.abs(c.yawRate) * deg)
      valid &&= [c.x, c.y, c.z, c.vy, c.heading, c.speed, c.skid, c.rpm].every(Number.isFinite)
      for (const w of c.wheels) {
        maxLoad = Math.max(maxLoad, w.load / (c.spec.mass * 9.81))
        valid &&= w.load >= 0 && Math.abs(w.offset) < 1 && Number.isFinite(w.spin)
      }
    }
    return { peak, maxRoll, maxPitch, peakSpin, maxLoad, valid, x: c.x, y: c.y, z: c.z, heading: c.heading }
  }
  const first = run()
  const second = run()
  return { ...first, repeatable: JSON.stringify(first) === JSON.stringify(second) }
}

export function coast(body: Body) {
  return (['asphalt', 'gravel', 'grass', 'sand', 'rock'] as const).map(surface => {
    const g = flat(surface)
    const c = start(body, 95, g)
    simulate(c, idle, 5, g)
    return { surface, v5: c.speed * 3.6 }
  })
}
