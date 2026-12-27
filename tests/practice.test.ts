import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,showroom,handlingModes,catalog} from '../src/profile'
import {Drive} from '../src/race/drive'
import {VEHICLES} from '../src/render/vehicles'
import {FIXED_DT as dt,type Body} from '../src/drive/spec'
import {Obstacles} from '../src/world/obstacles'
import {prepareAirfield,airfield} from '../src/world/airfield'
import {world} from './world'

const {network,island}=world()
const solid=new Obstacles()
prepareAirfield(island,solid,new Map())
const sport={...handlingModes[1],throttle:1,brake:0,steer:0,handbrake:0}
const run=()=>new Drive(island,network,solid,new Career({getItem:()=>null,setItem:()=>{}}))
const id=(body:Body)=>VEHICLES.find(c=>c.body===body)!.id
function drag(d:Drive,body:Body){
  assert.ok(d.tryVehicle(id(body),1))
  const p=d.meters
  assert.equal(p.state,'ready')
  for(let i=0;i<120;i++)d.tick({...sport,throttle:0})
  assert.equal(p.seconds,0)
  let dx=0
  for(let i=0;i<20/dt&&p.metres<airfield.sprint.length;i++){
    d.tick(sport)
    dx=Math.max(dx,Math.abs(airfield.uv(d.car.x,d.car.z).v-airfield.center))
  }
  assert.equal(p.state,'finish',body+' clean pass')
  assert.equal(p.metres,400)
  assert.ok(p.split>3.5&&p.split<8&&p.seconds>11&&p.seconds<18,body+' timing')
  const result={dx,time:p.seconds,split:p.split,trap:p.speed*3.6}
  for(let i=0;i<120;i++)d.tick({...sport,brake:1,throttle:0})
  assert.equal(p.seconds,result.time)
  assert.equal(p.speed*3.6,result.trap)
  assert.equal(d.returnVehicle(),id(body))
  assert.equal(p.visible,0)
  return result
}
test('all ten cars complete the physical 400 m strip with W in Sport, dry and wet',()=>{
  const d=run(),original=structuredClone(d.career.data)
  const dry=showroom.map(body=>{
    const v=drag(d,body)
    assert.ok(v.dx<4,body+' wandered '+v.dx)
    assert.ok(Math.abs(v.split-catalog[body].launch)<.09)
    return v
  })
  assert.equal(Math.max(...dry.map(v=>v.trap)),dry[showroom.indexOf('arrow')].trap)
  assert.ok(Math.max(...dry.map(v=>v.time))-Math.min(...dry.map(v=>v.time))>3)
  island.setConditions({rain:1,damp:1,mist:.4,wind:.4,night:.8})
  try{
    for(const [i,body] of showroom.entries()){
      const wet=drag(d,body)
      assert.ok(wet.time>dry[i].time&&wet.split>dry[i].split,body+' wet performance')
      assert.ok(wet.dx<8)
    }
  }finally{island.setConditions({rain:0,damp:0,mist:0,wind:0,night:0})}
  assert.deepEqual(d.career.data,original)
})
test('the timing line rejects a shortcut and the clock clears on reset or change of area',()=>{
  const d=run()
  d.practice(true)
  for(let i=0;i<360;i++)d.tick(sport)
  assert.ok(d.meters.visible)
  const q=airfield.pos(airfield.sprint.u+55,airfield.center+19)
  Object.assign(d.car,q)
  d.tick(sport)
  assert.equal(d.meters.visible,0)
  d.reset()
  assert.equal(d.meters.state,'ready')
  assert.equal(d.meters.seconds,0)
  assert.equal(d.meters.split,0)
  d.practice(false)
  assert.equal(d.meters.state,'idle')
})
test('count sustained powered rotations on either lock without counting a front-drive circle',()=>{
  const d=run()
  for(const [b,steer] of [['gt',-1],['gt',1],['muscle',-1],['sprint',-1]] as const){
    d.tryVehicle(id(b),0)
    let top=0
    for(let i=0;i<11/dt;i++){
      d.tick({...sport,steer})
      top=Math.max(top,d.meters.turns)
    }
    if(b==='sprint')assert.equal(top,0)
    else {
      assert.ok(top>1.7,b+' should sustain two rotations')
      assert.ok(d.meters.peak>.65)
      for(let i=0;i<1/dt;i++)d.tick({...sport,throttle:0})
      assert.ok(d.meters.visible>0)
      for(let i=0;i<2/dt;i++)d.tick({...sport,throttle:0})
      assert.equal(d.meters.visible,0)
    }
    d.returnVehicle()
  }
})
test('a fresh donut can begin while the previous score is fading',()=>{
  const {car:c,meters:p}=run()
  Object.assign(c,airfield.spawn,{speed:8,slip:-.61,yawRate:2,grounded:true})
  for(let i=0;i<3.2/dt;i++)p.tick(c,1)
  assert.ok(p.turns>1)
  for(let i=0;i<.6/dt;i++)p.tick(c,0)
  assert.equal(p.state,'result')
  assert.ok(p.visible>0)
  c.slip=.41
  c.yawRate=-2
  p.tick(c,1)
  assert.equal(p.state,'spin')
  assert.ok(p.turns>0&&p.turns<.01)
  assert.equal(p.peak,.41)
  assert.equal(p.visible,0)
})
test('the 100 km/h split and finish use independent sub-tick crossings',()=>{
  const {car:c,meters:p}=run()
  Object.assign(c,airfield.strip,{speed:0})
  p.reset(c)
  function sample(metres:number,speed:number){
    Object.assign(c,airfield.pos(airfield.sprint.u+metres,airfield.center),{speed})
    p.tick(c,1)
  }
  sample(0,0)
  sample(399.9,100/3.6-1)
  sample(400.1,100/3.6+3)
  assert.equal(p.state,'finish')
  assert.ok(Math.abs(p.seconds-2.5*dt)<1e-10)
  assert.ok(Math.abs(p.split-2.25*dt)<1e-10)
  assert.ok(Math.abs(p.speed-(100/3.6+1))<1e-9)
})
