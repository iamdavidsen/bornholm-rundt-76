import * as T from 'three/webgpu'
import {smoothstep,uniform,vec2} from 'three/tsl'

/** One island, one lighting rig. Elevation stays positive even at dusk,
 * where the broad skylight is the key and the sun disc is below the water.
 * The CPU uses the same vector for tree culling as the ocean shader. */
const summer=new T.Vector3(.74,.47,-.66).normalize()
function bearing(azimuth:number,altitude:number){
  const u=T.MathUtils.degToRad(azimuth),v=T.MathUtils.degToRad(altitude)
  return new T.Vector3(Math.sin(u)*Math.cos(v),Math.sin(v),-Math.cos(u)*Math.cos(v))
}
export const SUN=summer.clone()
export const sunDirection=uniform(SUN)
export const twilight=uniform(0)
export const wetness=uniform(0)
// Current shower and simulation seconds. A road may stay glossy for a
// long time after the last drop, without any surface disturbance.
export const rainfall=uniform(new T.Vector2())
// World centre and aperture radius for long-distance wet-surface reflections.
export const eclipse=uniform(new T.Vector4(0,0,0,0))
// Lens scatter is independent of headlamp brightness. The urban night
// lights bloom more through humid air than in dry, clear weather.
export const halation=uniform(0)
export let airWater=0
export const lakeLight=uniform(new T.Vector3(1,1,1))
export const lakeSparkle=uniform(new T.Vector3(1,.82,.59))

type RGB=[number,number,number]
export type Hour={
  direction:T.Vector3, key:number, power:number, sky:number, ground:number, fill:number, env:number,
  shadow:number, softness:number, fog:number,water:number,probe:number,
  horizon:RGB,cloud:RGB,ambient:RGB,veil:RGB,halo:RGB,glow:number,band:RGB,
  haze:RGB,sunHaze:RGB,air:number,mie:number,waterLight:RGB,sparkle:RGB,groundLight:RGB,
  fogNear:number, fogFar:number, skyHeight:number
}
export const lightHours:readonly Hour[]=[
  {
    direction:summer,key:0xffe8c5,power:5.2,sky:0xdaeaff,ground:0xffdfb6,fill:.652,env:.639,
    shadow:1,softness:2.35,fog:0xc3d3de,water:0x397288,probe:1,
    horizon:[.704,.821,.91],cloud:[2.66,2.72,2.44],ambient:[.031,.035,.038],
    veil:[.365,.218,.088],halo:[1,.722,.41],glow:1,band:[0,0,0],
    haze:[.437,.563,.642],sunHaze:[.386,.22,.076],air:.000383,mie:.000387,
    waterLight:[1,1,1],sparkle:[1,.817,.579],groundLight:[1,1,1],
    fogNear:-.047,fogFar:.186,skyHeight:Math.asin(summer.y)
  },
  {
    direction:bearing(55,10.6),key:0xffb875,power:6.16,sky:0xcbdfff,ground:0xffcf9e,fill:.764,env:.53,
    shadow:.98,softness:2.75,fog:0xe9bf92,water:0x41667a,probe:.94,
    horizon:[.69,.494,.331],cloud:[2.58,1.764,1.255],ambient:[.046,.048,.067],
    veil:[1.041,.41,.091],halo:[2.32,1.055,.279],glow:1.47,band:[.664,.167,.032],
    haze:[.449,.47,.506],sunHaze:[.815,.328,.084],air:.000465,mie:.000878,
    waterLight:[.94,.859,.753],sparkle:[1.74,.827,.259],groundLight:[.757,.591,.465],
    fogNear:-.066,fogFar:.118,skyHeight:T.MathUtils.degToRad(10.6)
  },
  {
    direction:bearing(-44,19),key:0xa1c6ff,power:1.32,sky:0x9ec2ff,ground:0xa7a0bc,fill:1.144,env:.368,
    shadow:.51,softness:3.64,fog:0x7d92b2,water:0x243f61,probe:.896,
    horizon:[.185,.251,.388],cloud:[.522,.823,1.566],ambient:[.011,.019,.041],
    veil:[.371,.136,.061],halo:[0,0,0],glow:0,band:[.557,.139,.058],
    haze:[.129,.198,.321],sunHaze:[.205,.067,.048],air:.00072,mie:.000387,
    waterLight:[.349,.513,.785],sparkle:[.059,.081,.121],groundLight:[.279,.353,.527],
    fogNear:-.069,fogFar:.124,skyHeight:Math.asin(summer.y)
  }
]
let active=lightHours[0],summerMix=1,revision=0,lastSync=-10
const shift=uniform(new T.Vector3(0,0,5000))
const skyTurn=new T.Quaternion(),tilt=new T.Quaternion()
const side=new T.Vector3(),accent=new T.Color()
const lastKey=new T.Vector3()
let lastPower=0,lastAir=0,lastHumidity=0
export function skyUV(uv:T.Node<'vec2'>){
  // Pin the horizon and zenith when the sun moves. Compress low clouds
  // near sunrise. At noon stretch the sky below the high sun so the dome
  // never samples the ground hemisphere.
  const limit=uv.y.sub(.497).max(0).mul(shift.z)
  const bend=uv.y.oneMinus().mul(2).mul(smoothstep(.497,.558,uv.y)).min(limit)
  return uv.add(vec2(shift.x,shift.y.mul(bend)))
}

export function selectLight(index:number){
  const light=lightHours[index]??lightHours[0]
  return activateLight(light,light===lightHours[2]?1:light===lightHours[1]?.16:0,
    light.direction,light===lightHours[0]?1:0,0,0,-1)
}

/** The sky stays tied to the solar azimuth, even as the directional key
 * trades places with the moon. A parked car refreshes its probe at most
 * five times per second while conditions drift, immediately on a cut. */
export function activateLight(light:Hour,night:number,solar:T.Vector3,day:number,
  darkness:number,humidity:number,time:number){
  const alignment=lastKey.dot(light.direction)
  const delta=Math.abs(lastPower-light.power)
  const moved=light!==active||delta>.18||alignment<.996||
    Math.abs(lastAir-light.air)>.00017||Math.abs(lastHumidity-humidity)>.08
  const moving=alignment<.99999997||delta>.001||humidity>.015
  if(moved||time>=0&&(time<lastSync||moving&&time-lastSync>=.2)){
    revision++
    lastSync=time
    lastPower=light.power
    lastAir=light.air
    lastHumidity=humidity
    lastKey.copy(light.direction)
  }
  active=light
  summerMix=day
  SUN.copy(light.direction)
  twilight.value=night
  halation.value=night*(.66+.34*darkness)
  airWater=humidity
  const base=Math.atan2(summer.z,summer.x)
  const angle=base-Math.atan2(solar.z,solar.x)
  const height=Math.asin(summer.y)-light.skyHeight
  const factor=1-2*Math.max(0,light.skyHeight)/Math.PI
  shift.value.set(angle/(Math.PI*2),height/(Math.PI*factor),height<0?factor*Math.PI/light.skyHeight:5000)
  // Rotate the IBL about the horizon before inclining its bright patch.
  const up=T.Object3D.DEFAULT_UP
  side.crossVectors(up,SUN).normalize()
  skyTurn.setFromAxisAngle(up,base-Math.atan2(SUN.z,SUN.x))
    .premultiply(tilt.setFromAxisAngle(side,Math.asin(summer.y)-Math.asin(SUN.y)))
  lakeLight.value.fromArray(light.waterLight)
  if(light===lightHours[0])lakeSparkle.value.set(1,.82,.59)
  else lakeSparkle.value.fromArray(light.sparkle)
  return light
}

export function alignEnvironment(scene:T.Scene){
  scene.environmentRotation.setFromQuaternion(skyTurn)
  scene.environmentIntensity=active.env
}

const observers=new WeakMap<T.Scene,number>()
/** Match the low-cost probe and rear-view scenes with their own original
 * Summer intensities. A parked car also needs to refresh after a change. */
export function followLight(scene:T.Scene,key:T.DirectionalLight,hemi:T.HemisphereLight,
  view:'mirror'|'probe',tint?:T.Color){
  if(observers.get(scene)===revision)return false
  observers.set(scene,revision)
  const mirror=view==='mirror'
  key.position.copy(SUN)
  key.color.setHex(active.key).lerp(accent.setHex(mirror?0xffe6c6:0xffdfb2),summerMix)
  key.intensity=active.power/5.2*(mirror?3.83:3.65)
  hemi.color.setHex(active.sky).lerp(accent.setHex(mirror?0xdceafb:0xcfdeff),summerMix)
  hemi.groundColor.setHex(active.ground).lerp(accent.setHex(mirror?0xe4c499:0xffdbab),summerMix)
  const ratio=mirror?1.66:1.91
  hemi.intensity=active.fill*ratio*(1-summerMix)+active.fill/.652*(mirror?1.39:1.64)*summerMix
  if(mirror){
    alignEnvironment(scene)
    scene.fog?.color.setHex(active.fog)
    if(scene.fog instanceof T.Fog){
      scene.fog.near=62-53*airWater
      scene.fog.far=233-84*airWater
    }
    tint?.setHex(active.water)
  }else if(tint){
    tint.fromArray(active.groundLight)
  }
  return true
}

export function probeLight(){return active.probe}
export function lightPower(){return active.power}

