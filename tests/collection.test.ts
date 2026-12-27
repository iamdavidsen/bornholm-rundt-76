import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {Career,restore,showroom,catalog} from '../src/profile'
import {VEHICLES} from '../src/render/vehicles'
import {SPECS,FIXED_DT as dt} from '../src/drive/spec'
import {Drive,testAreas} from '../src/race/drive'
import {Obstacles} from '../src/world/obstacles'
import {prepareAirfield} from '../src/world/airfield'
import {preparePlayground,playground} from '../src/world/playground'
import {world} from './world'

const {network,island}=world()
const solid=new Obstacles()
const flora=new Map()
prepareAirfield(island,solid,flora)
preparePlayground(island,network,solid,flora)
solid.linkWild(island,flora,[])
function profile(){
  let data:string|null=null
  return new Career({getItem:()=>data,setItem:(_,s)=>{data=s}})
}

test('ten complete chassis, 16 two-driver teams and separate persistent race numbers',()=>{
  assert.equal(showroom.length,10)
  assert.equal(VEHICLES.length,32)
  assert.equal(new Set(VEHICLES.map(v=>v.number)).size,32)
  assert.equal(new Set(VEHICLES.map(v=>v.team)).size,16)
  assert.equal(new Set(VEHICLES.map(v=>v.body)).size,10)
  for(const [id,v] of VEHICLES.entries()){
    const twin=VEHICLES[v.teammate]
    assert.equal(id,v.id)
    assert.equal(twin.team,v.team)
    assert.equal(twin.body,v.body)
    assert.equal(twin.teammate,id)
    assert.notEqual(twin.number,v.number)
    assert.notEqual(twin.driver,v.driver)
    const s=SPECS[v.body]
    assert.ok(Math.abs(s.wheelbase-v.wheelbase)<.00001)
    assert.ok(Math.abs(s.track-v.track)<.00001)
    assert.ok(Math.abs((s.rearTrack??s.track-.008)-v.rearTrack)<.001)
    assert.ok(Math.abs(s.radius-v.radius)<.00001)
    assert.ok(v.wheels.length===4&&v.wheels.every(p=>p.length===3&&p[1]===s.radius))
    const path=(n:string)=>new URL('../public/cars/'+n,import.meta.url)
    const buffer=readFileSync(path(v.body+'.glb'))
    const glb=JSON.parse(buffer.toString('utf8',20,20+buffer.readUInt32LE(12)))
    assert.equal(glb.extras.kind,v.body)
    if(glb.extras.base!==id)assert.equal(readFileSync(path(String(id).padStart(2,'0')+'.webp')).toString('ascii',8,12),'WEBP')
  }
})
test('new models can be bought once and both driver numbers survive reload',()=>{
  for(const body of showroom){
    const c=profile(),first=VEHICLES.find(v=>v.body===body)!
    const price=catalog[body].price
    c.data.cash=price
    assert.ok(c.select(first.teammate))
    assert.equal(c.data.cash,0)
    assert.equal(restore(JSON.stringify(c.data)).current,first.teammate)
    assert.ok(c.select(first.id))
    assert.equal(c.data.cash,0)
    assert.deepEqual(restore(JSON.stringify(c.data)).owned,c.data.owned)
  }
  assert.equal(profile().data.cash,3500)
  assert.ok(catalog.dune.price<=3500&&catalog.sprint.price<=3500)
  assert.equal(profile().select(29),false)
})
test('test-driving all 32 entries leaves credits, records, position, mileage, time trials and route intact',()=>{
  const c=profile(),d=new Drive(island,network,solid,c)
  d.routeTo(d.events[3])
  d.save()
  const guide=d.guide,original=d.car,progress=JSON.stringify(c.data)
  assert.equal(d.tryVehicle(-1),false)
  for(const v of VEHICLES){
    assert.ok(d.tryVehicle(v.id,v.id%3))
    assert.equal(d.car.body,v.body)
    assert.equal(d.guide,null)
    assert.equal(d.switchVehicle(0),false)
    assert.equal(d.begin(d.events[0]),false)
    assert.equal(d.travel(d.events[0]),false)
    assert.equal(d.tryVehicle(1),false)
    for(let i=0;i<6/dt;i++)d.tick({throttle:1,brake:0,steer:0,handbrake:0,stability:.44})
    assert.ok(d.car.speed>10)
    const at=v.id%testAreas.length
    d.testStart(at)
    d.reset()
    assert.equal(d.car.x,testAreas[at].pose.x)
    d.save()
    assert.equal(d.returnVehicle(),v.id)
    assert.equal(d.car,original)
    assert.equal(d.guide,guide)
    assert.equal(JSON.stringify(c.data),progress)
  }
})
test('R recovers to the jumps in free practice and reset during a trial preserves earlier damage',()=>{
  const d=new Drive(island,network,solid,profile())
  assert.ok(d.practice('jumps'))
  assert.ok(d.atAirfield&&d.atJumps)
  const {x,z}=d.car
  d.car.x+=2;d.reset()
  assert.equal(d.car.x,x)
  assert.equal(d.car.z,z)
  assert.ok(d.tryVehicle(20,2))
  const p=d.car
  const get=(step:number)=>{
    for(let i=0;i<step;i++)d.tick({throttle:1,brake:0,steer:0,handbrake:0,stability:.44})
  }
  get(360)
  assert.ok(p.speed>10)
  const time=d.trial!.time
  d.reset()
  assert.equal(d.trial?.time,time)
  assert.equal(p.x,x)
  assert.equal(p.z,z)
})


const pedal={throttle:1,brake:0,steer:0,handbrake:0,stability:.44}
function jumpRun(d:Drive,high=false){
  if(d.trial)d.testStart(2)
  else assert.ok(d.practice('jumps'))
  let last=0
  const results:{distance:number,airtime:number,bonus:number,status:string}[]=[]
  for(let i=0;i<11.25/dt;i++){
    // The high line only needs a brief left keypress. No position edits.
    d.tick(high&&i*dt>=2.19&&i*dt<2.39?{...pedal,steer:-1}:pedal)
    const j=d.jumps
    if(j.visible&&j.metres!==last&&!['flight','landing'].includes(j.status)){
      results.push({distance:j.metres,airtime:j.seconds,bonus:j.bonus,status:j.status})
      last=j.metres
    }
    if(playground.uv(d.car.x,d.car.z).u>-210)break
  }
  return results
}
test('real keyboard takeoffs earn three one-time milestones, shared by every chassis',()=>{
  const c=profile(),d=new Drive(island,network,solid,c)
  assert.ok(d.switchVehicle(20))
  assert.equal(c.data.cash,300)
  const low=jumpRun(d)
  assert.deepEqual(low.map(x=>x.bonus),[250,500])
  assert.ok(low[0].distance>15&&low[1].distance>22)
  assert.equal(c.data.cash,1050)
  const high=jumpRun(d,true)
  assert.equal(high.length,2)
  assert.ok(high[1].distance>40&&high[1].airtime>1.3)
  assert.equal(high[1].bonus,850)
  assert.equal(c.data.cash,1900)
  assert.equal(c.longestJump,c.data.jumps.dune)
  assert.equal(c.data.total,1600)
  assert.equal(restore(JSON.stringify(c.data)).jumps.dune,high[1].distance)
  assert.ok(d.switchVehicle(21))
  assert.deepEqual(jumpRun(d,true).map(x=>x.bonus),[0,0])
  assert.ok(d.switchVehicle(0))
  const gt=jumpRun(d)
  assert.deepEqual(gt.map(x=>x.bonus),[0,0])
  assert.equal(gt[1].status,'car')
  assert.equal(c.data.jumps.gt,gt[1].distance)
  assert.equal(c.data.cash,1900)
})
test('test runs measure real air without changing the saved collection',()=>{
  const c=profile(),d=new Drive(island,network,solid,c)
  d.save()
  const frozen=JSON.stringify(c.data)
  assert.ok(d.tryVehicle(22,2))
  const jumps=jumpRun(d,true)
  assert.equal(jumps.length,2)
  assert.ok(jumps[1].distance>40)
  assert.deepEqual(jumps.map(x=>x.status),['test','test'])
  assert.deepEqual(jumps.map(x=>x.bonus),[0,0])
  d.returnVehicle()
  assert.equal(JSON.stringify(c.data),frozen)
  assert.equal(d.jumps.visible,0)
})
test('resetting, a collision or a wet landing cannot complete a jump',()=>{
  const c=profile(),d=new Drive(island,network,solid,c)
  for(const mode of ['air','impact','water','landing']){
    d.practice('jumps')
    for(let i=0;i<9/dt;i++){
      d.tick(pedal)
      if(mode==='air'&&d.jumps.visible>0)break
      if(mode!=='air'&&d.jumps.status==='landing')break
    }
    assert.ok(d.jumps.visible>0)
    if(mode==='impact'||mode==='water'){
      if(mode==='impact')d.car.impact=12
      d.jumps.tick(d.car,mode==='water'?-.1:2,c)
      for(let i=0;i<65;i++)d.tick(pedal)
    }else d.reset()
    assert.equal(d.jumps.visible,0)
    assert.equal(c.data.cash,3500)
    assert.equal(c.longestJump,0)
  }
})
test('jump data migrates from older profiles and rejects unknown or invalid entries',()=>{
  assert.deepEqual(restore('{"current":0}').jumps,{})
  assert.deepEqual(restore('{"jumps":{"dune":100,"bad":10,"gt":-9}}').jumps,{})
  const c=profile()
  for(const m of [-1,0,3.8,NaN,Infinity])assert.equal(c.recordJump(m).bonus,0)
  assert.equal(c.recordJump(42).bonus,1600)
  assert.equal(c.recordJump(99).bonus,0)
})
