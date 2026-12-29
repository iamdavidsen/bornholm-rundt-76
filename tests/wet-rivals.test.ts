import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, type Ground } from '../src/drive/physics'
import { difficulty } from '../src/profile'
import { Driver } from '../src/race/ai'
import { skyAt, worldPlan, type WeatherKind } from '../src/world/conditions'
import { corners, simulateField } from './ai-course'

function road(weather: WeatherKind, hour = 14) {
  const conditions = skyAt(worldPlan(hour, weather))
  const ground: Ground = Object.assign(() => ({
    height: 0, surface: 'asphalt' as const, damp: conditions.damp, rain: conditions.rain
  }), { conditions })
  return ground
}

function pace(tier: number, weather: WeatherKind, hour = 14, traffic = false) {
  const line = Array.from({ length: 401 }, (_, i) =>
    ({ x: 0, z: -i * 3, s: i * 3, width: 11, surface: 'asphalt' as const }))
  const ground = road(weather, hour)
  const driver = new Driver(line, 0, difficulty[tier].value, ground, 3, true)
  const car = new Car('wedge').reset(0, -450, 0, ground, 44)
  const cars = traffic ? [car, new Car().reset(0, -466, 0, ground, 16)] : [car]
  const input = driver.update(car, 450, cars, 448)
  return { kmh: 3.6 * driver.targetSpeed, brake: input.brake }
}

test('Wet daylight straights distinguish Pro from Club while the lower tiers keep their pace', () => {
  for (const [tier, rain, storm] of [[0, 175, 131], [1, 178, 134], [2, 197, 156]]) {
    assert.ok(Math.abs(pace(tier, 'rain').kmh - rain) < 3)
    assert.ok(Math.abs(pace(tier, 'squall').kmh - storm) < 3)
  }
  assert.ok(pace(2, 'rain').kmh < pace(2, 'clear').kmh - 25)
  assert.ok(pace(2, 'squall').kmh < pace(2, 'rain').kmh - 30)
})

test('Fog, darkness and a slower car still constrain a Pro on the same road', () => {
  assert.ok(pace(2, 'fog').kmh < 125)
  assert.ok(Math.abs(pace(2, 'rain', 22).kmh - 174) < 3)
  assert.ok(Math.abs(pace(2, 'squall', 22).kmh - 135) < 3)
  const queue = pace(2, 'squall', 14, true)
  assert.ok(queue.brake > 0 && queue.kmh < 75)
  assert.deepEqual(queue, pace(2, 'squall', 22, true))
})

test('A fast wet approach still leaves room for a right angle, a chicane and a 135° turn', () => {
  // Extend the first straight to 1,120 m so even the slower cars reach wet cruising speed.
  for (const weather of ['rain', 'squall'] as const) {
    const terrain = road(weather)
    const line = [
      ...Array.from({ length: 280 }, (_, i) =>
        ({ x: 0, z: 700 - i * 2.5, s: i * 2.5, width: 9, surface: 'asphalt' as const })),
      ...corners(9).map(p => ({ ...p, s: p.s + 700 }))
    ]
    for (let firstModel = 0; firstModel < 4; firstModel++) {
      const [run] = simulateField(line, 1, 1, { terrain, firstModel })
      assert.ok(run.top > (weather === 'rain' ? 185 : 150), run.body + ' ' + weather)
      assert.equal(run.metres, line.at(-1)!.s)
      assert.equal(run.offTime, 0)
      assert.deepEqual(run.resets, [])
    }
  }
})
