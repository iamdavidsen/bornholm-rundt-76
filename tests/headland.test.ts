import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Drive} from '../src/race/drive'
import {Career} from '../src/profile'
import {Directions} from '../src/race/directions'
import {destination} from '../src/race/sights'
import {world} from './world'
import {makeTowns} from '../src/world/towns'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {makeHeritage} from '../src/world/heritage'
import {makeNorth,beacon,basins,bankDistance} from '../src/world/north'
import {shapeBeaches} from '../src/world/beach'
import {Obstacles} from '../src/world/obstacles'
import {handlingModes} from '../src/profile'
import {Car,FIXED_DT} from '../src/drive/physics'
import {sample} from '../src/race/line'
import {surveyRoadside} from '../src/render/roadside'
import {makeFarmsteads} from '../src/world/farmsteads'
import {makeHarbours} from '../src/world/harbours'
import {makeUplands} from '../src/world/uplands'
import {prepareAirfield} from '../src/world/airfield'

const {network,island,events}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
makeHarbours(island,network,towns,solid,flora,geology)
makeUplands(island,network,solid,flora,geology)
const lanes:({x:number,z:number}&ReturnType<typeof island.ground>)[]=[]
for(const road of network.roads)for(const p of road.line){
  if(!(p.z>7050||p.z<820&&p.x>1480&&p.x<2000))continue
  for(const w of [-.42,0,.42]){
    const {x,z}=sample(road.line,p.s,w*road.width)
    lanes.push({x,z,...island.ground(x,z)})
  }
}
makeNorth(island,network,towns,solid,flora,geology)
makeFarmsteads(island,network,towns,solid,flora,geology)
const beach=events.find(e=>e.id==='tide')!
const line=beach.line.flatMap(p=>[-.49,-.25,0,.25,.49].map(w=>{
  const {x,z}=sample(beach.line,p.s,w*p.width)
  return {x,z,...island.ground(x,z)}
}))
shapeBeaches(island,network)
prepareAirfield(island,solid,flora)
makeHeritage(island,network,towns,solid,flora,geology)
surveyRoadside(island,network,solid)

test('dunes preserve both edges of White Sands and have no woody plants on open sand',()=>{
  let grains=0,stems=0
  for(const {x,z,surface,height} of line){
    assert.deepEqual(island.ground(x,z),{height,surface})
    if(surface==='sand')grains++
  }
  assert.ok(grains>line.length*.75)
  for(const cell of flora.values())for(const p of cell.items){
    assert.notEqual(island.land(p.x,p.z),'sand')
    stems++
  }
  assert.ok(stems>100000)
})

test('coastal earthworks preserve the physical lanes from Hammeren to Dueodde',()=>{
  assert.ok(lanes.length>12000)
  for(const {x,z,height,surface} of lanes){
    assert.deepEqual(island.ground(x,z),{height,surface})
    assert.equal(island.waterline(x,z),0)
  }
})

test('both Fyrvej entrances keep the Sport GT planted to the gravel forecourt',()=>{
  const mode=handlingModes.find(m=>m.name==='Sport')!
  for(const [x,z,u,v] of [[1640,603,1659,580],[1709,598,1667,578]]){
    const src=network.nearest(x,z)
    assert.equal(src.road.name,'Fyrvej')
    const heading=Math.atan2(u-src.x,src.z-v)
    const car=new Car('gt').reset(src.x,src.z,heading,island.ground)
    let d=Infinity
    for(let i=0;i<6/FIXED_DT&&d>3.5;i++){
      car.step({...mode,steer:0,throttle:1,brake:0,handbrake:0},island.ground)
      assert.equal(solid.solve(car),0)
      assert.ok(car.wheels.every(w=>w.grounded))
      d=Math.hypot(car.x-u,car.z-v)
    }
    assert.ok(d<=3.5)
    assert.equal(island.surface(car.x,car.z),'gravel')
  }
  assert.equal(solid.at(beacon.x,beacon.z)?.kind,'building')
})

test('each lake has its own recovery height with navigable slopes between the basins',()=>{
  for(const {shore,water} of basins){
    const [x,z]=shore.reduce(([x,z],[a,b])=>[x+a/shore.length,z+b/shore.length],[0,0])
    assert.ok(bankDistance(x,z,shore)<0)
    assert.equal(island.waterline(x,z),water)
    assert.ok(island.height(x,z)<water-.95)
  }
  assert.equal(island.waterline(1682,621),0)
  assert.equal(island.waterline(122,6600),0)
})

test('all twenty-three postcard destinations are accessible, discoveries pay once and travel persists',()=>{
  let raw=''
  const store={getItem:()=>raw,setItem:(_key:string,text:string)=>{raw=text}}
  const career=new Career(store)
  const d=new Drive(island,network,solid,career)
  const initial=career.data.cash
  assert.equal(d.places.length,23)
  for(const [index,p] of d.places.entries()){
    assert.equal(d.visit(p),false)
    const target=destination(p)
    d.setDestination(target)
    assert.equal(d.guide!.target.spot,p.id)
    assert.ok(d.guide!.line.length>=2)
    assert.equal(solid.at(target.x,target.z,2.1),undefined,p.name)
    for(const q of d.guide!.line)if(q.s>=d.guide!.roadEnd-.6){
      assert.equal(solid.at(q.x,q.z,1.97),undefined,p.name)
      assert.ok(island.height(q.x,q.z)>island.waterline(q.x,q.z)+.6)
    }
    d.car.reset(target.x,target.z,p.approach.heading,island.ground)
    for(let i=0;i<36;i++)d.tick({throttle:0,brake:0,steer:0,handbrake:0})
    assert.equal(d.guide,null)
    assert.equal(career.data.spots[index],p.id)
    assert.equal(career.data.cash,initial+450*(index+1))
  }
  const continued=new Drive(island,network,solid,new Career(store))
  for(const p of continued.places){
    assert.equal(continued.visit(p),true)
    assert.equal(solid.at(continued.car.x,continued.car.z,2.25),undefined)
    for(let i=0;i<36;i++)continued.tick({throttle:0,brake:0,steer:0,handbrake:0})
    assert.equal(continued.career.data.cash,initial+450*d.places.length)
  }
})

test('navigation calls the first turn and distinguishes tight junctions from reversing',()=>{
  const d=new Drive(island,network,solid,new Career())
  for(const [src,id,s,sign] of [
    ['summit','echo',617,1],['summit','echo',693,-1],['fyr','hammerfyr',8255,1]
  ] as const){
    const from=d.events.find(e=>e.id===src)!.marker
    d.car.reset(from.x,from.z,from.heading,island.ground)
    d.setDestination(destination(d.places.find(p=>p.id===id)!))
    const g=d.guide!,cue=new Directions()
    const c={...sample(g.line,s),speed:25}
    g.s=s-5
    for(let i=0;i<10;i++){
      const n=cue.update(g,c,.105)
      assert.equal(n.wrongWay,false)
      assert.equal(n.bend?.direction,sign)
    }
    for(let i=3;i<g.roadEnd;i+=6){
      g.s=i
      const car={...sample(g.line,i),speed:25}
      assert.equal(cue.update(g,car,.4).wrongWay,false)
    }
    g.s=50
    const base={...sample(g.line,50),speed:15}
    const reverse={...base,heading:base.heading+Math.PI}
    assert.equal(cue.update(g,reverse,.16).wrongWay,false)
    assert.equal(cue.update(g,reverse,.22).wrongWay,true)
    assert.equal(cue.update(g,base,.16).wrongWay,false)
  }
})
