import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {world} from './world'
import {distance,mix,type XZ} from '../src/math'
import {Car,FIXED_DT} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {testAreas} from '../src/race/drive'
import {destination,sights} from '../src/race/sights'
import {promenade} from '../src/render/promenade'
import {surveyRoadside} from '../src/render/roadside'
import {makeTowns} from '../src/world/towns'
import {makeGeology} from '../src/world/geology'
import {makeFlora} from '../src/world/flora'
import {makeHarbours} from '../src/world/harbours'
import {Obstacles} from '../src/world/obstacles'
import {fieldClearings} from '../src/world/clearings'
import {makeHeritage,heritageSites,heritagePoint} from '../src/world/heritage'
import {STRIDE,PITCH} from '../src/world/terrain'
import {sample} from '../src/race/line'

const {network,island,events}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
makeHarbours(island,network,towns,solid,flora,geology)

const onRoad:{i:number,h:number,cover:number}[]=[]
for(const p of heritageSites){
  for(let i=(p.x-110)>>1;i*PITCH<=p.x+110;i++)for(let j=(p.z-92)>>1;j*PITCH<=p.z+92;j++){
    const k=i+j*STRIDE
    if(Math.min(island.road[k],island.dirt[k])<=24)onRoad.push({i:k,h:island.elevation[k],cover:island.cover[k]})
  }
}
const seeds=solid.count,reserved=fieldClearings(network)
const areas=testAreas.map(({pose})=>island.ground(pose.x,pose.z))
const heritage=makeHeritage(island,network,towns,solid,flora,geology)
const newSolids=[...new Set([...solid.bins.values()].flat().filter(o=>o.id>=seeds))]
surveyRoadside(island,network,solid)
promenade(island,network,towns,solid,heritage)
const places=sights(network)
const near=(x:number,z:number)=>heritageSites.some(p=>Math.abs(p.x-x)<112&&Math.abs(p.z-z)<93)
const roadGap=({x,z}:XZ)=>{
  const snap=network.nearest(x,z)
  return snap.distance-snap.road.width/2
}

test('heritage courtyards preserve public paving, race corridors and all test areas',()=>{
  assert(onRoad.length>100)
  for(const {i,h,cover} of onRoad){
    assert.equal(island.elevation[i],h)
    assert.equal(island.cover[i],cover)
  }
  for(const event of events){
    const line=event.line
    for(const a of line){
      if(!near(a.x,a.z))continue
      for(const offset of [-.47,0,.47]){
        const q=sample(line,a.s,a.width*offset)
        const o=solid.at(q.x,q.z,1.3)
        assert(!o||o.id<seeds,'New wall in '+event.id+' at '+q.x+', '+q.z)
      }
    }
  }
  testAreas.forEach(({pose},i)=>{
    assert.deepEqual(island.ground(pose.x,pose.z),areas[i])
    assert(!newSolids.some(o=>distance(o,pose)<150))
  })
})

test('the installed plans have grounded footings, discrete pillars and operable street furniture',()=>{
  assert.equal(heritage.chimneys.length,3)
  assert(heritage.furniture.length>20)
  for(const p of heritage.furniture)assert(roadGap(p)>4.8)
  for(const o of newSolids)for(const u of [-o.hx,0,o.hx])for(const v of [-o.hz,0,o.hz]){
    const x=o.x+u*o.cos+v*o.sin,z=o.z-u*o.sin+v*o.cos
    assert(!reserved(x,z))
    assert(roadGap({x,z})>6.8,o.kind+' encroaches on a road')
    assert(Math.abs(island.height(x,z)-(o.y+.32))<.2,o.kind+' footing at '+x+', '+z)
  }
  const tower=heritageSites.find(s=>s.name==='vandtaarn')!
  assert.equal(solid.at(tower.x,tower.z)?.kind,'building')
  for(const u of [-5,5]){
    const p=heritagePoint(tower,u,0)
    assert.equal(solid.at(p.x,p.z,2.4),undefined)
  }
})

test('nine approach lanes and alternate exits leave space for the car and a clear sightline',()=>{
  assert.equal(heritage.lanes.length,9)
  for(const lane of heritage.lanes)for(let i=1;i<lane.length;i++){
    const a=lane[i-1],b=lane[i]
    for(let n=0;n<1;n+=.32/distance(a,b)){
      const x=mix(a.x,b.x,n),z=mix(a.z,b.z,n)
      assert(!solid.at(x,z,2.36),'Obstruction near '+x+', '+z)
      assert(!heritage.furniture.some(q=>distance(q,{x,z})<3.1))
      const dx=island.height(x+1,z)-island.height(x-1,z)
      const dz=island.height(x,z+1)-island.height(x,z-1)
      assert(Math.hypot(dx,dz)*.5<.24,'Hard grade change near '+x+', '+z)
    }
  }
})

test('the starter car can follow the last straight of every guide without a collision',()=>{
  for(const site of heritageSites){
    const sight=places.find(p=>p.id===site.name)!
    const start=sight.approach,goal=destination(sight)
    assert.equal(goal.spot,sight.id)
    assert(distance(sight,goal)<sight.r-14,'Discovery must precede route completion')
    const car=new Car('gt').reset(start.x,start.z,Math.atan2(goal.x-start.x,start.z-goal.z),island.ground,27/3.6)
    for(let i=0;i<5/FIXED_DT&&distance(car,goal)>1.65;i++){
      car.step({...handlingModes[1],steer:0,throttle:.25,brake:0,handbrake:0},island.ground)
      assert.equal(solid.solve(car),0,sight.name)
      assert(car.airTime<.04,'Bump on approach to '+sight.name)
    }
    assert(distance(car,goal)<1.7)
    assert(distance(car,sight)<sight.r)
  }
})

test('hero and distant sets share the five existing sheets and each has a real game postcard',()=>{
  const sizes=[0,0]
  for(const site of heritageSites){
    const card=readFileSync(new URL('../public/sights/'+site.name+'.webp',import.meta.url))
    assert.equal(card.toString('ascii',8,12),'WEBP')
    assert(card.length>4096)
    const glb=readFileSync(new URL('../public/architecture/'+site.name+'.glb',import.meta.url))
    const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
    assert.equal(json.meshes.length,2)
    assert.deepEqual(json.images.map((item:{uri:string})=>item.uri),['Baltic.webp','Courses.webp','Enamel.webp','Panes.webp'])
    for(const [i,mode] of ['near','far'].entries()){
      const mesh=json.meshes.find((m:{name:string})=>m.name===mode+'Mesh')
      assert.equal(mesh.primitives.length,1)
      sizes[i]+=json.accessors[mesh.primitives[0].indices].count/3
    }
    assert(towns.placements.some(p=>p.name===site.name))
  }
  assert(sizes[0]<85000&&sizes[1]<17000,'Combined triangle budget '+sizes.join('/'))
})
