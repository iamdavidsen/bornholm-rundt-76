import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {campaignLimit} from '../src/front/victory'
import {sign,enemy} from '../src/front/armature'
import {income,past,momentAt} from '../src/front/history'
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
  assert.equal(c.history.highlight('alien')?.moment,change)
  assert.equal(c.history.highlight('human'),undefined)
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

test('the actual flag that stops the countdown gets credit even when the map recommended another one',()=>{
  for(const side of ['alien','human'] as const)for(const seconds of [12,47]){
    const c=make(),w=c.war
    c.deploy({side,kit:'line',ride:'foot'})
    for(const g of w.squads)g.readyAt=Number.MAX_SAFE_INTEGER
    for(const u of w.units){u.hp=0;u.state='dead'}
    const layout=side==='alien'?'HHHHHHHHHAAAA':'AHHHHAAAAAAAA'
    for(const [id,m] of Array.from(layout).entries()){
      const q=w.points[id]
      q.owner=m==='H'?'human':'alien';q.capture=sign(q.owner)
    }
    w.lines.refresh()
    w.score.limit=campaignLimit
    const away={x:-4000,z:1000,y:0,heading:1,side,hp:0}
    w.update(90-seconds,away)
    const q=w.points[6]
    assert.equal(w.score.control?.side,enemy(side))
    assert.notEqual(w.score.control?.point,q.id)
    c.p.stop({...q,heading:0})
    q.capture=sign(enemy(side))*.001
    for(let i=0;i<31;i++)c.tick(still())
    assert.equal(w.score.control,undefined)
    assert.equal(w.events.find(e=>e.kind==='broken')?.point,q.id)
    assert.equal(c.stats.points,seconds===12?350:100)
    assert.ok(c.announcement.includes('Hold broken with '+seconds+'s left'),c.announcement)
    const entry=c.history.highlight(side)?.moment
    assert.equal(entry?.stopped,seconds)
    assert.equal(entry?.point,q.id)
    assert.equal(entry?.kind,'neutral')
    const save=copy(c.checkpoint()),restored=make()
    assert.ok(restored.restore(save))
    assert.equal(restored.history.highlight(side)?.moment.stopped,seconds)
    assert.equal(restored.totals[side].points,c.stats.points)
  }
})

test('personal holds pause during an outage and stop when ownership is lost',()=>{
  const c=make(),list=c.history.snapshot(),first=list[0],bit=1<<0
  c.war.time=120
  const capture={...first,kind:'capture' as const,personal:true,point:0,time:3}
  list.push(capture,
    {...first,kind:'neutral',time:18,supplied:first.supplied&~bit},
    {...first,kind:'capture',time:43},
    {...first,kind:'neutral',time:50,guard:first.guard&~bit,supplied:first.supplied&~bit},
    {...first,kind:'capture',time:61,point:0},
    {...first,kind:'secured',time:109,personal:true,point:2},
    {...first,kind:'current',time:120})
  c.history.restore(list)
  const best=c.history.highlight('human')
  assert.equal(best?.index,1)
  assert.equal(best?.seconds,22)
  assert.equal(c.history.highlight('alien'),undefined)
  assert.deepEqual(c.history.snapshot(),list)
  list[5].personal=true
  c.history.restore(list)
  assert.equal(c.history.highlight('human')?.seconds,59)
  list[1].restored=2
  c.history.restore(list)
  assert.equal(c.history.highlight('human')?.index,1)
})

test('the pause chart shows elapsed time and keeps a momentary player contribution selectable',()=>{
  const a=make().history.series()[0]
  const points=[a,{...a,time:200},{...a,time:201,personal:true},{...a,time:202},{...a,time:2200}]
  assert.equal(momentAt(points,0,500),0)
  assert.equal(momentAt(points,193/2200,500),2)
  assert.equal(momentAt(points,.5,500),3)
  assert.equal(momentAt(points,1,500),4)
  assert.equal(momentAt([a],.5,500),0)
  assert.equal(momentAt([{...a,time:140},{...a,time:180},{...a,time:230}],.5,500),1)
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
