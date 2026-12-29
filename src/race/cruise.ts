import { Car, collideCars, FIXED_DT, steeringLock, type DriveInput } from '../drive/physics'
import { weatherGrip } from '../drive/spec'
import { angle, clamp, distance, distSq, random, sat, shuffled } from '../math'
import { VEHICLES } from '../render/vehicles'
import type { Network, Road, Snap } from '../world/network'
import type { Obstacles } from '../world/obstacles'
import type { Island } from '../world/terrain'
import { project, sample, type Projection, type RouteSample } from './line'

// Keep a buffer beyond the renderer's 500 m traffic cut. Both ends of any
// relocation must be outside it, even with a rear-facing or orbiting camera.
const HORIZON = 560
const openingGrid = 761976
const limit = { coast: 21, main: 22, gravel: 15, street: 13, country: 19 }
const clear = { damp: 0, rain: 0, mist: 0, night: 0 }
const lane = (width: number) => clamp(width * .26, 2.45, 3.15)
type Leg = { edge: Road, forward: boolean }
type Point = RouteSample & { pace: number, junction: number }
// Expose the travelled ribbon for same-road challenges. Its owner alone
// advances the trip and consumes the traffic random stream.
type Entry = { id:number, car:Car, readonly s:number, readonly trip:{readonly line:readonly RouteSample[]} }

function tangent({ edge, forward }: Leg, end: boolean) {
  const line = edge.line
  const i = end === forward ? line.length - 2 : 0
  const a = line[i], b = line[i + 1]
  return Math.atan2(b.x - a.x, a.z - b.z) + (forward ? 0 : Math.PI)
}

/** A rolling piece of road, extended at junctions. No map searches while driving. */
class Trip {
  line: Point[] = []
  private last: Leg

  constructor(private net: Network, first: Leg, private rng: () => number, private island: Island) {
    this.last = first
    this.append(first)
  }

  get end() { return this.line.at(-1)!.s }
  get conditions() { return this.island.ground.conditions ?? clear }

  private append(leg: Leg) {
    const { edge, forward } = leg
    const join = this.line.length - 1
    const start = join < 0 ? 0 : this.end
    const src = edge.line
    // Cache the signed distance to the nearest fork on this leg. A positive
    // distance is ahead of the driver, including on reversed trips.
    const forkA = this.net.graph.get(edge.a)!.length > 2
    const forkB = this.net.graph.get(edge.b)!.length > 2
    for (let i = this.line.length ? 1 : 0; i < src.length; i++) {
      const p = src[forward ? i : src.length - 1 - i]
      const fork = forkA && (!forkB || p.s < edge.length / 2) ? -p.s : forkB ? edge.length - p.s : Infinity
      const pace = this.island.land(p.x, p.z) === 'town' ? Math.min(16, limit[edge.kind]) : limit[edge.kind]
      this.line.push({ x: p.x, z: p.z, s: start + (forward ? p.s : edge.length - p.s),
        width: p.width, surface: p.surface, pace, junction: forward ? fork : -fork })
    }
    if (join > 0) this.round(join, Math.abs(angle(tangent(leg, false) - tangent(this.last, true))))
    this.last = leg
  }

  /** At a sharp junction an offset from the raw road would suddenly jump
   * across the intersection. Round just the join with a continuous tangent. */
  private round(join: number, turn: number) {
    if (turn < .24) return
    const line = this.line, node = line[join]
    const lead = clamp(8 * Math.tan(turn / 2), 5, 9.5)
    let first = join - 1, last = join + 1
    while (first > 0 && node.s - line[first].s < lead - 1.2) first--
    while (last + 1 < line.length && line[last].s - node.s < lead - 1.2) last++
    const a = line[first], b = line[last]
    const arc: Point[] = []
    let prev = a
    for (let i = 1; i < 10; i++) {
      const t = i / 10, u = 1 - t
      const inWeight = u * u * (u + 1.2 * t), outWeight = t * t * (t + 1.2 * u)
      const p: Point = {
        x: node.x + inWeight * (a.x - node.x) + outWeight * (b.x - node.x),
        z: node.z + inWeight * (a.z - node.z) + outWeight * (b.z - node.z),
        s: 0, surface: node.surface, junction: 0, width: u * a.width + t * b.width,
        pace: Math.min(a.pace, b.pace, 4.5 + 6 * Math.max(0, 1.45 - turn))
      }
      p.s = prev.s + distance(prev, p)
      arc.push(p)
      prev = p
    }
    const diff = prev.s + distance(prev, b) - b.s
    for (let i = last; i < line.length; i++) line[i].s += diff
    line.splice(first + 1, last - first - 1, ...arc)
  }

  extend(s: number, trim = false) {
    while (s > this.end && this.advance(trim)) {}
  }

  private advance(trim: boolean) {
    const { edge, forward } = this.last
    const out = tangent(this.last, true)
    let best: Leg | undefined, min = Infinity
    for (const leg of this.net.graph.get(forward ? edge.b : edge.a)!) {
      if (leg.edge === edge) continue
      const score = Math.abs(angle(tangent(leg, false) - out)) +
        (leg.edge.way === edge.way ? 0 : .21) + this.rng() * .28
      if (score < min) { best = leg; min = score }
    }
    if (!best) return false
    const cut = this.end - 620
    if (trim && cut > this.line[0].s) this.line = this.line.filter(p => p.s >= cut)
    this.append(best)
    return true
  }

  /** Incoming drivers follow the actual chain of roads back through the
   * player's location, even when it means taking a turn at a T junction. */
  reverse(first: Leg, s: number) {
    const end = this.end
    this.line.reverse()
    for (const p of this.line) { p.s = end - p.s; p.junction = -p.junction }
    this.last = { edge: first.edge, forward: !first.forward }
    return end - s
  }
}

class Motorist implements Entry {
  readonly car: Car
  readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, steerResponse: 0, handbrake: false, stability: 1 }
  readonly pace: number
  trip!: Trip
  s = 0
  age = 0
  private side = 0
  private passing = 0

  constructor(readonly id: number) {
    this.car = new Car(VEHICLES[id].body)
    this.pace = .99 + .116 * Math.sin(2.4 * (id + 1))
  }

  start(trip: Trip, s: number, island: Island) {
    this.trip = trip
    this.s = s
    this.age = this.passing = 0
    trip.extend(s + 300, true)
    const p = sample(trip.line, s)
    this.side = lane(p.width)
    this.car.reset(p.x + Math.cos(p.heading) * this.side, p.z + Math.sin(p.heading) * this.side,
      p.heading, island.ground, Math.min(15, this.roadSpeed(p.index)))
  }

  replace(previous: Motorist, island: Island) {
    const c = previous.car
    this.trip = previous.trip
    this.s = previous.s
    this.side = previous.side
    this.passing = previous.passing
    this.car.reset(c.x, c.z, c.heading, island.ground, c.forwardSpeed)
  }

  /** Look far enough ahead to brake for the tightest visible bend. */
  private roadSpeed(index: number) {
    const { line, conditions: { damp, rain, mist, night } } = this.trip
    // Poor visibility reduces cruising speed, even when the road is dry.
    // Tyre grip determines the braking distance and cornering speed.
    const pace = this.pace * (1 - .04 * night - .14 * mist * mist - .03 * rain - .024 * damp)
    const grip = weatherGrip(line[index].surface, damp, rain)
    const braking = 6 * grip
    let v2 = (line[index].pace * pace) ** 2
    for (let i = Math.max(1, index); i + 1 < line.length; i++) {
      const a = line[i - 1], b = line[i], c = line[i + 1]
      const ahead = Math.max(0, b.s - this.s - 6)
      if (braking * ahead >= v2) break
      const ax = b.x - a.x, az = b.z - a.z, bx = c.x - b.x, bz = c.z - b.z
      const bend = 2 * Math.abs(ax * bz - az * bx) /
        ((b.s - a.s) * (c.s - b.s) * (c.s - a.s))
      const corner = (b.surface === 'gravel' ? 3.6 : 4.55) * weatherGrip(b.surface, damp, rain) / Math.max(.001, bend)
      v2 = Math.min(v2, braking * ahead + Math.min((b.pace * pace) ** 2, Math.max(22, corner)))
    }
    return Math.sqrt(Math.min(v2, Math.max(0, this.trip.end - this.s - 6) * 7 * grip))
  }

  /** Give a crossing car time to clear the junction. Include some acceleration
   * allowance for a player who has just slowed to make the turn. */
  private crossing(other: Car, p: Projection, delay: number) {
    const across = other.vx * Math.cos(p.heading) + other.vz * Math.sin(p.heading)
    if (p.s < this.s || Math.abs(across) < 1.25) return Infinity
    const left = this.side - p.offset
    const along = other.vx * Math.sin(p.heading) - other.vz * Math.cos(p.heading)
    // At a shallow fork a left-turning driver can cross the opposing
    // lane while still pointing almost directly at the approaching car.
    const cutting = along < -3 && left * across > 0
    if (Math.abs(across) < other.speed * (cutting ? .15 : .49)) return Infinity
    if (left * across < 0 && Math.abs(left) > 4) return Infinity
    const t = Math.abs(left) / Math.abs(across)
    const gap = p.s - this.s + along * Math.min(2.4, t)
    const approach = Math.max(5, this.car.speed)
    const eta = gap / approach
    if (gap < 0 || eta > 3.6 + delay || t + 1.4 + delay < eta || Math.abs(left) > 5 + (Math.abs(across) + 4) * (eta + .7))
      return Infinity
    return Math.sqrt(8 * Math.max(0, gap - 11 - delay * approach))
  }

  /** Steering and pedals only. Approach slower traffic in single file. Give
   * the player space on the right, or go round a parked car when it's safe. */
  drive(player: Car, others: readonly Motorist[], dt: number) {
    const { car, trip, input } = this
    trip.extend(this.s + 300, true)
    const line = trip.line
    const here = project(line, car.x, car.z, this.s, 24)
    this.s = here.s
    const speed = car.speed
    const preview = Math.max(4.6, .69 * speed)
    const ahead = sample(line, this.s + preview)
    const width = ahead.width
    const normal = lane(width)
    // Leave room to see through spray and react to brake lamps in fog.
    // Express the extra following gap in seconds so queues close up at rest.
    const { damp, rain, mist, night } = trip.conditions
    const delay = .1 * night + .19 * damp + .155 * rain + .5 * mist * mist
    let target = this.roadSpeed(here.index), side = normal
    let oncoming = false, intrusion = 0
    for (const other of others) {
      const c = other.car
      if (c === car || distSq(c, car) > 275 ** 2) continue
      const p = project(line, c.x, c.z, this.s, 300)
      const gap = p.s - this.s
      // One driver yields at a crossing. Both still check following distance.
      if (this.id > other.id) target = Math.min(target, this.crossing(c, p, delay))
      if (gap < 0 || p.distance > width * .5 + 2) continue
      const along = c.vx * Math.sin(p.heading) - c.vz * Math.cos(p.heading)
      const opposing = Math.cos(c.heading - p.heading) < -.55
      if (opposing) oncoming = true
      if ((!opposing || Math.abs(p.offset - side) < 2.6) && gap > 1) {
        const space = gap - 8 - speed * (.85 + delay)
        target = Math.min(target, Math.sqrt(Math.max(0, Math.max(0, along) ** 2 + 7 * space)))
      }
    }
    if (distSq(car, player) < 140 ** 2) {
      const p = project(line, player.x, player.z, this.s, 165)
      target = Math.min(target, this.crossing(player, p, delay))
      const gap = p.s - this.s
      const along = player.vx * Math.sin(p.heading) - player.vz * Math.cos(p.heading)
      const across = player.vx * Math.cos(p.heading) + player.vz * Math.sin(p.heading)
      const h = player.heading - p.heading
      const extent = (player.spec.width * Math.abs(Math.cos(h)) + player.spec.length * Math.abs(Math.sin(h))) / 2
      // If an approaching car pauses to turn across the road, stay
      // on our own side whenever the two bodies physically fit.
      const narrowPass = Math.cos(h) < -.93 && player.speed < 3.5 && speed < 8
      const margin = extent + car.spec.width * .5 + (narrowPass ? .15 : .72)
      const room = Math.min(width, line[p.index].width) * .5 - .45
      if (gap < -22 || gap > 80 || p.distance > width * .5 + 3) this.passing = 0
      // Stop short of the junction if a slowing car may turn across
      // the centreline or merge from a side road.
      const junction = line[here.index].junction
      if (junction > 0 && junction < 55 && gap < junction + 26 && (player.speed < 10 || player.brake > .08)) {
        const approaching = p.offset < 0 && p.distance < width * .5 + 3 && gap > junction - 6 && along < -1
        const merging = p.offset > normal + 3 && gap > 0 && along > 1 && across < -2 && p.offset < normal - across * 2.4
        if (approaching || merging) {
          // Oncoming cars can cut across early at a shallow fork.
          const stop = junction - (approaching ? 19 : 15)
          target = Math.min(target, Math.sqrt(7 * Math.max(0, stop)))
        }
      }
      if (p.distance < width * .5 + 3 && gap > -115) {
        const blocked = player.speed < 1.5 && p.offset + margin > room
        if (!blocked && p.offset < normal + .95) side = clamp(p.offset + margin + .28, normal, room)
        // An approaching driver may leave the road across our lane. Read
        // their lateral speed and turn before they cross the centre stripe.
        // Take the available right margin, without swerving into traffic.
        if (!this.passing && along < -4 && gap > 0 && p.offset > -1.35 && p.offset < normal + .95) {
          const meet = gap / (speed - along)
          const t = Math.min(1.3, meet)
          const drift = across * t + .5 * t * t * clamp(along * player.yawRate, -4, 4)
          intrusion = sat((p.offset + drift + .25) * .8) * sat((2.3 - meet) * 1.6) * sat(room - normal - .55)
          side += (room - side) * intrusion
        }
        if (!this.passing && !oncoming && blocked && gap > 5 && gap < 65 && p.offset - margin > -room) {
          this.passing = clamp(p.offset - margin - .45, -room, -1.6)
        }
        if (this.passing) side = this.passing
        if (narrowPass && side > normal && gap < 18 && gap > -5) target = Math.min(target, 3.2)
        if ((player.speed < 2 && gap > -15) || this.passing)
          target = Math.min(target, Math.sqrt(100 + Math.max(0, gap - 14) * 7))
        if (gap > 0) {
          const clear = Math.abs(side - p.offset) > margin - .1 &&
            Math.abs(here.offset - p.offset) > margin - (narrowPass ? .08 : .32)
          // Avoid overtaking on the inside of a turn, even when the driver
          // first moves left to set up a tight right.
          const turning = player.yawRate > .18 && across > .3
          const laneEdge = junction > 0 && junction < 34 ? -1.5 : -.65
          const following = !this.passing && along > 1.5 && (p.offset > laneEdge || turning) && along < speed + 3
          if (!clear || following) {
            const space = gap - (blocked && !this.passing ? 23 : 10) - speed * (following ? 1.05 + delay : .55)
            const crawl = this.passing && gap > 6 ? 3.2 : 0
            target = Math.min(target, Math.sqrt(Math.max(crawl ** 2, Math.max(0, along) ** 2 + 8 * space)))
          }
        }
      }
    } else this.passing = 0

    if (line[ahead.index].pace < 9 && side > 0) side = Math.min(side, width * .5 - 2.45)
    const slew = (3.1 + 1.12 * intrusion) * dt
    this.side += clamp(side - this.side, -slew, slew)
    const aim = sample(line, this.s + Math.max(4.6, preview * (1 - .39 * intrusion)), this.side)
    const dx = aim.x - car.x, dz = aim.z - car.z
    const bearing = angle(Math.atan2(dx, -dz) - car.heading)
    const yaw = angle(bearing - car.yawRate * .09 - car.slip * .38)
    const curve = 2 * Math.sin(clamp(yaw, -1.57, 1.57)) / Math.max(3, Math.hypot(dx, dz))
    const rack = Math.atan(car.spec.wheelbase * curve) + .0021 * curve * speed * speed
    input.steer = clamp(1.13 * rack / steeringLock(car.spec.wheelbase, speed), -1, 1)
    if (Math.abs(bearing) > .67) target = Math.min(target, 5)
    const delta = target - car.forwardSpeed
    input.handbrake = target < .5 && speed < .7
    input.throttle = input.handbrake ? 0 : clamp(.135 + delta * .34, 0, .52)
    input.brake = input.handbrake ? 0 : sat((-delta - .28) * .32)
  }
}

/** A small, stable cast of other teams exploring the island between events. */
export class Cruise {
  private readonly field: Motorist[] = []
  readonly entrants: Entry[] = this.field
  private readonly rng = random(openingGrid)
  /** The closest driver is the first draw from a fresh deck. Their paint can
   * load in parallel with the world without advancing this trip’s RNG. */
  static firstRival(player: number) {
    return shuffled(VEHICLES, random(openingGrid)).find(v => v.id !== player)!.id
  }
  private nextPlacement = 0
  private remainder = 0
  private frame = 0
  private x = Infinity
  private z = Infinity

  constructor(private island: Island, private net: Network, private obstacles: Obstacles) {}

  reset(player: Car, id: number) {
    const deck = shuffled(VEHICLES, this.rng)
    const travel = Math.hypot(player.x - this.x, player.z - this.z)
    const fresh = travel > 80
    const snap = this.net.nearest(player.x, player.z)
    // Keep drivers and positions on a local reset or garage swap. A player
    // travelling elsewhere can meet different teams. Only rotate the cast
    // on reset, when the renderer is also preparing the new drivers.
    if (fresh) this.field.length = 0
    const initial = [112, 218, -305, 443, -461]
    for (let i = 0; i < initial.length; i++) {
      const previous = this.field[i]
      let driver = previous
      if (!driver || driver.id === id) {
        const pick = deck.find(v => v.id !== id && !this.field.some(e => e.car.body === v.body))!
        driver = this.field[i] = new Motorist(pick.id)
      }
      if (!fresh && previous && (travel < .25 || distSq(previous.car, player) > 6 ** 2)) {
        if (driver !== previous) driver.replace(previous, this.island)
        continue
      }
      const inbound = i === 1 || i === 2
      const spread = fresh || !previous
      const radius = spread ? initial[i] : HORIZON + 45
      if (!this.place(driver, player, snap, radius, inbound, spread))
        this.place(driver, player, snap, -radius, inbound, spread)
    }
    // A disconnected or completely obstructed road may not fit the full field.
    for (let i = this.field.length - 1; i >= 0; i--) if (!this.field[i].trip) this.field.splice(i, 1)
    this.x = player.x
    this.z = player.z
    this.nextPlacement = .5
    this.remainder = 0
  }

  private place(driver: Motorist, player: Car, snap: Snap, radius: number, inbound: boolean, initial: boolean) {
    const forward = (Math.cos(player.heading - snap.heading) >= 0) === (radius > 0)
    const first = { edge: snap.road, forward }
    const path = new Trip(this.net, first, this.rng, this.island)
    const start = forward ? snap.s : snap.road.length - snap.s
    for (let d = Math.abs(radius); d < Math.abs(radius) + 1450; d += 31) {
      const s = start + d
      path.extend(s + 15)
      if (s > path.end) break
      const p = sample(path.line, s)
      if (distSq(p, player) < (initial ? 80 : HORIZON + 5) ** 2 ||
          this.field.some(e => e !== driver && distSq(e.car, p) < (initial ? 74 : 155) ** 2)) continue
      const pos = sample(path.line, s, lane(p.width) * (inbound ? -1 : 1))
      if (this.obstacles.at(pos.x, pos.z, 2.45)) continue
      driver.start(path, inbound ? path.reverse(first, s) : s, this.island)
      return true
    }
    return false
  }

  tick(player: Car, dt: number) {
    if (!(dt > 0 && Number.isFinite(dt))) return
    this.remainder += dt
    while (this.remainder >= FIXED_DT - 1e-12) {
      this.remainder -= FIXED_DT
      this.step(player)
    }
  }

  private step(player: Car) {
    const dt = FIXED_DT
    this.x = player.x
    this.z = player.z
    this.nextPlacement -= dt
    const field = this.field
    if (this.nextPlacement <= 0) {
      this.nextPlacement = .52
      const far = field.find(({ age, car }) => {
        const d2 = distSq(car, player)
        if (age <= 12 || d2 <= 650 ** 2) return false
        const opening = (car.x - player.x) * (car.vx - player.vx) + (car.z - player.z) * (car.vz - player.vz)
        return opening >= 0 || d2 > 980 ** 2
      })
      if (far) {
        const ahead = player.speed > 18 || this.rng() < (player.speed > 8 ? .74 : .52)
        const inbound = !ahead || player.speed <= 12 || this.rng() < (player.speed > 21 ? .36 : .73)
        this.place(far, player, this.net.nearest(player.x, player.z),
          (ahead ? 1 : -1) * (HORIZON + 15 + this.rng() * 62), inbound, false)
      }
    }
    for (let i = 0; i < field.length; i++) {
      const e = field[i]
      // Stagger the 30 Hz control samples. Every tyre, spring and contact
      // still integrates at the same fixed 120 Hz as the player.
      if (e.age === 0 || (this.frame + i) % 4 === 0) e.drive(player, field, dt * 4)
      e.age += dt
      e.car.step(e.input, this.island.ground, dt)
      this.obstacles.solve(e.car)
      collideCars(e.car, player)
      for (let j = 0; j < i; j++) collideCars(e.car, field[j].car)
    }
    this.frame++
  }
}
