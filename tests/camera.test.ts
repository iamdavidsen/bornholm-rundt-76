import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {angle} from '../src/math'
import {cameraRig,measure} from './camera'
import {roadShutter} from '../src/render/film'

const views=[0,1,2,3]

test('all views are still at cruising speed, with no free-running vibration',()=>{
  for(const view of views)for(const motion of [0,.65,1]){
    const steady=measure('steady',view,motion)
    assert.equal(steady.peak,0)
    assert.equal(steady.travel,0)
  }
})

test('upper gears keep opening the lens, with a closer chase view and a stable dash',()=>{
  function lens(speed:number,view:number,aspect=16/9,motion=.65){
    const rig=cameraRig(speed/3.6)
    rig.c.aspect=aspect
    return rig.frame(view,motion)
  }
  for(const view of views){
    const a=lens(100,view),b=lens(200,view),c=lens(275,view)
    assert.ok(b.fov-a.fov>5 && b.fov-a.fov<9 && c.fov>b.fov)
    assert.ok(b.mount<0 && Math.abs(b.mount-a.mount)<50)
    if(view===0)assert.ok(a.y-b.y>.25 && a.r-b.r>.3)
    if(view>=2)assert.equal(a.y,b.y)
    for(const aspect of [9/19,32/9]){
      const delta=lens(200,view,aspect).fov-lens(100,view,aspect).fov
      assert.ok(delta>2.5 && delta<b.fov-a.fov)
    }
    assert.deepEqual(lens(100,view,16/9,0),lens(200,view,16/9,0))
  }
})

test('shutter time responds to road speed and stays independent of frame duration',()=>{
  const seconds=(kmh:number,hz:number,motion=.65)=>roadShutter(kmh/3.6,motion,1/hz)/hz
  const cruise=seconds(100,60),top=seconds(200,60)
  assert.ok(cruise>.003 && cruise<.0045 && top>2*cruise && top<.01)
  for(const hz of [24,30,60,90,120,144]){
    for(const speed of [0,20,60,100,150,200,270]){
      assert.ok(Math.abs(seconds(speed,hz)-seconds(speed,60))<1e-8)
      assert.equal(seconds(speed,hz,0),0)
    }
    assert.equal(seconds(0,hz),0)
    assert.ok(seconds(270,hz)>top)
  }
})

test('rough gravel, gear changes and impacts leave a readable horizon',()=>{
  for(const view of views){
    const rough=measure('rough',view)
    assert.ok(rough.p95<2.25&&rough.peak<3.6)
    if(view>=2)assert.ok(rough.body!<5.5)
    const launch=measure('launch',view)
    assert.ok(launch.fov<.022&&launch.peak<.28)
    const impact=measure('impact',view)
    assert.ok(impact.peak>.1&&impact.peak<.5)
  }
})

test('zero motion disables impact, roll, zoom and look into corners, while still following hills',()=>{
  for(const view of views){
    assert.equal(measure('impact',view,0).peak,0)
    const rough=measure('rough',view,0)
    assert.equal(rough.fov,0)
    assert.ok(rough.p95<1.6)
    const {car,frame}=cameraRig()
    const before=frame(view,0)
    Object.assign(car,{roll:.17,pitch:.16,longitudinal:7,lateral:8,yawRate:.7,speed:57})
    for(let i=0;i<80;i++)frame(view,0)
    const after=frame(view,0)
    assert.ok(Math.abs(after.roll)<1e-8)
    assert.equal(after.fov,before.fov)
    assert.equal(after.yaw,before.yaw)
    assert.ok(after.pitch-before.pitch>.1)
  }
})

test('fast chase response follows the velocity during a handbrake drift',()=>{
  for(const view of views){
    const corner=measure('corner',view),drift=measure('drift',view)
    if(view<2){
      assert.ok(corner.lag!>20&&corner.lag!<75)
      assert.ok(drift.drift!>.77&&drift.drift!<1.03)
    }else{
      assert.ok(Math.abs(corner.lag!)<31)
      assert.ok(Math.abs(drift.drift!)<.025)
    }
  }
})

test('different refresh rates follow the shortest angle across the ±π wrap and preserve pauses',()=>{
  for(const hz of [30,60,90,120,165]){
    const {car,frame}=cameraRig()
    for(let i=0;i<hz*2;i++){
      const expected=3+i*.55/hz
      car.heading=angle(expected)
      car.yawRate=.55
      const pose=frame(0,.65,1/hz)
      assert.ok(Math.abs(angle(expected-pose.yaw))<.055)
      if(i===hz)assert.deepEqual(frame(0,.65,0),pose)
    }
    car.heading=-.4
    car.y=47
    const reset=frame(0,.65,0,1)
    assert.equal(reset.yaw,-.4)
    assert.ok(reset.y>49&&reset.y<50)
  }
})

test('a tree in the chase view can fade without pushing the camera into the car',()=>{
  const {obstacles,frame}=cameraRig()
  const clear=frame(0)
  obstacles.add('tree',0,5,4,.46,0,0,6)
  assert.ok(obstacles.at(0,4,.01))
  assert.equal(frame(0).r,clear.r)
})

test('a wall retracts the boom safely and releasing it never snaps to full extension',()=>{
  const {obstacles,car,frame,input}=cameraRig()
  const clear=frame(0)
  obstacles.add('wall',0,5,4,4,.28,0,6)
  const blocked=frame(0)
  assert.ok(blocked.r<3.7)
  const wall=obstacles.at(0,4,.01)
  assert.ok(wall)
  car.x=5
  let last=frame(0)
  assert.ok(last.r>blocked.r&&last.r<blocked.r+.1)
  for(let i=0;i<55;i++){
    const pose=frame(0)
    assert.ok(pose.r>=last.r&&pose.r-last.r<.31)
    last=pose
  }
  assert.ok(clear.r-last.r<.002)
  car.x=0
  frame(0)
  input.rear=true
  assert.ok(Math.abs(frame(0).r-clear.r)<.001)
})


test('a steady arc does not speed up or slow down when the interval between frames changes',()=>{
  const {car,frame}=cameraRig()
  const rates=[60,60,30,120,165,48]
  let time=0,last=0
  for(let i=0;i<320;i++){
    const dt=1/rates[i%rates.length]
    time+=dt
    car.heading=angle(2.2+.5*time)
    car.yawRate=.5
    const {yaw}=frame(0,.65,dt)
    if(time>1.5)assert.ok(Math.abs(angle(yaw-last)/dt-.5)<1e-5)
    last=yaw
  }
})

