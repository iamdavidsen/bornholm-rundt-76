import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, collideCars, FIXED_DT as dt, type Ground } from '../src/drive/physics'
import { Career } from '../src/profile'
import { Driver } from '../src/race/ai'
import type { RouteSample } from '../src/race/line'
import { Session } from '../src/race/session'
import { Obstacles } from '../src/world/obstacles'
import { world } from './world'

test('all four chassis avoid a stationary car at 180 km/h and stay on the road', () => {
  const ground: Ground = () => ({ height: 0, surface: 'asphalt' })
  const line: RouteSample[] = Array.from({ length: 200 }, (_, i) =>
    ({ x: 0, z: -3 * i, s: 3 * i, width: 11, surface: 'asphalt' }))
  for (const body of ['gt', 'rs', 'wedge', 'rally'] as const) {
    const car = new Car(body).reset(0, 0, 0, ground, 50)
    const stopped = new Car('rs').reset(0, -120, 0, ground)
    const field = [car, stopped]
    const driver = new Driver(line, 0, .7)
    let closest = Infinity
    for (let tick = 0; tick < 6 / dt; tick++) {
      car.step(driver.update(car, -car.z, field, -car.z), ground)
      assert.equal(collideCars(car, stopped), 0, body)
      assert.ok(Math.abs(car.x) + car.spec.width / 2 < 5.5, body)
      closest = Math.min(closest, Math.hypot(car.x, car.z - stopped.z))
    }
    assert.ok(closest > 2.2 && car.z < stopped.z - 10 && !driver.needsReset, body)
  }
})

test('the Touring rival contests the opening bends at First Light', () => {
  const { island, events } = world()
  const course = events.find(e => e.id === 'fyr')!
  const career = new Career({ getItem: () => null, setItem: () => {} })
  career.options.difficulty = 0
  const race = new Session(course, career, island, new Obstacles())
  const rival = race.entrants[0]
  const player = race.player
  // Use the same input-only stand-in as the full season run.
  const pilot = new Driver(course.line, 4, .72, island.ground)
  let launchSpeed = 0, close = 0
  while (race.elapsed < 30) {
    race.tick(pilot.update(player.car, player.s, race.cars, player.s))
    if (race.grid) continue
    if (race.elapsed <= 4) launchSpeed = rival.car.speed
    if (Math.abs(player.s - rival.s) < 90) close += dt
  }
  assert.ok(launchSpeed > 15, 'rival lost the launch')
  assert.ok(close > 11, 'field separated before the opening sequence of corners')
  assert.ok(rival.s > 420 && player.s > 420)
  assert.ok(race.entrants.every(e => e.resets === 0))
})
