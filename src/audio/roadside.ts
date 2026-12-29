import type { Car } from '../drive/physics'
import { ease, sat, type XZ } from '../math'
import { Street, type Reflectors } from './street'
import { shot, type Banks } from './voices'

export interface RoadSurvey {
  posts: readonly XZ[]
  boards: readonly XZ[]
}

interface Fixture extends XZ {
  board: boolean
  variation: number
  next: number
}

/** Locate the pressure peak at closest approach, without playing a pass for
 * two cars travelling together or for a car stopped alongside a road sign. */
export function passTime(dx: number, dz: number, vx: number, vz: number) {
  const relative = vx * vx + vz * vz
  if (relative < 14 * 14) return
  const time = -(dx * vx + dz * vz) / relative
  if (time < 0 || time > .214) return
  const x = dx + time * vx, z = dz + time * vz
  if (x*x + z*z > 11*11) return
  return {time, x, z, distance: Math.hypot(x,z), speed: Math.sqrt(relative)}
}

const key = (x: number,z: number) => (x >> 5) + 1024 * (z >> 5)

/** Only the car's immediate surroundings are visited. The map uses the same
 * reflector and sign positions as the rendered scenery, including actual gaps. */
export class Roadside {
  private bins = new Map<number,Fixture[]>()
  street?: Street

  set(survey: RoadSurvey, obstacles?: Reflectors) {
    this.street = obstacles && new Street(obstacles)
    this.bins.clear()
    const add = (site: XZ, board: boolean) => {
      // Real reflector pairs can pass every third of a second. Vary their
      // timbre slightly, repeatably by position, keeping the surveyed timing.
      const variation = Math.sin(site.x * 2.311 + site.z * 1.917)
      const fixture = {x:site.x, z:site.z, next:0, board, variation}
      const cell = key(site.x, site.z)
      const list = this.bins.get(cell)
      if (list) list.push(fixture)
      else this.bins.set(cell,[fixture])
    }
    for (const site of survey.posts) add(site, false)
    for (const site of survey.boards) add(site, true)
  }

  update(bus: AudioNode, banks: Banks, at: number, car: Car, heading: number, inside: boolean) {
    if (car.speed < 20 || !this.bins.size) return
    const here = key(car.x,car.z)
    for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) {
      const points = this.bins.get(here+i+1024*j)
      if (!points) continue
      for (const p of points) {
        if (at < p.next) continue
        const pass = passTime(p.x-car.x,p.z-car.z,-car.vx,-car.vz)
        if (!pass) continue
        const side = pass.x * Math.cos(heading) + pass.z * Math.sin(heading)
        const speed = ease((pass.speed-20)/59)
        const visible = 1 - ease((pass.distance-1.6)/9.3)
        const intensity = speed * visible * (inside ? .66 : 1)
        const rate = (p.board ? 1.14 : 1.65) + speed + .16*p.variation
        const level = (p.board ? .412 : .218) * intensity * (1 - .15*p.variation)
        const azimuth = Math.sign(side) * .88 * sat(Math.abs(side)/2)
        shot(bus, banks, side > 0 ? 'rush1' : 'rush0', at+Math.max(0,pass.time-.14/rate),
             level,rate,azimuth)
        p.next = at + .72
      }
    }
  }
}
