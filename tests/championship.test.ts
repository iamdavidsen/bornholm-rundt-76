import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,restore,fresh} from '../src/profile'
import {readCareer,exportCareer} from '../src/careerFile'
import {championships,entrants,finished,register,table,grid,roundEvent,teamPrize,
  type EntrySheet} from '../src/race/championship'
import {IslandClock} from '../src/race/sky'
import {Obstacles} from '../src/world/obstacles'
import {eventPlan,worldPlan} from '../src/world/conditions'
import {Drive} from '../src/race/drive'
import {VEHICLES} from '../src/render/vehicles'
import {world} from './world'

const {events,network,island}=world()
const memory=()=>{
  const data=new Map<string,string>()
  return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v)}
}
test('all invited liveries get a full grid with two equally entered cars per team',()=>{
  const cards=new Set<string>()
  for(const cup of championships){
    for(const id of cup.events){
      assert.ok(!cards.has(id));cards.add(id)
      assert.ok(events.some(e=>e.id===id&&e.field>=6))
    }
    for(const car of VEHICLES){
      const ids=entrants(cup,car.id)
      assert.equal(new Set(ids).size,6)
      assert.equal(new Set(ids.map(id=>VEHICLES[id].team)).size,3)
      for(const id of ids)assert.ok(ids.includes(VEHICLES[id].teammate))
      assert.equal(ids.indexOf(car.id),3)
    }
  }
})
test('series survive reload, award both titles exactly once and keep standalone results separate',()=>{
  for(const cup of championships){
    const store=memory()
    let career=new Career(store)
    const driver=0
    register(career.data.season,cup,driver,2)
    const expected=entrants(cup,driver)
    let spent=0
    for(const [index,id] of cup.events.entries()){
      const entry=career.data.season[cup.id]!.entry!
      const event=roundEvent(cup,entry,events)
      assert.equal(event.id,id)
      assert.equal(event.field,6)
      assert.deepEqual(event.special,{kind:'cup',id:cup.id,difficulty:2,round:index})
      const order=[driver,VEHICLES[driver].teammate,...expected.filter(id=>id!==driver&&id!==VEHICLES[driver].teammate)]
      const prize=career.record(event,1,87,order)
      assert.equal(prize.bonus,index===cup.events.length-1?cup.prize+teamPrize(cup):0)
      assert.equal(prize.base,Math.round(event.prize*1.45/25)*25)
      spent+=prize.total
      assert.equal(career.data.cash,3500+spent)
      assert.throws(()=>career.record(event,1,87,order))
      assert.deepEqual(grid(cup,entry),order.toReversed())
      assert.equal(career.data.total,spent)
      assert.equal(career.data.records[event.id],undefined)
      career=new Career(store)
      assert.deepEqual(career.data.season[cup.id]!.entry!,entry)
    }
    const record=career.data.season[cup.id]!
    assert.ok(finished(cup,record.entry!))
    assert.deepEqual([record.title,record.teams,record.finishes,record.best],[3,3,1,1])
    assert.equal(table(cup,record.entry!).drivers[0].score,10*cup.events.length)
    assert.throws(()=>roundEvent(cup,record.entry!,events))
    assert.deepEqual(readCareer(exportCareer(career.data),{events,places:[]}).season,career.data.season)
    register(career.data.season,cup,1,0)
    assert.equal(record.title,3)
  }
})
test('countback rewards wins, then the better finish in the final race',()=>{
  const cup=championships[0]
  const [a,b,c,d,e,f]=entrants(cup,0)
  const entry:EntrySheet={driver:0,difficulty:0,rounds:[
    {order:[a,b,c,d,e,f],time:43},{order:[b,a,c,d,e,f],time:48}]}
  assert.equal(table(cup,entry).drivers[0].id,b)
  entry.rounds[1].order=[c,b,d,e,a,f]
  entry.rounds.push({order:[a,b,c,d,e,f],time:55})
  const sorted=table(cup,entry).drivers
  assert.ok(sorted[0].score>sorted[1].score)
  entry.rounds[2].order=[c,b,a,d,e,f]
  assert.equal(table(cup,entry).drivers[0].id,c)
})
test('bad fields cannot poison saves or mint championship awards',()=>{
  const cup=championships[1],career=new Career(memory())
  const entry:EntrySheet=register(career.data.season,cup,0,1)
  const event=roundEvent(cup,entry,events)
  assert.throws(()=>career.record(event,1,87,[0,0,0,0,0,0]))
  assert.throws(()=>career.record(event,1,87,grid(cup,entry)))
  assert.equal(entry.rounds.length,0)
  entry.rounds.push({order:[0,0,0,0,0,0],time:15})
  assert.deepEqual(restore(JSON.stringify(career.data)).season,{})
  assert.throws(()=>readCareer(exportCareer(career.data),{events,places:[]}))
  assert.deepEqual(restore(JSON.stringify({...fresh(),season:undefined})).season,{})
})
test('cup starts have their own route, locked entry and weather without changing free roam',()=>{
  const career=new Career(memory()),cup=championships[3]
  const clock=new IslandClock(career)
  const original={...clock.free}
  const run=register(career.data.season,cup,0,1)
  const d=new Drive(island,network,new Obstacles(),career)
  const event=roundEvent(cup,run,d.events)
  career.data.skies[event.id]=worldPlan(0,'rain')
  assert.equal(d.begin(d.events.find(e=>e.id===event.id)!),false)
  clock.start(event.id,true)
  assert.deepEqual(clock.live,eventPlan(event.id))
  assert.ok(d.begin(event))
  assert.deepEqual(d.session?.ids,grid(cup,run))
  d.end()
  assert.equal(run.rounds.length,0)
  assert.ok(d.switchVehicle(4))
  assert.equal(d.begin(event),false)
  assert.ok(d.switchVehicle(0))
  assert.ok(d.begin(event))
  clock.finish()
  assert.deepEqual(clock.live,original)
  clock.start(event.id)
  assert.equal(clock.live.hour,0)
})
