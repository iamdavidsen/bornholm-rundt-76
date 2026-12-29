import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group, Scene} from 'three/webgpu'
import {Car} from '../src/drive/physics'
import {recordImpact} from '../src/drive/collision'
import {impactPan} from '../src/audio/motor'
import {DrivingMix} from '../src/audio/driving'
import type {Stage} from '../src/audio/voices'
import {Fleet} from '../src/render/fleet'
import {RenderPoses} from '../src/render/poses'
import {VEHICLES, type VehicleVisual} from '../src/render/vehicles'

function rig(id:number) {
  return {
    root:new Group(), spec:VEHICLES[id], update(){}, fraction(){}, dispose(){}
  } as unknown as VehicleVisual
}

test('a rival keeps one moving audio pose across recovery flashes, in play and replay',()=>{
  for(const poses of [new RenderPoses(), undefined]){
    const fleet=new Fleet(new Scene(),rig(0)), rival=rig(1)
    fleet['rivals'].set(1,rival)
    const player=new Car(), other=new Car('rs').reset(3,0,0)
    const entries=[{id:0,car:player},{id:1,car:other,hiddenFor:1.2}]
    let identity:Car|undefined
    for(let i=0;i<72;i++){
      poses?.remember(player,entries,0)
      other.z-=.1
      poses?.present(.5,0)
      fleet.update(player,entries,i/60,false,poses)
      const visible=Math.floor(i/60*13)%2!==0
      assert.equal(rival.root.visible,visible)
      assert.equal(fleet.cars.length,visible?2:1)
      assert.equal(fleet.visible.length,fleet.cars.length)
      assert.equal(fleet.audible.length,2)
      assert.equal(fleet.audible[0],fleet.cars[0])
      identity??=fleet.audible[1]
      assert.equal(fleet.audible[1],identity)
      if(visible)assert.equal(fleet.cars[1],identity)
      assert.ok(Math.abs(identity.z-other.z-(poses ? .05 : 0))<1e-8)
    }
    other.x=500
    fleet.update(player,entries,2,false,poses)
    assert.equal(fleet.audible.length,1)
    fleet.clear()
    assert.equal(fleet.audible.length,0)
  }
})

test('the strongest contact follows camera bearing, with a tighter image inside the car',()=>{
  const car=new Car().reset(2741,5889,0)
  assert.equal(impactPan(car,0,false),undefined)
  recordImpact(car,11,car.x+car.spec.width/2,car.z-.5)
  recordImpact(car,4,car.x-car.spec.width/2,car.z)
  const right=impactPan(car,0,false)!
  assert.ok(right>.4 && right<.8)
  assert.ok(Math.abs(impactPan(car,Math.PI,false)!+right)<1e-8)
  assert.ok(impactPan(car,0,true)!>0 && impactPan(car,0,true)!<right)
  recordImpact(car,12,car.x,car.z-2)
  assert.equal(impactPan(car,0,false),0)
  assert.ok(impactPan(car,Math.PI/2,false)!<-.4)
  recordImpact(car,13,car.x,car.z)
  assert.equal(impactPan(car,0,false),undefined)
  car.x+=90
  assert.equal(impactPan(car,0,false),undefined)
})

test('cockpit replay pans the initial strike, scrape and loose stones with the listener',()=>{
  // Capture the transient panners created after the permanent motor and
  // road beds. This also catches a replay that forgets the mic bearing.
  const pans:{value:number}[]=[]
  const param=()=>({value:0,setTargetAtTime(){}})
  const context={
    sampleRate:48000,
    createGain:()=>({context,gain:param(),connect(){}}),
    createBiquadFilter:()=>({context,gain:param(),frequency:param(),Q:param(),connect(){}}),
    createStereoPanner:()=>{
      const pan=param()
      pans.push(pan)
      return {context,pan,connect(){}}
    },
    createOscillator:()=>({frequency:param(),connect(){},start(){}}),
    createBufferSource:()=>({playbackRate:param(),connect(){},start(){},stop(){}})
  }
  const stage={motor:{context},world:{context},view(){}} as unknown as Stage
  for(const heading of [0,Math.PI]){
    const mix=new DrivingMix(stage,[{} as AudioBuffer,{} as AudioBuffer,undefined])
    const car=new Car().reset(0,0,0,undefined,18)
    const ear={x:0,y:1,z:0,vx:0,vz:-18,heading,cockpit:true}
    mix.replay(0,car,[car],ear,1,true)
    pans.length=0
    recordImpact(car,12,1,0)
    car.wheels[1].surface=car.wheels[3].surface='gravel'
    mix.replay(1/60,car,[car],ear,1,false)
    assert.equal(pans.length,3)
    for(const pan of pans)assert.ok(pan.value*Math.cos(heading)>.1)
  }
})
