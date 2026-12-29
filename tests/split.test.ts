import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Career} from '../src/profile'
import {FIXED_DT} from '../src/drive/physics'
import {Driver} from '../src/race/ai'
import {Navigator} from '../src/race/navigator'
import {advance,skyAt,worldPlan} from '../src/world/conditions'
import {VEHICLES} from '../src/render/vehicles'
import {Obstacles} from '../src/world/obstacles'
import {Drive} from '../src/race/drive'
import {sample} from '../src/race/line'
import {RaceTape} from '../src/race/replay'
import {Retakes} from '../src/race/retake'
import {entryList,Session} from '../src/race/session'
import {IslandClock} from '../src/race/sky'
import {splitEvent,splitPace,station,type SplitChoice,type SplitWay} from '../src/race/split'
import {distance} from '../src/math'
import {world} from './world'

const {network,island,events}=world()
const event=splitEvent(network)
if(event.special?.kind!=='split')throw new Error('Missing course plan')
const plan=event.special.plan
const {tarmac,gravel,fork,first,shared}=plan
const ways=['tarmac','gravel'] as const
const coast={steer:0,throttle:0,brake:0,handbrake:false}
function open(){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const obstacles=new Obstacles()
  const r=new Session(event,career,island,obstacles)
  r.elapsed=40
  const p=r.player
  p.next=first
  p.gateTimes=Array.from({length:first},(_,i)=>i+1)
  function put(way:SplitWay,s:number,offset=0,speed=15){
    const q=sample(plan[way].line,s,offset)
    p.s=s
    p.car.reset(q.x,q.z,q.heading,island.ground,speed)
  }
  put('tarmac',fork-40)
  return {r,p,put,career,obstacles}
}

test('two actual roads link identical start, merge and finish beams',()=>{
  assert.equal(event.id,'split')
  assert.equal(events.some(e=>e.id===event.id),false)
  assert.equal(event.line,tarmac.line)
  assert.equal(event.gates,tarmac.gates)
  assert.equal(tarmac.gates.length,gravel.gates.length)
  assert.ok(tarmac.length-gravel.length>550)
  assert.ok(distance(sample(tarmac.line,fork),sample(gravel.line,fork))<.001)
  assert.ok(distance(sample(tarmac.line,tarmac.merge),sample(gravel.line,gravel.merge))<.001)
  for(const way of ways){
    const road=plan[way],g=road.gates
    assert.equal(g.at(-1)?.s,road.length)
    assert.equal(sample(road.line,fork+90).surface,way==='gravel'?'gravel':'asphalt')
    assert.ok(g[first-1].s<fork&&g[first].s>fork+35)
    assert.ok(g[shared-1].s<road.merge-35&&g[shared].s>road.merge+30)
    for(let i=0;i<g.length;i++){
      const gap=g[i].s-(g[i-1]?.s??0)
      assert.ok(gap>=65&&gap<=310)
      assert.ok(distance(sample(road.line,g[i].s),g[i])<.001)
      assert.equal(g[i].finish,i===g.length-1)
      const d=distance(tarmac.gates[i],gravel.gates[i])
      assert.ok(i<first||i>=shared?d<.001:d>18)
    }
  }
})

test('represented drivers are unique, the front two commit to opposite roads',()=>{
  for(const [id] of VEHICLES.entries()){
    const ids=entryList(event,id)
    assert.equal(ids.length,event.field)
    assert.equal(new Set(ids).size,event.field)
    assert.equal(ids[4],id)
    assert.ok(ids.every(driver=>VEHICLES[driver]))
    assert.equal(VEHICLES[ids[0]].body,'gt')
    assert.equal(VEHICLES[ids[1]].body,'rs')
  }
  const {r,p}=open()
  assert.equal(p.way,'open')
  assert.equal(r.entrants[0].way,'gravel')
  assert.equal(r.entrants[1].way,'tarmac')
  for(const [i,row] of r.entrants.entries())if(row.pace){
    assert.equal(row.way,i%2?'tarmac':'gravel')
    assert.equal(row.pace.line,r.routeFor(row).line)
  }
})

test('only clear fast fields need a pace adjustment and it is fixed on the grid',()=>{
  for(const road of ways){
    assert.equal(splitPace(road,0,0),1)
    assert.equal(splitPace(road,2,1),1)
  }
  assert.ok(splitPace('tarmac',2,0)<splitPace('gravel',2,0))
  assert.ok(splitPace('tarmac',2,0)<splitPace('tarmac',1,0))
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  c.options.difficulty=2
  const obstacles=new Obstacles()
  island.setConditions(skyAt(worldPlan(18,'clear')))
  const clear=new Session(event,c,island,obstacles),rival=clear.entrants[1].pace!,pace=rival.skill
  island.setConditions(skyAt(worldPlan(18,'fog')))
  const fog=new Session(event,c,island,obstacles)
  assert.ok(fog.entrants[1].pace!.skill>pace)
  assert.equal(rival.skill,pace)
  island.setConditions(skyAt(worldPlan(18,'clear')))
})

for(const way of ways)test(way+' is selected by driving, reversible before the first beam and binding after it',()=>{
  const {r,p,put}=open()
  const road=plan[way],other=way==='gravel'?'tarmac':'gravel'
  put(way,fork+4)
  r.tick(coast)
  assert.equal(p.way,'open')
  put(other,fork+16,2)
  r.tick(coast)
  assert.equal(p.way,other)
  put(other,fork-10)
  r.tick(coast)
  assert.equal(p.way,'open')
  put(way,fork+17,-2)
  r.tick(coast)
  assert.equal(p.way,way)
  assert.equal(r.guidance,road.line)
  assert.equal(r.gate,road.gates[first])
  assert.equal(r.remaining,road.length-p.s)
  put(way,r.gate.s-.06)
  r.tick(coast)
  assert.equal(p.next,first+1)
  // Driving back through the fork and into the other route cannot yield
  // an extra checkpoint or move the recovery car to a different road.
  put(way,fork-10)
  r.tick(coast)
  assert.equal(p.way,way)
  put(other,plan[other].gates[first+1].s-.06)
  r.tick(coast)
  assert.equal(p.next,first+1)
  assert.equal(r.gate,road.gates[first+1])
  put(way,r.gate.s+12)
  r.tick(coast)
  assert.ok(r.missed)
  for(let n=0;n<200&&!p.resets;n++)r.tick(coast)
  assert.equal(p.resets,1)
  assert.equal(p.way,way)
  assert.ok(p.s<r.gate.s-28&&distance(p.car,sample(road.line,p.s))<.02)
  assert.equal(p.next,first+1)
  assert.ok(!r.missed)
})

test('a clear left exit updates the guide while the two roads are still near each other',()=>{
  const {p,r,put}=open()
  put('gravel',fork+10)
  p.car.heading=sample(tarmac.line,fork+10).heading
  r.tick(coast)
  assert.equal(p.way,'open')
  put('gravel',fork+10)
  r.tick(coast)
  assert.equal(p.way,'gravel')
  assert.equal(r.guidance,gravel.line)
  assert.equal(r.gate,gravel.gates[first])
  assert.equal(p.next,first)
})

test('one late correction needs an actual lane, heading and room before either gate',()=>{
  const {p,r,put}=open()
  // A sliding buggy can briefly be nearer the paved centre at +10 m
  // before making the gravel turn. This is still one open choice.
  put('tarmac',fork+10,-3.2)
  r.tick(coast)
  assert.equal(p.way,'open')
  put('gravel',fork+17,3.2)
  r.tick(coast)
  assert.equal(p.way,'gravel')
  put('tarmac',fork+23,-5.1)
  r.tick(coast)
  assert.equal(p.way,'gravel')
  put('tarmac',fork+26)
  p.car.heading+=Math.PI
  r.tick(coast)
  assert.equal(p.way,'gravel')
  put('tarmac',fork+29)
  r.tick(coast)
  assert.equal(p.way,'tarmac')
  put('gravel',fork+38)
  r.tick(coast)
  assert.equal(p.way,'tarmac')
  put('tarmac',fork-11)
  r.tick(coast)
  assert.equal(p.way,'open')
  put('tarmac',fork+22)
  r.tick(coast)
  put('gravel',gravel.gates[first].s-.05)
  r.tick(coast)
  assert.equal(p.way,'tarmac')
  assert.equal(p.next,first)
})

test('paired stations classify the middle, actual road metres settle the finish',()=>{
  let last=-1
  for(let s=0;s<gravel.length;s+=.9){
    const mapped=station(plan,s,'gravel')
    assert.ok(mapped>last)
    assert.ok(Math.abs(station(plan,mapped,'tarmac','gravel')-s)<.00001)
    last=mapped
  }
  for(const [i,g] of gravel.gates.entries())
    assert.ok(Math.abs(station(plan,g.s,'gravel')-tarmac.gates[i].s)<.00001)
  const {r,p}=open(),a=r.entrants[0],b=r.entrants[1]
  p.way='gravel'
  p.next=a.next=b.next=first+1
  p.gateTimes[first]=40
  b.gateTimes[first]=32
  assert.equal(r.checkpointDelta,null)
  a.gateTimes[first]=39
  assert.equal(r.checkpointDelta,1)
  p.next=a.next=b.next=shared+1
  p.gateTimes[shared]=95
  b.gateTimes[shared]=93
  assert.equal(r.checkpointDelta,2)
  p.s=gravel.merge+120
  a.s=p.s-2
  b.s=tarmac.merge+119
  assert.ok(b.s>p.s+500)
  assert.equal(r.position,1)
  const tape=new RaceTape(r,island)
  const before=r.elapsed
  b.s+=2
  r.elapsed+=.1
  tape.record()
  assert.equal(r.position,2)
  assert.equal(tape.sample(before).place,1)
  assert.equal(tape.sample(r.elapsed).place,2)
  p.s=gravel.length
  assert.ok(Math.abs(r.fraction()-1)<1e-8)
})

test('a retake before the fork can take the other exit and replay both sides of the decision',()=>{
  const {r,p,put,obstacles,career}=open()
  const d=new Drive(island,network,obstacles,career)
  d.session=r
  d.car=p.car
  const h=new Retakes(d,new IslandClock(career)),tape=new RaceTape(r,island)
  const capture=()=>{tape.record();h.capture(r.elapsed)}
  capture()
  const start=r.elapsed
  for(let i=0;i<70;i++){r.tick(coast);capture()}
  const pick=(way:SplitWay)=>{
    const other=way==='gravel'?'tarmac':'gravel'
    put(other,fork+18)
    r.tick(coast)
    capture()
    const initial=r.elapsed
    put(way,fork+32)
    r.tick(coast)
    capture()
    const frame=tape.sample(r.elapsed)
    assert.equal(frame.player.way,way)
    assert.equal(frame.car.transmission.manual,p.car.transmission.manual)
    assert.equal(r.routeFor(frame.player).line,plan[way].line)
    put(way,plan[way].gates[first].s-.04)
    r.tick(coast)
    capture()
    assert.equal(p.next,first+1)
    assert.equal(tape.sample(r.elapsed).player.way,way)
    assert.equal(tape.sample(initial).player.way,other)
    assert.equal(tape.sample(start).player.way,'open')
  }
  pick('gravel')
  assert.ok(h.ready)
  assert.equal(h.resume(0,tape),start)
  assert.equal(p.next,first)
  assert.equal(p.way,'open')
  assert.equal(p.gateTimes.length,first)
  assert.equal(tape.end,start)
  pick('tarmac')
  assert.equal(tape.sample(Infinity).player.way,'tarmac')
  assert.equal(tape.sample(Infinity).player.gateTimes[first],p.gateTimes[first])
})

test('a late launch leaves a lane for the last driver and does not choose an exit',()=>{
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  const r=new Session(event,c,island,new Obstacles())
  const waiting={...coast,brake:1,handbrake:true}
  while(r.elapsed<5)r.tick(waiting)
  assert.equal(r.player.way,'open')
  assert.ok(r.entrants.every(a=>a===r.player||a.s>r.player.s+10))
  assert.ok(r.entrants.every(a=>!a.resets))
})

for(const way of ways)test('the full field splits and rejoins with the player on '+way,()=>{
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  c.options.difficulty=1
  let recorded:SplitChoice|undefined
  const save=c.record.bind(c)
  c.record=(...args)=>{recorded=args[4];return save(...args)}
  if(way==='gravel'){
    c.data.owned.push('rally')
    c.select(2,'factory')
  }
  const forecast=worldPlan(18.5,'clear',48)
  const sky=skyAt(forecast)
  island.setConditions(sky)
  const r=new Session(event,c,island,new Obstacles()),p=r.player
  const line=plan[way].line,pilot=new Driver(line,r.entrants.indexOf(p),.85,island.ground,p.id,true)
  const notes=new Navigator()
  let joined=false,right=false
  while(!r.result&&r.elapsed<200){
    advance(forecast,FIXED_DT)
    island.setConditions(skyAt(forecast,sky))
    r.tick(r.grid?{...coast,throttle:1}:pilot.update(p.car,p.s,r.cars,p.s))
    const note=notes.update(r,true)
    if(note&&p.way==='open')assert.ok((note.secondAt??note.at)<fork)
    if(note?.phrase==='turn right'&&Math.abs(note.at-plan[way].merge-529)<12)right=true
    if(p.next>shared)joined=true
    if(p.next>first&&p.next<=shared)assert.equal(p.way,way)
  }
  assert.ok(joined&&r.result)
  assert.equal(p.way,way)
  assert.equal(recorded,way)
  assert.ok(right,'named right at Listed must use this branch’s actual station')
  assert.equal(p.next,plan[way].gates.length)
  assert.equal(r.remaining,0)
  assert.equal(p.finish,p.gateTimes.at(-1))
  for(const a of r.entrants){
    assert.equal(a.resets,0)
    assert.ok(a.next>shared)
    assert.ok(a.gateTimes.every((t,i,all)=>i===0||t>all[i-1]))
  }
})
