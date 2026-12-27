/**
 * npm run test:drive [-- --report --verbose]
 *
 * A headless road test, independent of the physics solver. Hard checks guard
 * gameplay and physical invariants. Advisory checks flag tuning decisions that
 * deserve a drive. No reference laps or snapshots of exact tuning constants.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { FIXED_DT as dt, type Body } from '../src/drive/physics'
import {
  avoidance, braking, courses, drift, flat, gas, launch, powerSlide, road, simulate, slalom, start, steering,
} from './drive-courses'
import { coast, impact, jump, replay, reverse, simultaneous, slope, splitGrip } from './drive-events'

const errors: string[] = [], notes: string[] = []
let checks = 0
const models: Body[] = ['gt', 'rs', 'rally', 'wedge']
const verbose = process.argv.includes('--verbose')
const loose = flat('gravel')
const rounded = (_: string, value: unknown) =>
  typeof value === 'number' ? (Number.isFinite(value) ? +value.toFixed(4) : String(value)) : value
const table = (rows: object[]) => console.table(JSON.parse(JSON.stringify(rows, rounded)))
const show = (x: number) => Number.isFinite(x) ? x.toFixed(2) : String(x)
const between = (x: number, lower: number, upper: number) => x >= lower && x <= upper
function check(condition: boolean, note: string, advisory = false) {
  checks++
  if (!condition) (advisory ? notes : errors).push(note)
}

function judge(body: Body) {
  const expect = (ok: boolean, note: string) => check(ok, body + ' • ' + note)
  const review = (ok: boolean, note: string) => check(ok, body + ' • ' + note, true)
  const roadLaunch = launch(body)
  const roadStop = braking(body)
  const reverseTest = reverse(body)
  const pedals = simultaneous(body)
  expect(between(roadLaunch.t100, 3.3, 8), '0–100 km/h takes ' + show(roadLaunch.t100) + ' s')
  expect(between(roadLaunch.terminal, 175, 280), 'Terminal speed ' + show(roadLaunch.terminal) + ' km/h')
  expect(Math.abs(roadLaunch.lateral) < 0.02, 'Straight launch veers laterally')
  expect(roadLaunch.lateShifts <= 2, 'Automatic transmission hunts near top speed')
  expect(between(roadStop.distance, 25, 55), '100–0 km/h takes ' + show(roadStop.distance) + ' m')
  expect(between(roadStop.reverseDelay, 0.12, 1.2), 'Brake-to-reverse delay ' + show(roadStop.reverseDelay) + ' s')
  expect(between(reverseTest.backwards, 15, 55), 'Reverse speed ' + show(reverseTest.backwards) + ' km/h')
  expect(reverseTest.turn < -2, 'Steering in reverse has the wrong direction or no effect')
  expect(reverseTest.change < 3 && reverseTest.forwards > 30, 'Throttle cannot recover from reverse promptly')
  expect(pedals.handbrakeBoost < 1, 'Pulsing handbrake makes a flat launch faster')
  review(pedals.bothAtSpeed < 10 && pedals.bothAtRest < 5, 'Overlapping pedals move the car')
  const taps = [40, 90, 150].map(kmh => ({ kmh, ...steering(body, kmh, 1, 0.1) }))
  for (const tap of taps) {
    expect(between(tap.heading, 0.1, 11) && tap.x > 0, '100 ms right tap at ' + tap.kmh + ' km/h gives ' + show(tap.heading) + '°')
    expect(tap.residualSlip < 1 && tap.residualYaw < 1, 'Car oscillates after a steering tap')
    review(tap.response < 0.1, 'Steering response exceeds 100 ms')
  }
  expect(taps[2].heading < taps[0].heading, 'Fast steering tap turns more than slow tap')
  const left = steering(body, 90, -1, 0.1)
  expect(Math.abs(taps[1].heading + left.heading) < 0.05, 'Steering is asymmetric')
  const analog = [0.1, 0.25, 0.5, 0.75, 1].map(steer => ({ steer, ...steering(body, 90, steer, 0.7) }))
  expect(analog[0].heading > 0 && analog[0].heading < analog[2].heading && analog[2].heading < analog[4].heading,
    'Analogue steering lacks progressive authority at 90 km/h')
  review(analog[0].heading < 0.35 * analog[4].heading, 'Light stick input saturates steering')
  const hardTurn = steering(body, 150, 1, 1.2)
  expect(hardTurn.slip < 28 && hardTurn.residualSlip < 4 && hardTurn.residualYaw < 6,
    'Full steer at 150 km/h fails to stabilise, peak slip ' + show(hardTurn.slip) + '°')
  const runs = courses.flatMap(course => (['keys', 'pad', 'slowKeys'] as const).map(device => {
    const run = slalom(body, course, device)
    const name = course.name + ' ' + device
    expect(run.passed === 10, name + ' passes only ' + run.passed + '/10 gates')
    expect(run.peak < 2.5 && run.rms < 1.35, name + ' peak error ' + show(run.peak) + ' m, RMS ' + show(run.rms) + ' m')
    expect(run.mean > course.kmh * 0.90, name + ' loses speed, mean ' + show(run.mean) + ' km/h')
    review(run.peakGate < 1.3, name + ' misses gate centre by up to ' + show(run.peakGate) + ' m')
    review(run.directionChanges < 25, name + ' needs ' + run.directionChanges + ' steering reversals in ten gates')
    return { course: course.name, device, ...run }
  }))
  const normal = drift(body, false, false), slide = drift(body, true, false), caught = drift(body, true, true)
  expect(slide.peakSlip > normal.peakSlip + 3, 'Handbrake barely rotates the car')
  expect(caught.maxHeading < 120 && caught.settled < 2.5, 'Short handbrake pull defeats countersteer')
  review(between(slide.peakSlip, 12, 50), 'Handbrake slip ' + show(slide.peakSlip) + '° on release')
  review(slide.settled < 2, 'No-input drift recovery takes ' + show(slide.settled) + ' s')
  review(caught.peakSlip < slide.peakSlip || caught.settled < slide.settled, 'Countersteer offers little benefit')
  const maneuvers = (['asphalt', 'gravel'] as const).map(surface => {
    const g = flat(surface)
    const swerve = avoidance(body, g)
    expect(swerve.peakSlip < 15 && swerve.finalYaw < 2 && swerve.finalSlip < 2,
      'Abrupt steering reversal and braking causes a spin on ' + surface)
    const drifts = [0.35, 1].map(steer => {
      const run = powerSlide(body, steer, g)
      const context = surface + ' at ' + steer * 100 + '% lock'
      expect(run.max < 65 && run.settled < 1.3, 'Unrecoverable power slide on ' + context)
      if (body === 'gt' || body === 'wedge') {
        expect(run.drifting > 1.6 && run.heldSlip > 12, 'Cannot sustain a power slide on ' + context)
      } else {
        expect(run.heldSlip < 12, 'Front or all-wheel drive fails to pull out of slide on ' + context)
      }
      return run
    })
    return { surface, swerve, drifts }
  })
  const surfaces = coast(body).map(({ surface, v5 }) => {
    const g = flat(surface)
    const { distance } = braking(body, g)
    const { t50, v10 } = launch(body, g, 10)
    return { surface, v5, distance, t50, v10 }
  })
  const [asphalt, gravel, grass, sand] = surfaces
  expect(gravel.distance > asphalt.distance + 2 && grass.distance > gravel.distance,
    'Loose-surface braking does not reflect reduced grip')
  expect(asphalt.v5 > gravel.v5 && gravel.v5 > sand.v5, 'Coasting does not distinguish loose surfaces')
  expect(surfaces.every(s => s.v10 > 20 && s.distance < 180), 'A surface is unusable')
  const split = splitGrip(body), hill = slope(body), flight = jump(body)
  expect(Math.abs(split.seamX) < 0.01 && Math.abs(split.seamYaw) < 0.01, 'Straight surface seam kicks car sideways')
  review(Math.abs(split.yaw) < 35, 'Split-grip braking rotates ' + show(split.yaw) + '°')
  expect(hill.ascent > 10, 'Cannot launch up a 15% gravel hill')
  review(hill.handbrakeMove < 1, 'Handbrake slips ' + show(hill.handbrakeMove) + ' m in 4 s on a 15% hill')
  expect(flight.airborne > 0.15 && flight.height > 0.3, 'Cannot leave the ground over a high crest')
  expect(between(flight.gravity, 8.5, 11.5), 'Airborne gravity ' + show(flight.gravity) + ' m/s²')
  expect(flight.peakAirYaw < 4, 'Steering creates yaw while the tyres are airborne')
  expect(flight.lowest > -0.5 && flight.highestPitch < 45 && flight.settled &&
    Math.abs(flight.finalY) < 0.1 && Math.abs(flight.finalVy) < 0.2, 'Landing destabilises or buries chassis')
  expect(flight.bounce < 0.25 && flight.hops <= 2, 'Repeated bouncing after crest')
  const fastFlight = jump(body, 150)
  expect(fastFlight.settled && fastFlight.lowest > -0.35 && fastFlight.bounce < 0.4,
    '150 km/h jump buries the car or causes a second prolonged flight')
  const crash = impact(body)
  expect(between(crash.rebound, 0, 40) && crash.push > 0 && crash.delta <= 0.01, 'Wall response creates energy or has wrong direction')
  expect(crash.tangentFraction > 0.6 && crash.glancingEnergy <= 1.0001, 'Glancing wall strike sticks or adds energy')
  expect(crash.closure > 20 && crash.carEnergy <= 1.0001 && crash.again < 1, 'Head-on car collision fails to separate or adds energy')
  expect(Math.abs(crash.momError) < 1, 'Car collision fails to conserve longitudinal momentum')
  const stress = replay(body)
  expect(stress.valid && stress.peak < 300 && stress.maxPitch < 60 && stress.maxRoll < 60, 'Rough-ground stress run diverges')
  expect(stress.repeatable, 'Reset-and-replay with the same inputs diverges')
  if (verbose) {
    console.log('\n' + body.toUpperCase())
    table([roadLaunch])
    table([roadStop])
    table([pedals])
    table([reverseTest])
    table(taps)
    table(analog)
    table(runs)
    table([normal, slide, caught])
    table(maneuvers.flatMap(m => m.drifts.map(d => ({ surface: m.surface, ...d }))))
    table(maneuvers.map(m => ({ surface: m.surface, ...m.swerve })))
    table(surfaces)
    table([hill])
    table([split])
    table([flight, fastFlight])
    table([crash])
    table([stress])
  }
  return { body, roadLaunch, roadStop, reverseTest, pedals, taps, analog, hardTurn,
    runs, normal, slide, caught, maneuvers, surfaces, split, hill, flight, fastFlight, crash, stress }
}

const results = models.map(judge)
const [gt, rs, rally, wedge] = results
check(wedge.roadLaunch.vmax > gt.roadLaunch.vmax && gt.roadLaunch.vmax > rs.roadLaunch.vmax &&
  rs.roadLaunch.vmax > rally.roadLaunch.vmax, 'Top speeds do not reflect the road and rally models')
check(rally.surfaces[1].t50 < Math.min(...[gt, rs, wedge].map(c => c.surfaces[1].t50)),
  'Rally model does not have a gravel launch advantage')
check(new Set(results.map(r => r.roadLaunch.t100.toFixed(1))).size >= 3, 'Launch times are too similar', true)

table(results.map(r => ({
  model: r.body, '100 km/h (s)': r.roadLaunch.t100, 'max km/h': r.roadLaunch.vmax,
  'stop (m)': r.roadStop.distance, 'gravel (m)': r.surfaces[1].distance, '150 tap (°)': r.taps[2].heading,
  'keys RMS (m)': r.runs[0].rms, 'pad RMS (m)': r.runs[1].rms, 'drift °': r.slide.peakSlip,
  'recovery (s)': r.caught.settled, 'air (s)': r.flight.airborne,
})))
// This is an isolated CPU cost for a trivial surface sampler, not a frame-rate
// claim. Keep timing advisory so a busy CI host cannot break gameplay tests.
const benchmarks = [road, loose].map((ground, i) => {
  const c = start('gt', 100, ground)
  simulate(c, gas, 10, ground)
  const times: number[] = []
  for (let trial = 0; trial < 5; trial++) {
    const t0 = performance.now()
    simulate(c, gas, 60, ground)
    times.push((performance.now() - t0) * 1000 / Math.round(60 / dt))
  }
  const medianUs = times.sort((a, b) => a - b)[2]
  return { surface: i ? 'gravel' : 'asphalt', medianUs, eightCarsPerFrameMs: 16 * medianUs / 1000 }
})
table(benchmarks)
check(benchmarks.every(b => b.eightCarsPerFrameMs < 2), 'Base physics exceeds 2 ms for eight cars per 60 Hz frame', true)
if (process.argv.includes('--report')) {
  const dir = new URL('../artifacts/', import.meta.url)
  mkdirSync(dir, { recursive: true })
  writeFileSync(new URL('drive-benchmarks.json', dir),
    JSON.stringify({ dt, results, benchmarks, checks, errors, notes }, rounded, 2) + '\n')
}
for (const note of notes) console.warn('REVIEW  ' + note)
for (const error of errors) console.error('FAIL    ' + error)
console.log(checks + ' checks, ' + errors.length + ' failures, ' + notes.length + ' tuning note' + (notes.length === 1 ? '' : 's'))
if (errors.length) process.exitCode = 1
