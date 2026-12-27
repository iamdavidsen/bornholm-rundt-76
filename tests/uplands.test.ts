import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {sample} from '../src/race/line'
import {surveyRoadside} from '../src/render/roadside'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {makeUplands,summitPoint} from '../src/world/uplands'
import {world} from './world'

const {network,island}=world()
const solid=new Obstacles()
const lanes:({x:number,z:number}&ReturnType<typeof island.ground>)[]=[]
for(const r of network.roads){
  if(r.xmax<3550||r.xmin>3980||r.zmax<5290||r.zmin>5690)continue
  for(let s=0;s<r.length;s++)for(const f of [-.47,-.25,0,.25,.47]){
    const {x,z}=sample(r.line,s,f*r.width)
    if(x>=3550&&x<=3980&&z>=5290&&z<=5690)lanes.push({x,z,...island.ground(x,z)})
  }
}
makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
const sites=makeUplands(island,network,solid,flora,geology)
surveyRoadside(island,network,solid)

test('Almindingen earthworks preserve race road grip, heights and clearance',()=>{
  assert.ok(lanes.length>3000)
  for(const {x,z,height,surface} of lanes){
    assert.deepEqual(island.ground(x,z),{height,surface})
    assert.equal(solid.at(x,z,1.3),undefined,`Road edge at ${x}, ${z}`)
  }
})

test('the starter GT can drive straight onto the lookout apron from either entrance',()=>{
  const mode=handlingModes.find(m=>m.name==='Sport')!
  for(const [u,v,a,b] of [[-38,-41,-21,-7],[37,-32,21,-8]]){
    const start=summitPoint(u,v)
    const target=summitPoint(a,b)
    const road=network.nearest(start.x,start.z)
    assert.equal(road.road.name,'Kongemindevejen')
    assert.ok(road.distance<1)
    const heading=Math.atan2(target.x-start.x,start.z-target.z)
    const car=new Car('gt').reset(start.x,start.z,heading,island.ground)
    let d=Infinity
    for(let tick=0;tick<7/FIXED_DT&&d>3;tick++){
      car.step({...mode,steer:0,throttle:1,brake:0,handbrake:0},island.ground)
      assert.equal(solid.solve(car),0)
      assert.ok(car.wheels.every(w=>w.grounded&&w.surface==='gravel'))
      d=Math.hypot(car.x-target.x,car.z-target.z)
    }
    assert.ok(d<=3,`Entry at ${u}, ${v} misses apron`)
  }
})

test('the gravel loop keeps enough space to circle the tower',()=>{
  for(let n=0;n<280;n++){
    const a=2*Math.PI*n/280
    const {x,z}=summitPoint(14*Math.sin(a),9.2*Math.cos(a)-1)
    assert.equal(solid.at(x,z,1.88),undefined)
    assert.equal(island.surface(x,z),'gravel')
    const dx=island.height(x+.5,z)-island.height(x-.5,z)
    const dz=island.height(x,z+.5)-island.height(x,z-.5)
    assert.ok(Math.hypot(dx,dz)<.04)
  }
})

test('the landmark buildings, signs and continuous face of Ekkodalen have contacts',()=>{
  for(const {x,z} of [sites.tower,sites.shop])assert.equal(solid.at(x,z)?.kind,'building')
  for(const {x,z} of [sites.valleySign,...sites.markers])assert.equal(solid.at(x,z)?.kind,'wall')
  const cliff=sites.line.filter(q=>q.cut>.65&&q.crown-q.base>3.5)
  assert.ok(cliff.length>100)
  for(const q of cliff)assert.equal(solid.at(q.x,q.face-1.6)?.kind,'rock')
})
