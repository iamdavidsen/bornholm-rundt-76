import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Obstacles} from '../src/world/obstacles'
import {movingAir} from '../src/audio/driving'
import {Street} from '../src/audio/street'

test('wind follows the unpaused rain clock, headwind and tailwind change relative speed',()=>{
  const north={speed:40,vx:0,vz:-40}
  const out=movingAir(north,0,0,1,0),rear=movingAir(north,Math.PI,0,1,0)
  assert.ok(Math.abs(out.speed-37.27)<1e-8 && Math.abs(out.across+6.28)<1e-8)
  assert.ok(Math.abs(rear.across+out.across)<1e-8)
  assert.equal(out.speed,rear.speed)
  assert.equal(out.buffeting,rear.buffeting)
  assert.notEqual(out.speed,movingAir(north,0,1,1,0).speed)
  const east=movingAir({speed:40,vx:40,vz:0},0,0,1,0)
  const west=movingAir({speed:40,vx:-40,vz:0},0,0,1,0)
  assert.ok(east.speed<40 && west.speed>40 && east.buffeting<out.buffeting)
})

test('windbreaks follow upwind frontage and clear beyond it without relying on the camera',()=>{
  const ear={x:32,y:0,z:32}
  const walls=new Obstacles(),street=new Street(walls)
  walls.add('building',39,0,32,4,30,0,5)
  walls.add('rail',29,0,32,.3,30,0,.8)
  street.read(ear,0,0)
  assert.ok(street.airLeft>.6)
  assert.equal(street.windbreak,0)
  walls.add('building',25,0,32,4,30,0,5)
  street.read(ear,0,0)
  const lee=street.windbreak
  assert.ok(lee>.6)
  street.read(ear,Math.PI,0)
  assert.equal(street.windbreak,lee)
  const north={speed:40,vx:0,vz:-40}
  const still=movingAir(north,0,0,1,lee),field=movingAir(north,0,0,1,0)
  assert.ok(still.local<.2 && still.buffeting<field.buffeting*.1)
  assert.ok(Math.abs(still.speed-40)<.45)
  street.read({...ear,z:95},0,0)
  assert.equal(street.windbreak,0)
})

test('a parked car has no speed cue in gusts and calm air never changes road speed',()=>{
  const quiet=movingAir({speed:0,vx:0,vz:0},0,12,1,0)
  assert.equal(quiet.speed,0)
  assert.equal(quiet.buffeting,0)
  for(const speed of [0,5,12,18,27,42,64,92]){
    const car={speed,vx:speed,vz:0}
    assert.deepEqual(movingAir(car,2,70,0,.7),{local:0,speed,across:0,buffeting:0})
    for(const dir of [-1,1])for(const screen of [0,.23,.5,.75,1]){
      const air=movingAir({...car,vx:speed*dir},0,3.8,.93,screen)
      assert.ok(air.speed>=0 && Math.abs(air.speed-speed)<7.4)
      assert.ok(air.buffeting>=0 && air.buffeting<=1)
      if(speed<=5)assert.equal(air.speed,speed)
    }
  }
})
