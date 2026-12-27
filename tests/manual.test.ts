import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Car,FIXED_DT,SPECS,type Body,type Ground} from '../src/drive/physics'
import {fresh,restore} from '../src/profile'

const ground:Ground=()=>({height:0,surface:'asphalt'})
const coast={throttle:0,steer:0,brake:0,handbrake:0,stability:.44,manual:true}
function run(c:Car,seconds:number,throttle=0,manual=true){
  for(let i=0;i<seconds/FIXED_DT;i++)c.step({...coast,throttle,manual},ground)
}
for(const body of Object.keys(SPECS) as Body[]){
  test(body+' holds the selected gear, cuts drive during a shift, and protects against overrev',()=>{
    const car=new Car(body),box=car.transmission
    run(car,5,1)
    assert.equal(car.gear,1)
    assert.ok(car.rpm>car.spec.redline*.96&&car.rpm<=car.spec.redline)
    assert.ok(Math.abs(car.speed*3.6-car.spec.gears[0])<2)
    assert.equal(box.shift(-1,car.forwardSpeed),false)
    const crank=box.rpm
    assert.ok(box.shift(1,car.forwardSpeed))
    assert.equal(box.rpm,crank)
    assert.equal(box.shift(1,car.forwardSpeed),false)
    car.step({...coast,throttle:1},ground)
    assert.ok(Math.abs(box.torque.reduce((s,n)=>s+n,0))<1e-6)
    run(car,3,1)
    assert.equal(car.gear,2)
    assert.ok(car.speed*3.6>1.25*car.spec.gears[0])
    assert.equal(box.shift(-1,car.forwardSpeed),false)
    // An automatic gearbox must resume its own shifting immediately.
    run(car,.5,1,false)
    assert.equal(car.gear,3)
  })
  test(body+' downshift increases engine braking and front load, without hydraulic brakes',()=>{
    const a=new Car(body),b=new Car(body)
    for(const c of [a,b]){
      // Start in first on both short off-road finals and long circuit gearboxes.
      c.reset(0,0,0,ground,Math.min(54,c.spec.gears[0]*.9)/3.6)
      assert.ok(c.transmission.shift(1,c.forwardSpeed))
      run(c,.55)
    }
    assert.ok(b.transmission.shift(-1,b.forwardSpeed))
    run(b,.86)
    run(a,.86)
    assert.ok(b.speed<a.speed&&b.rpm>a.rpm)
    assert.equal(b.brake,0)
    assert.equal(b.gear,1)
    const axle=(c:Car)=>c.wheels[0].load+c.wheels[1].load
    assert.ok(axle(b)>axle(a))
  })
}
test('automatic by default and on legacy saves, optional manual persists',()=>{
  const data=fresh()
  assert.equal(data.options.manual,false)
  assert.equal(restore('{"options":{"handling":0}}').options.manual,false)
  data.options.manual=true
  assert.ok(restore(JSON.stringify(data)).options.manual)
})

