import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {FIXED_DT as dt} from '../src/drive/physics'
import {distance} from '../src/math'
import {Career} from '../src/profile'
import {exportCareer,readCareer} from '../src/careerFile'
import {Drive} from '../src/race/drive'
import {Driver} from '../src/race/ai'
import {crossringEvent,highLine} from '../src/race/crossring'
import {sample} from '../src/race/line'
import {entryList,Session} from '../src/race/session'
import {VEHICLES} from '../src/render/vehicles'
import {playground as course} from '../src/world/playground'
import {net,events,island,obstacles} from './defence-terrain'

const track=crossringEvent(),red=highLine(track)
function career(){
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  c.options.difficulty=2
  return c
}

test('Dirt Circuit is separate from the calendar and follows both actual gravel lanes',()=>{
  assert.equal(events.length,19)
  assert.ok(!events.some(e=>e.id===track.id))
  assert.equal(track.special?.kind,'crossring')
  assert.equal(track.laps,2)
  assert.ok(Math.abs(track.lapLength-563.08)<.01)
  assert.equal(track.length,2*track.lapLength)
  assert.equal(track.field,6)
  for(const {id} of VEHICLES){
    const grid=entryList(track,id)
    assert.equal(new Set(grid).size,track.field)
    assert.equal(grid.indexOf(id),3)
  }
  for(const line of [track.line,red])for(let s=0;s<track.lapLength;s+=.5){
    const p=sample(line,s),q=sample(line,s+track.lapLength)
    assert.ok(distance(p,q)<1e-6)
    assert.equal(island.surface(p.x,p.z),'gravel')
    assert.ok(!obstacles.at(p.x,p.z,2))
  }
  const ramp=(v:number)=>course.pos(course.second,v)
  for(const [line,v] of [[track.line,course.main],[red,course.high]] as const){
    assert.ok(line.some(p=>distance(p,ramp(v))<1.3))
  }
  assert.equal(track.gates.filter(g=>g.finish).length,1)
  for(const [i,g] of track.gates.entries()){
    assert.ok(g.s-(track.gates[i-1]?.s??0)>32)
    for(const lane of [track.line,red])assert.ok(distance(sample(lane,g.s),g)<g.radius-1.6)
  }
  const launch=sample(track.line,3+(track.field-1)*3.94+6.96)
  for(const g of [launch,...track.gates]){
    for(const d of [1,-1]){
      const r=d*(g.width*.5+.8)
      assert.ok(!obstacles.at(g.x+r*Math.cos(g.heading),g.z+r*Math.sin(g.heading),1))
    }
  }
})

test('the approach and jump start offer the race only in a slow free-roam car',()=>{
  const c=career(),d=new Drive(island,net,obstacles,c)
  d.practice('jumps')
  assert.ok(d.atCrossring)
  d.car.speed=11.2
  assert.ok(!d.atCrossring)
  d.practice()
  assert.ok(!d.atCrossring)
  assert.ok(d.begin(track))
  assert.ok(!d.atCrossring)
  d.end()
  assert.ok(d.atCrossring)
  assert.ok(distance(d.car,track.marker)<3.05)
  assert.ok(!obstacles.at(d.car.x,d.car.z,2.4))
  assert.equal(d.events.length,19)
  assert.equal(d.starts.length,20)
  assert.ok(d.tryVehicle(1))
  assert.ok(!d.atCrossring)
  d.returnVehicle()
  assert.ok(d.atCrossring)
})

test('only the first win on each chassis pays the Dirt Circuit bonus and saves are compatible',()=>{
  const c=career(),drive={events,places:[]}
  const before=JSON.parse(exportCareer(c.data))
  delete before.career.crossring
  assert.deepEqual(readCareer(JSON.stringify(before),drive).crossring,{})
  for(const entry of [{gt:{best:2,medal:-1}},{arrow:{best:72,medal:1}},{gt:{best:0,medal:2}},null]){
    before.career.crossring=entry
    assert.throws(()=>readCareer(JSON.stringify(before),drive))
  }
  assert.equal(c.forecast('crossring').hour,16.75)
  const wealth=c.data.cash
  c.options.difficulty=0
  const pays=Array.from({length:6},(_,i)=>c.prize(track,i+1).total)
  assert.equal(pays[0],5900)
  assert.ok(pays.every((val,i)=>val>0&&(!i||val<pays[i-1])))
  const runner=c.record(track,2,70)
  assert.equal(runner.bonus,0)
  const first=c.record(track,1,69.45)
  assert.equal(first.bonus,1200)
  assert.equal(first.paintAward,undefined)
  c.options.difficulty=2
  c.select(VEHICLES.find(v=>v.body==='gt'&&v.id!==0)!.id,'gravel')
  const pro=c.record(track,1,70.5)
  assert.equal(pro.bonus,0)
  assert.ok(!pro.personalBest)
  assert.equal(pro.best,69.45)
  c.data.owned.push('dune')
  c.select(VEHICLES.find(v=>v.body==='dune')!.id,'gravel')
  const buggy=c.record(track,1,60.9)
  assert.equal(buggy.bonus,1200)
  assert.equal(c.data.cash,wealth+runner.total+first.total+pro.total+buggy.total)
  c.data.skies.crossring={...c.forecast('crossring'),hour:7}
  const p=readCareer(exportCareer(c.data),drive)
  assert.equal(p.skies.crossring.hour,7)
  assert.deepEqual(p.crossring,{gt:{best:69.45,medal:3},dune:{best:60.9,medal:3}})
  for(const book of [p.records,p.mako,p.eclipse])assert.deepEqual(book,{})
})

test('a tyre on the merge does not redirect the guide to the high lane',()=>{
  const race=new Session(track,career(),island,obstacles),p=race.player
  for(const s of [269,273,277,281,284,311,399,451,458,464,469]){
    const q=sample(track.line,s,-3.6)
    p.s=s
    p.car.x=q.x
    p.car.z=q.z
    assert.equal(race.guidance,track.line)
  }
  for(const s of [304,325,409,428]){
    const q=sample(red,s,1)
    p.s=s
    p.car.x=q.x
    p.car.z=q.z
    assert.ok(race.guidance===race.outside)
  }
})

test('the next marker stays over the selected jump lane on both laps',()=>{
  const race=new Session(track,career(),island,obstacles),p=race.player
  for(const [i,gate] of track.gates.entries()){
    p.next=i
    if(gate.width<=24){
      assert.equal(race.gateMarker,gate)
      continue
    }
    for(const lane of [track.line,race.outside!]){
      p.s=gate.s-33
      const car=sample(lane,p.s)
      p.car.x=car.x
      p.car.z=car.z
      const aim=sample(race.guidance,gate.s)
      assert.ok(distance(race.gateMarker,aim)<.001)
      assert.equal(race.gate,gate)
      if(i%7!==2)assert.ok(lane===race.guidance)
    }
  }
})

test('crossing the infield cannot score either bank, even on lap two',()=>{
  let banks=0
  for(const [i,g] of track.gates.entries()){
    const {u}=course.uv(g.x,g.z)
    if(u>=course.west-course.radius*.5&&u<=course.east+course.radius*.5)continue
    banks++
    const race=new Session(track,career(),island,obstacles),p=race.player
    const x=Math.sin(g.heading),z=-Math.cos(g.heading),infield=g.radius+2
    race.elapsed=40
    p.s=g.s-.05
    p.next=i
    p.car.reset(g.x-x*.05-z*infield,g.z-z*.05+x*infield,g.heading,island.ground,13)
    race.tick({throttle:0,brake:0,handbrake:false,steer:0})
    assert.ok((p.car.x-g.x)*x+(p.car.z-g.z)*z>0)
    assert.equal(p.next,i)
    assert.equal(race.result,null)
  }
  assert.equal(banks,4)
})

for(const [body,outer] of [['gt',false],['gt',true],['dune',true]] as const){
  test(body+' completes two laps under power via the '+(outer?'red':'teal')+' flags',()=>{
    const c=career()
    if(!c.data.owned.includes(body))c.data.owned.push(body)
    c.select(VEHICLES.find(v=>v.body===body)!.id,body==='dune'?'gravel':'factory')
    const s=new Session(track,c,island,obstacles),p=s.player
    const pilot=new Driver(outer?red:track.line,1,.95,island.ground,p.id,true)
    let air=0,best=0
    const seen=new Set<number>()
    let rivalTookRed=false
    while(!s.result&&s.elapsed<125){
      const car=p.car
      s.tick(s.grid?{steer:0,throttle:0,brake:0,handbrake:true}:pilot.update(car,p.s,s.cars,p.s,dt))
      if(s.grid)continue
      const leader=s.entrants[0].car
      const rival=course.uv(leader.x,leader.z)
      if(Math.abs(rival.u-course.second)<1.5&&Math.abs(rival.v-course.high)<5)rivalTookRed=true
      const {u,v}=course.uv(car.x,car.z)
      if(Math.abs(u-course.second)<1.5&&Math.abs(v-(outer?course.high:course.main))<5){
        seen.add(s.lap)
        assert.equal(s.guidance===s.outside,outer)
      }
      air=car.wheels.every(w=>!w.grounded)?air+dt:0
      best=Math.max(best,air)
    }
    assert.ok(s.result)
    assert.equal(s.entrants.reduce((n,r)=>n+r.resets,0),0)
    assert.equal(p.gateTimes.length,track.gates.length)
    assert.ok(p.gateTimes.every((v,i)=>v>(p.gateTimes[i-1]??0)))
    assert.equal(seen.size,2)
    assert.ok(rivalTookRed)
    assert.ok(best>(outer?.5:.2),'air time '+best)
    assert.ok(!c.data.records[track.id])
  })
}
