import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readGhost,writeGhost} from '../src/race/ghost'
import {VEHICLES} from '../src/render/vehicles'
import {GhostStore} from '../src/race/ghostStore'
import {e,events,storage,tape} from './ghostFixture'

test('upgrading a v1 record on the first write preserves its exact original .br76 and team car',async t=>{
  const {rows}=storage(t)
  const gt=tape('gt',25),arrow=tape('arrow',20)
  const file=writeGhost(gt,e)
  rows.set(e.id,file)
  const store=new GhostStore()
  assert.ok(await store.keep(e,arrow))
  assert.deepEqual(readGhost(rows.get(e.id)!,events),arrow)
  assert.deepEqual(rows.get(e.id+':gt'),file)
  const reload=new GhostStore()
  assert.deepEqual(await reload.board(e,'gt'),{overall:arrow,current:gt})
  const mate=tape('gt',23,e,10)
  assert.ok(await reload.keep(e,mate))
  assert.ok(!await reload.keep(e,gt))
  assert.deepEqual(await new GhostStore().board(e,'gt'),{overall:arrow,current:mate})
  assert.deepEqual(await reload.best(e),arrow)
  assert.equal(await reload.best(e,'rs'),null)
})

test('all official courses keep the fastest run of each of the ten distinct chassis',async t=>{
  storage(t)
  const bodies=Array.from(new Set(VEHICLES.map(v=>v.body)))
  assert.equal(bodies.length,10)
  assert.equal(events.length,19)
  for(const event of events){
    const store=new GhostStore()
    for(const [i,body] of bodies.entries())assert.ok(await store.keep(event,tape(body,20-i,event)))
    const reload=new GhostStore()
    for(const [i,body] of bodies.entries()){
      const pair=await reload.board(event,body)
      assert.equal(pair.current?.course,event.id)
      assert.equal(pair.current?.time,20-i)
      assert.equal(pair.overall?.time,11)
      assert.equal(VEHICLES[pair.current!.driver].body,body)
    }
  }
})

test('concurrent winners and a stale read converge on the faster time for each car after reload',async t=>{
  const db=storage(t)
  const a=new GhostStore(),b=new GhostStore()
  const slower=tape('gt',25),quicker=tape('gt',21),arrow=tape('arrow',17)
  assert.ok(await b.keep(e,slower))
  db.lock()
  const stale=a.board(e,'gt')
  await new Promise(resolve=>setImmediate(resolve))
  const update=a.keep(e,quicker)
  assert.equal(a.cached(e,'gt'),quicker)
  db.unlock()
  assert.equal((await stale).current,quicker)
  assert.ok(await update)
  await Promise.all([a.keep(e,arrow),b.keep(e,tape('gt',23)),b.keep(e,tape('arrow',18))])
  for(const tab of [b,a,new GhostStore()])assert.deepEqual(await tab.board(e,'gt'),{overall:arrow,current:quicker})
  assert.deepEqual(await b.best(e,'arrow'),arrow)
  assert.equal(await b.best(events[1],'gt'),null)
})

test('a failed transaction leaves both the previous file and the local best playable',async t=>{
  const db=storage(t)
  const prior=tape('gt',27),winner=tape('arrow',22)
  db.rows.set(e.id,writeGhost(prior,e))
  const store=new GhostStore()
  db.fail()
  assert.equal(await store.keep(e,winner),false)
  assert.equal(store.persistent,false)
  assert.equal(store.cached(e),winner)
  assert.deepEqual(await store.board(e,'gt'),{overall:winner,current:prior})
  const reload=new GhostStore()
  assert.deepEqual(await reload.board(e,'gt'),{overall:prior,current:prior})
  assert.equal(await reload.best(e,'arrow'),null)
})

test('a malformed or wrongly filed ghost cannot overwrite a valid model result',async t=>{
  const db=storage(t)
  const best=tape('gt',22),arrow=tape('arrow',15)
  db.rows.set(e.id,writeGhost(arrow,e))
  db.rows.set(e.id+':gt',writeGhost(arrow,e))
  const store=new GhostStore()
  assert.equal(await store.best(e,'gt'),null)
  assert.ok(await store.keep(e,best))
  assert.ok(!await store.keep(e,{...best,time:12}))
  assert.ok(!await store.keep(events[1],best))
  assert.deepEqual(await new GhostStore().board(e,'gt'),{overall:arrow,current:best})
})

test('a concurrent equal time keeps the first file and its original driver in both caches',async t=>{
  storage(t)
  const first=tape('gt',25),tied=tape('gt',25,e,10)
  const a=new GhostStore(),b=new GhostStore()
  await b.best(e)
  await a.keep(e,first)
  assert.equal(await b.keep(e,tied),false)
  assert.deepEqual(b.cached(e),first)
  assert.deepEqual(b.cached(e,'gt'),first)
  assert.deepEqual(await new GhostStore().best(e),first)
})

test('old long tapes can be evicted and loaded again while earlier wins remain on disk',async t=>{
  storage(t)
  const store=new GhostStore()
  for(const [index,event] of events.slice(0,5).entries()){
    const older=tape('gt',1530+index,event)
    assert.ok(await store.keep(event,older))
  }
  assert.equal(store.cached(e),null)
  assert.equal((await store.best(e,'gt'))?.time,1530)
  assert.equal(store.cached(e)?.time,1530)
})

test('denied storage has a bounded fallback, preserving existing records and allowing their faster replacements',async t=>{
  storage(t)
  Object.defineProperty(globalThis,'indexedDB',{value:undefined,configurable:true})
  const store=new GhostStore(60000)
  const gt=tape('gt',20),arrow=tape('arrow',18),faster=tape('gt',17)
  await store.keep(e,gt)
  assert.equal(store.persistent,false)
  assert.equal(store.cached(e),gt)
  assert.equal(store.atLimit,false)
  await store.keep(e,arrow)
  assert.equal(store.atLimit,true)
  assert.equal(store.cached(e),gt)
  assert.equal(store.cached(e,'arrow'),null)
  await store.keep(e,faster)
  assert.equal(store.atLimit,false)
  assert.equal(store.cached(e),faster)
})
