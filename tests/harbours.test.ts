import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {architectureSize,type ArchitecturePlacement} from '../src/render/architecture'
import {promenade} from '../src/render/promenade'
import {surveyRoadside} from '../src/render/roadside'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {makeHarbours,dockPoint,type Breakwater} from '../src/world/harbours'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {world} from './world'

const {network,island}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
const roads=network.roads.flatMap(r=>r.line).map(({x,z})=>({x,z,...island.ground(x,z)}))
const {shore}=makeHarbours(island,network,towns,solid,flora,geology)
surveyRoadside(island,network,solid)
promenade(island,network,towns,solid)

test('harbour earthworks preserve the race roads and leave both shoulders clear',()=>{
  for(const {x,z,height,surface} of roads){
    assert.equal(island.height(x,z),height)
    assert.equal(island.surface(x,z),surface)
  }
  for(const port of shore){
    for(const a of port.ashore){
      const b=footprint(a)
      for(const u of [-b.u,0,b.u])for(const v of [-b.v,0,b.v]){
        const {x,z}=dockPoint(b,u,v)
        assert.ok(island.shoulder(x,z)>2.5,a.name+' at '+x+', '+z)
      }
      assert.equal(solid.at(a.x,a.z)?.kind,'building',a.name)
    }
    for(const a of port.boards){
      const entry=network.nearest(a.x,a.z)
      assert.ok(entry.distance>entry.road.width*.5+4,a.label)
    }
  }
})

test('the Rønne ferry apron keeps a 68 metre turning circle flat and unobstructed',()=>{
  for(let r=0;r<=34;r+=2)for(let a=0;a<Math.PI*2;a+=.04){
    const x=543+r*Math.cos(a),z=5707+r*Math.sin(a)
    assert.equal(island.surface(x,z),'asphalt','Paving at '+x+', '+z)
    assert.ok(Math.abs(island.height(x,z)-2.5)<.055)
    assert.equal(solid.at(x,z,2),undefined,'Clearance at '+x+', '+z)
  }
})

test('the GT can enter from the town road through all four ferry lanes',()=>{
  const gate=shore.flatMap(p=>p.boards).find(a=>a.label==='gate')!
  for(const side of [-1,1]){
    const post=dockPoint(gate,side*(gate.width*.5-.49))
    assert.equal(solid.at(post.x,post.z)?.kind,'wall')
  }
  for(const lane of [-5.4,-1.8,1.8,5.4]){
    const start=dockPoint(gate,lane,15)
    const car=new Car('gt').reset(start.x,start.z,-gate.yaw,island.ground,32/3.6)
    for(let i=0;i<5/FIXED_DT&&car.x>546;i++){
      car.step({...handlingModes[1],steer:0,throttle:1,brake:0,handbrake:0},island.ground)
      assert.equal(solid.solve(car),0,'Obstacle in lane '+lane+' at '+car.x+', '+car.z)
    }
    assert.ok(car.x<547)
  }
})

function footprint(a:ArchitecturePlacement|Breakwater){
  if('style' in a){
    return {...dockPoint(a,a.length/2),yaw:a.yaw,u:a.length/2,v:a.width/2,name:a.style}
  }
  const [w,d]=architectureSize[a.name],k=(a.scale??1)/2
  return {x:a.x,z:a.z,yaw:a.yaw??0,u:w*k,v:d*k,name:a.name}
}
type Box=ReturnType<typeof footprint>

// Separating axes for the two rotated plan rectangles. Include the whole
// nominal hull so a swaying boat cannot cut through a quay or its neighbour.
function separated(a:Box,b:Box){
  for(const rot of [a.yaw,b.yaw])for(const angle of [rot,rot+Math.PI/2]){
    const reach=(p:Box)=>p.u*Math.abs(Math.cos(angle-p.yaw))+p.v*Math.abs(Math.sin(angle-p.yaw))
    const offset=(a.x-b.x)*Math.cos(angle)-(a.z-b.z)*Math.sin(angle)
    if(Math.abs(offset)>reach(a)+reach(b)+.03)return true
  }
  return false
}

test('the moored fleet clears the sea floor, other hulls and all harbour walls',()=>{
  const hulls=towns.boats.map(footprint)
  for(const port of shore){
    const docks=port.works.map(footprint)
    for(const boat of port.moored){
      const b=footprint(boat)
      for(let i=-5;i<=5;i++)for(let j=-12;j<=12;j++){
        const {x,z}=dockPoint(b,b.u*i/5,b.v*j/12)
        assert.ok(island.height(x,z)<-.15,b.name+' grounded at '+x+', '+z)
      }
      for(const other of [...hulls,...docks]){
        if(b.x===other.x&&b.z===other.z)continue
        assert.ok(separated(b,other),port.name+' '+b.name+' touches '+other.name)
      }
    }
  }
})

test('Nexø cutter keeps her keel, beam and turn clear for the full loop',()=>{
  const harbour=shore.find(p=>p.name==='Nexø Havn')!
  const boat=towns.placements.find(p=>p.passage===harbour.passage)!
  const path=harbour.passage!
  assert.ok(path&&boat)
  const fixed=[...harbour.works,...towns.boats].map(footprint).filter(p=>Math.hypot(p.x-boat.x,p.z-boat.z)<160)
  assert.deepEqual({...path.sample(-Number.EPSILON)},path.sample(0))
  let previous={...path.sample(-.2)}
  for(let t=0;t<path.period+.2;t+=.2){
    const p=path.sample(t)
    const b={...footprint(boat),...p}
    assert.ok(Math.hypot(p.x-boat.x,p.z-boat.z)<path.radius)
    assert.ok(Math.abs(Math.hypot(p.x-previous.x,p.z-previous.z)/.2-2.94)<.2,'steaming at '+t)
    for(const u of [-b.u,0,b.u])for(const v of [-b.v,0,b.v]){
      const {x,z}=dockPoint(b,u,v)
      assert.ok(island.height(x,z)<-.15,'grounded at '+x+', '+z)
    }
    for(const other of fixed)assert.ok(separated(b,other),p.x+', '+p.z+' touches '+other.name+' at '+other.x+', '+other.z)
    previous={...p}
  }
})
