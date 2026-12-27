import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {surveyRoadside} from '../src/render/roadside'
import {airfield as field,prepareAirfield} from '../src/world/airfield'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {world} from './world'

const {network,island}=world()
const solid=new Obstacles()
const roads=network.roads.flatMap(r=>r.line)
  .filter(p=>p.x>1240&&p.x<2230&&p.z>6380&&p.z<7140)
  .map(({x,z})=>({x,z,...island.ground(x,z)}))

// Mirror the production placement order to catch trees and rail ends.
makeTowns(island,network,solid)
makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
prepareAirfield(island,solid,flora)
surveyRoadside(island,network,solid)

function clear(u:number,v:number,maxGrade=.012){
  const {x,z}=field.pos(u,v)
  assert.equal(island.surface(x,z),'asphalt',`Surface at ${u}, ${v}`)
  assert.equal(solid.at(x,z,2),undefined,`Clearance at ${u}, ${v}`)
  const dx=island.height(x+.5,z)-island.height(x-.5,z)
  const dz=island.height(x,z+.5)-island.height(x,z-.5)
  assert.ok(Math.hypot(dx,dz)<maxGrade,`Grade at ${u}, ${v}`)
}

test('the practice apron connects to Kystvejen without changing the race roads',()=>{
  const entry=network.nearest(field.entrance.x,field.entrance.z)
  assert.equal(entry.road.name,'Kystvejen')
  assert.ok(entry.distance<1)
  assert.ok(roads.length>0)
  for(const {x,z,height,surface} of roads){
    assert.deepEqual(island.ground(x,z),{height,surface})
  }
  for(let u=field.lane-5;u<=field.lane+5;u++)for(let v=-164;v<=field.center;v+=.5)clear(u,v,.09)
  for(let u=field.lane;u<=field.apron;u+=2)for(let v=-67;v<=-55;v+=2)clear(u,v)
})

test('the full runway and 82 m skid circle are paved, level and free of obstacles',()=>{
  for(let u=field.left+3;u<=field.right-3;u+=2){
    for(let v=-16;v<=16;v+=4)clear(u,field.center+v)
  }
  for(let r=0;r<=field.radius;r+=2)for(let a=0;a<Math.PI*2;a+=.025){
    clear(field.apron+r*Math.cos(a),field.center+r*Math.sin(a))
  }
  for(const {u,v} of field.equipment){
    const {x,z}=field.pos(u,v)
    assert.equal(solid.at(x,z)?.kind,'building')
  }
  for(const [u,v] of field.socks){
    const {x,z}=field.pos(u,v)
    assert.equal(solid.at(x,z)?.kind,'wall')
  }
})

test('the starter GT has space for a 70 km/h keyboard power slide and recovery in Sport',()=>{
  const {x,z,heading}=field.spawn
  const car=new Car('gt').reset(x,z,heading,island.ground)
  const mode=handlingModes.find(m=>m.name==='Sport')!
  let turn=-1,peak=0
  for(let tick=0;tick<10/FIXED_DT;tick++){
    if(turn<0&&car.speed*3.6>=70){
      turn=tick
      // The short chequered line marks where to turn after a standing start.
      assert.ok(Math.abs(field.uv(car.x,car.z).u-318)<8)
    }
    const age=(tick-turn)*FIXED_DT
    const left=turn>=0&&age<2.2
    car.step({...mode,steer:left?-1:0,throttle:turn<0||left?1:0,brake:0,handbrake:0},island.ground)
    assert.ok(field.contains(car.x,car.z))
    assert.equal(solid.solve(car),0)
    assert.ok(car.wheels.every(w=>w.grounded&&w.surface==='asphalt'))
    peak=Math.max(peak,Math.abs(car.slip))
    if(turn>=0&&age>=3.3)break
  }
  assert.ok(turn>0)
  assert.ok(peak>.16&&peak<.85,`Peak slip ${peak*180/Math.PI} degrees`)
  assert.ok(Math.abs(car.slip)<.12)
})
