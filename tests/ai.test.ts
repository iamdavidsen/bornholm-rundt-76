import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, collideCars, type Ground } from '../src/drive/physics'
import { Driver } from '../src/race/ai'
import { project, type RouteSample } from '../src/race/line'
import { corners, simulateField } from './ai-course'

const straight: RouteSample[] = Array.from({ length: 400 }, (_, i) =>
  ({ x: 0, z: -3 * i, s: 3 * i, width: 11, surface: 'asphalt' }))
const road: Ground = () => ({ height: 0, surface: 'asphalt' })

test('every chassis brakes for chicanes and tight unsmoothed junctions', () => {
  for (const surface of ['asphalt', 'gravel'] as const) {
    const line = corners(9, surface)
    for (let firstModel = 0; firstModel < 4; firstModel++) {
      const [r] = simulateField(line, 1, .65, { firstModel })
      assert.equal(r.metres, line.at(-1)!.s)
      assert.ok(r.maxOffset < 3.5 && r.offTime === 0)
      assert.deepEqual(r.resets, [])
      assert.ok(r.kmh > 48)
    }
  }
})

test('AI safely passes a slower rival and an unexpectedly stopped car', () => {
  for (const v of [10, 0]) {
    const car = new Car().reset(0, 0, 0, road, 25)
    const slow = new Car('rs').reset(0, -30, 0, road, v)
    const driver = new Driver(straight, 0, .7)
    const cars = [car, slow]
    let progress = 0, maxOffset = 0, minSeparation = Infinity
    for (let i = 0; i < 120 * 8; i++) {
      const cmd = driver.update(car, progress, cars, progress)
      assert.ok(Math.abs(cmd.steer) <= 1 && cmd.throttle >= 0 && cmd.throttle <= 1 &&
        cmd.brake >= 0 && cmd.brake <= 1)
      car.step(cmd, road)
      slow.step({ throttle: v ? .075 : 0, brake: 0, steer: 0, handbrake: false }, road)
      assert.equal(collideCars(car, slow), 0)
      maxOffset = Math.max(maxOffset, Math.abs(car.x))
      minSeparation = Math.min(minSeparation, Math.hypot(car.x - slow.x, car.z - slow.z))
      progress = project(straight, car.x, car.z, progress).s
    }
    assert.ok(!driver.needsReset && car.z < slow.z - 10)
    assert.ok(maxOffset < 4.5 && minSeparation > 2.2)
  }
})

test('novice catch-up changes requested pace and leaves the car untouched', () => {
  const car = new Car().reset(0, -200, 0, road, 20)
  const before = JSON.stringify(car)
  function target(level: number, player: number) {
    const d = new Driver(straight, 0, level)
    d.update(car, 200, [car], player)
    return d.targetSpeed
  }
  assert.ok(target(0, 40) < target(0, 200))
  assert.ok(target(0, 200) < target(0, 340))
  assert.ok(target(0, 340) < target(.55, 200))
  assert.equal(target(1, 40), target(1, 340))
  assert.equal(JSON.stringify(car), before)
})

test('queueing prevents reversing into traffic and an isolated stuck car requests recovery', () => {
  const car = new Car(), driver = new Driver(straight, 0)
  const parked = new Car().reset(0, -5, 0)
  const behind = new Car().reset(0, 6, 0)
  for (let i = 0; i < 4 * 120; i++) {
    const cmd = driver.update(car, 0, [car, parked, behind], 0)
    assert.equal(cmd.brake, 0)
  }
  assert.equal(driver.needsReset, false)
  driver.reset(0)
  let attemptedReverse = false
  for (let i = 0; i < 7 * 120; i++) {
    const cmd = driver.update(car, 0, [car], 0)
    if (cmd.brake === 1) attemptedReverse = true
  }
  assert.ok(attemptedReverse && driver.needsReset)
  driver.reset(0)
  assert.equal(driver.needsReset, false)
})
