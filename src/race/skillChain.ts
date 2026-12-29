import { chassisHeightGap } from '../drive/collision'
import { FIXED_DT as dt, type Car } from '../drive/physics'
import type { Drive } from './drive'

type Traffic = readonly { id: number, car: Car }[]
interface Pass {
  car: Car
  tick: number
  gap: number
  close: boolean
  stamp: number
  oncoming: boolean
  paid: boolean
}

const slide = 0, speed = 1, air = 2, pass = 3, debris = 4
const windowSeconds = 5

/** Free drive only. Sample once after the player's and traffic's solved
 * contacts. The sole output for the career is a single safe bank, in points. */
export class SkillChain {
  state: 'idle' | 'live' | 'banked' | 'lost' = 'idle'
  visible = 0
  name = ''
  remaining = 0
  base = 0
  kinds = 0
  get multiplier() { return 1 + .5 * Math.max(0, this.kinds - 1) }
  get points() { return this.base * this.multiplier }

  private readonly counts = new Uint8Array(5)
  private readonly passing = new Map<number, Pass>()
  private player?: Car
  private generation = -1
  private tickNo = 0
  private x = 0
  private z = 0
  private velocity = 0
  private serial = 0
  private settled = 0
  private stopped = 0
  private sliding = 0
  private fast = 0
  private cruising = false
  private landing = false
  private smashDelay = 0

  private resetScore() {
    this.state = 'idle'
    this.visible = this.remaining = this.base = this.kinds = 0
    this.name = ''
    this.counts.fill(0)
    for (const p of this.passing.values()) p.paid = false
  }

  clear() {
    this.passing.clear()
    this.resetScore()
    this.player = undefined
    this.settled = this.stopped = this.sliding = this.fast = this.smashDelay = 0
    this.cruising = this.landing = false
  }

  private earn(kind: number, amount: number, name: string) {
    if (this.state !== 'live') this.resetScore()
    // At most three awards per family, even when alternating between two
    // tricks. A single category always falls short of the first cash tier.
    if (this.counts[kind] >= 3) return
    if (this.counts[kind] === 0) this.kinds++
    this.counts[kind]++
    this.name = name
    this.base += amount
    this.state = 'live'
    this.visible = 1
    this.remaining = windowSeconds
    this.stopped = 0
  }

  private passes(c: Car, traffic: Traffic) {
    if (!traffic.length || c.forwardSpeed < 17 || Math.abs(c.slip) > .21) return
    const sn = Math.sin(c.heading), cs = Math.cos(c.heading)
    for (const { id, car } of traffic) {
      const dx = car.x - c.x, dz = car.z - c.z
      if (dx * dx + dz * dz > 14 * 14 || !car.grounded || car.forwardSpeed < 3) continue
      const heading = car.heading - c.heading, cos = Math.cos(heading)
      const closing = c.forwardSpeed - (car.vx * sn - car.vz * cs)
      if (Math.abs(cos) < .88 || closing < 3 || chassisHeightGap(c, car) > .95) continue
      const gap = dx * sn - dz * cs, oncoming = cos < 0
      const length = (c.spec.length + car.spec.length) * .5 + .35
      let p = this.passing.get(id)
      if (p?.paid && this.state === 'live') continue
      // Observe approach, overlap and separation in that order. Recycled
      // traffic, side roads and a driver passing us cannot start halfway.
      if (gap > length) {
        if (!p) {
          p = { car, tick: 0, gap, close: false, stamp: 0, oncoming, paid: false }
          this.passing.set(id, p)
        }
        p.car = car
        p.close = false
        p.stamp = c.impactStamp
        p.oncoming = oncoming
      } else {
        if (!p || p.tick !== this.tickNo - 1 || p.car !== car || p.stamp !== c.impactStamp ||
            p.oncoming !== oncoming || Math.abs(gap - p.gap) > 2) continue
        if (Math.abs(gap) <= 1) {
          // Project both widths onto the player's lateral axis while abreast.
          const width = .5 * (c.spec.width + car.spec.width * Math.abs(cos) +
            car.spec.length * Math.abs(Math.sin(heading)))
          const clearance = Math.abs(dx * cs + dz * sn) - width
          if (clearance <= 0) continue
          if (clearance < 1.15) p.close = true
        }
        if (gap < -length && p.close) {
          this.earn(pass, 160, oncoming ? 'Oncoming pass' : 'Clean pass')
          p.paid = true
          continue
        }
      }
      p.gap = gap
      p.tick = this.tickNo
    }
  }

  tick(d: Drive, traffic: Traffic, enabled = true): number {
    if (!enabled || d.session || d.trial || d.meters.state !== 'idle') {
      if (this.player) this.clear()
      return 0
    }
    const c = d.car, props = d.obstacles.breakables
    const step = Math.hypot(c.x - this.x, c.z - this.z)
    const changed = c !== this.player || d.playerChanged !== this.generation
    const discontinuity = step > Math.max(this.velocity, c.speed) * dt + .45
    const serial = this.serial
    this.serial = props.serial
    this.x = c.x
    this.z = c.z
    this.velocity = c.speed
    this.tickNo++
    if (changed || (discontinuity && c.impact < 6)) {
      this.clear()
      this.player = c
      this.generation = d.playerChanged
      return 0
    }
    if (this.state !== 'idle' && this.state !== 'live' && (this.visible -= dt) <= 0) this.resetScore()
    const submerged = c.y - d.island.waterline(c.x, c.z) < .03
    if (submerged || c.impact >= 6) {
      if (this.state === 'live') {
        this.state = 'lost'
        this.visible = 1.8
        this.name = submerged ? 'In water' : 'Heavy impact'
        this.remaining = 0
      }
      this.settled = this.stopped = this.sliding = this.fast = 0
      this.landing = false
      return 0
    }

    let wheels = 0
    for (const w of c.wheels) if (w.grounded) wheels++
    const planted = c.grounded && wheels >= 3 && c.impact < .15
    const slip = Math.abs(c.slip), yaw = Math.abs(c.yawRate)
    const steady = planted && slip < .15 && yaw < .6
    this.settled = steady ? this.settled + dt : 0
    this.stopped = steady && c.speed < 1 ? this.stopped + dt : 0
    this.smashDelay = Math.max(0, this.smashDelay - dt)
    if (this.state === 'live') this.remaining = Math.max(0, this.remaining - dt)

    const moving = planted && c.forwardSpeed >= 10 && d.challenges.phase !== 'live'
    let knocked = false
    if (moving && serial !== props.serial) {
      for (let i = props.active.length - 1; i >= 0; i--) {
        const hit = props.active[i]
        if (hit.number <= serial) break
        if (hit.driver !== c || hit.speed < 10 || (!hit.tree && hit.size < .5)) continue
        knocked = true
        if (!this.smashDelay) {
          this.earn(debris, 80, hit.tree ? 'Timber' : 'Rock breaker')
          this.smashDelay = .65
        }
        break
      }
    }
    if (moving && !knocked) this.passes(c, traffic)
    // Holding full throttle indefinitely cannot keep reopening speed chains.
    if (c.forwardSpeed < 35) this.cruising = false
    if (moving && steady && !knocked && !this.cruising && c.forwardSpeed >= 140 / 3.6) {
      this.fast += step
      if (this.fast >= 120) {
        this.fast -= 120
        this.earn(speed, 100, 'Clean speed')
        this.cruising = this.counts[speed] >= 3
      }
    } else this.fast = 0

    const rear = (Math.abs(c.wheels[2].angle) + Math.abs(c.wheels[3].angle)) * .5
    if (moving && !knocked && slip > .15 && slip < .95 && rear > .12 && yaw < 1.65 &&
        (c.yawRate * c.slip < -.012 || c.steer * c.slip > .008)) {
      this.sliding += step
      if (this.sliding >= 8) {
        this.sliding -= 8
        this.earn(slide, 140, 'Power slide')
      }
    } else this.sliding = 0

    // Jumps already checks lift-off, water, contact and sustained support.
    // Settle once per flight, with a bonus for bringing it down straight.
    const j = d.jumps
    if (this.landing && (j.status === 'jump' || j.status === 'best' || j.status === 'car') &&
        j.visible > 0 && c.forwardSpeed > 5 && d.challenges.phase !== 'live') {
      const clean = steady && Math.abs(c.roll) < .24
      this.earn(air, (clean ? 120 : 60) + Math.min(40, 10 * Math.floor(j.metres / 8)),
        clean ? 'Clean landing' : 'Air time')
    }
    this.landing = j.status === 'landing'

    if (this.state === 'live' && this.settled >= .4 && (!this.remaining || this.stopped >= .8)) {
      this.state = 'banked'
      this.visible = 2.4
      this.remaining = 0
      return this.points
    }
    return 0
  }
}
