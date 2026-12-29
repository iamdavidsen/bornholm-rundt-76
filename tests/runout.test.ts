import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {world} from './world'
import {Car} from '../src/drive/physics'
import {Runout} from '../src/render/runout'
import {VEHICLES} from '../src/render/vehicles'
import {distance} from '../src/math'

const {island,network,events}=world()
const coast=new Runout(island,network)

test('19 finish beams lead to continuous braking paths, even after a reverse seek',()=>{
  for(const [i,event] of events.entries()){
    const spec=VEHICLES[i],gate=event.gates.at(-1)!
    const c=new Car(spec.body).reset(gate.x+1.6*Math.cos(gate.heading),gate.z+1.6*Math.sin(gate.heading),
      gate.heading,island.ground,44)
    const source=JSON.stringify(c)
    const at=(t:number)=>coast.sample(c,spec,{event,elapsed:120+t},120)
    const start=at(0)!
    assert.equal(start.opacity,1)
    assert.ok(distance(start.car,c)<.01)
    assert.notEqual(start.car.wheels[0],c.wheels[0])
    let previous={x:c.x,z:c.z},speed=c.speed
    for(let n=1;n<252;n++){
      const after=at(n/60)!,p=after.car
      assert.ok(distance(p,previous)<1.55,event.name+' hop at frame '+n)
      assert.ok(p.speed<=speed+.001&&p.speed>=0)
      assert.ok(Math.abs(island.height(p.x,p.z)-p.y)<.8,event.name+' ride height')
      assert.ok(p.wheels.every(w=>Number.isFinite(w.y)&&w.spin<0))
      if(n>239)assert.ok(after.opacity<.13)
      previous={x:p.x,z:p.z};speed=p.speed
    }
    assert.ok(distance(previous,c)>36)
    assert.equal(at(4.21),undefined)
    const ahead=JSON.stringify(at(2.6))
    at(.32);at(3.92)
    assert.equal(JSON.stringify(at(2.6)),ahead)
    assert.equal(JSON.stringify(c),source,event.name+' simulation mutated')
  }
})
