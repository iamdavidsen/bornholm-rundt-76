import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { FIXED_DT } from '../src/drive/physics'
import { setupSpec } from '../src/drive/setups'
import { VEHICLES } from '../src/render/vehicles'
import { Career } from '../src/profile'
import { Session } from '../src/race/session'
import { IslandClock } from '../src/race/sky'
import { Obstacles } from '../src/world/obstacles'
import { world } from './world'

const { island, events } = world()
const duel = events.find(e => e.id === 'duel')!
const obstacles = new Obstacles()
function build(tier: number, id = 0, event = duel) {
  const c = new Career({ getItem: () => null, setItem: () => {} })
  c.options.difficulty = tier
  c.data.current = id
  c.data.owned = [...new Set([...c.data.owned, c.car.body])]
  const clock = new IslandClock(c)
  island.setConditions(clock.start(event.id))
  const race = new Session(event, c, island, obstacles)
  return { race, clock, rival: race.entrants[0] }
}

test('Holm fits the road setup only on the fast coast contest against a GT-class car', () => {
  for (const tier of [0, 1, 2]) for (const v of VEHICLES) {
    const { race, rival } = build(tier, v.id)
    assert.equal(rival.id, v.id === 1 ? 0 : 1)
    assert.equal(race.player.car.spec, setupSpec(v.body, 'factory'))
    const ready = tier > 0 && ['gt','wedge','arrow','estate'].includes(v.body)
    assert.equal(rival.car.spec === setupSpec('rs', 'tarmac'), ready, v.driver)
  }
  assert.notEqual(build(2, 0, events.find(e => e.id === 'fyr')!).rival.car.spec, setupSpec('rs', 'tarmac'))
})

test('the prepared RS stays within reach of a clean 99 s GT run in the default shower', () => {
  const parked = { steer: 0, brake: 0, throttle: 0, handbrake: true }
  for (const tier of [1, 2]) {
    const { race, clock, rival } = build(tier)
    while (!rival.finish && race.elapsed < 120) {
      island.setConditions(clock.tick(FIXED_DT))
      race.tick(parked)
    }
    assert.equal(rival.resets, 0)
    assert.equal(rival.next, duel.gates.length)
    const [min, max] = tier === 1 ? [100, 105] : [95, 100]
    assert.ok(rival.finish > min && rival.finish < max, 'unexpected coastal pace ' + rival.finish)
  }
})
