import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, FIXED_DT, type Ground } from '../src/drive/physics'
import { Powertrain } from '../src/drive/powertrain'
import { SPECS, type Body } from '../src/drive/spec'
import { dyno } from './powertrain-dyno'

const bodies = Object.keys(SPECS) as Body[]
const shafts = (omega = 0) => Array.from({ length: 4 }, () => ({ omega, grounded: true }))
const total = (p: Powertrain) => p.torque.reduce((a, b) => a + b, 0)
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b)

test('open clutch at idle, gradual take-up, signed reverse and repeatable reset', () => {
  for (const body of bodies) {
    const p = new Powertrain(SPECS[body]), w = shafts(), dt = 1 / 480
    for (let i = 0; i < 480; i++) p.step(dt, w, 0, 0, 0, 0, false)
    near(total(p), 0)
    near(p.rpm, 1000)
    p.step(dt, w, 0, 1, 0, 0, false)
    const first = total(p)
    for (let i = 0; i < 120; i++) p.step(dt, w, 0, 1, 0, 0, false)
    assert.ok(first > 0 && first < .1 * total(p) && p.rpm > 1200)
    assert.ok(w.every(x => x.omega === 0), 'the powertrain does not own wheel integration')
    for (let i = 0; i < 120; i++) p.step(dt, w, 0, 1, 0, 0, true)
    assert.equal(p.gear, -1)
    assert.ok(total(p) < 0)
    p.reset(0)
    assert.equal(p.gear, 1)
    near(total(p), 0)
    p.step(dt, w, 0, 1, 0, 0, false)
    near(total(p), first)
    for (let i = 0; i < 120; i++) p.step(dt, w, 0, 1, 1, 0, false)
    near(total(p), 0)
  }
})

test('constant-speed wheel dynamometer delivers rated power and negative overrun torque', () => {
  for (const body of bodies) {
    const spec = SPECS[body], p = new Powertrain(spec)
    const v = .91 * spec.gears[4] / 3.6
    const w = shafts(v / spec.radius)
    p.reset(v)
    assert.equal(p.gear, 5)
    near(p.rpm, .91 * spec.redline)
    for (let i = 0; i < 240; i++) p.step(1 / 240, w, v, 1, 0, 0, false)
    const kw = total(p) * w[0].omega / 1000
    assert.ok(kw > .85 * spec.power && kw < 1.01 * spec.power, body + ' wheel kW ' + kw)
    near((p.torque[0] + p.torque[1]) / total(p), spec.split)
    for (let i = 0; i < 240; i++) p.step(1 / 240, w, v, 0, 0, 0, false)
    assert.ok(total(p) < 0)
  }
})

test('limited slip transfers torque to slower wheels without adding torque or power', () => {
  for (const body of bodies) {
    const spec = SPECS[body], v = 24
    const run = (axle: number, delta: number) => {
      const p = new Powertrain(spec), w = shafts(v / spec.radius)
      p.reset(v)
      w[axle].omega += delta
      w[axle + 1].omega -= delta
      for (let i = 0; i < 240; i++) p.step(1 / 480, w, v, 1, 0, 0, false)
      return { p, power: p.torque.reduce((acc, t, i) => acc + t * w[i].omega, 0) }
    }
    const even = run(0, 0)
    for (const axle of [0, 2]) {
      const { p, power } = run(axle, 8)
      near(total(p), total(even.p))
      if (axle === 0 ? spec.split === 0 : spec.split === 1) {
        near(p.torque[axle], 0)
        near(p.torque[axle + 1], 0)
      } else {
        assert.ok(p.torque[axle] < p.torque[axle + 1])
        assert.ok(power < even.power)
      }
    }
  }
})

test('rally centre coupling opposes front axle overspeed and releases the rear with the handbrake', () => {
  const spec = SPECS.rally, p = new Powertrain(spec), v = 24
  const w = shafts(v / spec.radius)
  p.reset(v)
  for (let i = 0; i < 2; i++) w[i].omega += 6
  for (let i = 0; i < 240; i++) p.step(1 / 480, w, v, 1, 0, 0, false)
  assert.ok(p.torque[0] + p.torque[1] < spec.split * total(p))
  for (let i = 0; i < 240; i++) p.step(1 / 480, w, v, 1, 0, 1, false)
  near(p.torque[2], 0)
  near(p.torque[3], 0)
  assert.ok(p.torque[0] > 0)
})

test('airborne wheelspin cannot upshift the car, ground contact starts a shift cut', () => {
  const spec = SPECS.gt, p = new Powertrain(spec), v = 22
  const w = shafts(v / spec.radius)
  w.forEach(x => { x.grounded = false })
  for (let i = 0; i < 240; i++) p.step(1 / 240, w, v, 1, 0, 0, false)
  assert.equal(p.gear, 1)
  assert.ok(p.rpm <= spec.redline)
  w.forEach(x => { x.grounded = true })
  p.step(1 / 240, w, v, 1, 0, 0, false)
  assert.equal(p.gear, 2)
  assert.ok(p.shiftTime > 0)
  near(total(p), 0)
  const start = p.rpm
  for (let i = 0; i < 120; i++) p.step(1 / 240, w, v, 1, 0, 0, false)
  assert.ok(p.rpm < start && total(p) > 0)
  w.forEach(x => { x.omega = 12 / spec.radius })
  p.step(1 / 240, w, 12, 0, 0, 0, false)
  assert.equal(p.gear, 1)
  assert.ok(p.shiftTime > 0)
})

test('independent loaded wheels launch progressively and agree at both substep rates', () => {
  for (const body of bodies) {
    const nearCar = dyno(body, 480, false, false, 8)
    const farCar = dyno(body, 240, false, false, 8)
    assert.ok(nearCar.walkingSpin < 1.5, 'excessive initial wheelspin on ' + body)
    assert.ok(nearCar.t100 > 3 && nearCar.t100 < 7, body + ' time ' + nearCar.t100)
    near(nearCar.t100, farCar.t100, .25)
  }
  const gravel = bodies.map(body => dyno(body, 240, true, true, 6))
  const rally = gravel.find(r => r.body === 'rally')!
  assert.ok(gravel.every(r => r === rally || rally.t50 < r.t50))
})

test('a spinning driven axle delays kickdown until the lower gear can engage safely', () => {
  const p = new Powertrain(SPECS.gt)
  p.reset(35)
  assert.equal(p.gear, 3)
  const w = shafts(35 / p.spec.radius)
  for (let i = 0; i < 80; i++) p.step(1 / 240, w, 23, 1, 0, 0, false)
  assert.equal(p.gear, 3)
  for (const wheel of w) wheel.omega = 23 / p.spec.radius
  p.step(1 / 240, w, 23, 1, 0, 0, false)
  assert.equal(p.gear, 2)
})

test('a sustained run on the limiter can upshift a slide, but not a low-speed burnout', () => {
  for (const hz of [240, 480]) for (const kmh of [32, 54]) {
    const p = new Powertrain(SPECS.gt), v = kmh / 3.6
    const wheels = shafts(v / p.spec.radius)
    wheels[2].omega = wheels[3].omega = p.spec.gears[0] / (3.6 * p.spec.radius)
    p.reset(v)
    let high = Infinity, shifted = Infinity
    for (let i = 0; i < hz; i++) {
      p.step(1 / hz, wheels, v, 1, 0, 0, false)
      if (p.rpm >= .975 * p.spec.redline) high = Math.min(high, i / hz)
      if (p.gear !== 1) shifted = Math.min(shifted, i / hz)
    }
    assert.ok(Number.isFinite(high))
    if (kmh === 32) assert.equal(shifted, Infinity)
    else {
      assert.equal(p.gear, 2)
      assert.ok(shifted - high > .03 && shifted - high < .16)
    }
  }
})

test('passive clutch and differential impulses cannot create rotational energy', () => {
  // Random split-grip and airborne states with no road reaction. Start in
  // the correct gear to exclude a deliberate downshift throttle blip.
  let seed = 76
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (const body of bodies) {
    const p = new Powertrain(SPECS[body]), w = shafts()
    const inertia = 1.04
    const energy = () => p.flywheelEnergy + .5 * inertia * w.reduce((sum, x) => sum + x.omega ** 2, 0)
    for (let trial = 0; trial < 500; trial++) {
      const dt = trial % 2 ? 1 / 240 : 1 / 480
      const v = 65 * random() * (random() < .25 ? -1 : 1)
      p.reset(v)
      for (const wheel of w) {
        wheel.omega = v / p.spec.radius + 300 * (random() - .5)
        wheel.grounded = random() > .5
      }
      const before = energy()
      p.step(dt, w, v, 0, 0, random(), v < 0)
      for (let i = 0; i < 4; i++) w[i].omega += dt * p.torque[i] / inertia
      assert.ok(energy() <= before + 1e-6, body + ' passive energy gain at trial ' + trial)
    }
  }
})

test('rev matching raises engine speed without accelerating a coasting car', () => {
  const flat: Ground = () => ({ height: 0, surface: 'asphalt' })
  const coast = { throttle: 0, steer: 0, brake: 0, handbrake: false }
  for (const body of bodies) {
    const c = new Car(body)
    // Enter second from above first gear, then coast through the shift.
    c.reset(0, 0, 0, flat, c.spec.gears[0] / 3.6)
    const startingGear = c.gear
    assert.equal(startingGear, 2)
    let revRise = false
    for (let i = 0; i < 12 / FIXED_DT; i++) {
      const { speed, rpm } = c
      c.step(coast, flat)
      if (c.rpm > rpm + 5) revRise = true
      assert.ok(c.speed < speed + .001, body + ' accelerated while coasting')
      if (revRise && c.gear === 1 && c.shiftTime === 0) break
    }
    assert.ok(revRise && c.gear === 1, body + ' missed rev-matched downshift')
  }
})
