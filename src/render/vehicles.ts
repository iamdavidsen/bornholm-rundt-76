/** Bornholm Rundt 1976. Metres, +Y up, -Z forward, origin between the axles.
 * All entries of a marque share decoded geometry. A fresh instance owns its
 * suspension, cockpit, gauges, brake lights and a reference to its livery.
 */
import {binary,compressedSite} from '../assets'
import * as THREE from 'three/webgpu'
import {wetness,twilight,sunDirection,rainfall} from './lighting'
import {rollingWheel,wheelProfiles,axleSample} from './rolling'
import {brakeDrum,wishbones} from './wishbones'
import {crests,faces,clocking,instrumentPrint,sweep,wheelTrim} from './faces'
import {StopLamp} from './stopLamp'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { abs, attribute, clamp, dot, cameraViewMatrix, faceDirection, float, floor, Fn, fract, fwidth, mix, modelViewMatrix, positionPrevious, screenCoordinate,
  normalLocal, normalView, normalViewGeometry, cameraWorldMatrix, reflect, positionLocal, positionViewDirection, reference,
  smoothstep, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl'

import {coachworks,coachOrder} from './coach'
export type VehicleBody = import('../drive/spec').Body
type Original='gt'|'rs'|'rally'|'wedge'
export type VehicleQuality = 'hero' | 'rival'
type Point = [number, number, number]
interface Dimensions {
  width: number
  length: number
  height: number
  wheelbase: number
  radius: number
  track: number
  rearTrack: number
  wheels: readonly Point[]
  lamps: readonly Point[]
  exhausts: readonly Point[]
  eyes: Point
  dash: Point
}

export interface VehicleSpec extends Dimensions {
  id: number
  number: number
  driver: string
  team: string
  model: string
  body: VehicleBody
  color: string
  stripe: string
  accent: string
  teammate: number
}

export interface WheelPose {
  /** Suspension travel, spin and steering in metres, radians, radians. */
  offset: number
  spin: number
  steer: number
  /** Independent wheel speed. Zero on a locked wheel. */
  omega?: number
}

export interface VehiclePose {
  /** Cumulative forward travel in metres. Optional with individual wheels. */
  distance?: number
  /** Physical road wheel angle, positive to the right. */
  steer?: number
  /** Explicit corners, in FL, FR, RL, RR order. */
  wheels?: ReadonlyArray<WheelPose>
  pitch?: number
  roll?: number
  heave?: number
  brake?: number
  time?: number
  lights?: boolean
  speed?: number
  rpm?: number
  soil?: number
  dust?: number
  cameraDistance?: number
}

const sizes: Record<Original, Dimensions> = {
  gt: {
    width: 2.034, length: 4.5793, height: 1.2421, wheelbase: 2.5, radius: .332, track: 1.606, rearTrack: 1.598,
    wheels: [[-.803,.332,-1.25],[.803,.332,-1.25],[-.799,.332,1.25],[.799,.332,1.25]],
    lamps: [[-.64393,.53433,-2.211],[.64393,.53433,-2.211]],
    exhausts: [[-.531,.21572,2.26094],[.531,.21572,2.26094]],
    eyes: [-.348,1.026,.297], dash: [-.348,.681,-.316]
  },
  rs: {
    width: 2.045, length: 4.4329, height: 1.3658, wheelbase: 2.51, radius: .318, track: 1.566, rearTrack: 1.558,
    wheels: [[-.783,.318,-1.255],[.783,.318,-1.255],[-.779,.318,1.255],[.779,.318,1.255]],
    lamps: [[-.47229,.53329,-2.19769],[-.67729,.53329,-2.16187],[.47229,.53329,-2.19769],[.67729,.53329,-2.16187]],
    exhausts: [[-.519,.20372,2.18964],[-.376,.20372,2.20155]],
    eyes: [-.348,1.105,.189], dash: [-.348,.73164,-.424]
  },
  rally: {
    width: 1.9509, length: 4.1948, height: 1.4086, wheelbase: 2.30167, radius: .313, track: 1.49396, rearTrack: 1.48634,
    wheels: [[-.746982,.313,-1.150835],[.746982,.313,-1.150835],[-.743166,.313,1.150835],[.743166,.313,1.150835]],
    lamps: [[-.59175,.57062,-1.99546],[.59175,.57062,-1.99546],[-.29288,.507,-2.16106],[.29288,.507,-2.16106]],
    exhausts: [[-.44743,.219,2.03325],[-.30433,.219,2.04092]],
    eyes: [-.33199,1.131,.17331], dash: [-.33199,.74831,-.38881]
  },
  wedge: {
    width: 2.1048, length: 4.8571, height: 1.2244, wheelbase: 2.61, radius: .332, track: 1.69446, rearTrack: 1.68616,
    wheels: [[-.847229,.332,-1.305],[.847229,.332,-1.305],[-.843081,.332,1.305],[.843081,.332,1.305]],
    lamps: [[-.5859,.346,-2.40314],[.5859,.346,-2.40314]],
    exhausts: [[-.58176,.201,2.40216],[.58176,.201,2.40216]],
    eyes: [-.36088,.977,.31007], dash: [-.36088,.64959,-.3299]
  }
}

type Team = [string, string, Original, string, string, string, number, string, number, string]
const teams: Team[] = [
  ['Sund Racing',    'Sund Vind 6',   'gt',    '#d33017','#fef0d6','#efb555',  7,'L. Vang',     8,'K. Storm'],
  ['Skarv Racing',   'Skarv RS',      'rs',    '#14597a','#f1f3dd','#5ed6ec', 33,'E. Holm',    34,'J. Bruun'],
  ['Kile Sport',     'Varde Kile R4', 'rally', '#ffc016','#16181d','#ffefa7',  2,'M. Kofoed',   3,'O. Sand'],
  ['Islev Autoløb',  'Islev Vild 8',  'wedge', '#673398','#ff7728','#ffe89c', 15,'T. Nygaard', 16,'M. Lind'],
  ['Møller Racing',  'Sund Vind 6',   'gt',    '#065335','#e9bf65','#f8f2d2', 41,'K. Møller',  42,'N. Lund'],
  ['Ravn Rally',     'Varde Kile R4', 'rally', '#eae5d7','#cd171c','#202e3b', 19,'S. Ravn',    20,'F. Adler'],
  ['Birk Motor',     'Skarv RS',      'rs',    '#f55510','#102c55','#ffe1ae', 88,'P. Birk',    89,'A. Falk'],
  ['Sørensen Sport', 'Islev Vild 8',  'wedge', '#ce1963','#ffd9bd','#fff7df', 52,'H. Sørensen',53,'I. Rose'],
  ['Nørby Racing',   'Sund Vind 6',   'gt',    '#939b9c','#151e2c','#d12b1b',  9,'A. Nørby',   10,'C. Friis'],
  ['Bak & Co',       'Skarv RS',      'rs',    '#20adad','#eee696','#faf1d8', 24,'J. Bak',     25,'B. Madsen']
]

const original: VehicleSpec[] = Array.from({ length: 20 }, (_, id) => {
  const [team,model,body,color,stripe,accent,first,pilot,second,mate] = teams[id % 10]
  return { id, team, model, body, color, stripe, accent, teammate: (id + 10) % 20,
    number: id < 10 ? first : second, driver: id < 10 ? pilot : mate, ...sizes[body] }
})

const additions=coachOrder.flatMap((body,i)=>{
  const {team,model,color,stripe,accent,spec,numbers,drivers}=coachworks[body]
  return [0,1].map(side=>{
    const id=20+i*2+side
    return {id,team,model,body,color,stripe,accent,teammate:id^1,number:numbers[side],
      driver:drivers[side],...spec as unknown as Dimensions}
  })
})
export const VEHICLES: readonly VehicleSpec[] = original.concat(additions)

interface PackedView {
  byteOffset: number
  byteLength: number
  extensions: { EXT_meshopt_compression: {
    byteOffset: number, byteLength: number, byteStride: number,
    count: number, mode: string, filter: string
  } }
}

interface Pivot {
  at: Point
  axis: Point
  wrist: Point
}

interface MirrorFrame {
  center: Point
  right: Point
  up: Point
  size: [number, number]
  radius: number
}

interface FileInfo {
  base: number
  atlasView: number
  kind: VehicleBody
  keys: string[]
  orm: Point[]
  quantize: number
  stride: number
  widthRatio: number
  lods: Record<string, number>[]
  pivots: Record<string, Pivot>
  mirrors: MirrorFrame[]
}

interface CarGLTF {
  bufferViews: PackedView[]
  accessors: { bufferView: number }[]
  meshes: { name: string, primitives: { attributes: { POSITION: number }, indices: number }[] }[]
  extras: FileInfo
}

/** Replace subpixel heater tubes with a filtered print under the glass.
 * Only remove their triangle indices. Film wiper rigs address the original
 * vertices directly. An unfamiliar shell or pane keeps the original mesh. */
function rearHeater(info:FileInfo,trim:THREE.BufferGeometry,glass:THREE.BufferGeometry){
  const estate=info.kind==='estate'
  if(!estate&&!['gt','rs','rally','wedge','muscle','sprint'].includes(info.kind))return
  const indices=trim.index!.array as Uint16Array
  const slots=trim.getAttribute('uv1').array,y=trim.getAttribute('position').array
  const bronze=info.keys.indexOf('bronze')
  let from=-1,to=-1
  for(let k=0;k<indices.length;k+=3){
    const i=indices[k]
    if((slots[2*i]>>13)+(slots[2*i+1]>>13)*8!==bronze||y[3*i+1]<.79)continue
    if(from<0)from=k
    else if(k!==to)return
    to=k+3
  }
  if(to-from!==(estate?1260:1332)*3)return

  // Recover the studio glass lattice after meshopt vertex reordering.
  // Across each row, edges run almost parallel to the local X axis.
  const p=glass.getAttribute('position'),n=glass.getAttribute('normal')
  const mask=glass.getAttribute('surface'),uv=glass.getAttribute('uv')
  const rear=(i:number)=>mask.getW(i)===0&&p.getZ(i)>.1&&Math.abs(n.getX(i))<.27
  const yz=(i:number,j:number)=>(p.getY(i)-p.getY(j))**2+(p.getZ(i)-p.getZ(j))**2
  const right=new Uint16Array(p.count),hasLeft=new Uint8Array(p.count)
  const faces=glass.index!.array
  for(let k=0;k<faces.length;k+=3){
    let a=faces[k],b=faces[k+1]
    if(!rear(a))continue
    const c=faces[k+2],ab=yz(a,b),bc=yz(b,c),ca=yz(c,a)
    if(bc<ab&&bc<ca)a=c
    else if(ca<ab)b=c
    if(p.getX(a)>p.getX(b)){const x=a;a=b;b=x}
    if(p.getX(a)===p.getX(b)||(right[a]&&right[a]!==b+1))return
    right[a]=b+1
    hasLeft[b]=1
  }
  const rows:number[]=[],grid:number[]=[]
  for(let i=0;i<p.count;i++)if(rear(i)&&!hasLeft[i])rows.push(i)
  if(rows.length!==17)return
  rows.sort((a,b)=>p.getY(a)-p.getY(b))
  for(const start of rows){
    const prev=grid.length
    for(let i=start;i>=0;i=right[i]-1){
      if(grid.length-prev>=43)return
      grid.push(i)
    }
    if(grid.length-prev!==43)return
  }
  const lo=estate?.143:.137,hi=estate?.828:.855,qMax=estate?.92:.935
  const pitch=Math.sqrt(yz(grid[21],grid[16*43+21]))*(hi-lo)/8
  const gauge=(estate?.00186:.0017)/pitch
  if(!(gauge>0&&gauge<.047))return
  // Only the windscreen uses sweep UVs. Reuse this channel in the back
  // and store diameter / pitch in the unused mask range below lamp caps.
  for(let k=0;k<grid.length;k++){
    const t=Math.floor(k/43)/16,q=k%43/21-1
    uv.setXY(grid[k],.5+.4*q/qMax,(3+8*(t-lo)/(hi-lo))/14)
    mask.setW(grid[k],gauge*3)
  }
  indices.copyWithin(from,to)
  trim.setIndex(new THREE.BufferAttribute(indices.subarray(0,indices.length-(to-from)),1))
}

// Position the original raised lettering of the steering-wheel boss.
// Keep cap sharpness and thickness by moving whole cross sections.
function monogram(g:THREE.BufferGeometry,info:FileInfo){
  const mark=crests[info.kind]
  if(!mark||!info.pivots.steering?.axis)return
  const key=info.keys.indexOf('ivory')
  const bars=mark.length===6
  const s=bars?[[-15,-12],[-7,12],[-4,-12],[4,12],[7,-12],[15,12]]:
    [[12,12],[-9,12],[-14,6],[-9,1],[9,-1],[13,-6],[8,-12],[-12,-12]]
  const p=g.getAttribute('position'),n=g.getAttribute('normal'),slots=g.getAttribute('uv1').array
  const axis=new THREE.Vector3().fromArray(info.pivots.steering.axis).normalize()
  const up=new THREE.Vector3(1,0,0).cross(axis),v=new THREE.Vector3()
  const direction=(path:number[][],j:number)=>{
    const a=path[bars?j-j%2:Math.max(0,j-1)]
    const b=path[bars?j-j%2+1:Math.min(7,j+1)]
    return Math.atan2(b[1]-a[1],b[0]-a[0])
  }
  const rings:number[][]=s.map(()=>[])
  for(let i=0;i<p.count;i++){
    if((slots[2*i]>>13)+(slots[2*i+1]>>13)*8!==key)continue
    v.fromBufferAttribute(p,i)
    if(v.lengthSq()>.033**2)continue
    let best=4.4,k=-1
    for(let j=0;j<s.length;j++){
      const d=Math.hypot(v.x*1000-s[j][0],v.dot(up)*1000-s[j][1])
      if(d<best){best=d;k=j}
    }
    if(k>=0)rings[k].push(i)
  }
  // Unrecognised logos retain their original mesh and normals.
  const sides=(j:number)=>bars?21:(j===0||j===7?14:7)
  if(rings.some((r,j)=>r.length!==sides(j)))return
  const at=(xy:number[])=>up.clone().multiplyScalar(xy[1]*.001).setX(xy[0]*.001)
  for(const [j,ring] of rings.entries()){
    const angle=direction(s,j)-direction(mark,j),a=at(s[j]),b=at(mark[j])
    if(bars){
      a.setScalar(0)
      for(const i of ring)a.add(v.fromBufferAttribute(p,i))
      a.divideScalar(ring.length).projectOnPlane(axis)
    }
    for(const i of ring){
      v.fromBufferAttribute(p,i).sub(a).applyAxisAngle(axis,angle).add(b)
      p.setXYZ(i,v.x,v.y,v.z)
      v.fromBufferAttribute(n,i).applyAxisAngle(axis,angle)
      n.setXYZ(i,v.x,v.y,v.z)
    }
  }
}

// The rim, cuff, marker tape and column can share the same film colour.
// Offset only the steering assembly's UVs, retaining each team's own inks,
// stitching, irregular wear, warm and cold metals from the original atlas.
function dressWheel(g:THREE.BufferGeometry,info:FileInfo){
  const dress=wheelTrim[info.kind]
  if(!dress||!info.pivots.steering?.axis)return
  const p=g.getAttribute('position'),ink=g.getAttribute('uv'),slots=g.getAttribute('uv1').array
  const axis=new THREE.Vector3().fromArray(info.pivots.steering.axis).normalize()
  const v=new THREE.Vector3()
  const [grip,spoke,button,marker]=dress.map(k=>info.keys.indexOf(k))
  const metal=info.keys.indexOf('alloy')
  for(let i=0;i<p.count;i++){
    const slot=(slots[2*i]>>13)+(slots[2*i+1]>>13)*8
    const name=info.keys[slot]
    let variant=-1
    if(name==='leather'||name==='hide'||name==='alloy'||name==='graphite'){
      v.fromBufferAttribute(p,i)
      const depth=Math.abs(axis.dot(v))
      const radialSq=v.lengthSq()-depth*depth
      if(depth<.034&&radialSq>.032**2){
        if(name==='alloy'||name==='graphite')variant=spoke
        else if(radialSq>.13**2)variant=grip
      }
    }else if(name==='blue'||name==='red')variant=button
    else if(name==='belt')variant=marker
    if(variant<0)continue
    ink.setXY(i,(1568+64*(variant%8))/2048,(1568+64*(variant>>3))/2048)
    // Keep enamel clearcoat on the badge and cloth on the index tape.
    if(name!=='belt'&&name!=='red'&&name!=='blue'){
      // Anodised black uses the same brushed substrate as bright metal.
      if(variant===spoke&&dress[1]==='graphite'&&metal>=0)variant=metal
      slots[i*2]=8192*(variant%8)+4096
      slots[i*2+1]=8192*(variant>>3)+4096
    }
  }
}

// The nine punched holes in a wheel spoke are shallow black cylinders
// in the film. Fold the side walls into a narrow countersink around each
// dark centre. Reuse their split cap vertices, indices and original print.
function drilledSpokes(g:THREE.BufferGeometry,info:FileInfo){
  const black=info.keys.indexOf('black'),lip=info.keys.indexOf('instrumenttrim')
  if(black<0||lip<0||!info.pivots.steering?.axis)return
  const p=g.getAttribute('position'),n=g.getAttribute('normal'),ink=g.getAttribute('uv')
  const slots=g.getAttribute('uv1').array,tint=g.getAttribute('color')
  const axis=new THREE.Vector3().fromArray(info.pivots.steering.axis).normalize().negate()
  const cap=new Map<string,number>(),sides:number[]=[]
  const point=(i:number)=>p.getX(i)+','+p.getY(i)+','+p.getZ(i)
  const axial=(i:number)=>n.getX(i)*axis.x+n.getY(i)*axis.y+n.getZ(i)*axis.z
  for(let i=0;i<p.count;i++){
    if((slots[i*2]>>13)+(slots[i*2+1]>>13)*8!==black)continue
    const radius=Math.hypot(p.getX(i),p.getY(i),p.getZ(i))
    if(radius<.053||radius>.146)continue
    const facing=Math.abs(axial(i))
    if(facing>.97)cap.set(point(i),i)
    if(facing<.12)sides.push(i)
  }
  // Smooth rim, shaft and gloves have no matching split. Leave a new
  // wheel untouched unless both caps of every 12-sided hole are present.
  const rings=sides.filter(i=>cap.has(point(i)))
  if(rings.length!==9*12*2||rings.filter(i=>axial(cap.get(point(i))!)>0).length!==9*12)return
  const a=new THREE.Vector3(),v=new THREE.Vector3()
  for(const i of rings){
    const j=cap.get(point(i))!,front=axial(j)>0
    a.fromBufferAttribute(n,i)
    // Tuck the rear disk inside the dark centre, behind the new lip.
    v.fromBufferAttribute(p,i).addScaledVector(a,front?-.00069:-.00247)
    if(!front)v.addScaledVector(axis,.003)
    p.setXYZ(j,v.x,v.y,v.z)
    if(!front)v.fromBufferAttribute(p,i).addScaledVector(a,.00051).addScaledVector(axis,.00484)
    p.setXYZ(i,v.x,v.y,v.z)
    v.copy(axis).addScaledVector(a,front?-1.17:-.24).normalize()
    n.setXYZ(i,v.x,v.y,v.z)
    const value=front?.098:.394
    tint.setXYZ(i,value,value,value)
    ink.setXY(i,(1568+64*(lip%8))/2048,(1568+64*(lip>>3))/2048)
    slots[i*2]=8192*(lip%8)+4096
    slots[i*2+1]=8192*(lip>>3)+4096
  }
}

/** Read the narrow GLB profile written by tools/vehicle/compile.mjs.
 * No general-purpose scene loader or second Three renderer is needed. Only
 * the requested detail level is unpacked, shared by every matching car.
 */
class BodyLibrary {
  readonly info: FileInfo
  private readonly file: CarGLTF
  private readonly binary: number
  private readonly meshes = new Map<number, THREE.BufferGeometry>()

  constructor(private readonly data: ArrayBuffer) {
    const view = new DataView(data)
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== data.byteLength) throw Error('Invalid vehicle GLB')
    const length = view.getUint32(12, true)
    this.file = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)))
    this.binary = 28 + length
    this.info = this.file.extras
    if (this.info.stride !== 28 || !this.info.quantize) throw Error('Unsupported vehicle vertex format')
  }

  private read(accessor: number) {
    const view = this.file.bufferViews[this.file.accessors[accessor].bufferView]
    const ext = view.extensions.EXT_meshopt_compression
    const raw = new Uint8Array(ext.count * ext.byteStride)
    const source = new Uint8Array(this.data, this.binary + ext.byteOffset, ext.byteLength)
    MeshoptDecoder.decodeGltfBuffer(raw, ext.count, ext.byteStride, source, ext.mode, ext.filter)
    return raw
  }

  atlas(): Blob {
    const v = this.file.bufferViews[this.info.atlasView]
    const start = this.binary + v.byteOffset
    return new Blob([this.data.slice(start, start + v.byteLength)], { type: 'image/webp' })
  }

  geometry(index: number) {
    const previous = this.meshes.get(index)
    if (previous) return previous
    const source = this.file.meshes[index]
    const primitive = source.primitives[0]
    const stream = this.read(primitive.attributes.POSITION)
    const triangles = this.read(primitive.indices)
    const size = this.info.stride
    const count = stream.byteLength / size
    const input = new DataView(stream.buffer, stream.byteOffset, stream.byteLength)
    const positions = new Float32Array(count * 3)
    const normals = new Float32Array(count * 3)
    const uv = new Uint16Array(count * 2)
    const slots = new Uint16Array(count * 2)
    const color = new Uint8Array(count * 3)
    const surface = Object.values(this.info.lods[0]).includes(index) ? new Uint8Array(count * 4) : undefined
    for (let i=0; i<count; i++) {
      const row = i * size
      for (let j=0; j<3; j++) {
        positions[i*3+j] = input.getInt16(row + j*2, true) / this.info.quantize
        normals[i*3+j] = input.getInt16(row + 8 + j*2, true) / 32752
        color[i*3+j] = stream[row+20+j]
      }
      for (let j=0; j<2; j++) {
        uv[i*2+j] = input.getUint16(row + 16 + j*2, true)
        slots[i*2+j] = input.getUint16(row + 24 + j*2, true)
      }
      if(surface){
        surface[4*i]=stream[row+6]
        surface[4*i+1]=stream[row+7]
        surface[4*i+2]=stream[row+14]
        surface[4*i+3]=stream[row+15]
      }
    }
    const {body,glass,wheel,tach,speedo,steering}=this.info.lods[0]
    if(index===tach||index===speedo){
      // A film needle can reduce to a triangle with just the left corner
      // of the tip. Centre that corner on the spindle and leave quads alone.
      const hot=this.info.keys.indexOf('hot')
      let marked=0,tip=-1
      for(let i=0;i<count;i++){
        if((slots[2*i]>>13)+(slots[2*i+1]>>13)*8!==hot)continue
        marked++
        if(positions[3*i+1]>.05)tip=i
      }
      if(marked===3&&tip>=0)positions[3*tip]=0
    }
    const geometry = new THREE.BufferGeometry()
    geometry.name = this.info.kind + '/' + source.name
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3, true))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true))
    geometry.setAttribute('uv1', new THREE.BufferAttribute(slots, 2, true))
    if(surface)geometry.setAttribute('surface',new THREE.BufferAttribute(surface,4,true))
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(triangles.buffer), 1))
    if(index===steering){
      drilledSpokes(geometry,this.info)
      monogram(geometry,this.info)
      dressWheel(geometry,this.info)
    }
    if(this.info.kind==='dune'||this.info.kind==='pickup'){
      const spec=VEHICLES[this.info.base]
      if(index===body)wishbones(geometry,this.info.keys,spec)
      if(index===wheel)brakeDrum(geometry,this.info.keys,spec.radius)
    }
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    this.meshes.set(index, geometry)
    if(index===body||index===glass){
      const shell=this.meshes.get(body),pane=this.meshes.get(glass)
      if(shell&&pane)rearHeater(this.info,shell,pane)
    }
    return geometry
  }
}

const libraries = new Map<VehicleBody, Promise<BodyLibrary>>()
const basePath = (import.meta.env?.BASE_URL ?? '/') + 'cars/'

async function request(name: string) {
  const r = await fetch(basePath + name)
  if (!r.ok) throw Error('Cannot load ' + name + ' (' + r.status + ')')
  return r
}

function library(key: VehicleBody) {
  let load = libraries.get(key)
  if (!load) {
    load = Promise.all([binary(basePath+key+(compressedSite?'.glb.gz':'.glb')), MeshoptDecoder.ready])
      .then(([data])=>new BodyLibrary(data))
      .catch(error=>{ libraries.delete(key); throw error })
    libraries.set(key, load)
  }
  return load
}

// Cache encoded colours, never the large ImageBitmaps from previous
// selections. The 22 alternative team WebPs total less than 13 MB.
const liveries=new Map<number,Promise<Blob>>()
function sheet(id:number,lib:BodyLibrary){
  if(id===lib.info.base)return lib.atlas()
  let loading=liveries.get(id)
  if(!loading){
    loading=request(String(id).padStart(2,'0')+'.webp').then(r=>r.blob())
      .catch(e=>{liveries.delete(id);throw e})
    liveries.set(id,loading)
  }
  return loading
}

/** Use the time spent reading a race card. No speculative GPU textures,
 * and a failed fetch can retry normally if the driver starts the race. */
export function prepareGrid(ids:number[],player:number){
  const device=navigator as Navigator&{connection?:{saveData?:boolean}}
  if(device.connection?.saveData)return
  for(const id of ids)if(id!==player){
    void library(VEHICLES[id].body).then(lib=>sheet(id,lib)).catch(()=>{})
  }
}

async function makeMap(info: VehicleSpec, lib: BodyLibrary, quality: VehicleQuality) {
  const image = await sheet(info.id,lib)
  const size = quality === 'hero' ? 3072 : 896
  const pixels = await createImageBitmap(image, {
    premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    resizeWidth: size, resizeHeight: size, resizeQuality: 'high'
  })
  const map = new THREE.Texture(pixels)
  map.name = info.driver + ' / race ' + info.number
  map.colorSpace = THREE.SRGBColorSpace
  map.flipY = false
  map.anisotropy = quality === 'hero' ? 12 : 4
  map.needsUpdate = true
  return map
}

// These fields come from the offline film shaders. They are data textures,
// shared across the full roster and requested only by the player/show car.
const channels=['lacquer','spray','stitch','sweep','prisms','lathe','gauges','beads'] as const
type Fields = Record<typeof channels[number],THREE.Texture>
let fields: Promise<Fields> | undefined
let deposits:Promise<THREE.Texture>|undefined
async function dataMap(key:string){
  const raw=await (await request(key+'.webp')).blob()
  const image=await createImageBitmap(raw,{premultiplyAlpha:'none',colorSpaceConversion:'none'})
  const map=new THREE.Texture(image)
  map.name='Sund / '+key
  map.flipY=false
  map.anisotropy=4
  if(!['sweep','prisms','gauges'].includes(key))map.wrapS=map.wrapT=THREE.RepeatWrapping
  map.needsUpdate=true
  return map
}
function finishMaps() {
  if(fields)return fields
  fields=Promise.all(channels.map(async key=>[key,await dataMap(key)] as const))
    .then(pairs=>Object.fromEntries(pairs) as Fields).catch(error=>{fields=undefined;throw error})
  return fields
}

interface PaintRef {
  key: string
  users: number
  map: Promise<THREE.Texture>
}
const paints = new Map<string, PaintRef>()
function borrow(spec: VehicleSpec, lib: BodyLibrary, quality: VehicleQuality): PaintRef {
  const key = quality + spec.id
  let entry = paints.get(key)
  if (!entry) {
    const map = makeMap(spec,lib,quality).catch(error=>{ paints.delete(key); throw error })
    entry = { key, users: 0, map }
    paints.set(key,entry)
  }
  entry.users++
  return entry
}

function release(entry: PaintRef) {
  if (--entry.users === 0) {
    if(paints.get(entry.key)===entry)paints.delete(entry.key)
    entry.map.then(map=>{
      const pixels = map.image as ImageBitmap
      map.dispose()
      pixels.close()
    }).catch(()=>{})
  }
}

/** Let the first traffic car join the shader warmup. Share the bitmap
 * with the fleet even when the island finishes loading before the paint. */
export function prepareArrival(id:number){
  const spec=VEHICLES[id]
  const loading=library(spec.body).then(lib=>{
    const ref=borrow(spec,lib,'rival')
    // A speculative failure may be retried by loadVehicle.
    void ref.map.catch(()=>{})
    return ref
  }).catch(()=>undefined)
  return ()=>{void loading.then(ref=>{if(ref)release(ref)})}
}

function lookup(name:string, size=8) {
  const data = new Uint8Array(size*size*4)
  const texture = new THREE.DataTexture(data,size,size,THREE.RGBAFormat,THREE.UnsignedByteType)
  texture.name = name
  texture.channel = 1
  texture.minFilter = texture.magFilter = size===8 ? THREE.NearestFilter : THREE.LinearFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  for (let i=3;i<data.length;i+=4) data[i]=255
  return texture
}

function paintTable(info:FileInfo,spec:VehicleSpec,hero:boolean) {
  const table = lookup(spec.team+' / enamel')
  const d = table.image.data as Uint8Array
  for (const [i,v] of info.orm.entries()) {
    d.set(v,i*4)
    // The alpha slot already distinguishes bare cage steel. Reserve its
    // midpoint for the two primary enamel slots in the player's lookup.
    // The separate stripe, badge, blue and helmet slots retain their ink.
    if(info.keys[i]==='cage') d[i*4+3]=0
    if(info.keys[i]==='paint'||info.keys[i]==='bodyprint'){
      if(hero)d[i*4+3]=128
      if(spec.id%10===8)d[i*4+2]=139
    }
  }
  return table
}

/** The bulbs are emissive slots in the normal vehicle draw. The table
 * changes only when the brake pedal or headlamp switch actually moves. */
class Lamps {
  plate=0
  readonly stop=new StopLamp()
  readonly texture = lookup('Headlamps and stop lights',64)
  private lastBrake = -1
  private lastSwitch = false
  private readonly yellow: boolean
  private readonly slots = new Map<string,number>()
  constructor(info:FileInfo) {
    info.keys.forEach((key,i)=>this.slots.set(key,32*(i%8)+2048*Math.floor(i/8)))
    this.yellow = info.kind==='rs'||info.kind==='rally'
    this.set('amber',.093,.025,.002)
    this.set('hot',.55,.055,.004)
    this.update(false,0)
  }
  private set(key:string,r:number,g:number,b:number) {
    const start=this.slots.get(key)
    if (start===undefined) return
    const d=this.texture.image.data as Uint8Array
    for (let y=0;y<8;y++) for (let x=0;x<8;x++) {
      const i=start+4*x+256*y
      const radius=.10*((x-3.5)**2+(y-3.5)**2)
      const glow=key==='beam' ? .054+.94*Math.exp(-4.4*radius)+.066*(x%2)
        : key==='brake' ? .152+.74*Math.exp(-1.73*radius)+.091*(y%2) : 1
      d[i]=Math.round(255*r*glow)
      d[i+1]=Math.round(255*g*glow)
      d[i+2]=Math.round(255*b*glow)
    }
  }
  update(on:boolean,brake:number,time?:number,source?:object) {
    const level=this.stop.sample(brake,time,source)
    if (level===this.lastBrake && on===this.lastSwitch) return
    this.lastSwitch=on
    this.plate=on?1:0
    this.lastBrake=level
    const rear = (on ? .212 : .010) + .604*level
    this.set('brake',rear,(.012+.016*level)*rear,.003*rear)
    this.set('ruby',.432*rear,.008*rear,.003*rear)
    const v=on ? .98 : .008
    this.set('beam',v,v*(this.yellow ? .49 : .795),v*(this.yellow ? .076 : .552))
    this.set('reflector',.072*v,v*(this.yellow ? .036 : .061),v*(this.yellow ? .009 : .036))
    this.set('instruments',on ? .004 : 0,on ? .003 : 0,0)
    this.texture.needsUpdate=true
  }
}

/** The four film inputs are the coverage, dry fraction and measured half
 * wheelbase and body length. Both body LODs use the same local projection,
 * independent of the paint atlas and its seams. The fan starts at the back
 * of each tyre, rises along the sills and wraps up the rear panel. */
function roadLayer(tile:THREE.Texture,state:THREE.Node<'vec4'>){
  const p=positionLocal
  const flank=smoothstep(.43,.88,abs(p.x))
  const tail=smoothstep(.61,.96,p.z.div(state.w))
  const fan=(d:THREE.Node<'float'>)=>smoothstep(-.23,.37,d).mul(smoothstep(.46,2.1,d).oneMinus())
  const jet=fan(p.z.add(state.z)).add(fan(p.z.sub(state.z))).mul(flank)
  const side=vec2(p.z.mul(.455).add(p.x.mul(.37)),p.y.mul(.606).sub(p.x.mul(.043)))
  const top=vec2(p.z.mul(.455),p.x.mul(.606))
  const thrown=mix(texture(tile,side),texture(tile,top),smoothstep(.48,.86,abs(normalLocal.y)))
  const dry=state.y.mul(wetness.mul(.44).oneMinus())
  const y=p.y.sub(jet.mul(.155)).sub(tail.mul(.215)).sub(thrown.r.sub(.42).mul(.39))
  const high=smoothstep(.21,1.18,y).oneMinus()
  const low=smoothstep(-.12,.62,y).oneMinus()
  const cloud=low.mul(1.08).add(high.mul(.158)).mul(thrown.r.mul(1.79).add(.11))
    .mul(dry.mul(.13).add(.87))
  const spit=thrown.g.mul(2.24).add(thrown.b.mul(.51)).mul(high.mul(.95).add(.05))
  const amount=cloud.add(spit).mul(state.x).min(.966)
  const pigment=mix(vec3(.092,.054,.029),vec3(.397,.298,.186),dry)
  const colour=pigment.mul(thrown.r.mul(.86).add(.69).sub(thrown.g.mul(.32)).add(thrown.b.mul(.35)))
  const roughness=thrown.r.mul(.139).add(.34).add(dry.mul(.35))
  return {amount,colour,roughness}
}
type Coating=ReturnType<typeof roadLayer>

// The WebP's upper alpha range is the coverage of the original silk screen.
// Apply lacquer to the exposed pigment before road film, grit and rain.
// Material graphs and the full-resolution sheets stay shared by all crews.
const originalEnamel=new THREE.Vector4(0,0,0,0)
function refinishing(ink:THREE.Node<'vec4'>,table:THREE.Node<'vec4'>){
  const dye=reference('userData.enamel','vec4',null)
  const decal=ink.a.sub(.502).mul(2.01).saturate()
  const primary=step(.25,abs(table.a.sub(.5))).oneMinus()
  const layer=decal.oneMinus().mul(primary).mul(abs(dye.w).min(1))
  const satin=dye.w.negate().max(0).mul(layer).mul(wetness.mul(.79).oneMinus())
  const metallic=dye.w.sub(1).max(0)
  return {decal,layer,satin,metallic,pigment:mix(ink.rgb,dye.rgb,layer)}
}

/** Use one graph for every rival. Geometry selects the UV set through
 * the texture channel (paint 0, lookup 1). The material still owns its
 * own lamps and the active mesh supplies the driver's exact livery and
 * surface wear, including during the separate rear-camera pass. */
function gridSurface(tile:THREE.Texture,hero:boolean){
  const road=roadLayer(tile,reference('userData.race.coating','vec4',null))
  const table=reference('userData.race.table','texture',null) as unknown as THREE.Node<'vec4'>
  const paint=reference('userData.race.paint','texture',null) as unknown as THREE.Node<'vec4'>
  const body=step(.93,table.r)
  const dirty=body.mul(road.amount)
  const wet=body.mul(wetness)
  const coat=hero?refinishing(paint,table):undefined
  const base=(coat?.pigment??paint.rgb).mul(wet.mul(.075).oneMinus())
  const metal=table.b.add(body.mul(.062))
  const polish=wet.mul(-.054).add(.134).add(dirty.mul(.288))
  const clear=table.r.mul(dirty.mul(.9).oneMinus())
  const hash=fract(fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715))).mul(52.982))
  return {
    colorNode:mix(base,road.colour,dirty),
    metalnessNode:(coat?mix(metal,coat.metallic.mul(.431).add(.091),coat.layer):metal).mul(dirty.oneMinus()),
    roughnessNode:mix((coat?table.g.add(coat.satin.mul(.228)):table.g).mul(wet.mul(.32).oneMinus()),road.roughness,dirty),
    clearcoatNode:coat?clear.mul(coat.satin.mul(.35).oneMinus()):clear,
    clearcoatRoughnessNode:coat?polish.add(coat.satin.mul(.244)):polish,
    maskNode:hash.greaterThanEqual(reference('userData.race.cutoff','float',null))
  }
}
let sharedGrid:ReturnType<typeof gridSurface>|undefined
let sharedHeroGrid:ReturnType<typeof gridSurface>|undefined

/** Hero finishes share the two UV sets, bind-space weather masks and
 * ray-baked cavity shading. The final coating is evaluated in car space,
 * so orange peel, brake dust and glove grain follow every moving part. */
function finishMaterials(fields:Fields,road:Coating) {
  const panel=(name:string)=>new THREE.MeshPhysicalNodeMaterial({
    name,clearcoat:1,roughness:1,metalness:1,side:THREE.DoubleSide
  })
  const masks=attribute('surface','vec4')
  const colour=attribute('color','vec3')
  const ao=colour.r
  const p=positionLocal
  // Skewed local projection is continuous over print seams, hood and flanks.
  const sheet=vec2(p.x.add(p.z.mul(.834)),p.y.sub(p.z.mul(.671)).add(p.x.mul(.108)))
  const ink=reference('userData.race.paint','texture',null) as unknown as THREE.Node<'vec4'>
  const table=reference('userData.race.table','texture',null) as unknown as THREE.Node<'vec4'>
  const bulb=(reference('userData.race.lamps.texture','texture',null) as unknown as THREE.Node<'vec4'>).rgb
  const peel=texture(fields.lacquer,sheet.mul(1.39))
  const grain=texture(fields.lacquer,sheet.mul(4.37))
  const wake=texture(fields.spray,sheet.mul(.776))
  const grit=wake.g.mul(1.82).add(wake.r.mul(.46)).add(.033)
  const dirt=grit.mul(masks.r).mul(.81).saturate()
  const speck=wake.b.mul(masks.g).mul(1.43).saturate()
  const soot=masks.b.mul(.667).add(wake.a.sub(.063).mul(masks.g)).max(0).saturate()
  const flake=grain.b.sub(.32).mul(.84).add(peel.b.sub(.32).mul(.32))
  const delta=peel.rg.sub(.5).add(grain.rg.sub(.5).mul(.83))
  const bump=modelViewMatrix.mul(vec4(delta.x,delta.y,delta.x.sub(delta.y).mul(.49),0)).xyz

  // Rounded drops and trails cling to the car rather than the camera.
  // Lift the stored tangential gradient into object space, then take only
  // its tangential component at the panel. Mips flatten sub-pixel drops.
  const beadSpace=p.div(1.115)
  const pair=normalLocal.mul(normalLocal)
  const bias=pair.mul(pair).mul(pair)
  const axes=bias.div(bias.x.add(bias.y).add(bias.z).max(.001))
  const bx=texture(fields.beads,beadSpace.zy),by=texture(fields.beads,beadSpace.xz)
  const bz=texture(fields.beads,beadSpace.xy)
  const px=bx.rg.sub(128/255).mul(axes.x),py=by.rg.sub(128/255).mul(axes.y)
  const pz=bz.rg.sub(128/255).mul(axes.z)
  const local=vec3(py.x.add(pz.x),px.y.add(pz.y),px.x.add(py.y))
  const gradient=modelViewMatrix.mul(vec4(local,0)).xyz
  const dew=gradient.sub(normalView.mul(gradient.dot(normalView))).mul(wetness)
  const drops=vec3(bx.a,by.a,bz.a).dot(axes).mul(wetness)
  const dome=vec3(bx.b,by.b,bz.b).dot(axes).mul(wetness)

  // Two specular lobes separate the coloured metal flakes from the polished
  // clear layer. The screen print sits under that coat and hides the flakes.
  const enamel=panel('Stove enamel / hand-laid numbers')
  const {decal,pigment,layer,satin,metallic}=refinishing(ink,table)
  const age=dirt.mul(.67).add(speck.mul(.9)).add(soot.mul(.53)).saturate()
  const grainGain=mix(float(.21),metallic.mul(.427).add(.053),layer)
  const paint=pigment.mul(flake.mul(grainGain).add(.977))
  const film=mix(paint,vec3(.132,.093,.055),dirt.mul(.404))
  const pitted=mix(film,vec3(.356,.301,.214),speck.mul(.57))
  const exposed=mix(pitted,vec3(.013,.011,.009),soot.mul(.72))
  enamel.colorNode=mix(exposed,road.colour,road.amount).mul(ao.mul(.55).add(.45))
    .mul(float(1).sub(wetness.mul(.075)).sub(drops.mul(.48)).add(dome.mul(.214)))
  // The unprinted metallic flanks catch a second, broader reflection
  // under the clear coat. Water already smooths the exposed surface.
  const lustre=decal.oneMinus().mul(age.oneMinus()).mul(wetness.mul(.57).oneMinus())
  enamel.aoNode=ao.mul(smoothstep(.13,.82,p.y).mul(.297).add(.654))
  // A liquid top film closes the pores of dry satin. Metal flakes instead
  // scatter under the smooth clear coat, keeping its highlight sharp.
  const substrate=mix(table.b.add(.092),metallic.mul(.452).add(.034),layer)
  enamel.metalnessNode=substrate.add(lustre.mul(.114)).add(flake.mul(.19)).sub(decal.mul(.17)).sub(age.mul(.13))
    .saturate().mul(road.amount.oneMinus())
  const baseRough=clamp(peel.b.mul(.083).add(.163).sub(lustre.mul(.031)).add(decal.mul(.041)).add(age.mul(.237))
    .add(satin.mul(.243)).add(layer.mul(metallic).mul(.052)),.135,.66)
  enamel.roughnessNode=mix(baseRough.mul(wetness.mul(.19).oneMinus()),road.roughness,road.amount)
  enamel.clearcoatNode=float(1).sub(decal.mul(.096)).sub(age.mul(.58)).mul(road.amount.mul(.9).oneMinus()).mul(satin.mul(.35).oneMinus())
  enamel.clearcoatRoughnessNode=peel.a.mul(.092).add(.068).sub(lustre.mul(.023)).add(age.mul(.207)).add(decal.mul(.023))
    .add(satin.mul(.287)).mul(float(1).sub(wetness.mul(.29)).sub(drops.mul(.22))).add(road.amount.mul(.288)).max(.046)
  enamel.normalNode=normalView.add(bump.mul(.028)).add(dew.mul(.51)).normalize()
  enamel.clearcoatNormalNode=normalView.add(bump.mul(.013)).add(dew.mul(1.92)).normalize()
  enamel.iorNode=lustre.mul(road.amount.oneMinus()).mul(.257).add(1.58)

  // Turned metal and plated trim share a pass. Only the wheel mesh has the
  // radial coordinate and ferrous dust mask. The exhaust has a distinct
  // dark throat and blueing at the rolled edge.
  const trim=panel('Plated metalwork / tyres')
  const wheel=step(.24,masks.a)
  const rubber=step(.78,masks.a)
  const radial=texture(fields.lathe,vec2(p.z.negate(),p.y).div(.72).add(.5))
  const heat=masks.b.mul(wheel.mul(.66).add(.24)).saturate()
  const oxidation=heat.mul(radial.g.mul(.58).add(.48))
  const powder=dirt.mul(.61).add(oxidation.mul(.56)).saturate()
  const shine=radial.r.sub(.50).mul(wheel).mul(.27).add(flake.mul(.17)).add(.976)
  const iron=mix(ink.rgb.mul(shine),vec3(.121,.138,.158),heat.mul(.24).mul(table.b))
  const spent=mix(iron,vec3(.043,.029,.018),powder.mul(.63))
  const sootLine=step(.002,masks.b).oneMinus()
  const plating=mix(spent,vec3(.0013,.0012,.001),sootLine)
  const crust=road.amount.mul(wheel.oneMinus()).mul(.65)
  trim.colorNode=mix(plating,road.colour,crust).mul(ao.mul(.73).add(.27))
    .mul(wetness.mul(rubber).mul(.29).oneMinus())
  // Number-plate light. Read just the printed plate, preserving its black
  // lacquer, pale lettering and chrome rim. The chassis can pitch or yaw.
  const plate=step(.752,uv().y).mul(step(uv().y,.840)).mul(step(.497,uv().x))
    .mul(step(1.84,p.z)).mul(step(abs(p.x),.262)).mul(step(.48,p.y)).mul(step(p.y,.648))
  const spread=float(1).sub(abs(abs(p.x).sub(.123)).mul(2.42)).saturate()
  trim.emissiveNode=ink.rgb.mul(vec3(.84,.72,.56)).mul(plate).mul(reference('userData.race.lamps.plate','float',null)).mul(spread)
    .mul(twilight.mul(.82).add(.08))
  trim.aoNode=ao
  trim.metalnessNode=table.b.mul(powder.mul(-.17).add(1)).mul(crust.oneMinus())
  const turned=clamp(table.g.add(peel.a.sub(.5).mul(.083)).add(powder.mul(.147))
    .add(radial.b.sub(.4).mul(rubber).mul(.18)),.103,.94).mul(wetness.mul(rubber).mul(.36).oneMinus())
  trim.roughnessNode=mix(turned,road.roughness,crust)
  trim.clearcoatNode=table.r.mul(.89)
  trim.clearcoatRoughnessNode=peel.a.mul(.125).add(.075)
  trim.normalNode=normalView.add(bump.mul(rubber.mul(.061).add(.023))).normalize()

  // The lens coordinates were calibrated against the actual reflectors.
  // A prismatic stop lamp returns light differently to a fluted headlamp.
  const optics=panel('Pressed glass / reflector bowls')
  const lampUV=fract(uv(1).mul(8)).sub(.5).div(.787).add(.5)
  const lens=texture(fields.prisms,lampUV)
  const cell=texture(fields.prisms,fract(vec2(p.x,p.y).mul(3.9).add(.5))).b
  const forward=step(.52,masks.a)
  const beam=step(.83,masks.a)
  const shineThrough=mix(cell.mul(.94).add(.41),lens.a.mul(.85).add(.33),forward)
  optics.colorNode=ink.rgb.mul(shineThrough).mul(ao.mul(.47).add(.53))
  optics.aoNode=ao
  optics.metalnessNode=table.b
  optics.roughnessNode=mix(cell.mul(.101).add(.116),lens.g.mul(.146).add(.104),forward)
  optics.clearcoatNode=float(.98)
  optics.clearcoatRoughnessNode=grain.a.mul(.069).add(.059)
  const stamped=mix(cell,lens.g,forward).sub(.485)
  const relief=modelViewMatrix.mul(vec4(stamped,stamped.mul(.71),0,0)).xyz
  optics.normalNode=normalView.add(relief.mul(.36)).normalize()
  optics.clearcoatNormalNode=normalView.add(relief.mul(.068)).normalize()
  const luminous=mix(cell.mul(cell).mul(3.12).add(.48),
    lens.r.mul(beam.mul(2.72).add(1.23)).add(.147),forward)
  optics.emissiveNode=bulb.mul(luminous).mul(4.42)

  // A lightly dusted laminated screen, a copper heater grid and much
  // thinner covers on the signal lamps. No refraction render target.
  const glass=panel('Laminated screens / lens caps')
  glass.transparent=true
  glass.depthWrite=false
  glass.forceSinglePass=true
  glass.metalness=.42
  const facing=abs(normalViewGeometry.dot(positionViewDirection)).saturate()
  const edge=facing.oneMinus().pow(2.15)
  const front=step(.53,masks.a).mul(step(.84,masks.a).oneMinus())
  const cap=step(.15,masks.a).mul(step(.53,masks.a).oneMinus()).add(step(.84,masks.a))
  const sweep=texture(fields.sweep,uv())
  const dirtOnPane=wake.r.mul(.24).add(wake.g.mul(.88)).add(wake.b).add(.03)
    .mul(mix(float(.49),sweep.r.mul(.81).add(.112),front)).add(sweep.g.mul(front).mul(.099)).saturate()
  const outside=step(0,faceDirection)
  const alpha=edge.mul(.502).add(.315).add(dirtOnPane.mul(.37)).mul(outside.mul(.75).add(.25))
  const unswept=mix(float(1),sweep.r.mul(.923).add(.077),front).mul(outside)
  const flecks=road.amount.mul(unswept).mul(cap.oneMinus())
  // Thin outer panes blend over the real interior. Alpha attenuates
  // both Fresnel reflections as well as tint, losing the bright sky.
  // Restore their combined return in the specular lobe (~8% head-on).
  // Keep the driver side, lamp covers and caked dirt on the old path.
  const pane=outside.mul(cap.oneMinus()).mul(flecks.oneMinus())
  const tint=alpha.sub(pane.mul(edge.oneMinus()).mul(dirtOnPane.oneMinus()).mul(.085))
  const veil=mix(tint,edge.mul(.34).add(.094),cap).add(drops.mul(unswept).mul(.68))
    .add(flecks.mul(.81)).saturate()
  // A line narrower than one pixel shares its coverage between two
  // adjacent samples. Wider wires resolve both edges independently.
  // Keep the print behind the tint, water and reflections.
  const row=uv().y.mul(14).sub(3),span=fwidth(row).max(.0001)
  const gap=abs(row.sub(clamp(floor(row.add(.5)),0,8)))
  const wire=masks.a.div(facing.max(.35).mul(3).mul(span))
  const radius=wire.max(1).add(1).mul(.5)
  const coverage=radius.sub(gap.div(span)).saturate().mul(wire.min(1))
  const ends=smoothstep(.392,.405,abs(uv().x.sub(.5))).oneMinus()
  const under=coverage.mul(ends).mul(smoothstep(.34,.58,span).oneMinus())
    .mul(pane).mul(front.oneMinus()).mul(veil.oneMinus())
  const opacity=veil.add(under),copper=under.div(opacity)
  glass.opacityNode=opacity
  const clear=pane.mul(veil.oneMinus()).mul(wetness.mul(.58).oneMinus())
  // A direct solar return already saturates the film. Keep the
  // compensation in the sky and trees, away from that tiny glint.
  const key=cameraViewMatrix.mul(vec4(sunDirection,0)).xyz
  const glint=dot(key,positionViewDirection.negate().reflect(normalViewGeometry))
  glass.specularColorNode=vec3(1).add(clear.mul(11.2).mul(smoothstep(.964,.998,glint).oneMinus()))
    .mul(copper.oneMinus())
  const washed=mix(mix(colour,vec3(.174,.132,.093),dirtOnPane.mul(.35)),road.colour,flecks)
  glass.colorNode=mix(washed,vec3(.32,.122,.034),copper)
  glass.roughnessNode=peel.a.mul(.068).add(.046).add(dirtOnPane.mul(.185)).add(flecks.mul(.32))
  glass.clearcoatRoughnessNode=grain.a.mul(.048).add(.051).add(dirtOnPane.mul(.107))
  glass.normalNode=normalView.add(bump.mul(.0067)).add(dew.mul(unswept).mul(.68)).normalize()
  glass.clearcoatNormalNode=normalView.add(bump.mul(.0031)).add(dew.mul(unswept).mul(1.53)).normalize()

  // Light bounced off the dashboard and warm dial markings keeps the
  // instruments readable in deep shade. The visor retains its dark coat.
  const cabin=panel('Hide, twill and instrument panel')
  const cloth=texture(fields.stitch,sheet.mul(5.88))
  const hide=masks.x, twill=masks.y, dials=masks.z, markings=masks.w
  const weave=cloth.b.sub(.485).mul(hide).add(cloth.r.sub(.49).mul(twill))
  const detail=uv().mul(2048).sub(vec2(4,1540)).div(vec2(1016,504))
  const face=vec2(fract(detail.x.mul(2)),detail.y.mul(2).sub(1))
  const dial=texture(fields.gauges,face)
  const metalDial=step(.5,detail.y).mul(dials)
  const inside=reference('userData.race.cockpit','float',null)
  const printInk=reference('userData.race.instruments','texture',null) as unknown as THREE.Node<'vec4'>
  const lettering=mix(ink.rgb,printInk.rgb,metalDial.mul(inside))
  const ring=dial.r.sub(.47).mul(metalDial)
  const fabric=lettering.mul(weave.mul(.57).add(ring.mul(.81)).add(.98))
  // Daylight reaches the upper rear cross-brace through the hatch.
  // Its low baked visibility should not blacken the alloy twice.
  const brace=table.a.oneMinus().mul(smoothstep(.16,.53,p.z)).mul(smoothstep(.34,.61,p.y))
  // At eye level the cavity bake on a deeply inset spoke can be .14.
  // Don't multiply the window fill by that same dark value twice.
  const lining=inside.mul(markings.oneMinus())
  const alloy=step(.6,table.b).mul(table.a)
  const surface=ao.oneMinus().mul(lining).mul(hide.mul(.26).add(twill.mul(.15)).add(alloy.mul(.44)))
  cabin.colorNode=fabric.mul(mix(ao.mul(.76).add(.24),ao.mul(.64).add(2.12),brace).add(surface))
  cabin.aoNode=mix(ao.mul(.68).add(.32),ao.mul(.39).add(.61),brace).add(surface.mul(.79))
  cabin.metalnessNode=table.b
  cabin.roughnessNode=clamp(table.g.sub(weave.mul(.26)).add(ring.mul(.18)).add(cloth.a.sub(.5).mul(.064)),.113,.87)
  cabin.clearcoatNode=table.r.mul(.807).add(hide.mul(lining).mul(.124)).add(metalDial.mul(inside).mul(.19))
  cabin.clearcoatRoughnessNode=peel.a.mul(.081).add(.118)
  const wrinkle=modelViewMatrix.mul(vec4(weave,cloth.g.sub(.5).mul(twill).sub(weave.mul(.82)),0,0)).xyz
  cabin.normalNode=normalView.add(wrinkle.mul(.247)).normalize()
  const hot=lettering.r.mul(.9).add(.12).mul(dials)
  const bounce=hide.mul(.108).add(twill.mul(.044)).add(markings.mul(.137)).add(hot.mul(.21))
  // A soft horizon seen in curved chrome and a grazing return on the
  // grain of the driving gloves. Work in world axes so turning the head
  // doesn't rotate the light source. Rain scatters the direct component.
  const day=twilight.oneMinus()
  const ray=cameraWorldMatrix.mul(vec4(reflect(positionViewDirection.negate(),normalView),0)).xyz
  const slit=smoothstep(.02,.23,ray.y).mul(smoothstep(.51,.89,ray.y).oneMinus())
  const gleam=smoothstep(.87,.997,dot(ray,sunDirection)).mul(day).mul(rainfall.x.oneMinus())
  const shade=mix(vec3(.074,.131,.233),vec3(.76,.802,.865),day)
  const returned=shade.mul(slit.add(.208)).add(vec3(1,.771,.493).mul(gleam))
  const sheen=hide.mul(edge.mul(.065).add(.015)).add(twill.mul(.009)).add(alloy.mul(.216))
  const sideLight=returned.mul(sheen).add(fabric.mul(shade).mul(hide.mul(.16).add(twill.mul(.051))))
    .mul(ao.mul(.66).add(.34)).mul(lining)

  // The bulbs sit behind the silk-screened numbers on the dial.
  // Blue in the film's detail texture stores the bulb falloff behind the scale.
  const panelLight=reference('userData.race.lamps.plate','float',null).mul(twilight.mul(.82).add(.18))
  const glow=reference('userData.race.dialLight','vec3',null).mul(panelLight)
  const spill=glow.mul(hide.mul(.005).add(alloy.mul(.041))).mul(lining).mul(twilight)
  const print=lettering.mul(glow).mul(.37).mul(dials)
  const halo=glow.mul(dial.b).mul(.126)
  // Glancing sky behind the spun bezel, held below the printed divisions.
  const domeX=face.x.sub(.34)
  const lensBand=smoothstep(.205,.452,face.y.add(domeX.mul(domeX).mul(.46))).oneMinus()
  const cover=shade.mul(lensBand.mul(.026).add(dial.g.mul(.026)))
  const scale=cover.add(halo).mul(metalDial).mul(lettering.r.oneMinus())
  const emission=bulb.mul(3.96).mul(inside.mul(dials).oneMinus())
  cabin.emissiveNode=emission.add(fabric.mul(vec3(1,.928,.754)).mul(bounce))
    .add(sideLight).add(spill).add(print.add(scale).mul(inside))
  return {enamel,trim,optics,glass,cabin}
}

type Finish=ReturnType<typeof finishMaterials>
let sharedFinish:Finish|undefined

/** Reuse the film shaders on every garage model. As on the race grid,
 * paint and lamp data come from the current mesh. Clone material state
 * so each car retains its own environment, visibility and lifetime. */
function heroFinish(fields:Fields,tile:THREE.Texture):Finish {
  const panel=sharedFinish??=finishMaterials(fields,roadLayer(tile,reference('userData.race.coating','vec4',null)))
  return {enamel:panel.enamel.clone(),trim:panel.trim.clone(),optics:panel.optics.clone(),
    glass:panel.glass.clone(),cabin:panel.cabin.clone()}
}

const xyz = (v: Point) => new THREE.Vector3().fromArray(v)

/** A single extra draw for the panoramic centre mirror and both wing
 * mirrors. The film frames supply the exact lens centres and orientations. */
function rearGlass(frames: MirrorFrame[]) {
  const positions: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = []
  for (const [part, frame] of frames.entries()) {
    const [w,h] = frame.size
    const radius = frame.radius
    const origin = xyz(frame.center), right = xyz(frame.right), up = xyz(frame.up)
    const span = part === 0 ? 1 : (w / h) / 3.75
    const start = part === 2 ? span : 1
    const first = positions.length / 3
    const point = (x:number,y:number,brightness:number) => {
      const p=origin.clone().addScaledVector(right,x).addScaledVector(up,y)
      positions.push(p.x,p.y,p.z)
      // Three's WebGPU renderer exposes render-target (0,0) at top left.
      uv.push(start-(x/w+.5)*span,.5-y/h)
      colors.push(.91*brightness,.964*brightness,brightness)
    }
    point(0,0,.98)
    for(let i=0;i<4;i++) {
      const x=(i===0||i===3?1:-1)*(.5*w-radius)
      const y=(i<2?1:-1)*(.5*h-radius)
      for(let j=0;j<=8;j++) {
        const a=(i+j/8)*Math.PI*.5
        point(x+radius*Math.cos(a),y+radius*Math.sin(a),.774)
      }
    }
    const end=positions.length/3
    for(let j=first+1;j<end;j++) indices.push(first,j,j+1===end ? first+1 : j+1)
  }
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2))
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  geometry.setIndex(indices)
  return geometry
}

/** Keep the cuff on its glove while the elbow stays put. Stretch the sleeve
 * only along its resting axis. Its width remains constant during a turn. */
class Sleeve {
  private readonly origin: THREE.Vector3
  private readonly neutral: THREE.Vector3
  private readonly arm: THREE.Vector3
  private readonly delta = new THREE.Vector3()
  private readonly rotation = new THREE.Quaternion()
  private readonly stretch = new THREE.Matrix4()
  private readonly length: number
  constructor(private readonly mesh: THREE.Mesh, pivot: Pivot, center: THREE.Vector3) {
    this.origin = xyz(pivot.at)
    this.neutral = xyz(pivot.wrist).sub(center)
    this.arm = xyz(pivot.wrist).sub(this.origin)
    this.length = this.arm.length()
    this.arm.normalize()
    mesh.matrixAutoUpdate = false
  }
  update(center: THREE.Vector3, angle: THREE.Quaternion) {
    const v = this.delta.copy(this.neutral).applyQuaternion(angle).add(center).sub(this.origin)
    const s = v.length()/this.length - 1
    this.rotation.setFromUnitVectors(this.arm,v.normalize())
    const {x,y,z}=this.arm
    this.stretch.set(
      1+s*x*x,s*x*y,s*x*z,0, s*y*x,1+s*y*y,s*y*z,0,
      s*z*x,s*z*y,1+s*z*z,0, 0,0,0,1
    )
    this.mesh.matrix.makeRotationFromQuaternion(this.rotation).multiply(this.stretch).setPosition(this.origin)
    this.mesh.matrixWorldNeedsUpdate = true
  }
}

class Dashboard {
  range={rpm:10000,kmh:300}
  clock=0
  private readonly center: THREE.Vector3
  private readonly steeringAxis: THREE.Vector3
  private readonly dialAxis: THREE.Vector3
  private readonly sleeves: Sleeve[]
  constructor(private readonly parts: Record<string,THREE.Mesh>, info:FileInfo) {
    const p=info.pivots
    this.center=xyz(p.steering.at)
    this.steeringAxis=xyz(p.steering.axis).normalize()
    this.dialAxis=xyz(p.tach.axis).normalize()
    this.sleeves=['sleeveL','sleeveR'].map(id=>new Sleeve(parts[id],p[id],this.center))
  }
  camera(inside:boolean) {
    this.parts.helmet.visible=!inside
    this.parts.glass.visible=!inside
    this.parts.tach.visible=this.parts.speedo.visible=inside
  }
  update(steer:number,brake:number,rpm:number,speed:number) {
    const q=this.parts.steering.quaternion
    q.setFromAxisAngle(this.steeringAxis,Math.atan(steer*10.4)*.68)
    for (const sleeve of this.sleeves) sleeve.update(this.center,q)
    this.parts.helmet.rotation.set(.05*brake,-.64*steer,-.075*steer,'YXZ')
    this.parts.tach.quaternion.setFromAxisAngle(this.dialAxis,(THREE.MathUtils.clamp(rpm/this.range.rpm,0,1)-.5)*sweep+this.clock)
    this.parts.speedo.quaternion.setFromAxisAngle(this.dialAxis,(THREE.MathUtils.clamp(Math.abs(speed)*3.6/this.range.kmh,0,1)-.5)*sweep)
  }
}

type Corner = { steer: THREE.Group, axle: THREE.Group }
const distances=[13,36,96]

/** The chassis transform belongs to the driving simulation. All visual
 * suspension, wheel and dashboard motion lives below that transform. */
export class VehicleVisual {
  readonly root=new THREE.Group()
  readonly body=new THREE.Group()
  readonly wheels: Corner[]
  private readonly levels=new Map<number,THREE.Group>()
  private readonly wheelSets=new Map<number,THREE.Mesh[]>()
  private readonly material: THREE.MeshPhysicalNodeMaterial
  private readonly glazing: THREE.MeshPhysicalMaterial
  private readonly race:{
    cockpit:number,dialLight:THREE.Vector3,instruments:THREE.Texture,lamps:Lamps,
    paint:THREE.Texture,table:THREE.Texture,coating:THREE.Vector4,cutoff:number,wheel:THREE.Material['userData']
  }
  private readonly coating=new THREE.Vector4()
  private travelRig?:{stroke:THREE.Vector4,previous:THREE.Vector4}
  private readonly enamel=new THREE.Vector4(0,0,0,0)
  private readonly finish?: Finish
  private readonly rolling: ReturnType<typeof rollingWheel>
  private readonly orm: THREE.DataTexture
  private readonly bulbs: Lamps
  private readonly nearest: number
  private dashboard?: Dashboard
  private mirror?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private current=-1
  private cameraDistance=0
  private inside=false
  private released=false
  private steer=0
  private travel=0
  private rpm=1100
  private speed=0
  private brake=0
  private lights=false

  /** Use loadVehicle() to acquire the shared mesh and texture data. */
  constructor(readonly spec: VehicleSpec, readonly quality: VehicleQuality, private readonly lib: BodyLibrary,
    private readonly paint: PaintRef, readonly livery: THREE.Texture, profiles: THREE.Texture, tile:THREE.Texture, fields?: Fields) {
    this.nearest=quality==='hero'?0:1
    this.root.name=spec.model+' #'+spec.number+' · '+spec.driver
    this.root.userData.vehicle=spec.id
    this.body.name='Sprung chassis'
    this.body.rotation.order='YXZ'
    this.root.add(this.body)
    this.bulbs=new Lamps(lib.info)
    this.orm=paintTable(lib.info,spec,quality==='hero')
    this.coating.set(0,0,spec.wheelbase*.5,spec.length*.5)
    if(fields)this.finish=heroFinish(fields,tile)
    this.rolling=rollingWheel(spec.body,lib.info.keys,profiles,this.finish?.trim)
    this.race={
      cockpit:0,dialLight:faces[spec.body].lamp,instruments:this.livery,lamps:this.bulbs,
      paint:this.livery,table:this.orm,coating:this.coating,cutoff:0,wheel:this.rolling.userData
    }
    this.material=new THREE.MeshPhysicalNodeMaterial({
      name:this.root.name+' / paint and trim',clearcoat:1,metalness:1,roughness:1,
      emissive:0xffffff,emissiveMap:this.bulbs.texture,emissiveIntensity:4.15,
      vertexColors:true,side:THREE.DoubleSide
    })
    const {maskNode,...surface}=quality==='hero'
      ? sharedHeroGrid??=gridSurface(tile,true)
      : sharedGrid??=gridSurface(tile,false)
    Object.assign(this.material,surface)
    if(quality==='rival')this.material.maskNode=this.rolling.maskNode=maskNode
    this.glazing=new THREE.MeshPhysicalMaterial({
      name:'Laminated windshield',color:0xffffff,vertexColors:true,
      transparent:true,opacity:.372,depthWrite:false,forceSinglePass:true,
      metalness:.39,roughness:.127,clearcoat:.87,clearcoatRoughness:.112,
      side:THREE.DoubleSide
    })
    this.wheels=spec.wheels.map((at,i)=>{
      const steer=new THREE.Group(),axle=new THREE.Group()
      steer.name=['FL','FR','RL','RR'][i]
      axle.name='Rolling axle'
      steer.position.fromArray(at)
      // Steering is about the kingpin on the sprung chassis. The rolling
      // axle inherits this pivot as well as the body's pitch and bank.
      this.body.add(steer)
      steer.add(axle)
      return { steer,axle }
    })
    this.select(this.nearest)
    this.update({})
  }

  fraction(opacity:number){
    this.race.cutoff=1-opacity
    this.glazing.opacity=.372*opacity
  }
  get lod() {return this.current}
  get cockpit() {return this.inside}
  get lampsOn() {return this.lights}
  get stopLight() {return this.bulbs.stop.level}

  /** Body colour in sRGB. Omitting it restores the crew's original lacquer.
   * A single mesh-local uniform follows every LOD, independent of livery
   * cache and material lifetime. Its fourth component encodes the finish. */
  setEnamel(hex?:number,finish:'gloss'|'satin'|'metallic'='gloss'){
    if(this.quality!=='hero'||this.released)return
    if(hex===undefined||!Number.isInteger(hex)||hex<0||hex>0xffffff){
      this.enamel.set(0,0,0,0)
      return
    }
    const color=new THREE.Color(hex)
    this.enamel.set(color.r,color.g,color.b,finish==='satin'?-1:finish==='metallic'?2:1)
  }

  /** The rain rig animates only this driver's highest-detail screen trim.
   * Position buffers from the body library are shared with team-mates. */
  get windshieldTrim() {return this.levels.get(0)?.getObjectByName('body') as THREE.Mesh|undefined}

  /** Single-draw Road body with the same paint and live lamp atlas. The
   * rear camera owns its own material, the vehicle owns the maps
   * and shared geometry. This never changes the forward view's LOD. */
  rearModel(){
    const body=this.lib.geometry(this.lib.info.lods[2].body)
    const surface=this.material.clone()
    surface.envMap=null
    surface.envMapIntensity=.78
    surface.emissiveIntensity=3.12
    const model=new THREE.Mesh(body,surface)
    model.name='Following '+this.root.name
    model.userData.race=this.race
    model.userData.enamel=this.enamel
    model.matrixAutoUpdate=false
    return model
  }

  private build(level:number) {
    const group=new THREE.Group()
    group.name=['Detail','Grid','Road','Distance'][level]
    const parts: Record<string, THREE.Mesh>={}
    const info=this.lib.info
    const show=level===0 ? this.finish : undefined
    for (const [part,index] of Object.entries(info.lods[level])) {
      const geometry=this.lib.geometry(index)
      if (part==='wheel') {
        const set=this.wheels.map(({axle},i)=>{
          const rim=new THREE.Mesh(geometry,level===this.nearest?this.rolling:this.material)
          rim.name='Wheel'
          rim.userData.race=this.race
          rim.userData.enamel=originalEnamel
          rim.userData.roll=new THREE.Vector3(0,1,0)
          if (i%2===0) rim.rotation.y=Math.PI
          if (i>=2) rim.scale.x=info.widthRatio
          rim.castShadow=rim.receiveShadow=true
          axle.add(rim)
          return rim
        })
        this.wheelSets.set(level,set)
        continue
      }
      const finish=show ? part==='glass' ? show.glass : part==='enamel' ? show.enamel :
        part==='optics' ? show.optics : part==='body' ? show.trim : show.cabin :
        part==='glass' ? this.glazing : this.material
      const mesh=new THREE.Mesh(geometry,finish)
      if(show&&part==='body'&&geometry.hasAttribute('stroke')){
        // Lift with the same corner samples in the main, shadow and velocity passes.
        mesh.userData.links=this.travelRig={stroke:new THREE.Vector4(0,0,0,0),previous:new THREE.Vector4(0,0,0,0)}
        const weight=attribute('stroke','vec4')
        const point=(key:string)=>positionLocal.add(vec3(0,dot(weight,reference('userData.links.'+key,'vec4',null)),0))
        show.trim.positionNode=Fn(()=>{
          positionPrevious.assign(point('previous'))
          return point('stroke')
        })()
      }
      mesh.name=part
      mesh.userData.race=this.race
      mesh.userData.enamel=this.enamel
      const center=info.pivots[part]?.at
      if (center)mesh.position.fromArray(center)
      // The exterior already encloses the cabin. Exclude its tiny fittings
      // from the island shadow map to avoid striping the dashboard.
      mesh.castShadow=part==='body'||part==='enamel'
      mesh.receiveShadow=part!=='glass'
      group.add(mesh)
      parts[part]=mesh
    }
    if(level===0) {
      this.dashboard=new Dashboard(parts,info)
      this.dashboard.camera(this.inside)
    }
    this.body.add(group)
    this.levels.set(level,group)
  }

  private select(level:number) {
    if (this.current===level) return
    if (!this.levels.has(level)) this.build(level)
    for (const [i,group] of this.levels) group.visible=i===level
    for (const [i,set] of this.wheelSets) for (const wheel of set) wheel.visible=i===level
    for (const corner of this.wheels) corner.steer.visible=level<2
    this.current=level
  }

  private choose() {
    if (this.inside) return this.select(0)
    let next=Math.max(this.current,this.nearest)
    while(next<3 && this.cameraDistance>distances[next]*1.09) next++
    while(next>this.nearest && this.cameraDistance<distances[next-1]*.91) next--
    this.select(next)
  }

  /** Driver-eye camera. Use spec.eyes in the sprung body's local space.
   * The shell and original dark visor are removed from the viewing path. */
  setCockpit(enabled:boolean) {
    if (this.inside===enabled) return
    this.inside=enabled
    this.race.cockpit=enabled?1:0
    this.choose()
    if (this.mirror) this.mirror.visible=enabled
    if(enabled&&this.finish&&this.dashboard&&this.race.instruments===this.livery){
      const texture=instrumentPrint(this.spec)
      if(texture){
        this.race.instruments=texture
        this.dashboard.range=faces[this.spec.body]
        this.dashboard.clock=clocking(this.spec.body)
      }
    }
    this.dashboard?.camera(enabled)
    this.dashboard?.update(this.steer,this.brake,this.rpm,this.speed)
  }

  /** Use a caller-owned local PMREM. A null texture restores scene lighting. */
  setEnvironment(texture:THREE.Texture | null, intensity=1) {
    if (this.released) return
    const panels=this.finish ? [...Object.values(this.finish),this.rolling] : [this.material,this.glazing,this.rolling]
    for (const surface of panels) {
      if (surface.envMap!==texture) {
        surface.envMap=texture
        surface.needsUpdate=true
      }
      surface.envMapIntensity=texture ? intensity : 1
    }
  }

  /** Supply a caller-owned unflipped render target, looking down local +Z.
   * Recommended projection is 15:4, vertical FOV 21 degrees. The eye is at
   * [0, .86*height, .46*length] with a slight downward pitch. Hide the
   * player root while drawing this pass to avoid a texture feedback loop.
   * Passing null restores the static film reflection without a second pass. */
  setMirror(texture:THREE.Texture | null) {
    if (!texture) {
      if (this.mirror) {
        this.mirror.removeFromParent()
        this.mirror.geometry.dispose()
        this.mirror.material.dispose()
        this.mirror=undefined
      }
      return
    }
    if (this.released) return
    if (this.mirror) {
      if (this.mirror.material.map!==texture) {
        this.mirror.material.map=texture
        this.mirror.material.needsUpdate=true
      }
      return
    }
    const material = new THREE.MeshBasicMaterial({
      map:texture,vertexColors:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      fog:false
    })
    this.mirror=new THREE.Mesh(rearGlass(this.lib.info.mirrors),material)
    this.mirror.name='Live rear view'
    this.mirror.visible=this.inside
    this.body.add(this.mirror)
  }

  update(pose:VehiclePose) {
    if (this.released) return
    if (pose.cameraDistance!==undefined) {
      this.cameraDistance=pose.cameraDistance
      this.choose()
    }
    const corners=pose.wheels
    this.steer=pose.steer??(corners?.length===4?(corners[0].steer+corners[1].steer)*.5:this.steer)
    this.travel=pose.distance??this.travel
    this.speed=pose.speed??this.speed
    this.brake=pose.brake??this.brake
    this.lights=pose.lights??this.lights
    this.rpm=pose.rpm??this.rpm
    this.coating.x=pose.soil??this.coating.x
    this.coating.y=pose.dust??this.coating.y
    this.glazing.roughness=.127-.048*wetness.value
    this.glazing.clearcoatRoughness=.112-.042*wetness.value
    this.body.position.y=pose.heave??this.body.position.y
    this.body.rotation.x=pose.pitch??this.body.rotation.x
    this.body.rotation.z=pose.roll??this.body.rotation.z
    this.bulbs.update(this.lights,this.brake,pose.time,corners)
    if (this.current<2) {
      if(this.travelRig)this.travelRig.previous.copy(this.travelRig.stroke)
      const set=this.wheelSets.get(this.current)!
      for (let i=0;i<4;i++) {
        const {steer,axle}=this.wheels[i]
        const q=corners?.[i]
        // Suspension extends along the local strut, never along world Y.
        // Leave the two axle coordinates at the original surveyed pivots.
        steer.position.y=this.spec.wheels[i][1]+(q?.offset??0)
        this.travelRig?.stroke.setComponent(i,q?.offset??0)
        steer.rotation.y=-(q?.steer??(i<2?this.steer:0))
        const spin=q?.spin??(-this.travel/this.spec.radius)
        axleSample(set[i].userData.roll,i%2?1:-1,spin-axle.rotation.x,q?.omega??0)
        axle.rotation.x=spin
      }
    }
    if (this.current===0) this.dashboard?.update(this.steer,this.brake,this.rpm,this.speed)
  }

  /** Keep shared vehicle libraries available for other drivers and restarts. */
  dispose() {
    if (this.released) return
    this.released=true
    this.setMirror(null)
    this.root.removeFromParent()
    this.root.clear()
    this.material.dispose()
    this.glazing.dispose()
    this.rolling.dispose()
    if(this.finish) for(const material of Object.values(this.finish))material.dispose()
    if(this.race.instruments!==this.livery)this.race.instruments.dispose()
    this.bulbs.texture.dispose()
    this.orm.dispose()
    release(this.paint)
  }
}

export async function loadVehicle(id:number, quality:VehicleQuality='hero'): Promise<VehicleVisual> {
  const spec = VEHICLES[id]
  if (!Number.isInteger(id) || !spec) throw RangeError('Select a registered Bornholm Rundt entrant.')
  const lib=await library(spec.body)
  const ref=borrow(spec,lib,quality)
  try {
    const tile=deposits??=dataMap('soiling').catch(error=>{deposits=undefined;throw error})
    const [paint,profiles,coating,fields]=await Promise.all([ref.map,wheelProfiles(basePath),tile,quality==='hero'?finishMaps():undefined])
    return new VehicleVisual(spec,quality,lib,ref,paint,profiles,coating,fields)
  } catch (error) {
    release(ref)
    throw error
  }
}
