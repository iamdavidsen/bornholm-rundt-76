import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,fresh,SAVE_KEY} from '../src/profile'
import {exportCareer,readCareer,maxSaveBytes} from '../src/careerFile'
import {sights} from '../src/race/sights'
import {world} from './world'

const {network,events}=world()
const index={events,places:sights(network)}
function makeStore(){
  const local=new Map<string,string>()
  return {local,getItem:(k:string)=>local.get(k)??null,setItem:(k:string,s:string)=>{local.set(k,s)}}
}
test('a career moves between origins, retains destination settings and supports one-step recovery',()=>{
  const from=new Career(makeStore())
  from.select(21)
  from.data.position={x:1700,z:6715,heading:1.984}
  from.recordJump(43.1)
  from.data.spots=[index.places[3].id]
  from.record(events[0],1,101.12)
  from.options.quality=4
  const exported=exportCareer(from.data)
  assert.ok(!exported.includes('options'))
  const next=readCareer(exported,index)
  const store=makeStore(),to=new Career(store)
  to.options.quality=2
  to.options.units='mph'
  to.data.mileage=4914.31
  to.save()
  const original=structuredClone(to.data)
  assert.equal(to.previous(),null)
  assert.ok(to.replaceForReload(next))
  assert.equal(to.save(),false,'the old pagehide handler must not undo the replacement')
  assert.equal(to.replaceForReload(fresh()),false)
  const current=new Career(store)
  assert.deepEqual(current.data,{...from.data,options:original.options,owned:next.owned})
  assert.deepEqual(current.previous(),original)
  assert.ok(current.replaceForReload(current.previous()!))
  const restored=new Career(store)
  assert.deepEqual(restored.data,original)
  assert.deepEqual(restored.previous(),current.data)
})
test('unrelated, truncated and out-of-range imports leave the current career intact',()=>{
  for(const s of ['{}','{"career":','null','"save"','a'.repeat(maxSaveBytes+1),JSON.stringify(fresh())]){
    assert.throws(()=>readCareer(s,index))
  }
  for(const bad of [{visited:['imaginary']},{owned:['gt','other']},{position:{x:-2,z:5,heading:0}},
    {current:22},{current:457},{cash:'9000'},{spots:[{}]},{mileage:1e28},{records:{xyz:{}}},
    {records:{fyr:{place:1,time:86,runs:1,car:999}}}]){
    const clone=JSON.parse(exportCareer(fresh()))
    Object.assign(clone.career,bad)
    assert.throws(()=>readCareer(JSON.stringify(clone),index))
  }
})
test('a storage error leaves the original slot readable and autosaving enabled',()=>{
  const store=makeStore(),driver=new Career(store)
  driver.data.cash=26008
  driver.save()
  const before=store.getItem(SAVE_KEY)!
  const write=store.setItem
  store.setItem=(key,value)=>{if(key===SAVE_KEY)throw new Error('Quota exceeded');write(key,value)}
  assert.equal(driver.replaceForReload(fresh()),false)
  assert.equal(store.getItem(SAVE_KEY),before)
  store.setItem=write
  assert.ok(driver.save())
  assert.equal(new Career(store).data.cash,26008)
})
