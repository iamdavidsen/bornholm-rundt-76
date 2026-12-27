/**
 * Independent player-car comparison. Run with node --import tsx tests/expert-drive.ts
 * Add --json for unrounded measurements, --verify for handling checks,
 * or append one or more body names.
 * Every command is a combination of W, A, S, D and Space. The only position
 * or velocity assignment is the initial placement through Car.reset().
 */
import { strict as assert } from 'node:assert'
import { Car, SPECS, FIXED_DT as dt, type Body, type Ground, type Surface } from '../src/drive/physics'
import { catalog, handlingModes } from '../src/profile'
import { angle } from '../src/math'
import { project, sample } from '../src/race/line'
import { world } from './world'

const { island, events } = world()
const modeList = [handlingModes[1], handlingModes[0]]
type Mode = typeof modeList[number]
const deg = 180 / Math.PI
const ticks = (secs: number) => Math.round(secs / dt)
const flat = (surface: Surface, wet = false): Ground => () =>
  wet ? { surface, height: 0, damp: 1, rain: 1 } : { surface, height: 0 }
const road = flat('asphalt')
const wet = flat('asphalt', true)
const grass = flat('grass')
const sand = flat('sand')
const gravel = flat('gravel')
const start = (type: Body, surface: Ground, kmh = 0) =>
  new Car(type).reset(0, 0, 0, surface, kmh / 3.6)
const course = (c: Car) => Math.atan2(c.vx, -c.vz)

function tick(c: Car, surface: Ground, mode: Mode, steer: number, gas: boolean, brake = false, space = false) {
  c.step({ steer, throttle: +gas, brake: +brake, handbrake: space, stability: mode.stability,
    cornerHelp: mode.cornerHelp }, surface)
  assert.ok(Number.isFinite(c.x + c.y + c.z + c.yawRate + c.speed + c.rpm), 'nonfinite ' + c.body)
}

function straight(type: Body, m: Mode, surface: Ground, seconds = 9, pulse = false) {
  const c = start(type, surface)
  let t60 = 0, t100 = 0, t160 = 0, gear = 1, d = 0, rpm = 0, spin = 0, boost = 0
  let gas = true, lifts = 0
  const changes: number[] = []
  for (let i = 0; i < ticks(seconds); i++) {
    if (pulse && i % ticks(.1) === 0) {
      const sliding = c.wheels.some(w => w.tread - c.forwardSpeed > 7)
      if (gas && sliding) lifts++
      gas = !sliding
    }
    tick(c, surface, m, 0, gas)
    const kph = c.speed * 3.6
    if (!t60 && kph >= 60) t60 = (i + 1) * dt
    if (!t100 && kph >= 100) t100 = (i + 1) * dt
    if (!t160 && kph >= 160) t160 = (i + 1) * dt
    if (gear !== c.gear) {
      if (gear > c.gear) d++
      else changes.push(kph)
      gear = c.gear
    }
    boost = Math.max(boost, c.transmission.boost)
    rpm = Math.max(rpm, c.rpm / c.spec.redline)
    if (c.wheels.some(w => w.tread - c.forwardSpeed > 4)) spin += dt
  }
  return { t60, t100, t160, gear, changes, down: d, rpm, spin, boost, lifts, kph: c.speed * 3.6 }
}

function stop(type: Body, m: Mode, surface: Ground) {
  const c = start(type, surface, 100)
  let i = 0, pitch = 0
  for (; i < ticks(10) && c.speed > .5; i++) {
    tick(c, surface, m, 0, false, true)
    pitch = Math.max(pitch, Math.abs(c.pitch)*deg)
  }
  return { seconds: i*dt, distance: -c.z, pitch, stopped: c.speed <= .5 }
}

// All four contact points sample the shipped field. The line climbs 21.68 m
// over 300 m. Compare holding W alone with 125 ms heading corrections,
// then feather W with four different key timings. All contact patches
// use the actual terrain. Changing cadence probes sensitivity to input.
function pasture(type: Body, m: Mode, correct = false, pulseMs = 0) {
  const ground = island.ground
  const c = new Car(type).reset(1300, 3450, 0, ground)
  const cadence = ticks((pulseMs || 125)/1000)
  let hop = 0, maxRoll = 0, clear = 0, count = 0, i = 0, maxTravel = 0
  let steer = 0, gas = true, taps = 0, maxDrift = 0
  while (c.z > 3150 && i < ticks(30)) {
    if (correct && i % cadence === 0) {
      const request = angle(Math.atan2(1300-c.x,14+c.speed*.92)-c.heading)-c.yawRate*.22
      const next = Math.abs(request) > .052 ? Math.sign(request) : 0
      if (next && next !== steer) taps++
      steer = next
      gas = c.speed < 4 || (Math.abs(c.slip) < .12 && Math.abs(c.yawRate) < .6)
      if (pulseMs && c.wheels.some(w => w.tread - c.forwardSpeed > 4)) gas = false
    }
    tick(c, ground, m, steer, gas)
    i++
    maxDrift = Math.max(maxDrift, Math.abs(c.x - 1300))
    maxRoll = Math.max(maxRoll, Math.abs(c.roll) * deg)
    if (!c.grounded) hop += dt
    for (const w of c.wheels) {
      count++
      if (w.surface === 'grass') clear++
      maxTravel = Math.max(maxTravel, Math.abs(w.offset))
    }
  }
  return { seconds: i*dt, complete: c.z <= 3150, pulseMs, distance: 3450-c.z, taps, maxDrift, kph: c.speed * 3.6,
    fraction: clear / count, hop, maxRoll, maxTravel, drift: c.x - 1300 }
}

function feather(type: Body, m: Mode) {
  const runs = [75,100,125,150].map(ms => pasture(type,m,true,ms))
  const finished = runs.filter(r=>r.complete)
  return { runs, count: finished.length, best: finished.sort((a,b)=>a.seconds-b.seconds)[0] }
}

// Sum velocity-vector curvature. A car that over-rotates without changing
// direction cannot masquerade as an agile one.
function arc(type: Body, m: Mode, ground: Ground, kph: number, gas = false, seconds = 1.15) {
  const c = start(type, ground, kph)
  let path = 0, degAtTap = 0, roll = 0, slip = 0, response = 0, load = 0, g = 0
  for (let i = 0; i < ticks(seconds); i++) {
    const from = course(c)
    tick(c, ground, m, 1, gas)
    const turn = angle(course(c) - from)
    path += turn
    if (!response && path * deg > 1) response = (i + 1) * dt
    if (i === ticks(.25) - 1) degAtTap = path * deg
    if (i >= ticks(.4)) {
      g += turn * c.speed / (9.81 * dt)
      load += c.wheels.reduce((f, w) => f + w.load, 0) / (9.81 * c.spec.mass)
    }
    roll = Math.max(roll, Math.abs(c.roll) * deg)
    slip = Math.max(slip, Math.abs(c.slip) * deg)
  }
  const n = ticks(seconds) - ticks(.4)
  return { path: path * deg, bodyAngle: c.heading * deg, g: g/n, load: load/n, response, degAtTap, roll, slip,
    exit: c.speed * 3.6 }
}

function dodge(type: Body, m: Mode, surface: Ground, correct = false) {
  const c = start(type, surface, 105)
  let peak = 0, peakRoll = 0, crossing = 0, settled = 0, width = 0
  let steer = 0, gas = false, taps = 0
  for (let i = 0; i < ticks(3.2); i++) {
    const t = i * dt
    if (!correct || t < .9) {
      steer = t < .45 ? 1 : t < .89 ? -1 : 0
      gas = t >= 1.4
    } else if (i % ticks(.1) === 0) {
      const request = c.slip - .2 * c.yawRate
      const next = Math.abs(request) > .095 ? Math.sign(request) : 0
      if (next && next !== steer) taps++
      steer = next
      gas = t >= 1.4 && Math.abs(c.slip) < .085 && Math.abs(c.yawRate) < .26
    }
    tick(c, surface, m, steer, gas)
    peak = Math.max(peak, Math.abs(c.slip) * deg)
    peakRoll = Math.max(peakRoll, Math.abs(c.roll) * deg)
    width = Math.max(width, c.x)
    if (!crossing && t > .45 && c.yawRate < 0) crossing = t - .45
    if (t >= .89 && (Math.abs(c.slip) * deg > 1 || Math.abs(c.yawRate) * deg > 3)) settled = t - .89
  }
  return { peak, taps, peakRoll, width, crossing, settled, travel: course(c) * deg, exit: c.speed * 3.6 }
}

// Reproduce the same pull of the parking brake on a moderate right-hand
// bend. Coast into it, lift the steering key, then give one measured tap
// of opposite lock and re-apply W. Compare against identical inputs without
// the handbrake, retaining fixed inputs across each vehicle and both modes.
function slide(type: Body, m: Mode, surface: Ground, duration: number, power = .93, correct = false) {
  const c = start(type, surface, 70)
  let peak = 0, lock = 0, recovery = 0, reverse = false, angleAtKeyUp = 0, ended = 0
  let steer = 1, gas = false, taps = 0
  for (let i = 0; i < ticks(3.4); i++) {
    const t = i * dt
    const hold = t >= .25 && t < .25 + duration
    if (!correct) {
      steer = t < .65 ? 1 : t < .81 ? -1 : 0
      gas = t >= power
    } else if (t >= .55 && (i - ticks(.55)) % ticks(.1) === 0) {
      const request = c.slip - .2*c.yawRate
      const next = Math.abs(request) > .09 ? Math.sign(request) : 0
      if (next && next !== steer) taps++
      steer = next
      gas = t > power && Math.abs(c.slip) < .09 && Math.abs(c.yawRate) < .27
    }
    tick(c, surface, m, steer, gas, false, hold)
    if (t < .85) peak = Math.max(peak, Math.abs(c.slip) * deg)
    if (i === ticks(.65) - 1) angleAtKeyUp = -c.slip * deg
    if (hold && Math.abs(c.wheels[2].tread) < .75 && Math.abs(c.wheels[3].tread) < .75) lock += dt
    if (c.forwardSpeed < 0) reverse = true
    if (t > .81 && (Math.abs(c.slip) * deg > 3 || Math.abs(c.yawRate) * deg > 10)) recovery = t - .81
    if (t > 2.9) ended = Math.max(ended, Math.abs(c.slip) * deg)
  }
  return { peak, lock, recovery, reverse, taps, angleAtKeyUp, ended, distance: Math.hypot(c.x, c.z),
    exit: c.speed * 3.6, heading: c.heading * deg }
}

function donut(type: Body, m: Mode) {
  const c = start(type, road)
  let slip = 0, spin = 0, from = 0
  for (let i = 0; i < ticks(8); i++) {
    tick(c, road, m, 1, true)
    if (i < ticks(2)) {from = c.heading; continue}
    slip += Math.abs(c.slip) * deg * dt / 6
    spin += ((c.wheels[2].tread + c.wheels[3].tread) * .5 - c.forwardSpeed) * dt / 6
  }
  return { revolutions: (c.heading - from) / (2 * Math.PI), slip, spin }
}

// A 125 ms key timing grid across the first coastal left, in the chosen
// handling mode. The second Raw pass can catch slides on exit. Neither
// version uses the road position or racing line to drive the car.
function coastal(type: Body, m: Mode, kmh: number, press: number, duration: number, correct: boolean) {
  const line = events.find(e => e.id === 'fyr')!.line
  const p = sample(line, 144, 1.1)
  const c = new Car(type).reset(p.x, p.z, p.heading, island.ground, kmh / 3.6)
  let s = p.s, margin = Infinity, cross = 0, maxSlip = 0, steer = 0, gas = false
  for (let i = 0; i < ticks(9) && s < 230; i++) {
    const t = i * dt
    if (!correct || t < press + duration) {
      steer = t >= press && t < press + duration ? -1 : 0
      gas = t >= press + duration + .25
    } else if ((i - ticks(press+duration)) % ticks(.125) === 0) {
      const request = c.slip - .2*c.yawRate
      steer = Math.abs(request) > .095 ? Math.sign(request) : 0
      gas = t >= press + duration + .25 && Math.abs(c.slip) < .085 && Math.abs(c.yawRate) < .26
    }
    tick(c, island.ground, m, steer, gas)
    const q = project(line, c.x, c.z, s)
    s = q.s
    const h = c.heading - q.heading
    const extent = Math.abs(Math.cos(h)) * c.spec.width / 2 + Math.abs(Math.sin(h)) * c.spec.length / 2
    margin = Math.min(margin, sample(line, s).width / 2 - Math.abs(q.offset) - extent)
    cross = q.offset
    maxSlip = Math.max(maxSlip, Math.abs(c.slip) * deg)
  }
  return { pass: margin >= 0 && s >= 230 && maxSlip < 45, margin, cross, maxSlip }
}

function entry(type: Body, m: Mode, correct = false) {
  const results = []
  for (let i = 0; i < 8; i++) for (let j = 0; j < 11; j++) {
    const press = .125 + i * .125, duration = .75 + j * .125
    results.push({ ...coastal(type, m, 76, press, duration, correct), press, duration })
  }
  results.sort((a,b) => Number(b.pass)-Number(a.pass) || b.margin - a.margin)
  return { wins: results.filter(r => r.pass).length, best: results[0] }
}

function measure(body: Body, mode: Mode) {
  return { body, mode: mode.name, road: straight(body, mode, road, 38), grass: straight(body, mode, grass),
    sand: straight(body, mode, sand), gravel: straight(body, mode, gravel), field: pasture(body, mode),
    tapped: straight(body, mode, road, 9, true), guided: pasture(body, mode, true), feather: feather(body,mode),
    stop: stop(body,mode,road), wetStop: stop(body,mode,wet), softStop: stop(body,mode,grass),
    town: arc(body, mode, road, 40, false, .85), townGas: arc(body, mode, road, 40, true, .85),
    turn: arc(body, mode, road, 80), power: arc(body, mode, road, 80, true),
    wet: arc(body, mode, wet, 80), fast: arc(body, mode, road, 165), dirt: arc(body, mode, grass, 80),
    change: dodge(body, mode, road), loose: dodge(body, mode, grass), rain: dodge(body, mode, wet),
    catch: dodge(body, mode, road, true), delay: slide(body, mode, road, .3, 1.3),
    save: slide(body, mode, road, .3, .93, true), smallSave: slide(body, mode, road, .175, .93, true),
    baseline: slide(body, mode, road, 0), short: slide(body, mode, road, .175), pull: slide(body, mode, road, .3),
    long: slide(body, mode, road, .45), drift: slide(body, mode, grass, .3), circle: donut(body, mode),
    first: entry(body, mode), firstCaught: mode.name === 'Raw' ? entry(body,mode,true) : undefined }
}
const args = process.argv.slice(2)
const bodies = (Object.keys(SPECS) as Body[]).filter(b => !args.some(a => !a.startsWith('--')) || args.includes(b))
assert.ok(bodies.length, 'Pass a body name such as dune or pickup')
const result = modeList.flatMap(m => bodies.map(b => measure(b, m)))
if (args.includes('--verify')) for (const r of result) {
  const car = r.body + ' ' + r.mode
  assert.equal(r.road.gear, SPECS[r.body].gears.length, car + ' failed to reach top gear')
  assert.equal(r.road.down, 0, car + ' downshifted during full throttle acceleration')
  assert.equal(r.road.changes.length, r.road.gear-1, car + ' skipped a gear')
  assert.ok(r.stop.stopped && r.wetStop.stopped && r.softStop.stopped, car + ' failed to brake')
  assert.ok(r.stop.distance < r.wetStop.distance, car + ' wet grip should affect braking')
  assert.ok(r.pull.peak > r.baseline.peak, car + ' handbrake failed to rotate the car')
  assert.ok(!r.save.reverse && r.save.ended < 10, car + ' failed to recover from parking brake slide')
  assert.ok(r.catch.peak < 15, car + ' failed to recover from a steering reversal')
  if (r.mode === 'Sport') {
    const stats = catalog[r.body]
    assert.equal(stats.top, Math.round(r.road.kph), car + ' garage speed')
    assert.equal(stats.launch, +r.road.t100.toFixed(2), car + ' garage acceleration')
    assert.equal(stats.grip, +r.fast.g.toFixed(2), car + ' garage road grip')
    assert.equal(stats.climb, +r.guided.seconds.toFixed(2), car + ' garage grass climb')
    // A single lucky timing must not hide a narrowing steering window.
    assert.ok(r.first.wins >= 8, car + ' too few clean First Light entries: ' + r.first.wins + '/88')
    assert.ok(r.guided.complete && r.guided.fraction > .99, car + ' unable to climb the grass course')
  } else {
    assert.ok(r.firstCaught?.wins, car + ' unable to negotiate First Light with exit corrections')
    assert.ok(r.feather.count > 0, car + ' failed every grass climb with throttle taps')
  }
}
if (args.includes('--json')) console.log(JSON.stringify(result))
else {
  for (const mode of modeList) {
    const runs = result.filter(r => r.mode === mode.name)
    console.log(mode.name)
    console.table(runs.map(r => ({ car: r.body, '100 s': +r.road.t100.toFixed(2), up: r.road.changes.map(n => Math.round(n)).join('/'),
      '38s': Math.round(r.road.kph), grass: Math.round(r.grass.kph), field: r.guided.complete ? +r.guided.seconds.toFixed(2) : 'DNF',
      feather: r.feather.best ? +r.feather.best.seconds.toFixed(2) : 'DNF', 'runs/4': r.feather.count,
      sand: Math.round(r.sand.kph), lift: +r.turn.path.toFixed(1), power: +r.power.path.toFixed(1),
      lean: +r.turn.roll.toFixed(1), '165 g': +r.fast.g.toFixed(2), entry: r.first.wins, caught: r.firstCaught?.wins ?? '—' })))
    console.table(runs.map(r => ({ car: r.body, releaseMs: Math.round(r.change.settled*1000),
      flick: +r.change.peak.toFixed(1), catch: +r.catch.peak.toFixed(1), short: +r.short.peak.toFixed(1), hand: +r.pull.peak.toFixed(1),
      exit: Math.round(r.save.exit), residue: +r.save.ended.toFixed(1), loose: +r.drift.peak.toFixed(1),
      circle: +r.circle.revolutions.toFixed(1), wheelspin: +r.circle.spin.toFixed(1) })))
  }
}

