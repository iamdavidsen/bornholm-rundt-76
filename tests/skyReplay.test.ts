import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Airspace} from '../src/race/airspace'
import {sample} from '../src/race/line'
import {SkyReplay} from '../src/race/skyReplay'
import {world} from './world'

const {events,island}=world()
const tour=events.find(e=>e.id==='rundt')!
const car={...tour.marker,y:island.height(tour.marker.x,tour.marker.z),vx:0,vz:0}
const near=(a:number,b:number,tolerance=.001)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)

test('reusing pages after several full-length rewinds preserves earlier aircraft and sound',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  const run=(start:number,n:number)=>{
    for(let i=0;i<n;i++){
      a.cues.length=0
      a.advance(.1,car,2)
      if(i===17&&start<0)a.fire('sam',car,a.targets[0])
      tape.record(start+i*.1,a)
    }
  }
  run(-3,260)
  const start=tape.start,opening=tape.sample(-2,true)!.aircraft[0].x
  for(const time of [15,18,14,24]){
    tape.branch(time,a)
    run(time+.1,110)
    assert.equal(tape.start,start)
    near(tape.sample(-2,true)!.aircraft[0].x,opening)
    tape.sample(-1.4,true)
    assert.ok(tape.sample(-1.2,false)!.cues.some(q=>q.kind==='sam'))
    assert.ok(tape.sample(time+.2,true)!.mode)
  }
})

test('empty, disabled and missing coverage hide the battle without allocating a full tape',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  for(let i=0;i<60;i++)tape.record(i/60,a)
  assert.ok(tape.bytes<128*1024)
  assert.equal(tape.sample(.5,true),undefined)
  a.advance(.05,car,2)
  tape.record(1,a)
  a.advance(0,car,0)
  tape.record(1.1,a)
  a.advance(.1,car,1)
  tape.record(2,a)
  assert.equal(tape.sample(.99,false),undefined)
  assert.equal(tape.sample(1.01,false)?.mode,2)
  assert.equal(tape.sample(1.1,false),undefined)
  assert.equal(tape.sample(1.99,false),undefined)
  assert.equal(tape.sample(2,false)?.mode,1)
  assert.equal(tape.sample(3,false),undefined)
})

test('negative grid times interpolate a live clock, wrapped headings and the last subframe independently',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  a.advance(1.25,car,2)
  const f=a.aircraft[0]
  f.heading=Math.PI-.05
  const x=f.x,g=a.gate
  tape.record(-3.19,a)
  a.time+=.02
  f.x+=2;f.heading=-Math.PI+.05;g.radius=.9
  tape.record(-3.17,a)
  const b=tape.sample(-3.18,false)!
  assert.notEqual(b,a)
  assert.notEqual(b.aircraft[0],f)
  near(b.time,1.26)
  near(b.aircraft[0].x,x+1)
  near(Math.abs(b.aircraft[0].heading),Math.PI)
  near(b.gate.radius,.95)
  b.aircraft[0].x=0
  b.gate.radius=0
  assert.equal(f.x,x+2)
  assert.equal(g.radius,.9)
  assert.equal(tape.sample(-3.17,true),b)
  near(b.aircraft[0].x,f.x)
  near(b.gate.radius,g.radius)
})

test('seeking rebuilds contrails by life and never draws an aircraft or portal between respawns',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  const dt=1/60
  for(let i=0;i<=30;i++){
    a.advance(dt,car,2)
    tape.record(i*dt,a)
  }
  const f=a.targets[0],x=f.x,g=a.gate,portal=g.x
  f.start('breach',a.time+dt)
  f.x+=720
  g.serial++;g.x+=690
  a.time+=dt
  tape.record(31*dt,a)
  const b=tape.sample(30.5*dt,true)!,copy=b.aircraft[f.id]
  near(copy.x,x)
  near(b.gate.x,portal)
  assert.ok(copy.left.count>=3&&copy.right.count>=3)
  tape.sample(31*dt,false)
  near(copy.x,f.x)
  near(b.gate.x,g.x)
  assert.equal(copy.epoch,f.epoch)
  assert.equal(copy.left.count+copy.right.count,0)
  tape.sample(.5,true)
  assert.ok(copy.left.count>=3)
  assert.equal(f.left.count,0)
})

test('recorded rocket trails and impacts survive seeking, while audio fires once during forward play',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island),dt=1/60
  a.reset(car,2)
  tape.record(0,a)
  const target=a.targets.find(f=>f.kind==='needle')!
  for(let i=1;i<=27;i++){
    a.cues.length=0
    a.advance(dt,car,2)
    if(i===2)a.fire('sam',{...car,y:car.y+3},target)
    if(i===15)a.fire('tank',{x:target.x,y:target.y-1,z:target.z},target)
    tape.record(i*dt,a)
  }
  const b=tape.sample(0,true)!
  tape.sample(.09,false)
  const cue=b.cues.find(c=>c.kind==='sam')!
  assert.ok(cue)
  const position=cue.x
  tape.sample(.22,false)
  assert.ok(!b.cues.some(c=>c.id===cue.id))
  const shot=b.shots.find(s=>s.live&&s.kind==='sam')!
  assert.ok(shot.wake.count>=2)
  assert.equal(shot.target,b.aircraft[target.id])
  assert.notEqual(shot.target,target)
  tape.sample(.36,false)
  assert.ok(b.hits.some(h=>h.kind==='rupture'))
  assert.ok(b.cues.some(c=>c.kind==='rupture'))
  assert.equal(cue.x,position)
  tape.sample(.22,true)
  assert.equal(b.cues.length,0)
  assert.ok(!b.hits.some(h=>h.kind==='rupture'))
  assert.ok(shot.wake.count>=2)
  tape.sample(.36,true)
  assert.equal(b.cues.length,0)
  assert.ok(b.hits.some(h=>h.kind==='rupture'))
})

test('a recycled tracer slot has a gap, then a different muzzle, even between pose samples',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  a.reset(car,2)
  const target=a.targets[0]
  a.fire('aaa',car,target)
  tape.record(0,a)
  const s=a.shots[0],x=s.x
  a.time=.02
  s.live=false;s.x+=8
  tape.record(a.time,a)
  a.time=.03
  a.fire('aaa',{...car,x:x+240},target)
  tape.record(a.time,a)
  a.time=.1
  s.x+=.07*s.vx;s.y+=.07*s.vy;s.z+=.07*s.vz
  tape.record(a.time,a)
  const q=tape.sample(.01,true)!.shots[0]
  assert.ok(q.live)
  near(q.x,x+4)
  tape.sample(.025,false)
  assert.equal(q.live,false)
  tape.sample(.04,false)
  assert.ok(q.live)
  near(q.x,x+240+s.vx*.01)
  near(q.muzzle.x,x+240)
  assert.equal(q.wake.count,0)
})

test('a tracer visible for one refresh survives keyframe decimation',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  a.reset(car,2)
  tape.record(0,a)
  a.time=.02
  a.fire('aaa',car,a.targets[0])
  tape.record(a.time,a)
  a.time=.04
  a.shots[0].live=false
  tape.record(a.time,a)
  a.time=.12
  tape.record(a.time,a)
  assert.equal(tape.sample(.01,true)!.shots[0].live,false)
  assert.equal(tape.sample(.02,false)!.shots[0].live,true)
  assert.equal(tape.sample(.04,false)!.shots[0].live,false)
})

test('the rolling battle stays below 14 MB and preserves several minutes of a moving island tour',()=>{
  const a=new Airspace(island),tape=new SkyReplay(island),dt=1/30
  const reference=[]
  for(let i=0;i<660/dt;i++){
    const time=i*dt,p=sample(tour.line,time*35)
    const driver={...p,y:island.height(p.x,p.z),vx:35*Math.sin(p.heading),vz:-35*Math.cos(p.heading)}
    a.cues.length=0
    a.advance(dt,driver,2)
    if(i%5===0&&a.targets.length)a.fire('aaa',{...driver,y:driver.y+3},a.targets[0])
    tape.record(time,a)
    if(i%97===0)reference.push({time,clock:a.time,serial:a.gate.serial,deck:a.ready.deck,ronne:a.ready.ronne,
      flights:a.aircraft.map(f=>({phase:f.phase,epoch:f.epoch,number:f.number,x:f.x,y:f.y,z:f.z}))})
  }
  assert.ok(tape.bytes<14_000_000&&tape.end-tape.start>180)
  assert.ok(tape.start>0)
  assert.equal(tape.sample(0,true),undefined)
  for(const entry of reference.reverse()){
    if(entry.time<tape.start)break
    const frame=tape.sample(entry.time,true)!
    near(frame.time,entry.clock)
    assert.equal(frame.cues.length,0)
    assert.equal(frame.gate.serial,entry.serial)
    near(frame.ready.deck,entry.deck)
    near(frame.ready.ronne,entry.ronne)
    for(const f of frame.aircraft){
      const live=entry.flights[f.id]
      assert.equal(f.phase,live.phase)
      assert.equal(f.number,live.number)
      assert.equal(f.epoch,live.epoch)
      if(f.active)assert.ok(Math.hypot(f.x-live.x,f.y-live.y,f.z-live.z)<.55)
    }
  }
})
