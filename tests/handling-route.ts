/**
 * Real-road keyboard corner tests. Run from game/ with
 *   node --import tsx tests/handling-route.ts [--body=gt|rs|rally|wedge|all] [--report]
 *   --current or --original restricts the solver. By default compare if a snapshot exists.
 *   --assists=0,.5,.75 adds current-solver trials at specific pedal-assist levels.
 *
 * The controlled approach starts on the tangent, one metre towards the outside
 * of the road. Press W continuously and hold the turn key after 0/150/300 ms.
 * This intentionally tests one sustained keypress. A slower or earlier entry
 * can cut a bend, just as a faster or later one can run wide. Both count.
 *
 * The free-roam and race-grid launches are separate tests. They begin at rest,
 * include a short initial steering tap, and use no controller up to the apex.
 * After the apex a crude five-decisions-per-second driver can unwind or correct.
 * A second, separate suite permits the same driver to release the turn key
 * after 400 ms and decide every 200 ms whether to re-apply it.
 * Neither test uses the racing AI, opponents, camera nor scenery collisions.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { Car, FIXED_DT as dt } from '../src/drive/physics'
import { bend, run, type Pedal, type Solver, type Row } from './handling-probe'

const args = process.argv.slice(2)
const q = (x: number | null, places = 1) => x == null ? null : +x.toFixed(places)
const avg = (xs: number[]) => xs.length ? xs.reduce((sum, n) => sum + n, 0) / xs.length : null
const median = (xs: (number | null)[]) => {
  const values = xs.filter((x): x is number => x != null).sort((a, b) => a - b)
  const n = values.length
  return n ? (values[n >> 1] + values[(n - 1) >> 1]) / 2 : null
}
const solvers: Solver[] = []
const snapshot = new URL('../artifacts/prehandling/physics.ts', import.meta.url)
if (!args.includes('--current') && existsSync(snapshot)) {
  const old = await import(snapshot.href)
  if (old.FIXED_DT !== dt) throw Error('Solver tick mismatch')
  solvers.push({ name: 'original', Model: old.Car })
}
if (!args.includes('--original')) solvers.push({ name: 'current', Model: Car })
const assists = args.find(a => a.startsWith('--assists='))?.slice(10).split(',').map(Number) ?? []
for (const help of assists) {
  if (!(help >= 0 && help <= 1)) throw Error('Assist level must be in [0,1]')
  solvers.push({ name: 'help ' + help, Model: Car, help })
}
if (!solvers.length) throw Error('No matching solver. Original needs artifacts/prehandling/physics.ts.')
const bodyArg = args.find(arg => arg.startsWith('--body='))?.slice(7) ?? 'gt'
const bodies = (['gt', 'rs', 'rally', 'wedge'] as const).filter(b => bodyArg === b || bodyArg === 'all')
if (!bodies.length) throw Error('Use --body=gt, rs, rally, wedge or all.')

const bends = [
  bend('fyr', 189, 40), bend('fyr', 313, 40), bend('fyr', 419, 42),
  bend('harbour', 135, 38), bend('hammer', 671, 45), bend('coastal', 1435, 38),
  bend('coastal', 2565, 32), bend('duel', 873, 50), bend('vang', 1437, 33),
  bend('forest', 903, 35), bend('valley', 239, 40), bend('forest', 711, 40)
]

function summary(rows: Row[]) {
  // Keep the numbers of usable radius and apex samples alongside the medians.
  // Never substitute zero for a car that ran off the road before the apex.
  const pct = (count: number) => q(100 * count / rows.length, 0)
  return {
    n: rows.length, wide: rows.filter(r => r.edge === 'wide').length,
    cut: rows.filter(r => r.edge === 'cut').length,
    'apex %': pct(rows.filter(r => r.cleanApex).length),
    'exit %': pct(rows.filter(r => r.cleanExit).length),
    'R m': q(median(rows.map(r => r.radius))), nR: rows.filter(r => r.radius !== null).length,
    'lat g': q(median(rows.map(r => r.g)), 2),
    'lean °': q(median(rows.map(r => r.peakRoll)), 2),
    '350ms °': q(median(rows.map(r => r.earlyTurn)), 2),
    'apex m': q(median(rows.map(r => r.apexMiss))),
    nA: rows.filter(r => r.apexMiss !== null).length,
    'exit RMS m': q(median(rows.map(r => r.followRms)), 2)
  }
}

const cases: Row[] = [], launches: Row[] = [], corrected: Row[] = [], approaches: Row[] = []
const pedals: Row[] = []
for (const solver of solvers) for (const body of bodies) {
  for (const road of bends) for (const speed of road.speeds) for (const delay of [0, .15, .30]) {
    cases.push(run(solver, body, road, { speed, delay }))
    corrected.push(run(solver, body, road, { speed, delay }, true))
  }
  for (const launch of ['roam', 'fresh', 'grid'] as const) {
    for (const tap of [.100, .125, .150]) for (const pressAt of [75, 85, 95, 105, 115, 125])
      for (const pedal of ['W', 'lift', 'S600', 'S900'] as const) {
        launches.push(run(solver, body, bends[0], { launch, pressAt, tap, pedal }))
        pedals.push(run(solver, body, bends[0], { launch, pressAt, tap, pedal }, true))
      }
    for (let pressAt = 75; pressAt <= 125; pressAt += 2)
      for (const adjust of [false, true])
        approaches.push(run(solver, body, bends[0], { launch, pressAt, tap: .125, pedal: 'W' }, adjust))
  }
}

const geometry = bends.map(({ name, title, s, radius, surface, width, runIn }) =>
  ({ name, title, s, surface, width, runIn, radius: q(radius), '1g km/h': q(Math.sqrt(9.81 * radius) * 3.6) }))
// Every solver runs the same trial order. Use only mutually measured radii
// and completed 32 m exit sections when comparing those continuous metrics.
// Failed runs still count against every clean-apex and clean-exit total.
const groups = solvers.map(({ name }) => ({
  solver: name, held: cases.filter(r => r.solver === name),
  adaptive: corrected.filter(r => r.solver === name),
  firstLight: pedals.filter(r => r.solver === name)
}))
const common = groups.map(({ solver, held, adaptive, firstLight }) => {
  const radii = held.filter((_, i) => groups.every(g => g.held[i].radius !== null))
  const exits = adaptive.filter((_, i) => groups.every(g => g.adaptive[i].exitMiss !== null))
  const pedalCounts = (pedal: Pedal) => firstLight.filter(r =>
    'pedal' in r && r.pedal === pedal && r.cleanExit).length
  return {
    solver, n: held.length, 'held wide': held.filter(r => r.edge === 'wide').length,
    'held cut': held.filter(r => r.edge === 'cut').length,
    'held clean': held.filter(r => r.cleanExit).length,
    nR: radii.length, 'R m': q(median(radii.map(r => r.radius))),
    'corrected clean': adaptive.filter(r => r.cleanExit).length,
    nExit: exits.length, 'RMS m': q(median(exits.map(r => r.followRms)), 2),
    'exit |m|': q(median(exits.map(r => Math.abs(r.exitMiss!))), 2),
    'n/pedal': firstLight.length / 4, W: pedalCounts('W'), lift: pedalCounts('lift'),
    S600: pedalCounts('S600'), S900: pedalCounts('S900')
  }
})
console.log('Outside miss is positive. Early cuts are negative. Radius uses the velocity vector while on the road.')
console.table(geometry)
console.log('All selected cars. Matched medians for held radii and corrected exits. Last four columns count clean corrected First Light launches.')
console.table(common)
console.log('Controlled W + full-lock runs, centreline tangent at entry, 1 m outside, 0/150/300 ms delays')
console.table(bodies.flatMap(body => solvers.map(({ name: solver }) =>
  ({ body, solver, ...summary(cases.filter(r => r.body === body && r.solver === solver)) }))))
console.log('Same starting positions, W held, release or correct every 200 ms after 400 ms of held steering')
console.table(bodies.flatMap(body => solvers.map(({ name: solver }) => {
  const rows = corrected.filter(r => r.body === body && r.solver === solver)
  return {
    body, solver, n: rows.length, wide: rows.filter(r => r.edge === 'wide').length,
    cut: rows.filter(r => r.edge === 'cut').length,
    'clean apex': rows.filter(r => r.cleanApex).length, 'clean exit': rows.filter(r => r.cleanExit).length,
    'avg changes': q(avg(rows.map(r => r.changes))), 'avg duty': q(avg(rows.map(r => r.keyDown)), 2),
    'apex m': q(median(rows.map(r => r.apexMiss))), 'exit RMS m': q(median(rows.map(r => r.followRms)))
  }
})))
const focus = bodies[0]
console.log('Controlled runs by starting speed for ' + focus)
const bands = ['asphalt', 'gravel'].flatMap(surface => {
  const roads = bends.filter(b => b.surface === surface)
  return roads[0].speeds.flatMap(speed => solvers.map(({ name: solver }) => ({
    surface, speed, solver, ...summary(cases.filter(r => r.solver === solver && r.body === focus &&
      'speed' in r && r.speed === speed && roads.some(b => b.name === r.road)))
  })))
})
console.table(bands)
console.log('First Light launch, free-roam spawn 14 m before marker, 125 ms tap at 23 m, then held left')
const startsTable = launches.flatMap(r => {
  if (r.body !== focus || !('launch' in r) || r.launch !== 'roam' || r.tap !== .125 ||
      (r.pedal !== 'W' && r.pressAt !== 95 && r.pressAt !== 115)) return []
  return [{
    solver: r.solver, pedal: r.pedal, 'key m': r.pressAt, 'km/h': q(r.pressKmh), 'path R': q(r.radius),
    'lat g': q(r.g, 2), 'lean °': q(r.peakRoll, 2), first: r.edge ?? 'clear', 'at m': q(r.edgeS),
    'apex km/h': q(r.apexKmh), 'apex m': q(r.apexMiss), 'lag °': q(r.apexHeading),
    'exit m': q(r.exitMiss), clean: r.cleanExit
  }]
})
console.table(startsTable)
console.log('First Light launch, 125ms initial tap, W held. Clean exits by turn-key press station (m)')
console.table(['roam', 'fresh', 'grid'].flatMap(mode => solvers.map(({ name: solver }) => {
  const clean = approaches.filter(r => r.body === focus && r.solver === solver &&
    'launch' in r && r.launch === mode && r.cleanExit)
  const stations = (adjust: boolean) => clean.flatMap(r =>
    'pressAt' in r && r.adjust === adjust ? [r.pressAt] : []).join(' ')
  return { mode, solver, held: stations(false), corrected: stations(true) }
})))
console.log('Launch timing tolerance across 3 tap durations × 6 lock positions × 3 starting positions')
console.table(['W', 'lift', 'S600', 'S900'].flatMap(pedal => solvers.map(({ name: solver }) => {
  const rows = launches.filter(r => r.body === focus && r.solver === solver && 'pedal' in r && r.pedal === pedal)
  const adaptive = pedals.filter(r => r.body === focus && r.solver === solver && 'pedal' in r && r.pedal === pedal)
  return {
    pedal, solver, n: rows.length, 'off before press': rows.filter(r => !r.preClear).length,
    'clear apex': rows.filter(r => r.cleanApex).length, 'clear exit': rows.filter(r => r.cleanExit).length,
    wide: rows.filter(r => r.edge === 'wide').length, cut: rows.filter(r => r.edge === 'cut').length,
    'corrected apex': adaptive.filter(r => r.cleanApex).length,
    'corrected exit': adaptive.filter(r => r.cleanExit).length
  }
})))
if (args.includes('--report')) {
  const dir = new URL('../artifacts/', import.meta.url)
  mkdirSync(dir, { recursive: true })
  const output = {
    dt, geometry, common, bands,
    traceColumns: ['time', 'station', 'kmh', 'steer', 'throttle', 'brake', 'outsideMiss', 'courseErrorDeg', 'rollDeg'],
    cases, launches, corrected, approaches, pedals
  }
  writeFileSync(new URL('handling-route.json', dir),
    JSON.stringify(output, (_, value) => typeof value === 'number' ? q(value, 4) : value, 2) + '\n')
}
