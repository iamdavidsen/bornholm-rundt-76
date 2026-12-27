/**
 * node --import tsx tests/cruise.ts [--parked|--moving|--atlas|--driver] [--verbose]
 * Long-running traffic soak on the real road/terrain/collider data. The test
 * car follows a prescribed lane so each run can use the same encounter geometry.
 * --atlas parks on every road. --driver uses the racing controller as the
 * player, taking the first four minutes of each event into open traffic.
 */
import { world } from './world'
import { Car, FIXED_DT as dt } from '../src/drive/physics'
import { Cruise } from '../src/race/cruise'
import { Driver } from '../src/race/ai'
import { project, sample, type RouteSample } from '../src/race/line'
import { subline } from '../src/world/network'
import { distance } from '../src/math'
import { Obstacles } from '../src/world/obstacles'
import { makeTowns } from '../src/world/towns'
import { makeFlora } from '../src/world/flora'
import { makeGeology } from '../src/world/geology'
import { surveyRoadside } from '../src/render/roadside'

const { network, island, events } = world()
const solid = new Obstacles()
makeTowns(island, network, solid)
makeFlora(island, network, solid)
makeGeology(island, network, solid)
surveyRoadside(island, network, solid)
const verbose = process.argv.includes('--verbose')
const atlas = process.argv.includes('--atlas')
const racing = process.argv.includes('--driver')

function run(name: string, line: RouteSample[], start: number, speed: number, side: number, seconds: number, id = 3) {
  const traffic = new Cruise(island, network, solid)
  // Change roster seeds while keeping the widest possible car for clearance tests.
  const player = new Car('wedge')
  const driver = racing ? new Driver(line, 0, .62, island.ground) : undefined
  let s = start
  let time = 0, visible = 0, close = 0, headOn = 0, playerHits = 0, npcHits = 0, worstHit = 0
  let off = 0, left = 0, stop = 0, nearest = Infinity, jumps = 0
  let sim = 0, playerHitTime = -2
  const inside = new Set<number>()
  for (let tick = 0; tick < seconds / dt; tick++) {
    time = tick * dt
    if (tick === 0 || speed) {
      const p = sample(line, start + time * speed, side)
      player.reset(p.x, p.z, p.heading, island.ground, speed)
    }
    if (tick === 0) traffic.reset(player, id)
    if (driver) {
      const cmd = driver.update(player, s, [player, ...traffic.entrants.map(e => e.car)], s)
      player.step(cmd, island.ground)
      solid.solve(player)
      s = project(line, player.x, player.z, s).s
      if (driver.needsReset) throw Error('Player stalled on ' + name)
    }
    player.impact = 0
    const before = traffic.entrants.map(({ car }) => ({ x: car.x, z: car.z, d: distance(car, player), impact: car.impact }))
    const at = performance.now()
    traffic.tick(player, dt)
    sim += performance.now() - at
    if (player.impact > .1 && playerHitTime < time - 1) {
      playerHitTime = time
      playerHits++
    }
    for (const [i, { id, car }] of traffic.entrants.entries()) {
      const gap = distance(car, player)
      const last = before[i]
      if (distance(car, last) > 2) {
        if (Math.min(last.d, gap) < 560) throw Error('Visible car jump, ' + name)
        jumps++
      }
      if (gap > 25) inside.delete(id)
      if (!inside.has(id) && gap <= 10) {
        inside.add(id)
        close++
        if (Math.cos(player.heading - car.heading) < 0) headOn++
      }
      if (gap < 500) visible += dt
      if (car.speed < 1) stop += dt
      nearest = Math.min(nearest, gap)
      if (car.impact >= .2 && last.impact < .2) {
        npcHits++
        if (verbose) console.log('hit', name, time.toFixed(2), id, 'player gap', gap.toFixed(1), 'm',
          'impact', car.impact.toFixed(2), 'm/s', network.nearest(car.x, car.z).road.id,
          Math.round(car.x), Math.round(car.z), 'player impact', player.impact.toFixed(1))
      }
      worstHit = Math.max(worstHit, car.impact)
      if (tick % 60 === 0) {
        const n = network.nearest(car.x, car.z)
        if (island.shoulder(car.x, car.z) > .1) off += .5
        if (n.offset * Math.cos(car.heading - n.heading) < 0) left += .5
      }
    }
    if (driver && s > line.at(-1)!.s - 2) { seconds = time + dt; break }
  }
  return { name, seconds: Math.round(seconds), visible: +(visible / seconds).toFixed(2), close, headOn,
    minGap: +nearest.toFixed(2), playerHits, npcHits, peak: +worstHit.toFixed(1), jumps,
    off, left, stop: +stop.toFixed(1), 'ms/60Hz': +(sim / seconds / 60).toFixed(3) }
}

if (atlas || racing) {
  const rows = atlas
    ? network.roads.map(r => run(r.name + ' ' + r.id, r.line, r.length / 2, 0, 1.57, 80, r.id % 20))
    : events.map((e, i) => run(e.id, e.line, 0, 0, 1.45, 240, i))
  const issues = rows.filter(r => r.playerHits || r.npcHits || r.close < 1 || r.stop > 45)
  if (issues.length) process.exitCode = 1
  console.table(verbose || racing ? rows : issues)
  console.log(rows.length, 'runs,', rows.reduce((total, r) => total + r.close, 0), 'passes,', issues.length, 'issues')
} else if (!process.argv.includes('--moving')) {
  const parked = events.map(e => {
    const { marker } = e
    const snap = network.nearest(marker.x - 14 * Math.sin(marker.heading), marker.z + 14 * Math.cos(marker.heading))
    const end = Math.cos(snap.heading - marker.heading) >= 0 ? snap.road.length : 0
    return run(e.id, subline(snap.road.line, snap.s, end), 0, 0, 1.57, 110)
  })
  console.table(parked)
  if (parked.some(r => r.playerHits || r.npcHits || r.close < 1)) process.exitCode = 1
}
if (!atlas && !racing && !process.argv.includes('--parked')) {
  const coast = network.course([[0, 'fyr', 'fyr']])
  const fast = network.course([[3, 'torv', 'havn']])
  const slow = network.course([[19, 'skoven', 'mark']])
  const driving = []
  for (const [name, line, speed] of [
    ['Coast', coast, 35], ['Fast', fast, 55], ['Gravel', slow, 25], ['Scenic', fast, 15]
  ] as const) {
    for (const side of [0, 1.57]) driving.push(run(name + ' ' + side, line, 0, speed, side, line.at(-1)!.s / speed))
  }
  console.table(driving)
  if (driving.some(r => r.playerHits || r.npcHits || r.close < 1)) process.exitCode = 1
}
