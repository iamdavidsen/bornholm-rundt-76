import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, collideCars, FIXED_DT as dt, type DriveInput, type Ground } from '../src/drive/physics'
import { Career, handlingModes } from '../src/profile'
import { Drive } from '../src/race/drive'
import { SkillChain } from '../src/race/skillChain'
import { skillPrizes, skillReward } from '../src/race/skillPrizes'
import { prepareAirfield } from '../src/world/airfield'
import { Obstacles } from '../src/world/obstacles'
import { preparePlayground, playground } from '../src/world/playground'
import { world } from './world'

const { network, island } = world()
const flat: Ground = () => ({ height: 5, surface: 'asphalt' })
const coast = { ...handlingModes[1], steer: 0, steerResponse: 1, brake: 0, throttle: 0, handbrake: 0 }
const gas = { ...coast, throttle: 1 }
const brake = { ...coast, brake: 1 }

// Use the real chassis, gearbox, solid and traffic contacts on a flat strip.
// The airfield case below uses the game's graded terrain and full Drive tick.
function run(speed = 0) {
  const career = new Career({ getItem: () => null, setItem: () => {} })
  const solid = new Obstacles(), d = new Drive(island, network, solid, career)
  const c = d.car.reset(0, 0, 0, flat, speed)
  const chain = new SkillChain()
  const traffic: { id: number, car: Car }[] = []
  function opponent(x: number, ahead: number, velocity: number, road = flat) {
    const car = new Car('rs').reset(x, -ahead, velocity < 0 ? Math.PI : 0, road, Math.abs(velocity))
    traffic.push({ id: traffic.length + 1, car })
    return car
  }
  function tree(x: number, z: number) {
    solid.add('tree', x, 4.8, z, .41, 0, 0, 6).asset =
      { x, z, y: 4.96, index: 1, yaw: .77, scale: .66, warmth: .77 }
  }
  const banks: number[] = []
  function step(input: DriveInput = coast, rivalRoad = flat) {
    solid.tick(dt)
    c.step(input, flat)
    solid.solve(c)
    for (const { car } of traffic) {
      car.step(coast, rivalRoad)
      solid.solve(car)
      collideCars(car, c)
    }
    const bank = chain.tick(d, traffic)
    if (bank) banks.push(bank)
  }
  return { c, d, chain, solid, traffic, opponent, tree, banks, step }
}

test('a standing-start GT links clean passes, speed, debris and a handbrake slide for the top tier', () => {
  const { c, d, chain, solid, opponent, tree, banks, step } = run()
  const cash = d.career.data.cash
  opponent(2.28, 95, 14)
  opponent(2.28, 185, 14)
  for (const z of [-600, -655, -712]) tree(0, z)
  const skills = new Set<string>()
  for (let i = 0; i < 32 / dt; i++) {
    const t = i * dt
    step(t < 22 ? c.z < -724 ? brake : gas :
      { ...coast, steer: +(t < 22.85), handbrake: +(t < 22.35), throttle: +(t < 24) })
    if (chain.state === 'live') {
      skills.add(chain.name)
      assert.equal(chain.kinds, skills.size)
      assert.equal(chain.multiplier, 1 + .5 * (skills.size - 1))
      assert.equal(chain.points, chain.base * chain.multiplier)
    }
  }
  assert.deepEqual([...skills], ['Clean pass', 'Clean speed', 'Timber', 'Power slide'])
  assert.equal(solid.breakables.down.length, 3)
  assert.equal(banks.length, 1)
  assert.ok(banks[0] >= skillPrizes[2].target)
  assert.equal(skillReward(banks[0]), 1400)
  assert.equal(d.career.data.cash, cash)
  assert.equal(chain.visible, 0)
})

test('the approach and both bumpers must clear in either direction without contact', () => {
  for (const velocity of [14, -14]) {
    const { c, opponent, chain, step, banks } = run(26)
    const other = opponent(2.35, 26, velocity)
    for (let i = 0; i < 9 / dt; i++) {
      step()
      if (chain.state === 'live') {
        assert.ok(other.z - c.z > (c.spec.length + other.spec.length) * .5)
        assert.equal(chain.name, velocity > 0 ? 'Clean pass' : 'Oncoming pass')
      }
    }
    assert.deepEqual(banks, [160])
  }
  const bridge: Ground = () => ({ height: 9, surface: 'asphalt' })
  for (const [x, ahead, velocity, road] of [
    [4, 20, -14, flat], [2.35, 2, 14, flat], [2.35, 25, -14, bridge],
    [0, 20, 14, flat], [2.35, 20, 0, flat], [2.35, -14, 36, flat]
  ] as const) {
    const { opponent, chain, step } = run(26)
    opponent(x, ahead, velocity, road)
    for (let i = 0; i < 4 / dt; i++) {
      step(coast, road)
      assert.equal(chain.state, 'idle')
    }
  }
})

test('safe stopping banks early, a hard impact on the final approach cancels the bank', () => {
  for (const wall of [true, false]) {
    const { c, solid, opponent, step, chain, banks } = run(26)
    opponent(2.1, 21, -14)
    let active = 0, hit = false
    for (let i = 0; i < 8 / dt; i++) {
      const live = chain.state === 'live'
      if (live) active += dt
      if (live && wall && chain.remaining < .14 && !hit) {
        solid.add('rock', 0, 4, c.z - c.spec.length / 2 - 2, 5, .5, 0, 3)
        hit = true
      }
      step(!wall && live && c.speed > .5 ? brake : coast)
      if (chain.state === 'lost') {
        assert.ok(hit && active > 4.8)
        assert.equal(chain.name, 'Heavy impact')
      }
    }
    assert.deepEqual(banks, wall ? [] : [160])
    assert.ok(wall ? hit && active < 5 : active > .8 && active < 4.5)
  }
})

test('holding one move cannot farm the first prize, including speed and stationary donuts', () => {
  for (const steer of [0, 1]) {
    const { banks, step } = run()
    const input = { ...gas, steer }
    for (let i = 0; i < 32 / dt; i++) step(input)
    assert.deepEqual(banks, steer ? [] : [300])
  }
  const { banks, opponent, step } = run(30)
  for (let i = 0; i < 5; i++) opponent(2.2, 12 + i * 94, -14)
  for (let i = 0; i < 16 / dt; i++) step()
  assert.deepEqual(banks, [480])
  assert.equal(skillReward(banks[0]), 0)
  assert.deepEqual([499, 500, 1499, 1500, 2999, 3000, 4000, 500.5, Infinity, NaN].map(skillReward),
    [0, 250, 250, 700, 700, 1400, 1400, 0, 0, 0])
})

test('only fresh substantial player strikes count, with a cooldown for debris clusters', () => {
  const { opponent, step, tree, solid, chain, banks } = run(29)
  opponent(7, 0, 25)
  tree(7, -9)
  tree(0, -32)
  tree(0, -36)
  for (const [z, width] of [[-16, .3], [-70, 1.31]]) {
    const rock = solid.add('rock', 0, 4.8, z, width, 0, 0, 1.5)
    rock.light = width < .5
    rock.asset = { x: 0, z, y: 4.94, index: 3, yaw: .58, w: width / 2.47,
      h: .68 * width, d: .67 * width, tint: 0xe9a17a }
  }
  for (let i = 0; i < 8 / dt; i++) {
    step()
    if (solid.breakables.down.length <= 2) assert.equal(chain.state, 'idle')
  }
  assert.equal(solid.breakables.down.length, 5)
  assert.deepEqual(banks, [160])
})

test('both real dirt jumps register once each and only after Jumps confirms the landing', () => {
  const { d, c, solid, chain } = run()
  const flora = new Map()
  prepareAirfield(island, solid, flora)
  preparePlayground(island, network, solid, flora)
  d.practice('jumps')
  let landings = 0, banks = 0
  for (let i = 0; i < 19 / dt; i++) {
    const u = playground.uv(c.x, c.z).u
    d.tick(u < -253 ? gas : c.speed > .5 ? brake : coast)
    const before = chain.base
    banks += chain.tick(d, [])
    if (chain.base > before) {
      assert.ok(c.grounded && d.jumps.visible > 0)
      assert.equal(d.jumps.status, 'best')
      assert.equal(chain.name, 'Clean landing')
      landings++
    }
  }
  assert.equal(landings, 2)
  assert.ok(banks >= 240 && banks <= 320)
  assert.ok(d.career.longestJump > 18)
})

test('switches, relocations, trial drives and activity boundaries cannot transfer a chain', () => {
  const { c, d, step, chain, traffic } = run(47)
  function prime() {
    c.reset(0, 0, 0, flat, 47)
    for (let i = 0; i < 3 / dt; i++) step()
    assert.equal(chain.state, 'live')
  }
  prime()
  assert.equal(chain.tick(d, traffic, false), 0)
  assert.equal(chain.visible, 0)
  prime()
  c.reset(20, 0, 0, flat, 35)
  step()
  assert.equal(chain.points, 0)
  prime()
  d.playerChanged++
  step()
  assert.equal(chain.visible, 0)
  d.challenges.phase = 'live'
  for (let i = 0; i < 8 / dt; i++) step(gas)
  assert.equal(chain.points, 0)
  d.challenges.clear()
  prime()
  assert.ok(d.tryVehicle(2))
  assert.equal(chain.tick(d, traffic), 0)
  assert.equal(chain.points, 0)
})

test('a water entry before the bank erases the unbanked run', () => {
  const { c, d, step, chain, traffic } = run(47)
  for (let i = 0; i < 3 / dt; i++) step()
  assert.ok(chain.points > 0)
  const height = d.island.waterline(c.x, c.z) - .1
  c.reset(c.x, c.z, c.heading, () => ({ height, surface: 'sand' }), c.speed)
  assert.equal(chain.tick(d, traffic), 0)
  assert.equal(chain.state, 'lost')
  assert.equal(chain.name, 'In water')
})

test('free-drive integration grants one milestone for a bank, and honors the setting mid-chain', () => {
  const { d, c, traffic, opponent } = run()
  const cash = d.career.data.cash
  let records = 0
  for (const disable of [true, false, false]) {
    d.chain.clear()
    d.career.options.skills = true
    c.reset(0, 0, 0, flat, 47)
    traffic.length = 0
    const other = opponent(2.35, 29, 13)
    for (let i = 0; i < 15 / dt; i++) {
      c.step(gas, flat)
      other.step(coast, flat)
      collideCars(other, c)
      if (disable && d.chain.state === 'live') d.career.options.skills = false
      if (d.tickChain(traffic)) records++
    }
    if (disable) assert.equal(d.career.data.chainBest, 0)
    else assert.ok(d.career.data.chainBest >= 500)
    assert.equal(d.career.data.cash, cash + (disable ? 0 : 250))
  }
  assert.equal(records, 1)
  assert.ok(d.travel(d.events[0]) && d.begin(d.events[0]))
  assert.equal(d.tickChain(traffic), false)
  assert.equal(d.chain.visible, 0)
})
