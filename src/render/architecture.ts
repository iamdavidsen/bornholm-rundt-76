/** The Bornholm film's architecture. A metre is one game unit.
 * Y is up. +Z faces the street or points towards a vessel's bow.
 * Mill and lighthouse locations denote the centre of their towers.
 */
import * as THREE from 'three/webgpu'
import { attribute, materialColor, materialEmissive, mix, positionLocal, texture, vec3, step, varying } from 'three/tsl'
import { twilight } from './lighting'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { binary, buildings, compressedSite } from '../assets'
import { activeView } from './visibility'
import { worldLocked } from './still'
import { frontage } from './frontage'
import { StreetGlass } from './glass'

/** Planning footprints [width, depth, height]. Eaves, stoops and sails project. */
export const architectureSize = {
  house1: [12, 6.4, 7.39], house2: [9, 6, 7.26], house3: [15, 7, 10.27],
  house4: [11, 6.4, 7.76], house5: [13.5, 7, 8.17], house6: [8.5, 6.4, 7.73],
  bakery: [11.6, 6.6, 7.99], inn: [16.2, 7.2, 10.96], smokehouse: [18, 8, 11.18],
  apotek: [12, 6.4, 13.96], boghandel: [16.2, 7.2, 11.22], radio: [15, 7, 9.71],
  vaerksted: [11.6, 6.6, 7.77], keramik: [11, 6.4, 8.03], fisk: [12, 6.4, 7.99],
  stadsgaard: [13.5, 7, 10.76], vognport: [13.5, 7, 7.73], altan: [11, 6.4, 9.33],
  farm: [35, 24, 8.93], church: [32, 27, 25.56], churchyard: [54, 42, 12.34],
  lighthouse: [17, 11, 20.25], dueodde: [8.7, 8.7, 47],
  mill: [16.65, 16.65, 31], aarsdale: [11.6, 11.6, 26.5],
  hammershus: [125, 92, 22.38], cutter: [4.4, 13.8, 11.6], cutter2: [4.4, 13.8, 11.6],
  sailboat: [3.15, 10, 13.4], sailboat_open: [3.15, 10, 13.4],
  klippebris: [16, 86.6, 25.1], havnekran: [6.5, 5.6, 20.8], kornlager: [21.5, 12.52, 22.1],
  bagfyr: [4.3, 4.3, 12.45], nicolai: [40.47, 39.22, 35.68], gudhjem: [26.65, 10.92, 22.11],
  pakhus: [23.06, 10.84, 6.43], baadehavn: [23.19, 6.6, 5.06], sildehuset: [8.52, 5.3, 5.16],
  havnekontor: [7.31, 4.84, 6.31], ishus: [8.26, 4.45, 5.19], davit: [2, 1.82, 5.37],
  gods: [4.1, 2.85, 2.26], garn: [5.51, 1.11, 2.29], jolle: [5.34, 1.87, 1.39],
  varevogn: [2.26, 4.8, 2.18], lastvogn: [2.26, 5.54, 2.18], redning: [.93, .36, 1.98],
  sildekasser: [1.5, .99, .74], landgang: [2.29, 10.3, 3.75],
  // Heritage batches include their grounds. Only the individual walls,
  // posts and buildings in heritagePlans.json take collision or cast AO.
  vandtaarn: [26.74, 23.16, 25.29], nyker: [43.92, 41.18, 19.39],
  hasle: [37.98, 56.71, 11.39], aakirke: [95.8, 45.49, 23.05],
} as const

export type ArchitectureName = keyof typeof architectureSize

export interface Passage {
  /** Radius of the full track around the placement, for cell culling. */
  radius: number
  period: number
  speed: number
  sample(seconds: number): { x: number; z: number; yaw: number }
}

export interface ArchitecturePlacement {
  passage?: Passage
  name: ArchitectureName
  /** A closed town frontage occupying the same surveyed plot as name. */
  frontage?: ArchitectureName
  /** Pigment on the limewashed walls only. Trim and roof keep their finish. */
  wash?: number
  x: number
  /** Ground elevation or waterline. */
  y: number
  z: number
  /** Radians about +Y. */
  yaw?: number
  scale?: number
  /** Optional sRGB multiplier, e.g. 0xfff0de. */
  tint?: number
}

export interface Architecture {
  group: THREE.Group
  /** Draw the curtains at a single mapped address, including its far façade. */
  shutter?(address: number, closed: boolean): void
  /** Apply or remove a temporary surface treatment to houses and shops. */
  streetLayer?(coat?: (base: THREE.MeshStandardNodeMaterial) => THREE.MeshStandardNodeMaterial): void
  wear?(address: number, level: number): void
  /** Fog fully obscures objects at the horizon, measured in metres. */
  update(camera: THREE.Camera, elapsedSeconds: number, distanceScale?: number, horizon?: number): void
  dispose(): void
}

type Batch = {
  mesh: THREE.InstancedMesh
  limewash: THREE.InstancedBufferAttribute
  slots: Int32Array
  count: number
  matrices: boolean
  colours: boolean
  casters?: number
  tail: Instance[]
  drawn: number
  shadowCount: number
}
interface Level { body: Batch; sails?: Batch }
interface Model {
  near: Level
  far: Level
  radius: number
  centre: THREE.Vector3
  switchAt: number
  reach: number
  axle?: THREE.Matrix4
  water: boolean
}
interface Instance {
  passage?: Passage
  id: number
  model: Model
  frame: THREE.Matrix4
  bounds: THREE.Sphere
  tint: THREE.Color
  wash: THREE.Color
  factor: number
  rooms: number
  closed?: boolean
  wear?: number
  phase: number
  near: boolean
  concealed?: number
}

const landmarks = new Set<ArchitectureName>([
  'church', 'churchyard', 'hammershus', 'lighthouse', 'aarsdale', 'dueodde', 'mill',
  'klippebris', 'havnekran', 'kornlager', 'nicolai', 'gudhjem', 'bagfyr',
  'vandtaarn', 'nyker', 'hasle', 'aakirke',
])
const ships = new Set<ArchitectureName>(['cutter', 'cutter2', 'sailboat', 'sailboat_open'])
// Half-diagonal of the largest shadow map plus its forward offset and padding.
const shadowRangeSquared = 160 * 160
const transition: Partial<Record<ArchitectureName, number>> = {
  church: 150, churchyard: 106, hammershus: 183, dueodde: 156, lighthouse: 133,
  mill: 138, aarsdale: 136, farm: 88, smokehouse: 92, bakery: 76, inn: 80,
  apotek: 87, boghandel: 84, radio: 81, vaerksted: 77, keramik: 76, fisk: 78,
  stadsgaard: 74, vognport: 69, altan: 72,
  klippebris: 174, havnekran: 159, kornlager: 138, bagfyr: 119, nicolai: 147, gudhjem: 144,
  pakhus: 85, baadehavn: 86, davit: 71, gods: 58, garn: 69, jolle: 79,
  varevogn: 72, lastvogn: 74, redning: 89, sildekasser: 61, landgang: 76,
  vandtaarn: 119, nyker: 124, hasle: 113, aakirke: 123,
}
const base = (import.meta.env?.BASE_URL ?? '/') + 'architecture/'
// The shopfronts and their shared daylight and lamp atlases use one layout.
// A warm browser cache must upgrade them together after a Pages deployment.
const marketAsset = (path:string) => base + path + '?street=3'

/** All variants, including the distant elevations, reference one material set. */
async function atlas(): Promise<THREE.MeshStandardNodeMaterial> {
  const loader = new THREE.TextureLoader()
  const [map, normalMap, orm, emissiveMap, rooms] = await Promise.all(
    ['Baltic', 'Courses', 'Enamel', 'Panes', 'Dusk'].map(name => loader.loadAsync(marketAsset(name + '.webp'))),
  )
  for (const texture of [map, normalMap, orm, emissiveMap, rooms]) {
    texture.flipY = false
    texture.anisotropy = texture === map ? 4 : 2
  }
  map.colorSpace = emissiveMap.colorSpace = rooms.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshStandardNodeMaterial({
    name: 'Baltic • weathered masonry, enamel and glass', vertexColors: true,
    map, normalMap, normalScale: new THREE.Vector2(.75, -.75),
    roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1,
    emissiveMap, emissive: 0xffe6b3, emissiveIntensity: .46,
    side: THREE.DoubleSide,
  })
  // All three occupancy patterns are projected onto the distant façades as
  // well as the near panes. Bind to the house coordinate, never to its slot.
  // Three can share builds across the full block at eight vertex buffers.
  // Reserve two for motion matrices, one for tint and one for wall paint
  // with the active room slot in alpha. Expand before interpolation.
  const wash = attribute('limewash','vec4')
  const slot = wash.w
  const third = step(1.4,slot)
  const occupancy = varying(vec3(slot.max(0).mul(third.oneMinus()),slot.negate().max(0),slot.mul(.25).mul(third)))
  const lit = texture(rooms).rgb.dot(occupancy).mul(twilight)
  material.emissiveNode = materialEmissive.add(vec3(1.45,.64,.20).mul(lit))
  // Enamel.r holds the inverse wall mask on both detail levels. Preserve
  // the glass, hand-painted signs, gutters and shutters across a colour change.
  // The signs of two non-negative pigments carry a temporary surface
  // state. Leave the eight vertex buffers and the room channel intact.
  material.colorNode = materialColor.rgb.mul(mix(wash.rgb.abs(),vec3(1),texture(orm).r))
  material.addEventListener('dispose',()=>rooms.dispose())
  // A row can represent a different house after a frustum or detail change.
  // Project static masonry through the prior camera from its real position.
  // Reading last frame's occupant projects the house onto a different street.
  material.positionNode = worldLocked(positionLocal)
  return material
}

function push(batch: Batch, item: Instance, matrix: THREE.Matrix4, moving: boolean) {
  const slot = batch.count++
  // -1 is the unused slot. A shutter change invalidates both detail
  // caches, even if the same building returns to its former row.
  const wear = item.wear ?? 0
  const row = item.id * 4 + wear
  const key = item.closed ? -2 - row : row
  const changed = batch.slots[slot] !== key
  if (changed) {
    batch.slots[slot] = key
    batch.mesh.setColorAt(slot, item.tint)
    const soot = 1 - wear * .113
    const { r, g, b } = item.wash
    batch.limewash.setXYZW(slot,wear & 1 ? -Math.max(.00001,r)*soot : r*soot,
      wear & 2 ? -Math.max(.00001,g)*soot : g*soot,b*soot,item.closed || wear >= 2 ? 0 : item.rooms)
    batch.colours = true
  }
  if (changed || moving) {
    batch.mesh.setMatrixAt(slot, matrix)
    batch.matrices = true
  }
}

function commit(batch: Batch) {
  const { mesh, count } = batch
  mesh.count = batch.drawn
  mesh.visible = count > 0
  if (batch.matrices) {
    mesh.instanceMatrix.clearUpdateRanges()
    mesh.instanceMatrix.addUpdateRange(0, count * 16)
    mesh.instanceMatrix.needsUpdate = true
    batch.matrices = false
  }
  if (batch.colours && mesh.instanceColor) {
    mesh.instanceColor.clearUpdateRanges()
    mesh.instanceColor.addUpdateRange(0, count * 3)
    mesh.instanceColor.needsUpdate = true
    batch.limewash.clearUpdateRanges()
    batch.limewash.addUpdateRange(0, count * 4)
    batch.limewash.needsUpdate = true
    batch.colours = false
  }
  batch.count = 0
}

/** Decode each referenced GLB once. Visibility and LOD changes compact the
 * visible matrices inside the existing buffers, without reallocating meshes.
 */
export async function loadArchitecture(
  placements: readonly ArchitecturePlacement[],
): Promise<Architecture> {
  const group = new THREE.Group()
  group.name = 'Bornholm • houses and landmarks'
  if (placements.length === 0) return { group, update() {}, dispose() {} }
  const counts = new Map<ArchitectureName, number>()
  for (const { name, frontage = name } of placements) counts.set(frontage, (counts.get(frontage) ?? 0) + 1)

  const shared = atlas()
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  // The GLBs also work separately. Reuse the same decoded maps in game.
  loader.register(() => ({ name: 'BornholmSurfaces', loadMaterial: () => shared }))
  const batches: Batch[] = []
  const shells: Batch[] = []
  const streets: THREE.InstancedMesh[] = []
  const models = new Map<ArchitectureName, Model>()
  const pack = compressedSite ? binary(base+'blocks.bin.gz').then(buildings) : undefined
  const [material, loaded] = await Promise.all([
    shared,
    Promise.all(Array.from(counts, async ([name, count]) => {
      const data = pack ? await loader.parseAsync((await pack).get(name)!,base)
        : await loader.loadAsync(marketAsset(name + '.glb'))
      return { name, count, data }
    })),
  ])

  const fronts = new Map<ArchitectureName,THREE.BufferGeometry>()
  for (const { name, data } of loaded) {
    if (!/^(house[1-6]|bakery|inn|apotek|boghandel|radio|vaerksted|keramik|fisk|stadsgaard|vognport|altan)$/.test(name)) continue
    const far = data.scenes[1].getObjectByName('far')
    if (far instanceof THREE.Mesh) fronts.set(name,far.geometry)
  }
  const glass = new StreetGlass(placements,architectureSize,fronts)
  const street = frontage(material,glass)
  for (const { name, count, data } of loaded) {
    const shop = fronts.has(name) || name==='farm'
    const make = (key: string, near: boolean): Batch => {
      const src = data.scenes[near ? 0 : 1].getObjectByName(key)
      if (!(src instanceof THREE.Mesh)) throw new Error('Missing ' + name + '/' + key)
      const mesh = new THREE.InstancedMesh(src.geometry, near && shop ? street : material, count)
      if (near && shop) streets.push(mesh)
      mesh.name = name + ' • ' + key
      mesh.count = 0
      mesh.visible = false
      mesh.frustumCulled = false
      mesh.castShadow = near
      mesh.receiveShadow = true
      // Three r188 re-uploads DynamicDrawUsage on every render pass, including
      // shadows. Versioned range updates upload only the changed, visible rows.
      mesh.instanceMatrix.setUsage(THREE.StreamDrawUsage)
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3)
      mesh.instanceColor.setUsage(THREE.StreamDrawUsage)
      const limewash = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)
      limewash.setUsage(THREE.StreamDrawUsage)
      mesh.geometry.setAttribute('limewash',limewash)
      const batch: Batch = { mesh, limewash, slots: new Int32Array(count).fill(-1), count: 0, matrices: false, colours: false, tail: [], drawn: 0, shadowCount: 0 }
      if (!near && !landmarks.has(name) && !ships.has(name) && name !== 'farm') {
        // Keep the roof's shadow when the detailed façade switches out.
        // Only a prefix of each batch fits inside the sun's shadow map.
        batch.casters = 0
        shells.push(batch)
      }
      mesh.onBeforeShadow = () => { mesh.count = batch.shadowCount }
      mesh.onAfterShadow = () => { mesh.count = batch.drawn }
      group.add(mesh)
      batches.push(batch)
      return batch
    }
    const mill = name === 'aarsdale' || name === 'mill'
    const near = { body: make('near', true), sails: mill ? make('nearSails', true) : undefined }
    const far = { body: make('far', false), sails: mill ? make('farSails', false) : undefined }
    const frame = name === 'aarsdale' ? .825 : 1
    const axle = mill
      ? new THREE.Matrix4().makeRotationX(-.118).setPosition(0, 19.04 * frame, 4.59 * frame)
      : undefined
    const geometry = near.body.mesh.geometry
    geometry.computeBoundingSphere()
    const sphere = geometry.boundingSphere!.clone()
    if (axle) sphere.union(new THREE.Sphere(new THREE.Vector3().setFromMatrixPosition(axle), 13.3 * frame))
    models.set(name, {
      near, far, axle, water: ships.has(name),
      radius: sphere.radius, centre: sphere.center, switchAt: transition[name] ?? 63,
      reach: landmarks.has(name) ? 1200 : 480,
    })
  }

  // Keep the entire mapped settlement in cells. No per-frame allocations.
  const addresses: Instance[] = []
  const cells = new Map<string, { bounds: THREE.Sphere; entries: Instance[]; reach: number }>()
  placements.forEach(({ name, frontage = name, wash = 0xffffff, x, y, z, yaw = 0, scale = 1, tint, passage }, id) => {
    const model = models.get(frontage)!
    const frame = new THREE.Matrix4().makeRotationY(yaw)
    const lot=architectureSize[name],house=architectureSize[frontage]
    const width=scale*lot[0]/house[0],depth=scale*lot[1]/house[1]
    frame.scale(new THREE.Vector3(width, scale, depth)).setPosition(x, y, z)
    const phase = ((x * .04751 + z * .0416) % 1) * Math.PI * 2
    const colour = tint === undefined ? new THREE.Color(1, 1, 1) : new THREE.Color(tint)
    if (tint === undefined && !landmarks.has(name)) colour.multiplyScalar(.971 + .052 * Math.cos(phase))
    const bounds = new THREE.Sphere(model.centre.clone().applyMatrix4(frame), model.radius * Math.max(width,scale,depth) + 1.7)
    const key = passage ? 'passage_' + id : Math.floor(x / 160) + '_' + Math.floor(z / 160)
    let cell = cells.get(key)
    if (!cell) {
      cell = { bounds: bounds.clone(), entries: [], reach: model.reach }
      if (passage) cell.bounds.radius += passage.radius
      cells.set(key, cell)
    } else {
      cell.bounds.union(bounds)
      cell.reach = Math.max(cell.reach, model.reach)
    }
    const variant = Math.floor(Math.abs(Math.cos(x * .571 + z * .093) * 95231)) % 3
    // Brightness lies in [0.39,1.25]. A sign or a two-bit exponent
    // shift distinguishes the other two patterns without losing precision.
    const brightness = .82 + .43 * Math.cos(phase * 2.4)
    const rooms = variant===0 ? brightness : variant===1 ? -brightness : 4*brightness
    const item = { id, model, passage, frame, bounds, phase, tint: colour, rooms, wash:new THREE.Color(wash),
      factor: Math.min(1.42, Math.max(.69, scale)), near: false }
    addresses.push(item)
    cell.entries.push(item)
  })
  const bins = Array.from(cells.values())
  const eye = new THREE.Vector3()
  const size = new THREE.Vector3()
  const view = new THREE.Matrix4()
  const local = new THREE.Matrix4()
  const transform = new THREE.Matrix4()
  const movement = new THREE.Matrix4()
  const frustum = new THREE.Frustum()
  const test = new THREE.Sphere()
  const wave = new THREE.Euler()
  const distant: Instance[] = []
  let disposed = false

  function update(camera: THREE.Camera, elapsedSeconds: number, distanceScale = 1, horizon = 0) {
    if (disposed) return
    const visibility = activeView(camera)
    const factor = Math.max(.15, distanceScale)
    group.updateWorldMatrix(true, false)
    camera.updateWorldMatrix(true, false)
    local.copy(group.matrixWorld).invert()
    eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(local)
    glass.update(eye)
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld)
    frustum.setFromProjectionMatrix(view, camera.coordinateSystem, camera.reversedDepth)
    for (const cell of bins) {
      if (eye.distanceToSquared(cell.bounds.center) > (Math.max(horizon, cell.reach * factor) + cell.bounds.radius + 22) ** 2) continue
      test.copy(cell.bounds).radius += 22
      if (!frustum.intersectsSphere(test)) continue
      for (const item of cell.entries) {
        const { bounds, model, frame, phase } = item
        if (item.passage) {
          const p = item.passage.sample(elapsedSeconds)
          frame.makeRotationY(p.yaw).scale(size.setScalar(item.factor)).setPosition(p.x, 0, p.z)
          bounds.center.copy(model.centre).applyMatrix4(frame)
        }
        const squared = eye.distanceToSquared(bounds.center)
        // A graphics-level change should not remove a row of houses from
        // the skyline. Maintain the cheap silhouettes until they vanish in fog.
        const reach = model.water ? model.reach * factor : Math.max(horizon, model.reach * factor)
        if (squared > (reach + bounds.radius) ** 2) continue
        const p = bounds.center
        let shadowOnly = false, focus = 0
        if (visibility) {
          const inside = frustum.intersectsSphere(bounds)
          const hidden = inside && visibility.hidden(p.x, p.y + bounds.radius, p.z, bounds.radius)
          // Demand multiple consecutive occlusions, restore immediately.
          item.concealed = hidden ? (item.concealed ?? 0) + 1 : 0
          if (!inside || item.concealed > 2) {
            if (squared > shadowRangeSquared || !visibility.casts(p, bounds.radius)) continue
            shadowOnly = !model.water && !model.axle
          }
          if (inside && squared < 330 * 330) focus = visibility.aim(p.x-eye.x,p.z-eye.z,Math.sqrt(squared))
        } else {
          test.copy(bounds).radius += squared < shadowRangeSquared ? 18 : 1
          if (!frustum.intersectsSphere(test)) continue
        }
        const threshold = model.switchAt * item.factor * factor * (item.near ? 1.075 : 1) * (1 + .21 * focus)
        item.near = squared < (threshold + bounds.radius * .4) ** 2
        const level = item.near ? model.near : model.far
        if (shadowOnly) {
          level.body.tail.push(item)
        } else if (level.body.casters !== undefined && squared > shadowRangeSquared) {
          distant.push(item)
        } else if (model.water) {
          const t = elapsedSeconds * 1.069 + phase
          wave.set(.009 * Math.sin(t * .93), 0, .017 * Math.cos(t * .831))
          movement.makeRotationFromEuler(wave).setPosition(0, .064 * Math.sin(t), 0)
          push(level.body, item, transform.multiplyMatrices(frame, movement), true)
        } else {
          push(level.body, item, frame, false)
        }
        if (level.sails && model.axle) {
          movement.makeRotationZ(-.498 - elapsedSeconds * .294)
          transform.multiplyMatrices(frame, model.axle).multiply(movement)
          push(level.sails, item, transform, true)
        }
      }
    }
    for (const batch of shells) {
      batch.casters = batch.count
      batch.mesh.castShadow = batch.count > 0 || batch.tail.length > 0
    }
    for (const item of distant) push(item.model.far.body, item, item.frame, !!item.passage)
    distant.length = 0
    for (const batch of batches) {
      batch.drawn = batch.count
      // Hidden casters are appended once and drawn only by the sun. Keep
      // the smaller far-caster prefix when the tail is empty.
      for (const item of batch.tail) push(batch, item, item.frame, false)
      batch.shadowCount = batch.tail.length ? batch.count : batch.casters ?? batch.count
      batch.tail.length = 0
      commit(batch)
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    group.removeFromParent()
    for (const { mesh } of batches) {
      mesh.dispose()
      mesh.geometry.dispose()
    }
    group.clear()
    material.map?.dispose()
    material.normalMap?.dispose()
    material.roughnessMap?.dispose()
    material.emissiveMap?.dispose()
    street.dispose()
    glass.dispose()
    material.dispose()
  }
  function shutter(address: number, closed: boolean) {
    addresses[address].closed = closed
  }
  function wear(address: number, level: number) {
    addresses[address].wear = level
  }
  function streetLayer(coat?: (base: THREE.MeshStandardNodeMaterial) => THREE.MeshStandardNodeMaterial) {
    const surface = coat ? coat(street) : street
    for (const mesh of streets) mesh.material = surface
  }
  return { group, shutter, wear, streetLayer, update, dispose }
}

