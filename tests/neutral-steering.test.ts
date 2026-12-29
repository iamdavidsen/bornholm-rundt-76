import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Car, FIXED_DT as dt, type Body, type Ground } from '../src/drive/physics'
import { handlingModes } from '../src/profile'

const [, sport, assisted] = handlingModes
const degrees = 180 / Math.PI
const dry:Ground = () => ({ height: 0, surface: 'asphalt' })
const wet:Ground = () => ({ height: 0, surface: 'asphalt', damp: 1, rain: 1 })
const gravel:Ground = () => ({ height: 0, surface: 'gravel' })
const grass:Ground = () => ({ height: 0, surface: 'grass' })
const runs = [
  ['gt', 35, gravel], ['gt', 50, wet], ['muscle', 65, dry],
  ['arrow', 50, wet], ['wedge', 50, grass]
] as const

// Start from rest. Resetting at the desired speed omits the driven
// wheels' existing slip, and sometimes puts the car in a different gear.
function drive(body:Body, speed:number, ground:Ground, axis:number, hold:number, mode:typeof sport | typeof assisted=sport) {
  const car = new Car(body).reset(0,0,0,ground)
  const input = {...mode, steer: 0, steerResponse: 1, throttle: 1, brake: 0, handbrake: false}
  for(let i=0; car.speed*3.6<speed && i<12/dt; i++) car.step(input,ground)
  assert.ok(car.speed*3.6>=speed)
  const start = Math.atan2(car.vx,-car.vz), x = car.x, z = car.z
  const side = Math.sign(axis)
  let slip=0, offset=0
  for(let i=0; i<3/dt; i++) {
    input.steer = i<Math.round(hold/dt) ? axis : 0
    car.step(input,ground)
    if(mode===sport)assert.equal(car.brake,0)
    slip=Math.max(slip, -side*car.slip*degrees)
    if(i===2/dt)offset=side*((car.x-x)*Math.cos(start)+(car.z-z)*Math.sin(start))
  }
  return {turn:side*degrees*(Math.atan2(car.vx,-car.vz)-start), slip, offset, yaw:Math.abs(car.yawRate*degrees)}
}

test('releasing a short Sport steering tap under power settles onto the new course',()=>{
  for(const [body,kmh,ground] of runs)for(const side of [-1,1]){
    const id=body+' '+kmh+' '+side
    let previous=0
    for(const hold of [.075,.1,.15]){
      const r=drive(body,kmh,ground,side,hold)
      assert.ok(r.turn>previous && r.turn<12,id+' path '+r.turn)
      assert.ok(r.yaw<4,id+' keeps turning at '+r.yaw+' deg/s')
      if(hold===.1)assert.ok(r.offset>.35 && r.offset<3,id+' moved '+r.offset+' m at 2 s')
      previous=r.turn
    }
    const slide=drive(body,kmh,ground,side,.9)
    const aided=drive(body,kmh,ground,side,.9,assisted)
    assert.ok(slide.turn>24 && slide.slip>16 && slide.slip>aided.slip+1.5,id+' held power slide')
  }
})

test('small analogue inputs can trim the path during a powered gravel exit',()=>{
  let previous=0
  for(const axis of [.03,.06,.1,.2,.4,.7,1]){
    const r=drive('gt',50,gravel,axis,1.3)
    assert.ok(r.turn>previous,axis+' path '+r.turn)
    if(axis<=.06)assert.ok(r.turn<9,axis+' too sharp near centre')
    previous=r.turn
  }
})
