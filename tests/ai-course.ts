import { Car, collideCars, FIXED_DT, type Body, type Ground } from '../src/drive/physics'
import { Driver } from '../src/race/ai'
import { project, sample, type RouteSample } from '../src/race/line'
import type { Gate } from '../src/race/events'

/** Deliberately unsmoothed junctions, including a 135° turn and a short chicane. */
export function corners(width = 9, surface: 'asphalt' | 'gravel' = 'asphalt') {
  const line: RouteSample[] = []
  let x = 0, z = 0, h = 0, s = 0
  for (const [len, angle] of [[420, 90], [150, -90], [290, -90], [60, -90], [150, 90],
    [260, -135], [120, 45], [50, 90], [300, 0]]) {
    for (let d = 0; d < len; d += 2.5) {
      line.push({ x: x + d * Math.sin(h), z: z - d * Math.cos(h), s: s + d, width, surface })
    }
    x += len * Math.sin(h)
    z -= len * Math.cos(h)
    s += len
    h += angle * Math.PI / 180
  }
  line.push({ x, z, s, width, surface })
  return line
}

const models: Body[] = ['gt', 'rally', 'wedge', 'rs']

interface Options {
  terrain?: Ground
  gates?: readonly Gate[]
  firstModel?: number
  crossSurface?: 'grass' | 'sand'
}

/**
 * Headless race using normal controller inputs and live terrain. The driver in
 * the middle grid slot acts as a reproducible stand-in for the human player.
 * No graphics, scenery collisions, race manager or finish-screen logic run here.
 */
export function simulateField(line: readonly RouteSample[], size: number, difficulty: number,
                              { terrain, gates = [], firstModel = 0, crossSurface }: Options = {}) {
  const total = line.at(-1)!.s
  const pack = Array.from({ length: size }, (_, i) => {
    const s = size === 1 ? 0 : 3 + (size - 1 - i) * 3.5
    const p = sample(line, s, size === 1 ? 0 : i % 2 ? 1.65 : -1.65)
    const car = new Car(models[(i + firstModel) % 4])
    const driver = new Driver(line, i, difficulty, terrain)
    const state = {
      car, driver, s, p, initialS: s, offTime: 0, error2: 0, maxOffset: 0, peakAt: 0,
      maxKmh: 0, time: 0, hits: 0, worstHit: 0, longestFlight: 0,
      wrongSurface: 0, gate: 0, misses: 0, resets: [] as number[], passes: 0
    }
    const ground: Ground = terrain ?? (() => ({ height: 0, surface: state.p.surface }))
    car.reset(p.x, p.z, p.heading, ground)
    return Object.assign(state, { ground })
  })
  let cars = pack.map(t => t.car)
  const dt = FIXED_DT
  const stop = total / 8 + size + 30
  const leads = new Uint8Array(size ** 2)
  const player = pack[Math.floor(size / 2)]
  for (let tick = 0; tick * dt < stop && cars.length > 0; tick++) {
    for (const t of pack) {
      if (t.s >= total) continue
      const { car, driver } = t
      const cmd = driver.update(car, t.s, cars, player.s, dt)
      car.step(cmd, t.ground, dt)
      t.time += dt
      t.longestFlight = Math.max(t.longestFlight, car.airTime)
      // Cross-country pace notes use gravel even over fields or sand. Check the
      // actual tyre contact against the event terrain instead of the pace hint.
      if (crossSurface ? car.surface !== crossSurface : car.surface !== 'asphalt' && car.surface !== 'gravel')
        t.wrongSurface += dt
      if (driver.needsReset) {
        t.resets.push(t.s)
        const p = sample(line, Math.max(0, t.s - 21))
        car.reset(p.x, p.z, p.heading, t.ground)
        driver.reset(p.s)
      }
    }

    for (let i = 0; i < size; i++) {
      const t = pack[i]
      if (t.s >= total) continue
      const { car } = t
      for (let j = 0; j < i; j++) {
        const other = pack[j]
        if (other.s >= total) continue
        const hit = collideCars(car, other.car)
        if (hit > 1.5) {
          t.hits++
          other.hits++
          t.worstHit = Math.max(t.worstHit, hit)
          other.worstHit = Math.max(other.worstHit, hit)
        }
        // Count a pass once the trailing car has cleared a full car length.
        const index = i * size + j
        if (!leads[index] && t.s > other.s + 5) {
          leads[index] = 1
          t.passes++
        } else if (leads[index] && other.s > t.s + 5) {
          leads[index] = 0
          other.passes++
        }
      }
      const p = project(line, car.x, car.z, t.s, 30)
      t.s = p.s
      t.p = sample(line, t.s)
      const gate = gates[t.gate]
      if (gate) {
        if (Math.hypot(car.x - gate.x, car.z - gate.z) < gate.radius) t.gate++
        else if (t.s > gate.s + gate.radius || t.s >= total) {
          t.gate++
          t.misses++
        }
      }
      if (Math.abs(p.offset) > t.maxOffset) {
        t.maxOffset = Math.abs(p.offset)
        t.peakAt = t.s
      }
      t.error2 += p.offset ** 2 * dt
      t.maxKmh = Math.max(t.maxKmh, car.speed * 3.6)
      if (Math.abs(p.offset) + car.spec.width * .5 > t.p.width * .5) t.offTime += dt
      if (t.s >= total) cars = cars.filter(c => c !== car)
    }
  }
  return pack.map(t => ({
    body: t.car.body, metres: t.s, seconds: t.time, kmh: (t.s - t.initialS) * 3.6 / t.time,
    top: t.maxKmh, rms: Math.sqrt(t.error2 / t.time), maxOffset: t.maxOffset, peakAt: t.peakAt,
    offTime: t.offTime, hits: t.hits, worstHit: t.worstHit, resets: t.resets,
    longestFlight: t.longestFlight, wrongSurface: t.wrongSurface,
    missed: t.misses + gates.length - t.gate, passes: t.passes
  }))
}
