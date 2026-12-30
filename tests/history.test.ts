import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {income,past} from '../src/front/history'
import {net,island,obstacles} from './defence-terrain'

const make=()=>new Campaign(island,net,obstacles)
const copy=<T>(q:T):T=>JSON.parse(JSON.stringify(q))
function cut(){
  const c=make(),b=c.war
  c.deploy({side:'alien',kit:'line',ride:'foot'})
  for(const g of b.squads)g.readyAt=Number.MAX_SAFE_INTEGER
  for(const u of b.units){u.hp=0;u.state='dead'}
  b.points[6].owner='alien';b.points[6].capture=-1
  b.lines.refresh()
  const q=b.points[2]
  c.p.stop({...q,heading:1})
  q.capture=.001
  for(let n=0;n<31;n++)c.tick(still())
  return c
}

test('the record preserves the exact supply loss, personal credit and opening income',()=>{
  const c=cut(),b=c.war
  const frames=c.history.series(),opening=frames[0],change=frames.find(m=>m.kind==='neutral')
  assert.ok(change)
  assert.equal(opening.kind,'start')
  assert.equal(income(opening,'human'),5)
  assert.equal(income(opening,'alien'),5)
  assert.equal(change.side,'alien')
  assert.equal(change.personal,true)
  assert.equal(change.cut,3)
  assert.equal(income(change,'human'),1)
  assert.equal(change.point,2)
  assert.equal(income(change,'alien'),6)
  assert.equal(past(b.points,opening)[2].owner,'human')
  assert.equal(past(b.points,change)[2].owner,'neutral')
  const before=copy(c.checkpoint())
  for(const frame of frames){
    const map=past(b.points,frame)
    map[3].owner='neutral'
  }
  assert.deepEqual(copy(c.checkpoint()),before)
  const next=make()
  assert.ok(next.restore(before))
  assert.deepEqual(copy(next.history.series()),copy(frames))
})

test('old saves and optional history errors preserve the playable battle',()=>{
  const c=cut()
  const checkpoint=copy(c.checkpoint())
  for(const h of [undefined,null,'oops',[],[{bad:true}],checkpoint.history.map(m=>({...m,time:9999})),
      checkpoint.history.map(m=>({...m,guard:m.choir})),Array(769).fill(checkpoint.history[0])]){
    const next=make()
    assert.ok(next.restore({...checkpoint,history:h}))
    assert.equal(next.history.series()[0].kind,'checkpoint')
    assert.equal(income(next.history.series()[0],'human'),1)
    assert.equal(next.time,c.time)
  }
})

test('one frame marks the winning score even in a continued free battle',()=>{
  const c=cut(),b=c.war
  b.score.alien=b.score.limit-.01
  for(let n=0;n<32;n++)c.tick(still())
  const ending=c.history.snapshot().at(-1)!
  assert.equal(ending.kind,'victory')
  assert.equal(ending.alien,b.score.limit)
  assert.equal(ending.side,'alien')
  assert.equal(c.history.series().at(-1)?.time,ending.time)
  const count=c.history.series().length
  for(let n=0;n<1600;n++)c.tick(still())
  assert.equal(c.history.series().length,count)
  assert.equal(b.points[2].owner,'alien')
  assert.equal(past(b.points,ending)[2].owner,'neutral')
})
