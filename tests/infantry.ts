import {createStage} from '../src/render/stage'
import {Island} from '../src/world/terrain'
import {darkAt,patterns,type WeatherKind} from '../src/world/conditions'
import {Network} from '../src/world/network'
import {makeEvents} from '../src/race/events'
import {sample} from '../src/race/line'
import {Infantry} from '../src/front/infantry'
import type {BattleUnit,FootKind,UnitState} from '../src/front/battleTypes'
import {updateWind} from '../src/render/wind'

export type Frame={
  cast?:FootKind[]
  event?:string
  distance?:number
  pose?:UnitState
  speed?:number
  shift?:number
  phase?:number
  cycle?:boolean
  hour?:number
  weather?:WeatherKind
  yaw?:number
  bearing?:number
  lean?:number
  pitch?:number
  crouch?:number
  spread?:number
  range?:number
  eye?:number
  centre?:number
  lens?:number
  count?:number
  tier?:number
  spacing?:number
  hand?:number
}
const {sin,cos}=Math
const [island,net]=await Promise.all([Island.load(),Network.load()])
const [stage,people]=await Promise.all([createStage(document.querySelector('canvas')!,island,net),Infantry.load(island)])
const {camera,renderer,scene,film}=stage
const events=makeEvents(net)
const query=new URLSearchParams(location.search)
const base:Frame={cast:['rifle','heavy','hunter','brute','drone'],range:7.8,centre:1.26,yaw:-.15}
scene.add(people.group)
const units:BattleUnit[]=[]
let view:Frame=base
let clock=0
function prepare(v:Frame){
  view=v
  clock=0
  film.configure(v.tier??4)
  film.setResolution(1)
  film.cut()
  const route=events.find(e=>e.id===(v.event??'rundt'))!
  const p=sample(route.line,v.distance??19509)
  const cast=v.cast??base.cast!
  const n=v.count??cast.length
  const gap=v.spacing??(cast.length>2?1.569:1.307)
  const heading=p.heading+(v.bearing??0)
  units.length=0
  for(let i=0;i<n;i++){
    const kind=cast[i%cast.length],side=kind==='rifle'||kind==='heavy'?'human':'alien'
    const d=(i%cast.length-(cast.length-1)*.5)*gap,back=Math.floor(i/cast.length)*6
    const x=p.x+cos(heading)*d-sin(heading)*back,z=p.z+sin(heading)*d+cos(heading)*back
    const h=heading+(v.spread??0)*d
    const state=v.pose??'aiming'
    const rate=v.speed??(state==='moving'?3.76:0)
    units.push({x,y:island.height(x,z),z,id:i,epoch:1,kind,side,squad:i%4,vehicle:false,
      state,hp:state==='dead'?0:100,maxHp:100,heading:h,pitch:0,roll:0,
      vx:sin(h)*rate,vy:0,vz:-cos(h)*rate,
      aimHeading:h+(v.lean??0),aimPitch:v.pitch??0,crouch:v.crouch??0,gait:i*.797,
      born:0,died:state==='dead'?3:-1,hitAt:-1,lastShot:-1,
      reloadAt:state==='reload'?3:-1,reloadEnd:state==='reload'?4:-1,target:-2,carrier:-2})
  }
  const orbit=heading+(v.yaw??.412),r=v.range??(n>1?4.7:3.85)
  const y=island.height(p.x,p.z)
  const focusX=p.x+cos(heading)*(v.shift??0),focusZ=p.z+sin(heading)*(v.shift??0)
  camera.position.set(focusX+r*sin(orbit),y+(v.eye??1.32),focusZ-r*cos(orbit))
  camera.fov=v.lens??35
  camera.near=.04
  camera.lookAt(focusX,y+(v.centre??(cast[0]==='brute'?1.32:1)),focusZ)
  camera.updateProjectionMatrix();camera.updateMatrixWorld()
}
function draw(dt=0){
  clock+=dt
  const v=view
  const phase=clock+(v.phase??.17)
  const time=3+phase
  const hour=v.hour??16
  const sky={...patterns[v.weather??'clear'],hour,night:darkAt(hour),time}
  stage.sky.setConditions(sky)
  island.setConditions(sky)
  stage.film.setWet(sky.damp)
  for(const u of units){
    u.gait=u.id*.797+phase*Math.hypot(u.vx,u.vz)
    if(v.cycle)u.lastShot=time-phase%.47
    if(v.pose==='reload'){
      u.reloadAt=Math.floor(time)
      u.reloadEnd=u.reloadAt+1
    }
    if(v.pose==='dead')u.died=3+Math.floor(phase/2)*2
  }
  updateWind(time,sky.wind)
  people.update({time,units},camera,v.tier??4)
  stage.render(time,film.distance,0)
  const info=renderer.info.render
  return [info.drawCalls,info.triangles]
}
prepare(query.has('frame')?JSON.parse(query.get('frame')!):base)
Object.assign(window,{preview:{stage,people,island,prepare,draw,units}})
if(!query.has('test')){
  let prev=performance.now()
  renderer.setAnimationLoop(()=>{
    const t=performance.now()
    draw(Math.min(.05,(t-prev)*.001))
    prev=t
  })
}
