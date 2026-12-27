import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {collideCars} from '../src/drive/collision'
import {Car} from '../src/drive/physics'
import {Obstacles} from '../src/world/obstacles'

test('both cars report the same contact on the common part of their bumpers',()=>{
  const a=new Car('gt').reset(34.56,100,0,undefined,24)
  const b=new Car('gt').reset(34,100-a.spec.length+.04,0,undefined,9)
  const midX=(a.x+b.x)*.5,midZ=(a.z+b.z)*.5
  const impulse=collideCars(a,b)
  assert.ok(Math.abs(impulse-15)<1e-8)
  for(const car of [a,b]){
    assert.equal(car.impact,impulse)
    assert.equal(car.impactStamp,1)
    assert.ok(Math.abs(car.impactX-midX)<1e-8)
    assert.ok(Math.abs(car.impactZ-midZ)<1e-8)
  }
  // Existing penetration repair and conservation of momentum still apply.
  assert.ok(Math.abs(a.vz+b.vz+33)<1e-8)
  collideCars(a,b)
  assert.equal(a.impactStamp,1)
  assert.equal(b.impactStamp,1)
})

test('wall strikes use bumper coordinates, ignore lesser taps and clear on reset',()=>{
  const car=new Car('rally').reset(239,109,0,undefined,21)
  const solid=new Obstacles(),nose=car.z-car.spec.length/2
  solid.add('wall',239,-.4,nose-.46,20,1,0,3)
  assert.ok(Math.abs(solid.solve(car)-21)<1e-8)
  assert.ok(Math.abs(car.impactZ-nose)<1e-8)
  assert.ok(Math.abs(car.impactX-239)<1e-8)
  const hit=[car.impactStamp,car.impactX,car.impactZ]
  car.vx=-3
  car.contact(1,0,.01,238,109)
  assert.deepEqual([car.impactStamp,car.impactX,car.impactZ],hit)
  car.reset(250,110,1)
  assert.deepEqual([car.impactStamp,car.impactX,car.impactZ,car.impact],[0,0,0,0])
})

test('a loose bollard reports its own contact instead of an estimated side',()=>{
  const solid=new Obstacles(),car=new Car().reset(102,110,0,undefined,24)
  solid.furniture.add('bollard',102.55,0,107.84,0,()=>{})
  assert.ok(solid.solve(car)>1)
  assert.equal(car.impactStamp,1)
  assert.ok(Math.abs(car.impactX-102.55)<.09)
  assert.ok(Math.abs(car.impactZ-107.84)<.09)
})
