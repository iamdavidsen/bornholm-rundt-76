import {createStage} from '../src/render/stage'
import {Island} from '../src/world/terrain'
import {darkAt,patterns,type SkyFrame,type WeatherKind} from '../src/world/conditions'
import {Network} from '../src/world/network'
import {loadVehicle,VEHICLES} from '../src/render/vehicles'
import {makeEvents} from '../src/race/events'
import {sample} from '../src/race/line'
import {Car} from '../src/drive/physics'
import * as T from 'three/webgpu'
const [island,net]=await Promise.all([Island.load(),Network.load()])
const [stage,rig]=await Promise.all([createStage(document.querySelector('canvas')!,island,net),loadVehicle(0)])
const {scene,camera,renderer}=stage
const events=makeEvents(net)
const options=new URLSearchParams(location.search)
let light=0
let sky:SkyFrame|undefined
function setLight(value:number){
  sky=undefined
  light=Math.max(0,Math.min(2,Math.trunc(value)||0))
  stage.sky.setLight(light)
}
setLight(Number(options.get('light')??0))
function setWet(value:boolean|number){stage.film.setWet(value)}
setWet(options.has('wet'))
function setConditions(frame:SkyFrame){
  sky=frame
  light=frame.night>.7?2:frame.night>.06?1:0
  stage.sky.setConditions(frame)
  setWet(frame.damp)
}
if(options.has('hour')){
  const hour=Number(options.get('hour'))
  const weather=(options.get('weather')??'clear') as WeatherKind
  setConditions({...patterns[weather]??patterns.clear,time:0,hour,night:darkAt(hour)})
}
const active=!options.has('lampsOff')
const car=new Car()
scene.add(rig.root)
let time=0
function draw(event='fyr',s=0,yaw=0,height=2.4,radius=6.9,fov=54,side=0,pitch=.135,shutter=0){
  const ev=events.find(e=>e.id===event)!
  const p=sample(ev.line,s,side)
  car.reset(p.x,p.z,p.heading,island.ground)
  rig.root.position.set(car.x,car.y,car.z)
  rig.root.rotation.y=-p.heading
  rig.update({...car,lights:active,cameraDistance:radius})
  camera.position.set(p.x-Math.sin(p.heading+yaw)*radius,car.y+height,p.z+Math.cos(p.heading+yaw)*radius)
  camera.rotation.set(-pitch,-p.heading-yaw,0,'YXZ')
  camera.fov=fov;camera.updateProjectionMatrix()
  time+=1/60
  stage.shadows.update([car],camera)
  stage.headlights.update(camera,[{car,rig}],active,light,stage.film.distance,sky)
  stage.probe.update(rig,[{rig}],time,stage.film.distance)
  stage.render(time,stage.film.distance,shutter)
  return [renderer.info.render.drawCalls,renderer.info.render.triangles]
}
const frame=()=>new Promise(requestAnimationFrame)
async function bench(n=180,event='fyr',s=0,ds=.5){
  const times:number[]=[]
  let last=performance.now()
  let stats:number[]=[]
  for(let i=0;i<n;i++){
    stats=draw(event,s+i*ds)
    await frame()
    const now=performance.now()
    times.push(now-last);last=now
  }
  times.sort((a,b)=>a-b)
  return {stats,fps:n/(times.reduce((a,b)=>a+b)/1000),median:times[n>>1],p95:times[Math.floor(.95*n)],p99:times[Math.floor(.99*n)],max:times.at(-1),dropped:times.filter(t=>t>20).length}
}
for(let i=0;i<5;i++){draw();await frame()}
Object.assign(window,{preview:{draw,bench,stage,island,net,rig,events,setLight,setWet,setConditions}})
console.log('READY',stage.backend,performance.now().toFixed(0))
