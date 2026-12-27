import {createStage} from '../src/render/stage'
import {TyreEffects} from '../src/render/tyres'
import {Island} from '../src/world/terrain'
import {Network} from '../src/world/network'
import {loadVehicle} from '../src/render/vehicles'
import {makeEvents} from '../src/race/events'
import {sample} from '../src/race/line'
import {Car} from '../src/drive/physics'
import {ease} from '../src/math'
import {handlingModes} from '../src/profile'
import type {Mesh} from 'three/webgpu'
import {patterns,darkAt,type SkyFrame,type WeatherKind} from '../src/world/conditions'

const flags=new URLSearchParams(location.search)
const storm=flags.has('weather')

const [island,net]=await Promise.all([Island.load(),Network.load()])
const [stage,rigs]=await Promise.all([createStage(document.querySelector('canvas')!,island,net),
  Promise.all([0,2,1,3,4,5,6,7].map((id,i)=>loadVehicle(id,i<(storm?4:2)?'hero':'rival')))])
const {scene,camera,renderer}=stage
stage.sky.setLight(Number(flags.get('light')??0))
island.wet=flags.has('wet')
stage.film.setWet(island.wet)
const hour=Number(flags.get('hour')??14)
const weather=(flags.get('weather')??'clear') as WeatherKind
const sky:SkyFrame={...patterns[weather]??patterns.clear,time:0,hour,night:darkAt(hour)}
if(storm){
  island.setConditions(sky)
  stage.sky.setConditions(sky)
  stage.film.setWet(sky.damp)
}
const events=makeEvents(net)
const field=rigs.map(rig=>({car:new Car(rig.spec.body),rig}))
const fx=new TyreEffects(scene,island)
const batches=scene.children.slice(-2) as Mesh[]
for(const rig of rigs)scene.add(rig.root)
const frame=()=>new Promise(requestAnimationFrame)
const sport=handlingModes.find(m=>m.name==='Sport')!
let stamp=0

type Settings={
  road?:string,s?:number,yaw?:number,height?:number,radius?:number,fov?:number,pitch?:number,
  motion?:'roll'|'drift'|'shift'|'strike'|'lift'|'slide'|'donut'|'drive',start?:[number,number,number],pack?:number,id?:number,
  cockpit?:boolean,fps?:number,quality?:number,speed?:number,offset?:number,time?:number
}
function simulate({road='fyr',s=720,yaw=0,height=2.4,radius=6.9,fov=54,pitch=.135,
  motion='roll',start:origin,cockpit=false,pack=1,id=0,fps=60,quality=1,speed=27,offset=0,time=1.5}:Settings={},bench=false){
  const ev=events.find(e=>e.id===road)!
  const n=Math.floor(time*fps),dt=1/fps
  const vehicles=Array.from({length:pack},(_,i)=>field[(i+id)%field.length])
  const hero=vehicles[0].car
  for(const rig of rigs){rig.root.visible=false;rig.setCockpit(false)}
  vehicles[0].rig.setCockpit(cockpit)
  for(const {rig} of vehicles)rig.root.visible=true
  fx.clear()
  stamp++
  const cars=vehicles.map(v=>v.car)
  camera.near=cockpit?.025:.085
  camera.fov=cockpit?68:fov;camera.updateProjectionMatrix()
  const costs:number[]=[]
  const target=sample(ev.line,s)
  let mean=0
  for(let k=0;k<=n;k++){
    const age=(k-n)*dt
    for(let i=0;i<vehicles.length;i++){
      const {car,rig}=vehicles[i]
      const p=sample(ev.line,s+speed*age+9*i,(i%2?.94:-.94)*(pack>1?1:0)+offset)
      const slip=(motion==='drift'||motion==='slide')?ease((age+1.12)/.51):0
      if(motion==='donut'||motion==='drive'){
        const [x,z,heading]=origin??[543,5707,0]
        if(!k)car.reset(x,z,heading,island.ground,motion==='donut'?0:speed)
        else car.step({...sport,throttle:1,brake:0,handbrake:0,steer:motion==='donut'?1:0},island.ground,dt)
      }else if(motion==='slide'&&k>0){
        car.step({throttle:0,brake:0,handbrake:age>-.62,steer:age>-.72?1:0},island.ground,dt)
      }else{
        car.reset(p.x,p.z,p.heading+slip*.37,island.ground,speed)
        car.throttle=motion==='lift'&&age>-.068?0:.91
        if(motion==='shift')car.gear=age>-.051?2:1
        if(motion==='strike'&&age>=-.09){
          car.impact=16
          car.vx+=12*Math.cos(p.heading)
          car.vz+=12*Math.sin(p.heading)
        }
        for(const w of car.wheels)w.slip=slip*(w.forward<0?1:.64)
        car.brake=slip*.28
      }
      rig.root.position.set(car.x,car.y,car.z)
      rig.root.rotation.y=-car.heading
      rig.update({pitch:car.pitch,roll:car.roll,lights:storm,wheels:car.wheels,brake:car.brake,cameraDistance:Math.hypot(radius,i*9)})
    }
    const a=(motion==='donut'||motion==='drive'?hero.heading:target.heading)+yaw
    if(!bench)stage.wake.update(cars,k*dt,stamp)
    camera.position.set(hero.x-Math.sin(a)*radius,hero.y+height,hero.z+Math.cos(a)*radius)
    camera.rotation.set(-pitch,-a,0,'YXZ')
    if(cockpit){
      const rig=vehicles[0].rig
      rig.root.updateMatrixWorld(true)
      camera.position.fromArray(rig.spec.eyes)
      camera.position.y-=.045
      camera.position.z+=.09
      camera.position.applyMatrix4(rig.body.matrixWorld)
      camera.rotation.set(-.142+hero.pitch,-a,hero.roll*.77,'YXZ')
    }
    if(storm){
      sky.time=k*dt
      fx.setConditions(sky,cockpit)
    }
    const start=performance.now()
    fx.update(dt,camera,vehicles,quality)
    if(bench&&k>=60){
      costs.push(performance.now()-start)
      mean+=costs[costs.length-1]
    }
  }
  const parts=batches.map(m=>m.geometry.drawRange.count/6)
  if(bench){
    costs.sort((a,b)=>a-b)
    return {mean:mean/costs.length,p95:costs[Math.floor(.95*costs.length)],parts}
  }
  stage.shadows.update(vehicles.map(v=>v.car),camera)
  if(storm)stage.headlights.update(camera,vehicles,true,sky.night>.7?2:0,quality,sky)
  stage.render(time,quality)
  return {parts,wheels:hero.wheels.map(w=>[w.surface,+w.slip.toFixed(2)]),draws:renderer.info.render.drawCalls}
}
async function draw(settings:Settings){
  const result=simulate(settings)
  for(let j=0;j<9;j++){
    await frame()
    stage.render(settings.time??1.5,settings.quality??1)
  }
  return result
}
function bench(){
  const config={road:'forest',s:1600,time:18,pack:8}
  return [1,.55,1.3].map(quality=>simulate({...config,quality},true))
}
await draw({})
Object.assign(window,{tyres:{draw,bench,fx,stage,island,field,batches}})
console.log('READY',stage.backend)
