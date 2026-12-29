/**
 * Full field, every gate, with a deliberately slower player after launch.
 * Run with node --import tsx tests/race-season.ts [Touring|Club|Pro] [event] [player ID]
 * Default player varies by venue to exercise both new and established models.
 */
import { strict as assert } from 'node:assert'
import { FIXED_DT } from '../src/drive/physics'
import { Career, difficulty } from '../src/profile'
import { Driver } from '../src/race/ai'
import { Session } from '../src/race/session'
import { IslandClock } from '../src/race/sky'
import { surveyRoadside } from '../src/render/roadside'
import { makeMarkets } from '../src/world/markets'
import { makeHeritage } from '../src/world/heritage'
import { preparePlayground } from '../src/world/playground'
import { shapeShore } from '../src/world/shore'
import { prepareAirfield } from '../src/world/airfield'
import { shapeBeaches } from '../src/world/beach'
import { makeFarmsteads } from '../src/world/farmsteads'
import { makeFlora } from '../src/world/flora'
import { makeGeology } from '../src/world/geology'
import { makeHarbours } from '../src/world/harbours'
import { makeNorth } from '../src/world/north'
import { Obstacles } from '../src/world/obstacles'
import { makeTowns } from '../src/world/towns'
import { makeUplands } from '../src/world/uplands'
import { world } from './world'

const { island, network, events } = world()
const solid = new Obstacles()
const towns = makeTowns(island, network, solid)
const geology = makeGeology(island, network, solid)
const flora = makeFlora(island, network, solid)
makeHarbours(island, network, towns, solid, flora, geology)
makeUplands(island, network, solid, flora, geology)
makeNorth(island, network, towns, solid, flora, geology)
makeFarmsteads(island, network, towns, solid, flora, geology)
shapeBeaches(island, network)
shapeShore(island, network, solid, flora, geology)
prepareAirfield(island, solid, flora)
preparePlayground(island, network, solid, flora)
makeHeritage(island, network, towns, solid, flora, geology)
makeMarkets(island, towns, solid)
surveyRoadside(island, network, solid)
solid.linkWild(island, flora, geology)

const drivers: Record<string, number> = {
  harbour: 24, kirke: 28, hammer: 31, vang: 22, coastal: 26, town: 25,
  express: 29, forest: 30, valley: 21, strand: 23, mill: 11,
  tide: 20, harvest: 22, lakes: 12, rutsker: 27, summit: 31
}
const seen = new Set<string>()
let entries = 0, gates = 0, peak = 0, resets = 0
const failures: string[] = []
for (const [level, tier] of difficulty.entries()) {
  if (process.argv[2] && process.argv[2] !== tier.name) continue
  for (const e of events) {
    if (process.argv[3] && process.argv[3] !== 'all' && process.argv[3] !== e.id) continue
    const title = tier.name + ' ' + e.id
    const career = new Career({ getItem: () => null, setItem: () => {} })
    career.options.difficulty = level
    career.data.current = Number(process.argv[4] ?? drivers[e.id] ?? 0)
    const clock = new IslandClock(career)
    island.setConditions(clock.start(e.id))
    solid.breakables.restore()
    const race = new Session(e, career, island, solid)
    const me = race.player
    const driver = new Driver(e.line, race.entrants.indexOf(me), .62, island.ground)
    const progress = race.entrants.map(t => ({ s: t.s, last: 0, longest: 0, at: 0, resets: 0 }))
    // Keeping the rear car running delays the normal results screen until
    // every AI car has crossed the actual finish plane. No teleports, gate
    // overrides or changes to race management, weather or the physics tick.
    const cap = e.kind === 'cross' || e.kind === 'rally' ? 11 : 14
    const end = (e.length / 7 + 100) / FIXED_DT
    for (let tick = 0; tick < end && !race.result; tick++) {
      island.setConditions(clock.tick(FIXED_DT))
      solid.tick(FIXED_DT)
      const cmd = driver.update(me.car, me.s, race.cars, me.s)
      if (me.s > 135 && me.car.speed > cap) cmd.throttle = 0
      race.tick(cmd)
      if (race.grid) continue
      for (let j = 0; j < race.entrants.length; j++) {
        const car = race.entrants[j], log = progress[j]
        if (car.finish) continue
        if (car.resets > log.resets) {
          console.log(title, 'recovery', car.id, car.car.body, 'at', log.s.toFixed(1), 'm')
          log.resets = car.resets
          log.last = race.elapsed
          log.s = car.s
          if (car === me) driver.reset(car.s)
        }
        if (car.s > log.s + 2.4) {
          log.s = car.s
          log.last = race.elapsed
        }
        const stopped = race.elapsed - log.last
        if (stopped > log.longest) {
          log.longest = stopped
          log.at = log.s
        }
      }
    }
    const stalled = Math.max(...progress.map(p => p.longest))
    for (const [i, t] of race.entrants.entries()) {
      if (t !== me) seen.add(t.car.body)
      const who = [title, t.id, t.car.body].join(' ')
      if (!t.finish || t.next !== e.gates.length) failures.push(who + ' short of finish at ' + t.s.toFixed(1))
      if (t.resets) failures.push(who + ' needed ' + t.resets + ' recovery')
      if (progress[i].longest > 6) failures.push(who + ' stopped at ' + progress[i].at.toFixed(1))
      entries++
      gates += t.gateTimes.length
      resets += t.resets
    }
    peak = Math.max(peak, stalled)
    console.log(title, 'finish', race.entrants.filter(t => t.finish).length + '/' + e.field,
      'peak hold', stalled.toFixed(1), 's', 'player', me.id)
  }
}
assert.ok(entries, 'No matching difficulty or event')
if (!process.argv[3] || process.argv[3] === 'all') assert.equal(seen.size, 10)
console.log(entries, 'entries,', gates, 'gate crossings,', seen.size, 'AI models,',
  resets, 'resets, longest hold', peak.toFixed(1), 's')
assert.deepEqual(failures, [])

