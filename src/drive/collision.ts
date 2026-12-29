import type { Car } from './physics'

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

function move(car: Car, x: number, z: number) {
  car.x += x
  car.z += z
  for (const w of car.wheels) {
    w.x += x
    w.z += z
  }
}

/** Keep the strongest contact across physics ticks until the picture catches
 * up. Small secondary contacts do not move a fresh strike to another corner. */
export function recordImpact(car: Car, closing: number, x: number, z: number) {
  if (closing > car.impact) {
    car.impactX = x
    car.impactZ = z
    car.impactStamp++
  }
  car.impact = Math.max(car.impact, closing)
}

/** Impulse against static geometry or another car, with Coulomb friction and penetration repair. */
export function resolveContact(a: Car, nx: number, nz: number, depth: number, x: number, z: number,
                               restitution: number, b?: Car): number {
  const size = Math.hypot(nx, nz)
  if (size < 1e-8 || depth < 0) return 0
  nx /= size
  nz /= size
  const ma = 1 / a.spec.mass, mb = b ? 1 / b.spec.mass : 0
  const ia = ma / a.inertia, ib = b ? mb / b.inertia : 0
  const ax = x - a.x - a.cgForward * Math.sin(a.heading)
  const az = z - a.z + a.cgForward * Math.cos(a.heading)
  const bx = b ? x - b.x - b.cgForward * Math.sin(b.heading) : 0
  const bz = b ? z - b.z + b.cgForward * Math.cos(b.heading) : 0
  const an = ax * nz - az * nx, bn = bx * nz - bz * nx
  const at = ax * nx + az * nz, bt = bx * nx + bz * nz
  const dx = a.vx - az * a.yawRate - (b ? b.vx - bz * b.yawRate : 0)
  const dz = a.vz + ax * a.yawRate - (b ? b.vz + bx * b.yawRate : 0)
  const closing = -dx * nx - dz * nz
  const push = depth / (ma + mb)
  move(a, nx * push * ma, nz * push * ma)
  if (b) move(b, -nx * push * mb, -nz * push * mb)
  if (closing <= 0) return 0
  const normal = closing * (1 + clamp(restitution, 0, 1)) / (ma + mb + ia * an * an + ib * bn * bn)
  const tangent = clamp((dx * nz - dz * nx) / (ma + mb + ia * at * at + ib * bt * bt),
    -.18 * normal, .18 * normal)
  const yawA = clamp(a.yawRate + (an * normal + at * tangent) * ia, -3.4, 3.4)
  const yawB = b ? clamp(b.yawRate - (bn * normal + bt * tangent) * ib, -3.4, 3.4) : 0
  // An angular speed limit can leave two corners approaching after a hard strike.
  // Use the remaining normal impulse for translation, avoiding a second hit next tick.
  const residual = closing - normal * (ma + mb) - (yawA - a.yawRate) * an + (yawB - (b?.yawRate ?? 0)) * bn
  const pushOff = normal + Math.max(0, residual) / (ma + mb)
  const jx = nx * pushOff - nz * tangent, jz = nz * pushOff + nx * tangent
  a.vx += jx * ma
  a.vz += jz * ma
  a.yawRate = yawA
  recordImpact(a, closing, x, z)
  a.refreshVelocity()
  if (b) {
    b.vx -= jx * mb
    b.vz -= jz * mb
    b.yawRate = yawB
    recordImpact(b, closing, x, z)
    b.refreshVelocity()
  }
  return closing
}

function extent(car: Car, nx: number, nz: number) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading)
  return .5 * (car.spec.width * Math.abs(c * nx + s * nz) +
    car.spec.length * Math.abs(s * nx - c * nz))
}

// Use the same body plane as the wheel mounts. On a slope, two touching
// bumpers may belong to cars whose axle midpoints are metres apart vertically.
function chassisHeight(car: Car, x: number, z: number) {
  const dx = x - car.x, dz = z - car.z, s = Math.sin(car.heading), c = Math.cos(car.heading)
  return car.y + (dx * s - dz * c) * Math.sin(car.pitch) + (dx * c + dz * s) * Math.sin(car.roll)
}

/** Vertical separation at the contact, or midway between two nearby cars. */
export function chassisHeightGap(a: Car, b: Car, x = (a.x + b.x) * .5, z = (a.z + b.z) * .5) {
  return Math.abs(chassisHeight(a, x, z) - chassisHeight(b, x, z))
}

/** Oriented chassis boxes. Returns the closing speed in m/s, or zero without an impact. */
export function collideCars(a: Car, b: Car): number {
  const dx = a.x - b.x, dz = a.z - b.z
  if (dx * dx + dz * dz > (a.contactRadius + b.contactRadius) ** 2 || a === b) return 0
  let nx = 0, nz = 0, depth = Infinity
  for (let i = 0; i < 4; i++) {
    const h = (i < 2 ? a : b).heading + (i % 2) * Math.PI / 2
    const x = Math.cos(h), z = Math.sin(h)
    const d = dx * x + dz * z
    const overlap = extent(a, x, z) + extent(b, x, z) - Math.abs(d)
    if (overlap <= 0) return 0
    if (overlap < depth) {
      depth = overlap
      nx = d >= 0 ? x : -x
      nz = d >= 0 ? z : -z
    }
  }
  // Midpoint of the common contact interval. Broad faces don't torque the car at one corner.
  const ta = extent(a, -nz, nx), tb = extent(b, -nz, nx)
  const t = -nz * dx + nx * dz
  const mid = .5 * (Math.max(t - ta, -tb) + Math.min(t + ta, tb))
  const n = extent(b, nx, nz) - depth * .5
  const x = b.x + n * nx - mid * nz, z = b.z + n * nz + mid * nx
  if (chassisHeightGap(a, b, x, z) > 1.16) return 0
  return resolveContact(a, nx, nz, depth, x, z, .22, b)
}
