import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, FIXED_DT as dt } from '../src/drive/physics'
import { distance } from '../src/math'
import { Cruise } from '../src/race/cruise'
import { sample } from '../src/race/line'
import { VEHICLES } from '../src/render/vehicles'
import { skyAt, worldPlan, type Weather } from '../src/world/conditions'
import { Obstacles } from '../src/world/obstacles'
import { world } from './world'

const { network, island, events } = world()
const cruise = () => new Cruise(island, network, new Obstacles())

function park(event = events[0]) {
  const { marker } = event
  const snap = network.nearest(marker.x - 14 * Math.sin(marker.heading), marker.z + 14 * Math.cos(marker.heading))
  const h = snap.heading + (Math.cos(snap.heading - marker.heading) >= 0 ? 0 : Math.PI)
  return new Car('wedge').reset(snap.x + 1.57 * Math.cos(h), snap.z + 1.57 * Math.sin(h), h, island.ground)
}

test('the first driver’s livery matches the one prepared during startup for every player',()=>{
  const player=park()
  for(const v of VEHICLES){
    const traffic=cruise()
    traffic.reset(player,v.id)
    assert.equal(traffic.entrants[0].id,Cruise.firstRival(v.id))
  }
})

test('all event arrivals are clear and a parked player is safe while teams go by', () => {
  const traffic = cruise()
  for (const event of events) {
    const player = park(event), before = { x: player.x, z: player.z }
    traffic.reset(player, 3)
    const ids = traffic.entrants.map(e => e.id)
    assert.equal(new Set([...ids, 3]).size, 6)
    for (const { id, car } of traffic.entrants) {
      assert.equal(car.body, VEHICLES[id].body)
      assert.ok(distance(car, player) > 65)
    }
    let nearest = Infinity
    for (let n = 0; n < 36 / dt; n++) {
      traffic.tick(player, dt)
      for (const { car } of traffic.entrants) nearest = Math.min(nearest, distance(car, player))
    }
    assert.ok(nearest > 2.45 && nearest < 10, event.id + ' closest pass ' + nearest)
    assert.equal(distance(player, before), 0)
    assert.equal(player.impact, 0)
    assert.deepEqual(traffic.entrants.map(e => e.id), ids)
  }
})

test('a garage swap keeps the other teams in place and the selected car unique', () => {
  const traffic = cruise(), player = park()
  traffic.reset(player, 3)
  for (let n = 0; n < 7 / dt; n++) traffic.tick(player, dt)
  const before = traffic.entrants.slice()
  const id = before[1].id
  const replacement = new Car(VEHICLES[id].body).reset(player.x, player.z, player.heading, island.ground)
  traffic.reset(replacement, id)
  assert.ok(traffic.entrants.every(e => e.id !== id))
  for (const [i, entry] of traffic.entrants.entries()) {
    assert.equal(distance(entry.car, before[i].car), 0)
    if (i !== 1) assert.equal(entry, before[i])
  }
})

test('high-speed overtaking has continuous motion near the player and no visible recycling', () => {
  const traffic = cruise()
  const line = network.course([[3, 'torv', 'havn']])
  const player = new Car('wedge')
  const before: { x: number, z: number, gap: number }[] = []
  let jumps = 0, passes = 0, sameDirection = 0
  for (let n = 0; n < 110 / dt; n++) {
    const p = sample(line, n * dt * 55, 1.57)
    player.reset(p.x, p.z, p.heading, island.ground, 55)
    if (!n) traffic.reset(player, 3)
    traffic.tick(player, dt)
    assert.equal(player.impact, 0)
    for (const [i, { car }] of traffic.entrants.entries()) {
      const last = before[i]
      if (last && distance(last, car) > 1) {
        assert.ok(distance(car, player) >= 560 && distance(last, player) >= 560)
        jumps++
      }
      const gap = distance(car, player)
      if (last && last.gap > 10 && gap <= 10) {
        passes++
        if (Math.cos(player.heading - car.heading) > .5) sameDirection++
      }
      before[i] = { x: car.x, z: car.z, gap }
    }
  }
  assert.ok(jumps > 0 && passes > 1 && sameDirection > 0)
})

test('physics at 60, 120 and 144 Hz presentation rates produces identical poses', () => {
  function run(rate: number) {
    const traffic = cruise(), player = park()
    traffic.reset(player, 3)
    for (let n = 0; n < 20 * rate; n++) traffic.tick(player, 1 / rate)
    return traffic.entrants.map(e => e.car)
  }
  const expected = run(120)
  assert.deepEqual(run(60), expected)
  assert.deepEqual(run(144), expected)
})

test('a deliberate head-on collision transfers momentum to both cars', () => {
  const traffic = cruise(), player = park()
  traffic.reset(player, 3)
  const other = traffic.entrants[0].car
  const separation = (other.spec.length + player.spec.length) / 2
  const x = other.x + Math.sin(other.heading) * separation
  const z = other.z - Math.cos(other.heading) * separation
  player.reset(x, z, other.heading + Math.PI, island.ground, 18)
  const before = other.speed
  traffic.tick(player, dt)
  assert.ok(player.impact > 20 && other.impact === player.impact)
  assert.ok(player.forwardSpeed < 8 && other.forwardSpeed < before - 10)
  assert.ok(distance(other, player) < separation + .1)
})

// Keep the test driver at a fixed touring pace. The following traffic
// drives through the regular steering, transmission and tyre simulation.
function following(changes: [number, Weather, number][], seconds: number) {
  const line = network.course([[3, 'torv', 'havn']])
  const traffic = cruise(), player = new Car('gt')
  let follower!: Car
  const speed: number[] = [], gap: number[] = []
  let index = 0
  try {
    island.setConditions(skyAt(worldPlan(14, 'clear')))
    for (let i = 0; i < seconds / dt; i++) {
      if (changes[index] && i === changes[index][0] / dt) {
        const [, weather, hour] = changes[index++]
        island.setConditions(skyAt(worldPlan(hour, weather)))
      }
      const p = sample(line, 3110 + 9 * i * dt, 2.1)
      player.reset(p.x, p.z, p.heading, island.ground, 9)
      if (!i) {
        traffic.reset(player, 0)
        follower = traffic.entrants[2].car
      }
      traffic.tick(player, dt)
      assert.equal(player.impact, 0)
      assert.equal(follower.impact, 0)
      if ((i + 1) % (1 / dt) === 0) {
        speed.push(follower.speed)
        gap.push(distance(follower, player))
      }
    }
    return { speed, gap }
  } finally {
    island.setConditions(skyAt(worldPlan(14, 'clear')))
  }
}

test('ambient drivers ease off in fog, darkness and heavy rain on the same road', () => {
  const dry = following([], 12).speed
  for (const [weather, hour, drop] of [['clear', 0, .4], ['fog', 14, 2], ['squall', 0, 2]] as const) {
    const speed = following([[2, weather, hour]], 12).speed
    assert.equal(speed[1], dry[1])
    assert.ok(speed[11] < dry[11] - drop && speed[11] > dry[11] * .75)
  }
})

test('a passing shower opens the following gap and traffic closes up when the road dries', () => {
  const { gap } = following([[45, 'squall', 0], [62, 'clear', 14]], 80)
  assert.ok(gap[44] > 16 && gap[44] < 23)
  assert.ok(gap[59] > gap[44] + 3 && gap[59] < gap[44] + 8)
  assert.ok(Math.abs(gap[44] - gap[79]) < 2)
})
