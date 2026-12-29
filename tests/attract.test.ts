import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Vector3} from 'three/webgpu'
import {Attract} from '../src/render/attract'
import {VEHICLES} from '../src/render/vehicles'
import {cameraRig} from './camera'

function title(width=1920,height=1080,id=0){
  Object.assign(globalThis,{innerWidth:width,innerHeight:height})
  const {director,car,input,c}=cameraRig(0)
  c.aspect=width/height
  Object.assign(car,{x:3201,y:3.4,z:2216,heading:1.923})
  const preference={matches:false}
  const canvas={style:{opacity:''} as CSSStyleDeclaration}
  const shots=new Attract(canvas,preference)
  let time=75
  function frame(dt:number,motion=.65){
    time+=dt
    shots.show(director,car,VEHICLES[id],time,dt,input,motion)
  }
  function advance(seconds:number,step=.05,motion=.65){
    const n=Math.ceil(seconds/step)
    for(let i=0;i<n;i++)frame(seconds/n,motion)
  }
  const opacity=()=>Number(canvas.style.opacity||1)
  const pose=()=>[...c.position.toArray(),...c.quaternion.toArray(),...c.projectionMatrix.elements]
  const original=()=>{
    director.showroom(car,time,0,input)
    return pose()
  }
  return {shots,c,car,input,frame,advance,preference,opacity,pose,original}
}

test('the idle reel waits for 15 uninterrupted seconds on home, and restores the showroom lens',()=>{
  const {advance,frame,opacity,shots,pose,original}=title()
  advance(14.98)
  assert.deepEqual(pose(),original())
  assert.equal(opacity(),1)
  shots.wake()
  frame(30)
  advance(14)
  assert.equal(opacity(),1)
  assert.deepEqual(pose(),original())
  shots.reset()
  advance(15.45)
  assert.ok(opacity()<.01)
  shots.reset()
  assert.equal(opacity(),1)
  advance(19)
  assert.notDeepEqual(pose(),original())
  advance(31)
  assert.equal(opacity(),1)
  assert.deepEqual(pose(),original())
})

test('camera motion off and OS reduced motion freeze even the idle showroom drift',()=>{
  const {advance,frame,preference,pose,opacity}=title()
  frame(0,0)
  const still=pose()
  advance(30,.05,0)
  assert.deepEqual(pose(),still)
  advance(18)
  assert.notDeepEqual(pose(),still)
  preference.matches=true
  advance(32)
  assert.deepEqual(pose(),still)
  assert.equal(opacity(),1)
})

test('waking with repeated pointer or gamepad input cannot restart a fade each frame',()=>{
  for(const stick of [false,true]){
    const {advance,frame,input,shots,pose,original,opacity}=title()
    advance(29)
    let low=1
    for(let i=0;i<60;i++){
      if(stick)input.stickX=.65
      else shots.wake()
      frame(1/60)
      low=Math.min(low,opacity())
    }
    assert.ok(low<.01)
    assert.equal(opacity(),1)
    assert.deepEqual(pose(),original())
  }
})

test('the same lamp, rim, tail and body remain in the title opening on every car',()=>{
  const up=new Vector3(0,1,0)
  const models=VEHICLES.filter((v,i)=>i===VEHICLES.findIndex(x=>x.body===v.body))
  for(const [w,h] of [[1920,1080],[390,844],[768,890],[3440,1440],[1024,1024]])for(const v of models){
    const {car,c,advance,opacity}=title(w,h,v.id)
    const lamp=v.lamps.reduce((a,b)=>a[0]>b[0]?a:b)
    const tail=[0,v.height*.43,v.length*.48],centre=[0,v.height*.43,0]
    const targets=[lamp,v.wheels[0],tail,centre]
    let last=0
    for(const [i,t] of [16,20,23.4,24.5,28,31.4,32.5,36,39.2,40.3,44,48.5].entries()){
      advance(t-last)
      last=t
      const local=targets[Math.floor(i/3)]
      const q=new Vector3().fromArray(local).applyAxisAngle(up,-car.heading)
        .add(new Vector3(car.x,car.y,car.z)).project(c)
      const x=.5+.5*q.x,y=.5-.5*q.y
      const name=v.body+' '+w+' at '+t+' s ('+x+', '+y+')'
      assert.equal(opacity(),1)
      assert.ok(q.z<1&&c.fov>12&&c.fov<99,name)
      if(w/h<=1.09)assert.ok(x>.21&&x<.79&&y>.38&&y<.71,name)
      else assert.ok(x>.51&&x<.91&&y>.25&&y<.77,name)
    }
  }
})
