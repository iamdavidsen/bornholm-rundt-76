import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {FIXED_DT} from '../src/drive/physics'
import {Career} from '../src/profile'
import {sample} from '../src/race/line'
import {RaceTape} from '../src/race/replay'
import {Session} from '../src/race/session'
import {seatWheels} from '../src/render/suspension'
import {VEHICLES} from '../src/render/vehicles'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,island}=world()
const career=()=>new Career({getItem:()=>null,setItem:()=>{}})
const session=(id='fyr',save=career())=>new Session(events.find(e=>e.id===id)!,save,island,new Obstacles())
const full={steer:0,brake:0,throttle:1,handbrake:false}
const near=(x:number,y:number,epsilon=.0005)=>assert.ok(Math.abs(x-y)<epsilon,`${x} != ${y}`)

test('capture on the grid, sample all cars on one clock and never borrow the solver’s mutable state',()=>{
  const s=session(),tape=new RaceTape(s,island)
  assert.equal(tape.ready,false)
  assert.ok(tape.bytes<256*1024)
  assert.equal(tape.start,s.elapsed)
  const first=tape.sample(-Infinity)
  assert.ok(first.cut)
  assert.equal(first.elapsed,tape.start)
  assert.equal(first.place,s.position)
  assert.equal(first.car,first.player.car)
  assert.deepEqual(first.entrants.map(row=>row.id),s.ids)
  assert.equal(first.entrants[s.entrants.indexOf(s.player)],first.player)
  const cars=first.entrants.map(e=>e.car)
  assert.equal(new Set(cars).size,s.entrants.length)
  for(const [i,row] of first.entrants.entries()){
    const src=s.entrants[i]
    assert.notEqual(src,row)
    assert.notEqual(src.gateTimes,row.gateTimes)
    assert.equal(row.pace,undefined)
    assert.notEqual(row.car,src.car)
    assert.notEqual(row.car.transmission,src.car.transmission)
    assert.notEqual(row.car.controls,src.car.controls)
    for(let n=0;n<4;n++)assert.notEqual(row.car.wheels[n],src.car.wheels[n])
  }
  const startX=s.player.car.x
  first.car.x=-90
  first.car.wheels[0].spin=440
  first.player.gateTimes.push(1)
  assert.equal(s.player.car.x,startX)
  assert.equal(s.player.car.wheels[0].spin,0)
  assert.equal(s.player.gateTimes.length,0)
  for(let n=0;n<480;n++){s.tick(full);tape.record()}
  assert.ok(tape.ready)
  near(tape.duration,4)
  const end=tape.sample(Infinity)
  assert.equal(end,first)
  assert.ok(end.cut)
  for(const [i,row] of end.entrants.entries()){
    assert.equal(row.car,cars[i])
    near(row.car.x,s.entrants[i].car.x)
    near(row.car.z,s.entrants[i].car.z)
    near(row.car.rpm,s.entrants[i].car.rpm)
    assert.equal(row.gateTimes.length,0)
  }
  assert.equal(tape.sample(tape.end-.01).cut,false)
  near(tape.sample(NaN).car.x,startX)
})

test('heading takes the short arc while four independent wheel spins preserve speed and reversals',()=>{
  const s=session('duel'),c=s.player.car
  s.elapsed=2
  c.heading=Math.PI-.05
  c.steer=-.1
  c.vy=1.5
  c.grounded=false
  c.y+=2
  c.roll=.42
  c.pitch=.31
  c.airTime=.2
  c.surface='sand'
  for(const [i,w] of c.wheels.entries()){
    w.grounded=false
    w.surface=i===0?'sand':'grass'
    w.omega=i===1?-360:360
    w.spin=50
    w.offset=-.08
  }
  const tape=new RaceTape(s,island)
  s.elapsed+=1/24
  c.heading=-Math.PI+.05
  c.steer=.3
  c.vy=1.1
  c.airTime+=1/24
  c.brake=1
  c.skid=.8
  c.soil=.4
  c.dust=.6
  c.gear=2
  c.rpm=4000
  c.transmission.boost=.7
  for(const [i,w] of c.wheels.entries()){
    w.slip=.4
    w.steer=i<2?.36:0
    w.scrubbing=3
    w.damp=.9
    if(i===2)w.omega=-360
    else w.spin-=w.omega/24
  }
  tape.record()
  const pose=tape.sample(2+1/48).car
  near(pose.heading,Math.PI)
  near(pose.steer,.1)
  near(pose.vy,1.3)
  near(pose.airTime,.2+1/48)
  near(pose.brake,.5)
  near(pose.skid,.4)
  near(pose.soil,.2)
  near(pose.dust,.3)
  near(pose.transmission.boost,.35)
  assert.equal(pose.gear,1)
  assert.equal(pose.grounded,false)
  assert.equal(pose.surface,'sand')
  near(pose.wheels[0].spin,42.5)
  near(pose.wheels[1].spin,57.5)
  near(pose.wheels[2].spin,46.25)
  near(pose.wheels[2].omega,0)
  near(pose.wheels[0].steer,.18)
  near(pose.wheels[0].slip,.2)
  near(pose.wheels[0].scrubbing,1.5)
  near(pose.wheels[0].damp,.45)
  assert.equal(pose.wheels[0].surface,'sand')
  assert.equal(pose.wheels[1].surface,'grass')
  tape.sample(tape.end)
  assert.equal(pose.gear,2)
  assert.equal(pose.transmission.rpm,4000)
  // Compare with the live rigid mount projection at the same attitude.
  seatWheels(c,island,VEHICLES[s.player.id].wheels)
  for(const [i,w] of pose.wheels.entries()){
    const other=c.wheels[i]
    near(w.x,other.x)
    near(w.y,other.y)
    near(w.z,other.z)
    near(w.offset,other.offset)
  }
})

test('camera scouting returns independent player poses without seeking the presented frame',()=>{
  const s=session(),c=s.player.car
  s.elapsed=4
  c.heading=Math.PI-.05
  const tape=new RaceTape(s,island)
  s.elapsed+=1/24
  c.x+=1;c.y+=.2;c.z+=.5;c.speed=28;c.heading=-Math.PI+.05
  s.player.s+=1.2
  tape.record()
  s.elapsed+=.5
  s.recover()
  tape.record()
  const live=tape.sample(4),x=live.car.x
  const mid=tape.peek(4+1/48)
  near(mid.x,x+.5)
  near(mid.heading,Math.PI)
  near(mid.speed,14)
  const reset=tape.peek(Infinity)
  assert.equal(reset.resets,1)
  assert.equal(tape.peek(s.elapsed-.001).resets,0)
  assert.notEqual(reset,tape.peek(Infinity))
  reset.x=-40
  near(tape.peek(Infinity).x,c.x)
  assert.equal(live.elapsed,4)
  assert.equal(live.car.x,x)
  assert.equal(live.resets,0)
  assert.equal(tape.sample(4+1/48).cut,false)
  for(const key of ['x','y','z','heading','speed'] as const)assert.equal(live.car[key],mid[key])
  assert.equal(live.s,mid.s)
})

test('a recovery between scheduled frames cuts exactly on its tick without interrupting rivals',()=>{
  const s=session('duel'),enemy=s.entrants[0]
  s.elapsed=25
  s.player.car.x+=80
  const x=s.player.car.x,z=enemy.car.z
  const tape=new RaceTape(s,island)
  s.elapsed+=FIXED_DT
  enemy.car.z+=.25
  s.recover()
  tape.record()
  const half=s.elapsed-FIXED_DT/2
  const f=tape.sample(half)
  near(f.car.x,x)
  near(f.entrants[0].car.z,z+.125)
  assert.equal(f.resets,0)
  assert.ok(tape.sample(s.elapsed).cut)
  near(f.car.x,s.player.car.x)
  near(f.player.hiddenFor,1.2)
  assert.equal(f.resets,1)
  assert.equal(tape.sample(s.elapsed).cut,false)
  assert.ok(tape.sample(half).cut)
  near(f.car.x,x)
})

test('impacts, landings and shifts retain their tick without pre-triggering audio or camera effects',()=>{
  const s=session(),c=s.player.car
  s.elapsed=22
  c.grounded=false
  const tape=new RaceTape(s,island)
  s.elapsed+=FIXED_DT
  c.grounded=true
  c.landing=5
  tape.record()
  s.elapsed+=FIXED_DT
  c.impact=12
  c.impactX=c.x+1
  c.impactStamp++
  tape.record()
  s.elapsed+=FIXED_DT
  c.gear=2
  c.shiftTime=.12
  tape.record()
  const car=tape.sample(22+FIXED_DT*.9).car
  assert.equal(car.landing,0)
  tape.sample(22+FIXED_DT*1.5)
  assert.equal(car.landing,5)
  assert.equal(car.impact,0)
  tape.sample(22+FIXED_DT*2.5)
  assert.equal(car.impact,12)
  near(car.impactX,c.impactX)
  assert.equal(car.gear,1)
  assert.equal(car.shiftTime,0)
  tape.sample(s.elapsed)
  assert.equal(car.gear,2)
  near(car.shiftTime,.12)
  near(car.transmission.shiftTime,.12)
})

test('a rival across the finish holds a single pose and wheel phase for visual coast-out',()=>{
  const s=session('duel'),rival=s.entrants[0]
  s.elapsed=140
  rival.next=s.event.gates.length-1
  rival.gateTimes=Array.from({length:rival.next},(_,i)=>6*(i+1))
  rival.s=s.event.length-.1
  const p=sample(s.event.line,rival.s)
  rival.car.reset(p.x,p.z,p.heading,island.ground,30)
  const tape=new RaceTape(s,island)
  for(let n=0;n<65;n++){s.tick(full);tape.record()}
  assert.ok(rival.finish>140&&rival.finish<140+FIXED_DT)
  assert.ok(rival.car.wheels[0].omega>20)
  for(let i=0;i<50;i++){
    const row=tape.sample(rival.finish+i*.01).entrants[0]
    assert.equal(row.finish,rival.finish)
    near(row.car.x,rival.car.x)
    near(row.car.z,rival.car.z)
    near(row.car.wheels[0].spin,rival.car.wheels[0].spin)
  }
})

test('a paid photo finish retains sub-tick order, timing and one payout across replays and re-entry',()=>{
  for(const win of [true,false]){
    const save=career(),s=session('duel',save),event=s.event
    s.elapsed=130
    for(const row of s.entrants){
      row.next=event.gates.length-1
      row.gateTimes=Array.from({length:row.next},(_,i)=>6*(i+1))
      row.s=event.length-((row===s.player)===win?.04:.14)
      const p=sample(event.line,row.s,row===s.player?1.8:-1.8)
      row.car.reset(p.x,p.z,p.heading,island.ground,21)
    }
    const tape=new RaceTape(s,island)
    s.tick(full)
    tape.record()
    assert.ok(s.result&&s.result.total>0)
    const paid=structuredClone(save.data),winnings={...s.result}
    const cars=JSON.stringify(s.entrants.map(e=>e.car))
    assert.equal(tape.end,winnings.time)
    for(let n=0;n<4;n++){
      const f=tape.sample(tape.start)
      assert.equal(f.player.finish,0)
      assert.equal(f.next,event.gates.length-1)
      assert.deepEqual(f.player.gateTimes,s.player.gateTimes.slice(0,-1))
      if(!win){
        const rival=s.entrants[0]
        assert.equal(tape.sample(rival.finish-.0001).entrants[0].finish,0)
        const crossed=tape.sample(rival.finish).entrants[0]
        assert.equal(crossed.finish,rival.finish)
        near(crossed.car.x,rival.car.x)
        near(crossed.car.z,rival.car.z)
        assert.equal(f.player.finish,0)
      }
      tape.sample(tape.end)
      assert.equal(f.place,win?1:2)
      assert.equal(f.place,winnings.place)
      assert.equal(f.player.finish,winnings.time)
      assert.equal(f.next,event.gates.length)
      assert.deepEqual(f.player.gateTimes,s.player.gateTimes)
      const rival=f.entrants[0]
      assert.equal(rival.finish,win?0:s.entrants[0].finish)
      assert.equal(rival.next,event.gates.length-Number(win))
      assert.equal(rival.gateTimes.length,rival.next)
      tape.record()
    }
    const next=new RaceTape(session('duel',save),island)
    assert.equal(next.ready,false)
    assert.equal(next.sample(next.start).player.finish,0)
    assert.notEqual(tape.sample(tape.end).car,next.sample(next.start).car)
    assert.deepEqual(s.result,winnings)
    assert.deepEqual(save.data,paid)
    assert.equal(JSON.stringify(s.entrants.map(e=>e.car)),cars)
  }
})

test('a full island grid wraps twice and stays seekable within its memory budget',()=>{
  const s=session('rundt')
  s.elapsed=0
  s.player.car.x=0
  const tape=new RaceTape(s,island)
  const startBytes=tape.bytes
  for(let n=1;n<=24*450;n++){
    s.elapsed=n/24
    s.player.car.x=n/12
    tape.record()
  }
  assert.ok(startBytes<256*1024)
  assert.ok(tape.bytes<=32*1024*1024)
  assert.ok(tape.start>0)
  assert.equal(tape.end,450)
  assert.ok(tape.duration>=150&&tape.duration<=220)
  near(tape.sample(0).car.x,tape.start*2)
  for(let i=0;i<165;i++){
    const time=tape.start+tape.duration*((i*97)%165)/165
    const frame=tape.sample(time)
    near(frame.car.x,time*2)
    assert.equal(tape.peek(time).x,frame.car.x)
    assert.equal(frame.entrants.length,20)
  }
  near(tape.sample(500).car.x,900)
})
