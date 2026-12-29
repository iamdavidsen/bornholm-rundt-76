import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, collideCars, FIXED_DT, SPECS, type Body, type Ground, type Surface } from '../src/drive/physics'
import { chassisHeightGap } from '../src/drive/collision'
import { GROUND } from '../src/drive/wheel'

const bodies = Object.keys(SPECS) as Body[]
const coast = { throttle: 0, brake: 0, handbrake: false, steer: 0 }
const deg = 180 / Math.PI

test('bumper contact follows the road through a banked climb or descent for every body pairing', () => {
  const heading = .83, sin = Math.sin(heading), cos = Math.cos(heading)
  for (const grade of [-.35, .35]) {
    const slope: Ground = (x, z) => ({
      height: grade * (x * sin - z * cos) + .21 * (x * cos + z * sin), surface: 'grass'
    })
    for (const a of bodies) for (const b of bodies) {
      const gap = (SPECS[a].length + SPECS[b].length) * .5 - .03
      const follower = new Car(a).reset(0, 0, heading, slope, 20)
      const leader = new Car(b).reset(gap * sin, -gap * cos, heading, slope, 10)
      assert.ok(Math.abs(leader.y - follower.y) > 1.16)
      assert.ok(chassisHeightGap(follower, leader) < .02)
      assert.ok(collideCars(follower, leader) > 9.9, a + ' into ' + b)
    }
  }
})

test('the nose of a jumping car can clear a roof or clip it before the axle midpoint arrives', () => {
  for (const body of bodies) for (const clear of [false, true]) {
    const jumper = new Car(body).reset(0, 0, 0, undefined, 26)
    const parked = new Car('gt').reset(0, -(jumper.spec.length + SPECS.gt.length) * .5 + .02, 0)
    jumper.y = clear ? 1.05 : 1.42
    jumper.pitch = clear ? .27 : -.22
    jumper.grounded = false
    const impact = collideCars(jumper, parked)
    assert.equal(impact > 0, !clear, body)
    if (clear) assert.equal(parked.speed, 0)
  }
})

test('the outside corners of two long pickups still register a glancing strike', () => {
  const parked = new Car('pickup')
  const { width, length } = parked.spec
  const moving = new Car('pickup').reset(width - .02, length - .015, 0, undefined, 10)
  assert.ok(collideCars(parked, moving) > 9.9)
})

test('a moving reset follows the grade in both directions without an initial jump or hard landing', () => {
  for (const body of bodies) for (const grade of [-.15, .15]) for (const v of [100 / 3.6, -10]) {
    const slope: Ground = (_, z) => ({ height: -grade * z, surface: 'asphalt' })
    const c = new Car(body).reset(0, 0, 0, slope, v)
    assert.ok(Math.abs(c.vy - v * grade) < 1e-6)
    for (let i = 0; i < .7 / FIXED_DT; i++) {
      c.step(coast, slope)
      assert.ok(c.wheels.every(w => w.grounded))
      assert.ok(Math.abs(c.y - slope(c.x, c.z).height) < .02)
    }
  }
})

// Lower bound on energy. At the initial flat equilibrium there is no body
// rotation or relative vertical motion. Allow the preloaded springs and tyres
// to release their stored energy without relying on a particular spring tune.
function mechanicalEnergy(c: Car) {
  const translation = .5 * c.spec.mass * (c.speed ** 2 + c.vy ** 2)
  let energy = translation + c.transmission.flywheelEnergy
  energy += c.sprungMass * 9.81 * (c.y + c.cgForward * Math.sin(c.pitch))
  for (const w of c.wheels) energy += 9.81 * w.unsprung * w.hub + .5 * w.inertia * w.omega ** 2
  return energy
}

test('a short triangular crest cannot add energy or yaw to a coasting car', () => {
  // Two 2 m terrain cells, short enough that a single axle can be climbing
  // while a gradient averaged over the wheelbase is nearly flat.
  const bump: Ground = (_, z) => ({
    height: .6 * Math.max(0, 1 - Math.abs(z + 8) / 2), surface: 'asphalt'
  })
  for (const body of bodies) {
    const c = new Car(body).reset(0, 0, 0, bump, 120 / 3.6)
    const initial = mechanicalEnergy(c), gear = c.gear
    let flight = 0
    for (let i = 0; i < 2.5 / FIXED_DT; i++) {
      c.step(coast, bump)
      assert.equal(c.gear, gear, 'benchmark must exclude downshift throttle blips')
      assert.ok(mechanicalEnergy(c) < initial + .12 * c.spec.mass * 9.81, body + ' gained energy')
      assert.ok(Math.abs(c.yawRate) < .001)
      flight = Math.max(flight, c.airTime)
      for (const w of c.wheels) if (!w.grounded) {
        assert.equal(Math.hypot(w.fx, w.fy, w.normalFx, w.normalFy), 0)
      }
    }
    assert.ok(flight > .2 && c.grounded)
  }
})

test('kerb height discontinuities do not catapult the rim or spin a car on one-sided contact', () => {
  for (const body of bodies) for (const oneSide of [false, true]) for (const h of [.05, .1]) {
    const kerb: Ground = (x, z) => ({
      height: z < -12 && (!oneSide || x > 0) ? h : 0, surface: 'asphalt'
    })
    const c = new Car(body).reset(0, 0, 0, kerb, (h === .05 ? 60 : 120) / 3.6)
    for (let i = 0; i < 1.8 / FIXED_DT; i++) {
      c.step(coast, kerb)
      assert.ok(c.airTime < .13 && c.y < h + .14)
      assert.ok(c.wheels.every(w => Math.abs(w.hubVy) < 7))
      assert.ok(Math.abs(c.yawRate) * deg < 8)
    }
  }
})

test('combined tyre force stays bounded and the opposite road moment turns each wheel', () => {
  for (const body of bodies) for (const dt of [1 / 240, 1 / 480]) {
    const c = new Car(body)
    for (const w of c.wheels) {
      w.reset(22)
      for (const surface of ['asphalt', 'gravel', 'grass', 'sand', 'rock', 'asphalt'] as const) {
        w.surface = surface
        const material = GROUND[surface]
        const grip = c.spec.grip * (surface === 'asphalt' ? 1 : c.spec.loose)
        for (const load of [.28, 1, 1.8]) {
          w.load = w.rest * load
          for (let i = 0; i < 40; i++) {
            const torque = i < 20 ? 850 : -850
            const before = w.omega
            w.resolve(dt, 22, i < 20 ? 9 : -9, torque, 0, 0, 0, 1)
            const force = Math.hypot(w.fx / material.x, w.fy / material.y)
            assert.ok(force <= 1.11 * grip * w.load, 'force exceeds load-sensitive friction envelope')
            const reaction = w.inertia * (w.omega - before) / dt - torque
            assert.ok(Math.abs(reaction + w.fx * c.spec.radius) < 1e-6)
          }
        }
      }
    }
  }
})

test('handbrake lock gives way to ABS, then free rolling, on every surface in either direction', () => {
  for (const surface of Object.keys(GROUND) as Surface[]) for (const u of [-25, 25]) {
    const c = new Car('gt'), w = c.wheels[2]
    w.reset(u)
    w.surface = surface
    const spin = (hand: number, brake: number, lateral: number) => {
      for (let i = 0; i < 240; i++) w.resolve(1 / 480, u, lateral, 0, brake, hand, 0)
    }
    spin(1, 0, 0)
    const locked = Math.abs(w.fx)
    assert.ok(w.omega === 0 && w.fx * u < 0)
    spin(1, 0, 15)
    assert.ok(Math.abs(w.fx) < locked && w.fy < 0)
    spin(0, 9000, 0)
    assert.ok(Math.abs(w.ratio) < .30 && w.fx * u < 0)
    spin(0, 0, 0)
    assert.ok(Math.abs(w.tread - u) < .02)
  }
})
