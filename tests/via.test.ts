import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {FIXED_DT} from '../src/drive/physics'
import {angle,distance,type XZ} from '../src/math'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {Drive} from '../src/race/drive'
import {project,sample} from '../src/race/line'
import {PinPlanner,pinEvent} from '../src/race/pinCourse'
import {pinRoutes,type PinRoute} from '../src/race/pinRace'
import {IslandClock} from '../src/race/sky'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {network:net,island,events}=world(),solid=new Obstacles()
const town=(name:string)=>net.towns.find(t=>t.name===name)!
const start=sample(events[0].line,9)
const final=town('Dueodde')
const stops=['Gudhjem','Vang','Rønne'].map(town)
const draft=(via:readonly XZ[],loop:boolean)=>pinRoutes(net,island,solid,start,final,{via,loop})

function check(route:PinRoute,loop:boolean){
  const event=pinEvent(route,route.maxField),{line,marker,finish,length}=route
  assert.ok(distance(marker,start)<99)
  assert.equal(!!route.turnaround,loop)
  assert.equal(route.via!.length,3)
  if(loop){
    assert.ok(distance(marker,finish)<.01)
    assert.ok(Math.abs(angle(marker.heading-finish.heading))<.2)
    assert.ok(project(line,marker.x,marker.z,0,48).s<1)
    assert.ok(project(line,marker.x,marker.z,length-4,48).s>length-1)
  }else assert.ok(distance(marker,finish)>1000)
  const controls=[...route.via!,route.turnaround??finish]
  let previous=0
  for(const [i,p] of controls.entries()){
    const raw=stops[i]??final
    assert.ok(distance(p,net.nearest(raw.x,raw.z))<66)
    assert.ok(p.s>previous+100)
    assert.ok(event.gates.some(g=>Math.abs(g.s-p.s)<33))
    previous=p.s
  }
  let heading=marker.heading
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],yaw=Math.atan2(b.x-a.x,a.z-b.z)
    assert.ok(Math.abs(angle(yaw-heading))<2.01)
    assert.ok(b.s-a.s>.09&&b.s-a.s<3.32)
    heading=yaw
  }
  previous=0
  for(const g of event.gates){
    assert.ok(g.s-previous>100&&g.s-previous<=300)
    assert.equal(g.finish,g.s===length)
    previous=g.s
  }
  assert.equal(previous,length)
  assert.equal(event.special?.kind,'pin')
}

test('Quick and Scenic follow the same three marked stops in order both point-to-point and on a closed loop',()=>{
  for(const loop of [true,false]){
    const {quick,scenic}=draft(stops,loop)
    assert.ok(quick&&scenic)
    check(quick,loop);check(scenic,loop)
    assert.ok(scenic.length>quick.length)
    for(const [i,p] of quick.via!.entries())assert.ok(distance(p,scenic.via![i])<.1)
    if(loop)assert.ok(distance(quick.turnaround!,scenic.turnaround!)<.1)
  }
})

test('the draft locks a destination and waits for the next one. Sharing an origin does not move the car',()=>{
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const d=new Drive(island,net,solid,career),p=new PinPlanner()
  const original={x:d.car.x,z:d.car.z}
  const source={...start},via=stops.map(q=>({...q}))
  p.start(d,via[0],[],false,source)
  source.heading+=Math.PI;source.x+=300
  assert.ok(p.route&&p.origin&&distance(p.origin,start)<.01)
  for(const [i,stop] of via.entries()){
    assert.equal(p.add(d),true)
    assert.equal(p.routes.reason,'finish')
    assert.ok(!p.route&&!p.event)
    assert.equal(p.add(d,stop),false)
    stop.x+=250
    p.pick(d,via[i+1]??final)
  }
  assert.equal(p.add(d),false)
  p.toggleLoop(d)
  p.adjust('pin-scenic')
  p.adjust('pin-10')
  const share=JSON.parse(JSON.stringify({origin:p.origin,target:p.target,via:p.via,loop:p.loop}))
  const copy=new PinPlanner()
  copy.start(d,share.target,share.via,share.loop,share.origin)
  copy.adjust('pin-scenic');copy.adjust('pin-10')
  assert.ok(copy.route?.turnaround&&copy.event)
  assert.equal(copy.event.id,p.event?.id)
  assert.deepEqual(copy.event.gates,p.event?.gates)
  assert.equal(copy.field,10)
  assert.equal(distance(original,d.car),0)
  assert.equal(d.session,null)
  assert.equal(p.remove(d),true)
  assert.equal(p.remove(d,0),true)
  assert.equal(p.via.length,1)
  p.clear(d)
  assert.equal(p.loop,false)
  assert.equal(p.via.length,0)
  p.adjust('pin-quick')
  const ordinary=pinRoutes(net,island,solid,start,final)
  assert.equal(p.event?.id,pinEvent(ordinary.quick!,6).id)
  assert.deepEqual(draft([],false),ordinary)
})

test('repeat taps retain the shared comparison until the actual style or effective grid changes',()=>{
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const d=new Drive(island,net,solid,career),p=new PinPlanner()
  p.start(d,final,stops,true,start)
  const shared=p.event
  assert.ok(shared&&shared.field===6)
  p.adjust('pin-quick')
  p.adjust('pin-6')
  assert.equal(p.event,shared)
  p.adjust('pin-scenic')
  const scenic=p.event
  assert.ok(scenic&&scenic!==shared)
  p.adjust('pin-scenic')
  p.adjust('pin-6')
  assert.equal(p.event,scenic)
  p.adjust('pin-2')
  assert.notEqual(p.event,scenic)
  assert.equal(p.event?.field,2)
})

test('a series on one road must run in order, and cannot double back through oncoming traffic',()=>{
  const road=net.roads.find(r=>r.length>1600)!
  const through=[350,770,1190].map(s=>sample(road.line,s))
  const straight=pinRoutes(net,island,solid,sample(road.line,95),sample(road.line,1500),{via:through,loop:false})
  assert.ok(straight.quick&&straight.quick.length<1600)
  const outOfOrder=[through[0],through[2],through[1]]
  assert.equal(draft(outOfOrder,false).quick,undefined)
  assert.equal(draft([stops[0],stops[0]],true).reason,'order')
  assert.equal(draft([...stops,final],true).reason,'unsafe')
  assert.equal(draft([{x:Infinity,z:4}],false).reason,'unsafe')
})

test('a real grid races back across the seam with every flag, one payout and no season record',()=>{
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const d=new Drive(island,net,solid,career),clock=new IslandClock(career)
  const target=town('Årsdale')
  const base=pinRoutes(net,island,solid,start,target,{via:[],loop:true}).quick!
  const via=[sample(base.line,base.length*.21)]
  const route=pinRoutes(net,island,solid,start,target,{via,loop:true}).quick!
  const event=pinEvent(route,6),cash=career.data.cash
  island.setConditions(clock.start(event.id))
  assert.ok(d.begin(event))
  const r=d.session!,me=r.player
  const pilot=new Driver(event.line,r.entrants.indexOf(me),.64,island.ground)
  // Let the entire field reach the finish before the results screen.
  for(let tick=0;tick<120*380&&!r.result;tick++){
    island.setConditions(clock.tick(FIXED_DT))
    const input=pilot.update(d.car,me.s,r.cars,me.s)
    if(me.s>135&&d.car.speed>14)input.throttle=0
    d.tick(input)
  }
  for(const a of r.entrants){
    assert.equal(a.resets,0)
    assert.equal(a.gateTimes.length,event.gates.length)
    assert.ok(a.finish>0)
  }
  assert.ok(r.result&&r.result.total>0)
  const balance=cash+r.result.total
  assert.equal(balance,career.data.cash)
  d.end()
  assert.ok(distance(d.car,route.marker)<4)
  assert.equal(balance,career.data.cash)
  assert.deepEqual(career.data.records,{})
  assert.equal(d.events.length,19)
})
