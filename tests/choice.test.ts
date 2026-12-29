import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {exportCareer,readCareer} from '../src/careerFile'
import {Career} from '../src/profile'
import {splitEvent} from '../src/race/split'
import {world} from './world'

const {network,events}=world()
const race=splitEvent(network)
function driver(){
  const store=new Map<string,string>()
  return new Career({getItem:key=>store.get(key)??null,setItem:(key,v)=>store.set(key,v)})
}

test('Two PBs per chassis, one gold bonus, no extra calendar round',()=>{
  const c=driver(),cash=c.data.cash
  const road=c.record(race,2,111,[],'tarmac')
  assert.equal(road.routeBest,111)
  assert.ok(road.personalBest&&road.newRouteBest&&!road.bonus)
  const gravel=c.record(race,1,118,[],'gravel')
  assert.ok(!gravel.personalBest&&gravel.newRouteBest)
  assert.equal(gravel.bonus,1200)
  c.data.current=4
  c.options.difficulty=2
  const pro=c.record(race,1,108,[],'gravel')
  assert.ok(pro.personalBest&&pro.newRouteBest&&!pro.bonus)
  const second=c.record(race,1,122,[],'tarmac')
  assert.ok(!second.personalBest&&!second.newRouteBest&&!second.bonus)
  assert.equal(second.best,108)
  assert.equal(second.routeBest,111)
  assert.equal(c.prize(race).bonus,0)
  assert.throws(()=>c.record(race,1,118,[],'open'))
  assert.throws(()=>c.record(race,7,118,[],'gravel'))
  assert.equal(c.data.cash,cash+road.total+gravel.total+pro.total+second.total)
  assert.equal(c.data.total,c.data.cash-cash)
  assert.deepEqual({...c.data.split},{gt:{best:108,medal:3,tarmac:111,gravel:108}})
  assert.deepEqual(c.data.records,{})
  assert.deepEqual(c.data.crossring,{})
  assert.equal(events.length,19)
  c.data.owned.push('rally')
  c.data.current=2
  assert.equal(c.prize(race).bonus,1200)
  const first=c.record(race,1,120,[],'tarmac')
  assert.equal(first.bonus,1200)
  assert.deepEqual(c.data.split.rally,{best:120,medal:3,tarmac:120})
})

test('A career file can have one road, both or no Split Second times',()=>{
  const c=driver(),drive={events,places:[]}
  const text=()=>exportCareer(c.data)
  const legacy=JSON.parse(text())
  delete legacy.career.split
  assert.deepEqual(readCareer(JSON.stringify(legacy),drive).split,{})
  c.data.visited.push('split')
  c.record(race,1,111,[],'tarmac')
  assert.deepEqual(readCareer(text(),drive).split,c.data.split)
  c.record(race,2,109,[],'gravel')
  const good=readCareer(text(),drive)
  assert.deepEqual(good.split,c.data.split)
  assert.ok(good.visited.includes('split'))
  for(const value of [false,null,[],{gt:{best:111,medal:1}},{rs:{best:140,medal:2,tarmac:140}},
      {gt:{...good.split.gt,gravel:-1}},{gt:{...good.split.gt,tarmac:'11'}},{gt:{...good.split.gt,tarmac:100}},
      {gt:{...good.split.gt,medal:4}},{gt:{...good.split.gt,faster:107}}]){
    const raw=JSON.parse(text())
    raw.career.split=value
    assert.throws(()=>readCareer(JSON.stringify(raw),drive))
  }
})
