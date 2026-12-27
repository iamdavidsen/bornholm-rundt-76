/** Isolate camera response from rendering and display cadence.
 * node --import tsx tests/camera.ts                    synthetic and physical manoeuvres
 * node --import tsx tests/camera.ts --routes           first kilometre of five Bornholm events
 * MOTION=0 node --import tsx tests/camera.ts --json    repeat with comfort settings
 *
 * All measurements use 120 Hz physics and 60 Hz camera samples. The route
 * check includes road elevation and wheel contact but excludes obstacles,
 * traffic and rendering. Wall retraction is covered in camera.test.ts.
 */
import * as T from 'three/webgpu'
import {pathToFileURL} from 'node:url'
import {Car,type Ground} from '../src/drive/physics'
import {Director} from '../src/render/camera'
import {VEHICLES,type VehicleVisual} from '../src/render/vehicles'
import {Driver} from '../src/race/ai'
import {project,sample} from '../src/race/line'
import {world} from './world'
import {handlingModes} from '../src/profile'
import {Obstacles} from '../src/world/obstacles'
import {angle} from '../src/math'
import type {Island} from '../src/world/terrain'
import type {Controls} from '../src/input'

const flat:Ground=()=>({height:5,surface:'asphalt'})
const washboard:Ground=(x,z)=>({
  surface:'gravel',height:5+.025*Math.sin(z*1.72+x*.83)+.044*Math.cos(z*.75-x*.46)+.096*Math.sin(z*.39)+.013*Math.sin(z*3.93-x*.8)
})
export function cameraRig(speed=30,ground:Ground=flat,car=new Car().reset(0,0,0,ground,speed)){
  const c=new T.PerspectiveCamera(54,16/9)
  const obstacles=new Obstacles()
  const director=new Director(c,{height:(x:number,z:number)=>ground(x,z).height} as Island,obstacles)
  const root=new T.Group(),body=new T.Group()
  root.add(body)
  const rig={root,body,spec:VEHICLES[0],setCockpit:()=>{}} as unknown as VehicleVisual
  const input={lookX:0,lookY:0,stickX:0,stickY:0,looking:false,rear:false} as Controls
  const point=new T.Vector3()
  function frame(view:number,motion=.65,dt=1/60,stamp=0){
    root.position.set(car.x,car.y,car.z)
    root.rotation.y=-car.heading
    body.rotation.set(car.pitch,0,car.roll,'YXZ')
    director.drive(car,rig,view,input,dt,motion,stamp)
    if(view===3)point.fromArray(rig.spec.dash)
    else if(view===2)point.set(0,.71,-1.89)
    else point.set(0,.62,2.1)
    if(view<2)root.updateMatrixWorld(true)
    const mount=point.applyMatrix4(body.matrixWorld).project(c).y*540
    return {heading:car.heading,slip:car.slip,mount,yaw:director.heading,pitch:c.rotation.x,roll:c.rotation.z,fov:c.fov,y:c.position.y,r:Math.hypot(car.x-c.position.x,car.z-c.position.z)}
  }
  return {c,car,director,obstacles,input,frame}
}

type Frame=ReturnType<ReturnType<typeof cameraRig>['frame']>
const cases=['steady','rough','launch','drift','impact','corner'] as const
const percentile=(v:number[],f=.95)=>v.sort((a,b)=>a-b)[Math.floor(v.length*f)]
const average=(v:number[])=>v.reduce((a,b)=>a+b)/v.length

export function measure(mode:typeof cases[number],view:number,motion=.65){
  const ground=mode==='rough'?washboard:flat
  const {car,frame}=cameraRig(mode==='launch'?0:mode==='steady'?62:mode==='drift'?25:30,ground)
  const rows=[]
  const n=mode==='launch'?600:240
  for(let i=0;i<n;i++){
    const t=i/60
    if(mode==='rough'||mode==='drift'||mode==='launch'){
      const input={
        ...handlingModes[1],throttle:mode==='rough'?.25:mode==='drift'&&t>=2.3?0:1,brake:0,
        steer:mode==='drift'&&t>=.5&&t<1.3?1:0,handbrake:mode==='drift'&&t>=.5&&t<.85
      }
      car.step(input,ground)
      car.step(input,ground)
    }
    if(mode==='impact')car.impact=i<60?0:20*Math.exp(-9*(t-1))
    if(mode==='corner'){car.heading=.5*t;car.yawRate=.5}
    rows.push(frame(view,motion))
  }
  return summarize(rows,mode,view,motion)
}

/** Second differences reject constant-speed turns. Convert angular changes
 * into 1080p pixel equivalents, weighting roll halfway to the image edge.
 * Body tracks a projected point on the car. Heave is in mm, lag in ms. */
function summarize(rows:Frame[],mode:string,view:number,motion:number){
  const mounts:number[]=[],accel:number[]=[],velocity:number[]=[],lenses:number[]=[],heave:number[]=[],delay:number[]=[],slip:number[]=[]
  for(let i=24;i<rows.length;i++){
    const a=rows[i-2],b=rows[i-1],c=rows[i]
    mounts.push(Math.abs(c.mount-2*b.mount+a.mount))
    const pixels=540/Math.tan(c.fov*Math.PI/360)
    velocity.push(pixels*Math.hypot(angle(c.yaw-b.yaw),c.pitch-b.pitch,.5*(c.roll-b.roll)))
    accel.push(pixels*Math.hypot(angle(c.yaw-2*b.yaw+a.yaw),c.pitch-2*b.pitch+a.pitch,.5*(c.roll-2*b.roll+a.roll)))
    heave.push(1000*Math.abs(c.y-2*b.y+a.y))
    lenses.push(Math.abs(c.fov-b.fov))
    if(mode==='corner'&&i>100)delay.push(angle(c.heading-c.yaw)*1000/.5)
    if(mode==='drift'&&Math.abs(c.slip)>.43)slip.push(angle(c.yaw-c.heading)/c.slip)
  }
  return {
    mode,view,motion,body:rounded(percentile(mounts)),p95:rounded(percentile(accel)),
    peak:rounded(Math.max(...accel)),travel:rounded(percentile(velocity)),
    heave:rounded(percentile(heave)),fov:rounded(Math.max(...lenses)),
    lag:delay.length?rounded(average(delay)):undefined,drift:slip.length?rounded(average(slip)):undefined
  }
}
/** Run one simulated driver over the first kilometre of each course.
 * All four views sample exactly the same physics ticks. */
function courses(motion:number){
  const {events,island}=world()
  const records=[]
  for(const id of ['fyr','vang','forest','tide','harvest']){
    const event=events.find(e=>e.id===id)!
    const line=event.line,start=sample(line,0)
    const driver=new Driver(line,0,.8,island.ground)
    const car=new Car().reset(start.x,start.z,start.heading,island.ground)
    const views=[0,1,2,3].map(()=>({frame:cameraRig(0,island.ground,car).frame,rows:[] as Frame[]}))
    const cars=[car]
    let s=0
    for(let i=0;i<120*90&&s<Math.min(1000,event.length-2);i++){
      car.step(driver.update(car,s,cars,s,1/120),island.ground)
      s=project(line,car.x,car.z,s,30).s
      if(i%2)for(const [v,entry] of views.entries()){
        entry.rows.push(entry.frame(v,motion))
      }
    }
    if(s<Math.min(1000,event.length-2))throw Error('Driver did not finish camera sample on '+id)
    for(const [v,entry] of views.entries())records.push(summarize(entry.rows,id,v,motion))
  }
  return records
}
function rounded(x:number){return +x.toFixed(3)}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const motion=Number(process.env.MOTION??.65)
  const rows=process.argv.includes('--routes')?courses(motion):cases.flatMap(mode=>[0,1,2,3].map(view=>measure(mode,view,motion)))
  if(process.argv.includes('--json'))console.log(JSON.stringify(rows))
  else console.table(rows)
}
