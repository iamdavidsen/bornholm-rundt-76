import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, FIXED_DT, type Ground } from '../src/drive/physics'
import { Career, difficulty } from '../src/profile'
import { Driver } from '../src/race/ai'
import type { RouteSample } from '../src/race/line'
import { Session } from '../src/race/session'
import { IslandClock } from '../src/race/sky'
import { skyAt, worldPlan, type WeatherKind } from '../src/world/conditions'
import { Obstacles } from '../src/world/obstacles'
import { world } from './world'

const straight: RouteSample[] = Array.from({ length: 401 }, (_, i) =>
  ({ x: 0, z: -i * 3, s: i * 3, width: 11, surface: 'asphalt' }))

// Hold car, driver and player progress fixed to isolate the sight limit.
function pace(value: number) {
  const conditions = skyAt(worldPlan(14, 'clear'))
  const ground: Ground = Object.assign(() => ({
    height: 0, surface: 'asphalt' as const, damp: conditions.damp, rain: conditions.rain
  }), { conditions })
  const driver = new Driver(straight, 0, value, ground, 1)
  const car = new Car('rs').reset(0, -450, 0, ground, 40)
  return (weather: WeatherKind, hour: number) => {
    skyAt(worldPlan(hour, weather), conditions)
    const cmd = driver.update(car, 450, [car], 448)
    assert.equal(car.speed, 40)
    return { kmh: 3.6 * driver.targetSpeed, brake: cmd.brake }
  }
}

test('clear and drying night straights retain competitive pace and separate the tiers', () => {
  for (const weather of ['clear', 'damp'] as const) {
    let slower = 0
    for (const { name, value } of difficulty) {
      const read = pace(value)
      const day = read(weather, 14).kmh
      const night = read(weather, 22).kmh
      assert.ok(night < day && night > day * .85, name + ' night pace ' + night)
      assert.ok(night > slower + 8, name + ' lost its straight-line advantage')
      slower = night
    }
  }
})

test('visibility changes smoothly through dusk and poor weather still demands braking', () => {
  for (const { value } of difficulty) {
    const read = pace(value)
    let last = read('damp', 18).kmh
    for (let minute = 1; minute <= 180; minute++) {
      const now = read('damp', 18 + minute / 60).kmh
      assert.ok(now <= last && last - now < 2)
      last = now
    }
    const rain = read('rain', 21)
    assert.ok(rain.kmh < last && rain.brake === 0)
    for (const weather of ['squall', 'fog'] as const) {
      const severe = read(weather, 21)
      assert.ok(severe.kmh < rain.kmh * .85 && severe.brake > 0)
    }
    assert.equal(read('damp', 21).kmh, last)
  }
})

test('the Pro rival keeps racing after dark when the Long Way Home shower clears', () => {
  const { island, events } = world()
  const event = events.find(e => e.id === 'duel')!
  const career = new Career({ getItem: () => null, setItem: () => {} })
  career.options.difficulty = 2
  const clock = new IslandClock(career)
  island.setConditions(clock.start(event.id))
  const race = new Session(event, career, island, new Obstacles())
  const rival = race.entrants.find(e => e !== race.player)!
  const parked = { steer: 0, brake: 0, throttle: 0, handbrake: true }
  let quick = 0
  while (!rival.finish && race.elapsed < 145) {
    const sky = clock.tick(FIXED_DT)
    island.setConditions(sky)
    race.tick(parked)
    if (sky.night > .95 && sky.rain < .01 && rival.car.speed * 3.6 > 160) quick += FIXED_DT
  }
  assert.ok(quick > 8, 'rival lost the long straight to a blanket night speed cap')
  assert.ok(rival.finish > 0 && rival.next === event.gates.length && rival.resets === 0)
})
