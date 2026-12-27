import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT} from '../src/drive/physics'
import type {Body} from '../src/drive/spec'
import {handlingModes} from '../src/profile'
import {prepareAirfield,airfield} from '../src/world/airfield'
import {preparePlayground,playground as course,playgroundSpawn} from '../src/world/playground'
import {makeTowns} from '../src/world/towns'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {network,island,events}=world()
const solid=new Obstacles()
makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
prepareAirfield(island,solid,flora)
const fixed=Array.from(new Set(Array.from(solid.bins.values()).flat().filter(o=>o.kind!=='tree')))
const checkpoints=[...network.roads.flatMap(r=>r.line),...events.flatMap(r=>r.line),...geology,...fixed]
  .filter(p=>p.x>1160&&p.x<1710&&p.z>6310&&p.z<6900)
  .map(({x,z})=>({x,z,sample:island.ground(x,z)}))
for(let u=-311;u<536;u+=2)for(let v=-155;v<82;v+=2){
  const {x,z}=airfield.pos(u,v)
  if(airfield.contains(x,z))checkpoints.push({x,z,sample:island.ground(x,z)})
}
preparePlayground(island,network,solid,flora)
solid.linkWild(island,flora,geology)
const {pos,uv,main,high,reverse}=course
const sport=handlingModes.find(m=>m.name==='Sport')!

test('runway, skidpan, roads, races, buildings and granite retain their sampled surface',()=>{
  assert(checkpoints.length>2500)
  for(const {x,z,sample} of checkpoints)assert.deepEqual(island.ground(x,z),sample)
  for(let u=-462;u<=-229;u+=2){
    for(const v of [main,high,reverse]){
      const {x,z}=pos(u,v)
      assert(!airfield.contains(x,z))
      assert(!solid.at(x,z,2.1))
      assert(['grass','gravel'].includes(island.surface(x,z)))
    }
  }
})

function launch(body:Body,v:number){
  const p=pos(course.launch,v)
  const car=new Car(body).reset(p.x,p.z,playgroundSpawn.heading,island.ground)
  const jumps:{takeoff:number,landing:number,duration:number,clearance:number}[]=[]
  let takeoff=0,flight=0,clearance=0
  for(let tick=0;tick<17/FIXED_DT;tick++){
    const q=uv(car.x,car.z),braking=q.u>=-253
    car.step({...sport,steer:0,throttle:braking?0:1,brake:braking?1:0,handbrake:0},island.ground)
    assert.equal(solid.solve(car),0)
    if(car.wheels.every(w=>!w.grounded)){
      if(!flight)takeoff=q.u
      flight+=FIXED_DT
      clearance=Math.max(clearance,car.y-island.height(car.x,car.z))
    }else if(flight){
      if(flight>.11)jumps.push({takeoff,landing:q.u,duration:flight,clearance})
      flight=clearance=0
    }
    assert(Math.abs(car.roll)<.19&&Math.abs(q.v-v)<4.4,'unsteered run stays on the marked line')
    if(braking&&car.speed<.5)break
  }
  assert.equal(jumps.length,2,body+' completes both lips')
  assert(Math.abs(jumps[0].takeoff-course.first)<5&&Math.abs(jumps[1].takeoff-course.second)<5)
  assert(jumps[0].clearance>.11&&jumps[0].clearance<.9)
  assert(car.wheels.every(w=>w.grounded)&&car.speed<.51)
  assert(uv(car.x,car.z).u<-171,'braking room before the terminal')
  return jumps
}

test('the standing-start line gives the GT two recoverable jumps without steering',()=>{
  const [a,b]=launch('gt',main)
  assert(a.duration>.2&&b.duration>.35)
})
for(const body of ['dune','pickup'] as const){
  test(body+' follows the real graded mesh into both jumps, with a higher split and a broad braking area',()=>{
    const [a,b]=launch(body,main)
    const [,tall]=launch(body,high)
    assert(a.landing-a.takeoff>11&&b.landing-b.takeoff>18)
    assert(b.clearance>.31&&b.clearance<1.4)
    assert(tall.clearance>1.8&&tall.duration>b.duration+.34)
    assert(tall.landing>-289&&tall.landing<-255)
  })
}

test('both sapling verges use ordinary live trunks and break away above impact speed',()=>{
  const plants=[...flora.values()].flatMap(c=>c.items).filter(p=>{
    const {u,v}=uv(p.x,p.z)
    return u>=-416&&u<-276&&Math.abs(v-reverse)<10&&p.index<7
  })
  for(const side of [-1,1]){
    const row=plants.filter(p=>(uv(p.x,p.z).v-reverse)*side>0)
    assert(row.length>=6)
    for(const p of row){
      const o=solid.at(p.x,p.z)
      assert(o?.kind==='tree'&&o.asset===p)
      assert(Math.abs(p.y+.06-island.height(p.x,p.z))<.002)
    }
    const p=row[0],{u,v}=uv(p.x,p.z),from=pos(u-5,v)
    const car=new Car('pickup').reset(from.x,from.z,playgroundSpawn.heading,island.ground,19)
    for(let i=0;i<42&&!p.motion;i++){
      car.step({...sport,steer:0,throttle:.65,brake:0,handbrake:0},island.ground)
      solid.solve(car)
    }
    assert(p.motion)
    assert.equal(solid.at(p.x,p.z),undefined)
  }
  solid.breakables.restore()
})
