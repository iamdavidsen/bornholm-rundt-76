import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Vector3, Euler} from 'three/webgpu'
import {Car, type Ground} from '../src/drive/physics'
import {VEHICLES} from '../src/render/vehicles'
import {RenderPoses} from '../src/render/poses'

function slope(heading:number,grade:number,bank:number){
  const c=Math.cos(heading),s=Math.sin(heading)
  const height=(x:number,z:number)=>61+grade*(s*x-c*z)+bank*(c*x+s*z)
  const ground:Ground=(x,z)=>({height:height(x,z),surface:'grass'})
  return {height,ground}
}
const parking={steer:0,throttle:0,brake:1,handbrake:1}
const bodies=VEHICLES.slice(0,4)

test('geometric tread, tyre marks and hillside agree through compound rotations',()=>{
  let count=0
  for(const spec of bodies)for(const yaw of [-2.4,-.17,0,.91,2.7,3.8])for(const forward of [-.42,0,.35])for(const bank of [-.65,-.3,0,.31,.59]){
    const road=slope(yaw,forward,bank)
    const car=new Car(spec.body).reset(0,0,yaw,road.ground)
    const poses=new RenderPoses(road)
    const pristine=JSON.stringify(car)
    const p=poses.view(car,spec)
    const rotation=new Euler(p.pitch,-p.heading,p.roll,'YXZ')
    for(const [i,w] of p.wheels.entries()){
      const [x,y,z]=spec.wheels[i]
      const contact=new Vector3(x,y+w.offset-spec.radius,z).applyEuler(rotation)
        .add(new Vector3(p.x,p.y,p.z))
      assert.ok(contact.distanceTo(w)<1e-8)
      assert.ok(Math.abs(contact.y-road.height(contact.x,contact.z))<.002)
      count++
    }
    assert.equal(JSON.stringify(car),pristine)
  }
  assert.equal(count,1440)
})

test('in flight, struts extend in body space and never follow a drop in the ground',()=>{
  for(const spec of bodies){
    const road=slope(1.71,.19,-.36), car=new Car(spec.body).reset(0,0,1.71,road.ground)
    const poses=new RenderPoses(road)
    car.y+=6
    for(let i=0;i<39;i++)car.step(parking,road.ground)
    assert.ok(!car.grounded)
    const p=poses.view(car,spec)
    for(const w of p.wheels){
      assert.ok(!w.grounded && w.offset<-.025 && w.offset>=-w.hanging-.029)
      assert.ok(w.y>road.height(w.x,w.z)+4)
    }
  }
})

test('abrupt ledges and very hard landings cannot stretch a mount past its stops',()=>{
  const road={height:(x:number)=>x>0?18:-20}
  for(const spec of bodies){
    const car=new Car(spec.body)
    car.pitch=.77
    car.roll=-.68
    const poses=new RenderPoses(road)
    const p=poses.view(car,spec)
    for(const w of p.wheels)assert.ok(w.offset>=-w.hanging-.029&&w.offset<=w.bump+.015)
  }
})

test('Østermarie-style rollover loads remain independent of interpolation, spin and steering',()=>{
  for(const spec of bodies){
    const h=-.1,road=slope(h,.042,-.66),car=new Car(spec.body).reset(0,0,h,road.ground,7)
    const p=new RenderPoses(road)
    for(let n=0;n<65;n++){
      p.remember(car,[],1)
      car.step({...parking,steer:.42},road.ground)
      p.present(.618,1)
      const before=JSON.stringify(car)
      const v=p.view(car,spec)
      const scaled=JSON.stringify(v.wheels)
      assert.equal(JSON.stringify(p.view(car,spec).wheels),scaled)
      assert.equal(JSON.stringify(car),before)
      for(const w of v.wheels)if(w.grounded){
        assert.ok(Math.abs(w.y-road.height(w.x,w.z))<.008)
      }
    }
  }
})
