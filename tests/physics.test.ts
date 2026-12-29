import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Car, FIXED_DT, SPECS, collideCars } from '../src/drive/physics'
import type { Body, DriveInput, Ground } from '../src/drive/physics'

const road: Ground = () => ({ height: 0, surface: 'asphalt' })
const idle: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }
const gas = { ...idle, throttle: 1 }
const stop = { ...idle, brake: 1 }
const run = (c: Car, cmd: DriveInput, seconds: number, ground = road) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) c.step(cmd, ground)
}
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≉ ' + b)

for (const body of Object.keys(SPECS) as Body[]) {
  test(body + ' | wheel stations, static equilibrium, fore-aft and lateral transfer', () => {
    const c = new Car(body)
    const [fl, fr, rl, rr] = c.wheels
    const weight = c.spec.mass * 9.81
    near(fr.x - fl.x, c.spec.track)
    near(rl.z - fl.z, c.spec.wheelbase)
    run(c, idle, .5)
    near(fl.load + fr.load + rl.load + rr.load, weight)
    near((fl.load + fr.load) / weight, c.spec.front)
    run(c, gas, .5)
    assert.ok(c.pitch > 0 && fl.load < weight * c.spec.front / 2)
    assert.ok(c.wheels.every(w => w.spin < 0))
    c.reset(0, 0, Math.PI / 2, road, 16)
    run(c, stop, .35)
    assert.ok(c.x > 3 && c.pitch < 0 && fl.load > weight * c.spec.front / 2)
    c.reset(0, 0, 0, road, 16)
    run(c, { ...idle, steer: .5 }, .55)
    assert.ok(c.x > 0 && c.heading > 0 && c.roll > 0)
    assert.ok(fr.steer > fl.steer && fl.steer > 0 && rr.steer === 0)
    assert.ok(fl.load + rl.load > fr.load + rr.load)
  })

  test(body + ' | automatic shifts, brake delay, reverse and forward recovery', () => {
    const c = new Car(body)
    const gears = new Set<number>()
    for (let i = 0; i < 20 / FIXED_DT; i++) {
      gears.add(c.gear)
      c.step(gas, road)
      assert.ok(c.rpm >= 990 && c.rpm <= c.spec.redline + 1e-4)
    }
    assert.deepEqual([...gears], [1, 2, 3, 4, 5])
    for (let i = 0; i < 10 / FIXED_DT && c.speed > .1; i++) c.step(stop, road)
    assert.equal(c.speed, 0)
    assert.ok(c.gear > 0)
    run(c, stop, .12)
    assert.equal(c.speed, 0)
    run(c, stop, 1)
    assert.equal(c.gear, -1)
    assert.ok(c.forwardSpeed < -1)
    run(c, gas, 1.5)
    assert.equal(c.gear, 1)
    assert.ok(c.forwardSpeed > 2)
  })

  test(body + ' | holding both brakes parks on a slope and releasing the handbrake starts a fresh reverse delay', () => {
    const hill: Ground = (_, z) => ({ height: -.15 * z, surface: 'grass' })
    for (const brake of [1, .23]) {
      const c = new Car(body).reset(0, 0, 0, hill)
      // Brake first, then press Space / RB just before reverse would engage.
      run(c, { ...stop, brake }, .2, hill)
      run(c, { ...stop, brake, handbrake: true }, 4, hill)
      assert.equal(c.gear, 1)
      assert.equal(c.throttle, 0)
      assert.ok(Math.abs(c.z) < .1)
      run(c, stop, .18, hill)
      assert.equal(c.gear, 1)
      run(c, stop, .8, hill)
      assert.equal(c.gear, -1)
      assert.ok(c.forwardSpeed < -1)
    }
  })

  test(body + ' | ballistic drop, controlled compression and settling', () => {
    const c = new Car(body)
    c.y = 7
    run(c, { ...gas, steer: 1 }, .75)
    near(c.vy, -.75 * 9.81)
    near(c.speed, 0)
    near(c.yawRate, 0)
    assert.ok(c.wheels.every(w => !w.grounded && w.offset < 0))
    let max = 0, low = 1, bounce = 0
    for (let i = 0; i < 2 / FIXED_DT; i++) {
      c.step(idle, road)
      low = Math.min(low, c.y)
      if (max > 0) bounce = Math.max(bounce, c.airTime)
      max = Math.max(max, c.landing)
    }
    assert.ok(max > 10 && low >= -.131 && bounce < .12)
    assert.ok(c.grounded)
    near(c.y, 0, .003)
  })
}

test('split terrain is sampled at four distinct patches, fixed substeps repeat exactly', () => {
  const edge: Ground = (x, z) => ({ height: .04 * x - .03 * z, surface: x < 0 ? 'grass' : 'gravel' })
  const a = new Car().reset(0, 0, 0, edge)
  const b = new Car().reset(0, 0, 0, edge)
  assert.deepEqual(a.wheels.map(w => w.surface), ['grass', 'gravel', 'grass', 'gravel'])
  assert.ok(a.pitch > 0 && a.roll > 0)
  for (let i = 0; i < 90; i++) {
    a.step(gas, edge, 2 * FIXED_DT)
    b.step(gas, edge)
    b.step(gas, edge)
  }
  assert.deepEqual(a, b)
})

test('oblique car impacts conserve linear momentum, dissipate energy and separate', () => {
  const a = new Car('wedge').reset(0, 0, .4330185, road)
  const b = new Car('rally').reset(3.795882, -1.71589, -1.237498, road)
  Object.assign(a, { yawRate: -.99843, vx: 12.4293, vz: -26.8870 })
  Object.assign(b, { yawRate: -.402802, vx: -43.10291, vz: -14.92286 })
  const energy = (c: Car) => .5 * c.spec.mass * (c.vx ** 2 + c.vz ** 2 + c.inertia * c.yawRate ** 2)
  const momentum = (key: 'vx' | 'vz') => a.spec.mass * a[key] + b.spec.mass * b[key]
  const before = energy(a) + energy(b), x = momentum('vx'), z = momentum('vz')
  assert.ok(collideCars(a, b) > 40)
  near(momentum('vx'), x)
  near(momentum('vz'), z)
  assert.ok(energy(a) + energy(b) < before)
  near(collideCars(a, b), 0)
})
