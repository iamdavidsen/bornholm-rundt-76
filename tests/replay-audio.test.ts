import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {soundSpeed} from '../src/audio/acoustics'
import {trackside,trackLevel} from '../src/audio/trackside'

const mic={x:0,y:.55,z:0,vx:0,vz:0,heading:0}
const car={x:-50,y:0,z:0,vx:50,vy:0,vz:0}

test('a roadside listener hears the approach and departure of a 180 km/h pass at the arriving pitch',()=>{
  const approach=trackside(mic,car,1)
  const departure=trackside(mic,{...car,x:50},1)
  assert.ok(Math.abs(approach.factor-soundSpeed/(soundSpeed-50))<1e-8)
  assert.ok(Math.abs(departure.factor-soundSpeed/(soundSpeed+50))<1e-8)
  assert.ok(Math.abs(approach.delay-50/(soundSpeed-50))<1e-8)
  assert.ok(approach.right<-.99&&departure.right>.99)
  assert.ok(trackside({...mic,heading:Math.PI},car,1).right>.99)
  const passing=trackside(mic,{...car,x:0,z:-8},1)
  assert.ok(passing.right<-.14&&passing.front>.97)
})

test('a tripod mic keeps its place while a telephoto lens swivels to follow the same car',()=>{
  const pan={...mic,heading:-Math.PI/2,tripod:true,tripodHeading:0}
  assert.ok(trackside(pan,car,1).right<-.99)
  assert.ok(Math.abs(trackside({...pan,tripod:false},car,1).right)<.01)
  assert.ok(trackside({...pan,heading:Math.PI/2},{...car,x:50},1).right>.99)
})

test('a tracking camera and fast rates stay in the useful pitch range, including a cut through the car',()=>{
  for(const height of [.55,35,100]){
    const ear={...mic,y:height,vx:50,vy:4}
    const rolling={...car,vy:4}
    const slow=trackside(ear,rolling,.5),fast=trackside(ear,rolling,2)
    assert.ok(Math.abs(trackside(ear,rolling,1).factor-1)<1e-8)
    assert.ok(slow.factor>.55&&slow.factor<.74&&fast.factor>1.1&&fast.factor<1.3)
  }
  const crossed=trackside(mic,{...car,x:0},1)
  assert.ok(Object.values(crossed).every(Number.isFinite))
  assert.equal(crossed.factor,1)
  const jump=trackside({...mic,vx:1e6},car,1)
  assert.ok(jump.factor>=.7&&jump.factor<=1.4)
})

test('the replay lead stays audible under the aerial camera while distant rivals leave the mix',()=>{
  let previous=Infinity
  for(let m=0;m<200;m++){
    const driver=trackLevel(m,true),field=trackLevel(m,false)
    assert.ok(driver<previous&&driver>field&&field>=0)
    previous=driver
  }
  assert.ok(trackLevel(86,true)>.26)
  assert.equal(trackLevel(140,false),0)
})
