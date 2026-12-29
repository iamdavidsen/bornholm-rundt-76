import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career} from '../src/profile'
import {FIXED_DT} from '../src/drive/physics'
import {Airspace} from '../src/race/airspace'
import {Drive} from '../src/race/drive'
import {Session} from '../src/race/session'
import {IslandClock} from '../src/race/sky'
import {RaceTape} from '../src/race/replay'
import {SkyReplay} from '../src/race/skyReplay'
import {Retakes} from '../src/race/retake'
import {sample} from '../src/race/line'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,network,island}=world()
const full={steer:0,brake:0,throttle:1,handbrake:false}
function open(id='fyr',mode:0|1|2=2){
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  const clock=new IslandClock(c),o=new Obstacles()
  const d=new Drive(island,network,o,c)
  const e=events.find(p=>p.id===id)!
  island.setConditions(clock.start(e.id))
  const s=d.session=new Session(e,c,island,o)
  d.car=s.player.car
  s.elapsed=0
  const tape=new RaceTape(s,island),sky=new SkyReplay(island),a=new Airspace(island)
  const h=new Retakes(d,clock,a)
  a.reset(d.car,mode)
  const record=()=>{
    sky.record(s.elapsed,a)
    h.capture(s.elapsed+11)
  }
  record()
  function tick(n:number,input=full){
    for(let i=0;i<n&&!s.result;i++){
      island.setConditions(clock.tick(FIXED_DT))
      d.tick(input)
      tape.record()
      s.signals.length=0
      if(i%2===1){
        a.cues.length=0;a.advance(FIXED_DT*2,d.car,mode)
        record()
      }
    }
  }
  return {c,d,s,tape,sky,h,a,clock,tick,record}
}
const road=(r:Session)=>r.entrants.map(e=>({position:e.s,split:e.gateTimes.slice(),finish:e.finish,offset:e.pace?.offset,
  car:JSON.parse(JSON.stringify(e.car))}))
const flight=(a:Airspace)=>a.aircraft.map(e=>[e.x,e.y,e.z,e.phase,e.turnAt,e.goal.x,e.health,e.epoch,e.heading,e.pursuit?.id])
test('rewind restores a real pack, steering, shafts, wet grip, weather and aircraft at a complete tick',()=>{
  const {s,d,h,sky,tape,tick,a,clock,c}=open('harbour')
  tick(528)
  assert.ok(h.ready)
  const idx=h.length-1,elapsed=s.elapsed,cars=road(s),wings=flight(a)
  const before=structuredClone(clock.live),mileage=c.data.mileage
  assert.ok(d.car.speed>10)
  const curve={...full,steer:.25,throttle:.87}
  tick(216,curve)
  const future=road(s)
  tick(168,{...full,handbrake:true})
  const cash=c.data.cash
  assert.equal(h.resume(idx,tape,sky),elapsed+11)
  assert.equal(s.elapsed,elapsed)
  assert.deepEqual(road(s),cars)
  assert.deepEqual(flight(a),wings)
  assert.deepEqual(clock.live,before)
  assert.equal(c.data.mileage,mileage)
  assert.equal(c.data.cash,cash)
  assert.equal(tape.end,elapsed)
  assert.equal(sky.end,elapsed)
  assert.equal(h.length,idx+1)
  tick(216,curve)
  assert.deepEqual(road(s),future)
  assert.equal(tape.sample(s.elapsed+3).elapsed,tape.end)
  assert.ok(sky.sample(s.elapsed,true))
})
test('overwriting future splits, recoveries and a rival finish does not preserve abandoned racing results',()=>{
  const {s,d,h,sky,tape,tick,c}=open('duel')
  tick(360)
  const idx=h.length-1,other=s.entrants.find(e=>e!==s.player)!,saved=c.data.cash
  other.s=s.event.length-.07
  const p=sample(s.event.line,other.s)
  other.car.reset(p.x,p.z,p.heading,island.ground,27)
  other.next=s.event.gates.length-1
  for(let i=0;i<other.next;i++)other.gateTimes.push((i+1)*.025)
  s.recover()
  tick(36)
  assert.ok(other.finish)
  assert.equal(s.cars.length,1)
  assert.equal(s.resets,1)
  assert.ok(h.resume(idx,tape,sky))
  assert.equal(other.finish,0)
  assert.equal(other.next,0)
  assert.equal(other.gateTimes.length,0)
  assert.equal(s.cars.length,2)
  assert.equal(s.resets,0)
  assert.equal(d.car,s.player.car)
  tick(84)
  assert.equal(tape.sample(tape.end).entrants.find(e=>e!==tape.sample(tape.end).player)!.finish,0)
  assert.equal(c.data.cash,saved)
})
test('cash cannot be replayed and an abandoned race cannot overwrite the next one',()=>{
  const {s,h,tape,d,c,sky,tick}=open('duel')
  tick(252)
  const row=s.player
  row.s=s.event.length-.04;row.next=s.event.gates.length-1
  const p=sample(s.event.line,row.s,0)
  row.car.reset(p.x,p.z,p.heading,island.ground,24)
  tick(4)
  assert.ok(s.result)
  const paid=structuredClone(c.data)
  assert.equal(h.ready,false)
  assert.equal(h.resume(0,tape,sky),undefined)
  assert.deepEqual(c.data,paid)
  d.end()
  assert.equal(h.resume(0,tape,sky),undefined)
})
test('a rolling full grid stays bounded through consecutive retakes with the air show disabled',()=>{
  const {s,h,tape,sky,tick}=open('rundt',0)
  tick(1560)
  const size=h.bytes
  assert.ok(size<7*1024*1024,String(size))
  assert.ok(h.length<=81&&h.end-h.start>7.95)
  assert.ok(h.resume(10,tape,sky))
  const first=tape.end
  tick(1200)
  assert.equal(h.bytes,size)
  assert.ok(h.start>first)
  const current=s.elapsed
  for(const bad of [NaN,-1,Infinity,h.length,7.5])assert.equal(h.resume(bad,tape,sky),undefined)
  assert.equal(s.elapsed,current)
  for(let i=0;i<4;i++){
    const t=h.end-.8,idx=h.indexAt(t+.0001)
    assert.ok(h.resume(idx,tape,sky))
    assert.ok(Math.abs(tape.end-t)<1e-5)
    tick(36)
  }
  assert.equal(sky.sample(s.elapsed,false),undefined)
})
test('a time-trial session never captures or accepts retakes',()=>{
  const {d,clock,a,s,c,sky,tape}=open()
  d.session=new Session({...s.event,field:1,special:{kind:'solo'}},c,island,d.obstacles)
  const h=new Retakes(d,clock,a)
  for(let i=0;i<60;i++){d.session.elapsed=i;h.capture(i)}
  assert.equal(h.length,0)
  assert.equal(h.resume(0,tape,sky),undefined)
})
