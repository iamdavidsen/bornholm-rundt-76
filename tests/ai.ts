/**
 * node --import tsx tests/ai.ts [--novice|--club|--pro] [--event <id>]
 * Run all entrants to the finish, checking every gate against its world-space radius.
 */
import { simulateField } from './ai-course'
import { world } from './world'

const { island, events } = world()
const tiers = { novice: 0, club: .55, pro: 1 }
const selected = Object.entries(tiers).filter(([name]) => process.argv.includes('--' + name))
const eventArg = process.argv.indexOf('--event')
const courses = eventArg < 0 ? events : events.filter(e => e.id === process.argv[eventArg + 1])
if (!courses.length) throw Error('Unknown event. Choose from ' + events.map(e => e.id).join(', '))
const problems: string[] = []
let entries = 0, passes = 0, gates = 0
for (const [name, level] of selected.length ? selected : Object.entries(tiers)) {
  const rows = []
  for (const event of courses) {
    const start = performance.now()
    const crossSurface = event.kind === 'cross' ? event.terrain : undefined
    const field = simulateField(event.line, event.field, level, { terrain: island.ground, gates: event.gates, crossSurface })
    const duration = performance.now() - start
    const total = (key: 'kmh' | 'passes' | 'hits' | 'wrongSurface' | 'missed') =>
      field.reduce((sum, p) => sum + p[key], 0)
    const peak = (key: 'seconds' | 'worstHit' | 'longestFlight') => Math.max(...field.map(p => p[key]))
    entries += field.length
    passes += total('passes')
    gates += field.length * event.gates.length - total('missed')
    rows.push({
      event: event.id, cars: event.field, 'km/h': +(total('kmh') / field.length).toFixed(1),
      passes: total('passes'), contacts: total('hits') / 2, 'impact m/s': +peak('worstHit').toFixed(1),
      'off surface s': +total('wrongSurface').toFixed(2), 'flight s': +peak('longestFlight').toFixed(2),
      missed: total('missed'), resets: field.reduce((sum, p) => sum + p.resets.length, 0),
      'CPU ms/60Hz': +(duration / (60 * peak('seconds'))).toFixed(3)
    })
    for (const [i, car] of field.entries()) {
      const who = [name, event.id, i, car.body].join(' ')
      if (!(car.metres >= event.length - .01)) problems.push(who + ' did not finish')
      if (car.missed) problems.push(who + ' missed ' + car.missed + ' gates')
      if (car.resets.length) problems.push(who + ' reset at ' + car.resets.map(s => s.toFixed(1)).join(', '))
      if (crossSurface) {
        // The grid, approach and road crossings are intentionally on tarmac or gravel.
        if (car.wrongSurface > car.seconds * .25) problems.push(who + ' spent under 75% of the race on ' + crossSurface)
        if (car.offTime > car.seconds * .02) problems.push(who + ' spent over 2% of the race outside the course')
      } else if (car.wrongSurface > car.seconds * .02) problems.push(who + ' spent over 2% of the race off the road')
    }
  }
  console.log(name)
  console.table(rows)
}
console.log(entries + ' entries, ' + gates + ' gate crossings, ' + passes + ' passes, ' + problems.length + ' problems')
for (const problem of problems) console.error(problem)
if (problems.length) process.exitCode = 1
