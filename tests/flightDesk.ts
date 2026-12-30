import {createStage} from '../src/render/stage'
import {Island} from '../src/world/terrain'
import {darkAt,patterns,type WeatherKind} from '../src/world/conditions'
import {Network} from '../src/world/network'
import {updateWind} from '../src/render/wind'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import type {Entry} from '../src/front/flights'
import {Cockpits} from '../src/front/cockpits'
import {Infantry} from '../src/front/infantry'
import {finishField} from '../src/front/workshop'

export type FlightFrame={
  alien?:boolean
  hour?:number
  weather?:WeatherKind
  yaw?:number
  pitch?:number
  bank?:number
  entry?:Entry
  power?:number
  boost?:boolean
  danger?:boolean
  low?:boolean
  lamp?:number
  seconds?:number
  bare?:boolean
  animate?:boolean
  ground?:number
  range?:number
  side?:number
  eye?:number
  aim?:number
  lens?:number
  tier?:number
}
const query=new URLSearchParams(location.search)
const base:FlightFrame={alien:false,bank:.27,pitch:-.119}
const [island,net]=await Promise.all([Island.load(),Network.load()])
const stage=await createStage(document.querySelector('canvas')!,island,net)
const surface=finishField()
const start=performance.now()
const panels=await Cockpits.load(surface)
console.log('cockpit build ms',performance.now()-start)
const army=await Infantry.load(island)
const {film,renderer,scene,camera,obstacles}=stage
scene.add(army.group,panels.group)
let active:FlightFrame=base
let game:Campaign
const orders=still()
function prepare(v:FlightFrame){
  active=v
  game=new Campaign(island,net,obstacles)
  const foot=v.ground!==undefined
  game.deploy({side:v.alien?'alien':'human',kit:'line',
    ride:foot?'foot':v.alien?'fighter':'jet',entry:v.entry??'front'})
  game.firstPerson=true
  game.p.invulnerable=true
  Object.assign(orders,still())
  orders.sprint=!!v.boost
  orders.forward=foot?0:v.power??.36
  const n=Math.round((v.seconds??0)*60)
  for(let i=0;i<n;i++)game.tick(orders,1/60)
  panels.clear();army.clear()
  film.configure(v.tier??4)
  film.setResolution(1)
  film.cut()
  camera.fov=v.lens??(foot?50:v.boost?69:63)
  camera.near=.033
  camera.updateProjectionMatrix()
}
const {sin,cos}=Math
function draw(dt=0){
  const v=active,p=game.p,air=game.air,war=game.war,tier=v.tier??4
  if(dt>0)game.tick(orders,dt)
  if(v.ground!==undefined){
    const u=v.ground<0?p:war.units[v.ground]
    const heading=u.heading+(v.side??0)
    const r=v.range??4
    camera.position.set(u.x+sin(heading)*r,u.y+(v.eye??1.52),u.z-cos(heading)*r)
    camera.lookAt(u.x,u.y+(v.aim??1.28),u.z)
    army.update(war,camera,tier)
  }else{
    if(v.bank!==undefined)p.roll=v.bank+(v.animate?.36*sin(game.time):0)
    if(v.pitch!==undefined)p.pitch=v.pitch+(v.animate?.078*sin(game.time):0)
    if(v.yaw!==undefined)p.heading=v.yaw
    if(v.danger)air.danger=1
    if(v.low)air.agl=7
    if(v.lamp)p.damagePulse=v.lamp
    camera.rotation.set(p.pitch,-p.heading,p.roll,'YXZ')
    camera.position.set(0,v.alien?.2:1,v.alien?-3.2:-4.4).applyQuaternion(camera.quaternion)
    camera.position.x+=p.x;camera.position.y+=p.y;camera.position.z+=p.z
    if(!v.bare)panels.update(game,camera,dt,tier)
  }
  camera.updateMatrixWorld()
  const t=game.time+3,hour=v.hour??16
  const sky={...patterns[v.weather??'clear'],hour,night:darkAt(hour),time:t}
  stage.sky.setConditions(sky)
  island.setConditions(sky)
  stage.film.setWet(sky.damp)
  updateWind(t,sky.wind)
  stage.render(t,film.distance,0)
  const info=renderer.info.render
  return [info.drawCalls,info.triangles]
}
prepare(query.has('frame')?JSON.parse(query.get('frame')!):base)
Object.assign(window,{preview:{stage,panels,island,prepare,draw,army}})
if(!query.has('test')){
  let prev=performance.now()
  renderer.setAnimationLoop(()=>{
    const t=performance.now()
    draw(Math.min(.05,(t-prev)*.001))
    prev=t
  })
}
