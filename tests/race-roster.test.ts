import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car } from '../src/drive/physics'
import { Career } from '../src/profile'
import { Cruise } from '../src/race/cruise'
import { sample } from '../src/race/line'
import { entryList, Session } from '../src/race/session'
import { VEHICLES } from '../src/render/vehicles'
import { Obstacles } from '../src/world/obstacles'
import { world } from './world'

const { events, island, network } = world()
const event = (id: string) => events.find(e => e.id === id)!

test('each driver can enter each event with a legal grid and a suitable field', () => {
  const models = new Set<string>()
  assert.equal(VEHICLES.length, 32)
  for (const player of VEHICLES) {
    for (const e of events) {
      const field = entryList(e, player.id)
      assert.deepEqual(field, entryList(e, player.id))
      assert.equal(field.length, e.field)
      assert.equal(new Set(field).size, e.field)
      assert.equal(field[Math.floor(e.field * .52)], player.id)
      for (const id of field) {
        if (id === player.id) continue
        const { body } = VEHICLES[id]
        if (player.id === 0) models.add(body)
        if (e.kind === 'cross') assert.ok(['rally', 'dune', 'pickup', 'estate'].includes(body))
        if (e.kind === 'rally') assert.ok(!['arrow', 'wedge', 'muscle'].includes(body))
        if (e.id === 'express') assert.ok(!['rally', 'sprint', 'dune', 'pickup'].includes(body))
      }
    }
  }
  assert.deepEqual(models, new Set(VEHICLES.map(v => v.body)))
})

test('the opening rivalry and head-to-head survive team and driver swaps', () => {
  for (const [player, rival] of [[0, 1], [1, 0], [3, 1], [30, 1]]) {
    assert.equal(entryList(event('fyr'), player)[0], rival)
    assert.deepEqual(entryList(event('duel'), player), [rival, player])
  }
  assert.deepEqual(entryList(event('duel'), 0).map(id => VEHICLES[id].number), [33, 7])
})

test('the island lap has ten paired teams with independent qualifying slots', () => {
  const tour = event('rundt')
  const slots = new Set<number>()
  for (const player of VEHICLES) {
    const grid = entryList(tour, player.id)
    assert.equal(grid.length, 20)
    assert.equal(new Set(grid.map(id => VEHICLES[id].team)).size, 10)
    const gaps = []
    for (const [i, id] of grid.entries()) {
      const j = grid.indexOf(VEHICLES[id].teammate)
      assert.notEqual(j, -1)
      gaps.push(Math.abs(j - i))
    }
    assert.ok(new Set(gaps).size >= 3)
    assert.ok(gaps.some(gap => gap >= 6))
    slots.add(grid.indexOf(player.teammate))
  }
  assert.ok(slots.size >= 5)
  assert.ok([...slots].some(s => s < 10) && [...slots].some(s => s > 10))
})

test('travelling between events rotates traffic through the full model range', () => {
  const player = new Car()
  const traffic = new Cruise(island, network, new Obstacles())
  const models = new Set<string>()
  for (const { marker } of events) {
    player.reset(marker.x, marker.z, marker.heading, island.ground)
    traffic.reset(player, 0)
    const bodies = traffic.entrants.map(({ car }) => car.body)
    assert.equal(new Set(bodies).size, 5)
    assert.ok(traffic.entrants.every(e => e.id !== 0))
    for (const body of bodies) models.add(body)
  }
  assert.deepEqual(models, new Set(VEHICLES.map(v => v.body)))
})

test('finishers stay in the standings but release both lanes for later arrivals', () => {
  const career = new Career({ getItem: () => null, setItem: () => {} })
  const course = event('rundt')
  const race = new Session(course, career, island, new Obstacles())
  race.elapsed = 500
  const finishers = race.entrants.slice(0, 2)
  // On the island lap the finish is also the start. Move the entire grid
  // onto the approach so the leaders do not hit cars waiting on row ten.
  for (const [i, entry] of race.entrants.entries()) {
    entry.s = course.length - (i < 2 ? .08 : i * 4)
    entry.next = course.gates.length - 1
    const p = sample(course.line, entry.s, i % 2 ? 1.65 : -1.65)
    entry.car.reset(p.x, p.z, p.heading, island.ground, 12)
  }
  race.tick({ throttle: 1, brake: 0, steer: 0, handbrake: false })
  assert.equal(race.cars.length, 18)
  assert.equal(race.standings.length, 20)
  for (const entry of finishers) {
    assert.ok(entry.finish > 0)
    assert.ok(!race.cars.includes(entry.car))
    assert.ok(race.standings.indexOf(entry) < 2)
  }
})

