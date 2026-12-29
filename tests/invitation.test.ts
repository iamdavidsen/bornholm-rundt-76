import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {accept,encodeRace,invite,readRace,sharedSplit,type Invitation} from '../src/race/invitation'
import {dayLengths,modes,worldPlan} from '../src/world/conditions'
import {Career} from '../src/profile'
import {Drive} from '../src/race/drive'
import {PinPlanner} from '../src/race/pinCourse'
import {grids} from '../src/race/pinRace'
import {events,island,net,obstacles} from './defence-terrain'

const town=(name:string)=>net.towns.find(s=>s.name===name)!
const shape:Invitation={
  origin:{x:3906.7854237,z:1777.444324,heading:-17.50040333},target:{x:3478.785655,z:4198.344441},
  via:[],loop:false,style:'scenic',field:10,decimetres:50151,sky:worldPlan(23.451,'squall',48)
}
test('a link round trips every forecast and grid without rounding a pin',()=>{
  for(const field of grids)for(const weather of modes)for(const cycle of dayLengths){
    const value={...shape,field,sky:{hour:23.99673,phase:1140.888,weather,cycle}}
    const hash=encodeRace(value)
    assert.match(hash,/^#race=[A-Za-z0-9_-]+$/)
    assert.ok(hash.length<122)
    assert.deepEqual(readRace(hash),value)
  }
})
test('malformed or unsupported links never reach route planning',()=>{
  const text=encodeRace(shape)
  for(const hash of ['','#','route','#race=🚗','#race=%23','#race=A'.padEnd(5000,'_'),
     text+'==',text+'.',text.slice(0,-2),text.slice(0,-4),text+'x',text+'Yx']){
    assert.equal(readRace(hash),undefined)
  }
  for(const change of [
    {origin:{...shape.origin,x:NaN}},{target:{x:1,z:Infinity}},{target:{x:-2,z:310}},
    {via:Array(4).fill(shape.origin)},{via:[{x:0,z:10003}]},{decimetres:23},
    {sky:worldPlan(24)},{sky:worldPlan(-1)},{sky:worldPlan(2,'clear',25)},
    {sky:{...shape.sky,phase:NaN}},{sky:{...shape.sky,phase:1500}}
  ])assert.equal(readRace(encodeRace({...shape,...change})),undefined)
  for(const gates of [[],[0],[1,1],[1,.99],[100,99],[158000],[1,NaN]]){
    assert.equal(readRace(encodeRace({...shape,run:{driver:3,setup:'gravel',difficulty:0,gates}})),undefined)
  }
})
test('a shared 20-car loop keeps the exact road, gates and weather, leaving an unrelated save alone',()=>{
  const driver=new Drive(island,net,obstacles,new Career()),start=new PinPlanner()
  start.start(driver,town('Dueodde'),['Gudhjem','Vang','Rønne'].map(town),true)
  assert.ok(start.route?.turnaround)
  start.adjust('pin-20')
  assert.ok(start.event&&start.event.field===20)
  const sky={...worldPlan(4.761,'changing',8),phase:985.989}
  const run={driver:8,setup:'tarmac' as const,difficulty:2,gates:start.event.gates.map(g=>Math.round(g.s*35.68)/1000)}
  const hash=invite(start,sky,run)
  const plan=readRace(hash)!
  assert.ok(plan?.run)
  const guest=new Drive(island,net,obstacles,new Career()),view=new PinPlanner()
  guest.car.x=events[4].marker.x
  guest.car.z=events[4].marker.z
  const {x,z,heading}=guest.car,save=JSON.stringify(guest.career.data)
  assert.equal(accept(plan,guest,view),true)
  assert.equal(JSON.stringify(guest.career.data),save)
  assert.deepEqual([guest.car.x,guest.car.z,guest.car.heading],[x,z,heading])
  const e=view.event!
  assert.equal(e.id,start.event.id)
  assert.equal(e.field,20)
  assert.deepEqual(e.gates,start.event.gates)
  assert.deepEqual(e.line,start.event.line)
  assert.deepEqual(guest.career.forecast(e.id),sky)
  assert.deepEqual(e.special?.kind==='pin'&&e.special.benchmark,run)
  assert.equal(invite(view,sky,run),hash)
  assert.equal(sharedSplit(run,[]),null)
  assert.equal(sharedSplit(run,[run.gates[0]-.041]),-.041)
  assert.equal(sharedSplit(run,run.gates),0)
  assert.equal(sharedSplit(run,[...run.gates.slice(0,-1),run.gates.at(-1)!+.087]),.087)
  assert.equal(accept({...plan,decimetres:plan.decimetres+1},guest,new PinPlanner()),false)
  assert.equal(accept({...plan,run:{...run,gates:run.gates.slice(0,-1)}},guest,new PinPlanner()),false)
  assert.equal(JSON.stringify(guest.career.data),save)
  assert.deepEqual(guest.career.prize(e),driver.career.prize(start.event))
})
test('a short plain sprint travels intact without a target time',()=>{
  const d=new Drive(island,net,obstacles,new Career()),p=new PinPlanner(),reader=new PinPlanner()
  p.start(d,town('Årsdale'))
  p.adjust('pin-2')
  const plan=readRace(invite(p,d.career.data.sky))
  assert.ok(plan&&!plan.run)
  assert.equal(accept(plan,d,reader),true)
  assert.equal(reader.field,2)
  assert.deepEqual(reader.event,p.event)
})
