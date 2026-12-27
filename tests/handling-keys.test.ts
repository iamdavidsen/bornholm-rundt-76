import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, FIXED_DT as dt, type Body, type Ground } from '../src/drive/physics'
import { bend, curve, run } from './handling-probe'

const asphalt: Ground = () => ({ height: 0, surface: 'asphalt' })
const gas = { throttle: 1, brake: 0, handbrake: false, steer: 0 }
const ticks = (seconds: number) => Math.round(seconds / dt)
const degrees = 180 / Math.PI
const bodies = ['gt', 'rs', 'rally', 'wedge'] as const

// Measure distance per radian of actual travel. A car that yaws without
// changing course must not pass the turning test by sliding sideways.
function arc(body: Body, kmh: number, steer: number, cornerHelp?: number) {
  const c = new Car(body).reset(0, 0, 0, asphalt, kmh / 3.6)
  let distance = 0, turn = 0, lean = 0
  for (let i = 0; i < ticks(1.5); i++) {
    const before = Math.atan2(c.vx, -c.vz)
    c.step({ ...gas, steer, cornerHelp }, asphalt)
    lean = Math.max(lean, steer * c.roll * degrees)
    if (i < ticks(.4)) continue
    distance += c.speed * dt
    turn += steer * (Math.atan2(c.vx, -c.vz) - before)
  }
  return { radius: distance / turn, lean, speed: c.speed * 3.6 }
}

test('W and sustained lock tighten the actual high-speed path compared with assist off', () => {
  for (const body of bodies) for (const [speed, steer] of [[100, -1], [130, 1]]) {
    const off = arc(body, speed, steer, 0), normal = arc(body, speed, steer)
    const label = body + ' at ' + speed + ' km/h'
    assert.ok(normal.radius > 0 && normal.radius < .91 * off.radius,
      label + ' radius in metres, assisted ' + normal.radius + ', off ' + off.radius)
    assert.ok(normal.speed > speed * .6 && normal.speed < speed, label + ' should scrub speed progressively')
  }
})

test('a 200 ms steering correction at speed changes course without applying the brakes', () => {
  for (const body of bodies) {
    const c = new Car(body).reset(0, 0, 0, asphalt, 110 / 3.6)
    for (let i = 0; i < ticks(.5); i++) {
      c.step({ ...gas, steer: i < ticks(.2) ? -1 : 0 }, asphalt)
      assert.ok(c.brake < .001, body + ' braked on a short tap at ' + (i + 1) * dt + ' s')
    }
    const turn = Math.atan2(-c.vx, -c.vz) * degrees
    assert.ok(turn > 1 && turn < 8, body + ' tap turned ' + turn + ' degrees')
  }
})

test('a full throttle launch lifts the nose and loaded turns lean toward the outside', () => {
  for (const body of bodies) {
    const c = new Car(body)
    let pitch = 0
    for (let i = 0; i < ticks(1); i++) {
      c.step(gas, asphalt)
      pitch = Math.max(pitch, c.pitch * degrees)
    }
    const { lean } = arc(body, 100, -1)
    assert.ok(pitch > .35 && pitch < 3, body + ' peak launch pitch ' + pitch)
    assert.ok(lean > 1.8 && lean < 7, body + ' peak loaded roll ' + lean)
  }
})

test('First Light tightens into a left and is drivable with ordinary keyboard inputs', () => {
  const first = bend('fyr', 189, 40), solver = { name: 'current', Model: Car }
  assert.equal(first.sign, -1)
  assert.equal(first.surface, 'asphalt')
  assert.ok(first.radius > 35 && first.radius < 60)
  assert.ok(curve(first.line, 110) < -3 * first.radius && curve(first.line, 220) < -1.5 * first.radius)

  // Sweep turn-in points so tuning need not reproduce one perfect input.
  // Start from rest, tap left for 125 ms at 23 m, then hold W and left
  // through the apex. A clean exit keeps the full car on-road for 32 m more.
  const grid = Array.from({ length: 12 }, (_, i) =>
    run(solver, 'gt', first, { launch: 'grid', pressAt: 103 + 2 * i, tap: .125, pedal: 'W' }))
  assert.ok(grid.some(r => r.cleanExit), 'no clean W + left turn from the grid')

  // From free roam, easing off the throttle and adjusting steering at most
  // every 200 ms should work across a broad range of turn-in timings.
  const roam = [75, 80, 85, 90, 95, 100].map(pressAt =>
    run(solver, 'gt', first, { launch: 'roam', pressAt, tap: .125, pedal: 'lift' }, true))
  assert.ok(roam.filter(r => r.cleanExit).length >= 4, 'too little tolerance for lift-off turn-in')
})
