/**
 * Independent longitudinal fixture for comparing motor tunes and substep
 * rates. This uses a deliberately simple wheel load, not the game's chassis.
 * The full vehicle benchmark takes precedence for reported performance.
 * Run from game/ with node --import tsx tests/powertrain-dyno.ts
 */
import { pathToFileURL } from 'node:url'
import { Powertrain } from '../src/drive/powertrain'
import { SPECS, type Body } from '../src/drive/spec'

export function dyno(body: Body, hz: number, gravel = false, traction = true, seconds = 60) {
  const spec = SPECS[body], p = new Powertrain(spec)
  const { mass, radius } = spec, dt = 1 / hz, inertia = 1.16
  const wheels = Array.from({ length: 4 }, () => ({ omega: 0, grounded: true }))
  const grip = spec.grip * (gravel ? .67 * spec.loose : 1.04)
  let speed = 0, accel = 0, walkingSpin = 0, peak = 0, shifts = 0
  let t50 = Infinity, t100 = Infinity, t160 = Infinity
  for (let i = 0; i < seconds * hz; i++) {
    const time = (i + 1) * dt, gear = p.gear
    p.step(dt, wheels, speed, Math.min(1, time / .12), 0, 0, false)
    if (p.gear !== gear) shifts++
    const front = spec.front - accel * spec.cg / (spec.wheelbase * 9.81)
    const den = Math.max(speed, 2.5)
    let force = 0
    for (let j = 0; j < 4; j++) {
      const w = wheels[j]
      const cap = .5 * mass * 9.81 * grip * (j < 2 ? front : 1 - front)
      const k = cap / (den * (gravel ? .16 : .085))
      // Backward Euler for a linear tread spring, limited by available grip.
      // Each wheel receives its own drive torque and the opposite road moment.
      const free = w.omega + dt * p.torque[j] / inertia
      const fx = k * (radius * free - speed) / (1 + k * dt * radius ** 2 / inertia)
      const load = Math.max(-cap, Math.min(cap, fx))
      w.omega = free - load * radius * dt / inertia
      if (traction) w.omega = Math.min(w.omega, (speed + (gravel ? .19 : .115) * den) / radius)
      if (speed < 4) walkingSpin = Math.max(walkingSpin, w.omega * radius - speed)
      force += load
    }
    const drag = .613 * spec.cdA * speed * speed / mass
    speed = Math.max(0, speed + dt * (force / mass - drag - (gravel ? .29 : .16)))
    accel += Math.min(1, dt * 25) * (force / mass - accel)
    const kmh = speed * 3.6
    if (kmh >= 50) t50 = Math.min(t50, time)
    if (kmh >= 100) t100 = Math.min(t100, time)
    if (kmh >= 160) t160 = Math.min(t160, time)
    peak = Math.max(peak, kmh)
  }
  return { body, hz, gravel, traction, t50, t100, t160, peak, shifts, walkingSpin }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = (Object.keys(SPECS) as Body[]).flatMap(b =>
    [dyno(b, 480), dyno(b, 240), dyno(b, 480, true), dyno(b, 480, false, false)])
  console.table(JSON.parse(JSON.stringify(rows, (_, n) => typeof n === 'number' ? +n.toFixed(2) : n)))
}
