import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {exportCareer,readCareer} from '../src/careerFile'
import {Career,restore} from '../src/profile'
import {championships,entrants,register,roundEvent} from '../src/race/championship'
import {soloEvent} from '../src/race/ghost'
import {VEHICLES} from '../src/render/vehicles'
import {world} from './world'

const {events}=world(),drive={events,places:[]},first=events[0]
function memory(){
  const data=new Map<string,string>()
  return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v)}
}

test('A slower Pro win raises the tier without taking the PB or its car from a faster fourth place',()=>{
  const store=memory(),c=new Career(store)
  const win=c.record(first,1,104)
  assert.equal(win.newTier,1)
  assert.equal(win.total,6400)
  const other=VEHICLES[0].teammate
  assert.ok(c.select(other))
  c.options.difficulty=2
  const fourth=c.record(first,4,91)
  assert.ok(fourth.personalBest)
  assert.equal(fourth.newTier,undefined)
  assert.equal(c.data.records.fyr.winTier,1)
  assert.ok(c.select(0))
  const pro=c.record(first,1,95)
  assert.equal(pro.newTier,3)
  assert.equal(pro.personalBest,false)
  assert.equal(pro.bonus,0)
  assert.equal(pro.total,7550)
  const again=c.record(first,1,100)
  assert.equal(again.newTier,undefined)
  c.options.difficulty=1
  const club=c.record(first,1,97)
  assert.equal(club.newTier,undefined)
  const earned=win.total+fourth.total+pro.total+again.total+club.total
  const loaded=new Career(store).data
  assert.equal(loaded.cash,3500+earned)
  assert.deepEqual(loaded.records.fyr,{place:1,time:91,runs:5,earned,car:other,winTier:3})
})

test('All 19 calendar races keep their own highest win through local reload and career transfer',()=>{
  const store=memory(),c=new Career(store)
  assert.equal(events.length,19)
  for(const [i,event] of events.entries()){
    c.options.difficulty=i%3
    assert.equal(c.record(event,1,110+i).newTier,i%3+1)
  }
  assert.deepEqual(new Career(store).data.records,c.data.records)
  assert.deepEqual(readCareer(exportCareer(c.data),drive).records,c.data.records)
})

test('A legacy victory stays ungraded until a new win and never renews the first finish bonus',()=>{
  const c=new Career(memory()),old={place:1,time:101,runs:4,earned:17500,car:0}
  c.data.records.fyr=old
  c.data=readCareer(exportCareer(c.data),drive)
  assert.deepEqual(c.data.records.fyr,old)
  c.options.difficulty=2
  const runner=c.record(first,2,100)
  assert.equal(runner.bonus,0)
  assert.equal(c.data.records.fyr.place,1)
  assert.equal(c.data.records.fyr.winTier,undefined)
  c.options.difficulty=1
  const win=c.record(first,1,105)
  assert.equal(win.newTier,2)
  assert.equal(win.bonus,0)
  assert.equal(win.best,100)
})

test('Malformed tiers are rejected on transfer but only the bad tier is discarded on local recovery',()=>{
  const c=new Career(memory())
  for(const place of [1,2]){
    const old={place,time:99,runs:1,earned:5000,car:0}
    c.data.records.fyr=old
    const file=JSON.parse(exportCareer(c.data))
    for(const tier of place===1?[null,false,0,-1,1.5,4,'3',{}]:[1,2,3]){
      file.career.records.fyr.winTier=tier
      assert.throws(()=>readCareer(JSON.stringify(file),drive),/Invalid race result/)
      assert.deepEqual(restore(JSON.stringify(file.career)).records.fyr,old)
    }
  }
})

test('A cup or trial on the same road, exhibitions and custom races never promote a calendar result',()=>{
  const c=new Career(memory()),cup=championships[0]
  c.record(first,1,104)
  const prior={...c.data.records.fyr}
  c.options.difficulty=2
  const entry=register(c.data.season,cup,0,2),round=roundEvent(cup,entry,events)
  assert.equal(round.id,first.id)
  assert.equal(c.record(round,1,98,[0,...entrants(cup,0).filter(id=>id!==0)]).newTier,undefined)
  assert.equal(c.record(soloEvent(first),1,97).newTier,undefined)
  assert.equal(c.record({...first,special:{kind:'pin',gravel:0}},1,96).newTier,undefined)
  for(const kind of ['mako','eclipse','crossring'] as const){
    assert.equal(c.record({...first,special:{kind}},1,95).newTier,undefined)
    assert.equal(c.data[kind].gt?.medal,3)
  }
  assert.deepEqual(c.data.records,{fyr:prior})
})
