import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Battle} from '../src/front/battle'
import {district} from '../src/front/lines'
import {approachTo} from '../src/front/orders'
import {island,net,obstacles} from './defence-terrain'

const make=()=>new Battle(island,net,obstacles)

test('a plan for a hostile town joins the live neutral assault on the way there',()=>{
  const b=make()
  for(const [side,source,first,goal] of [['alien',9,6,2],['human',3,7,12]] as const){
    const plan=approachTo(b,side,b.points[goal])
    assert.ok(plan)
    assert.equal(plan.site,b.points[first])
    assert.equal(plan.next,plan.site)
    assert.deepEqual(plan.route,[source,first,goal])
    assert.equal(district(b.points,b.spawn(side,plan.site.id)),plan.site)
    assert.equal(approachTo(b,side,plan.site),undefined,'deployable flags need no plan')
    assert.equal(approachTo(b,side,b.points[source]),undefined)
    assert.equal(approachTo(b,side,b.points[side==='alien'?3:10]),undefined,'permanent headquarters')
    assert.equal(approachTo(b,side,{...b.points[goal]}),undefined,'only current map points')
  }
})

test('a neutral flag without a squad and an isolated ally require a supplied approach',()=>{
  const b=make()
  for(const u of b.units){u.hp=0;u.state='dead'}
  const g=b.points[6]
  assert.deepEqual(approachTo(b,'alien',g),{site:b.points[9],next:g,route:[9,6]})
  const ron=b.points[2]
  ron.owner='alien';ron.capture=-1
  b.lines.refresh();b.bridges.refresh(0)
  const pocket=b.points[0]
  assert.equal(pocket.supplied,false)
  assert.deepEqual(approachTo(b,'human',pocket),{site:b.points[3],next:ron,route:[3,2,1,0]})
})

function divided(){
  const b=make()
  for(const id of [5,6,7]){
    b.points[id].owner=id===7?'alien':'human'
    b.points[id].capture=id===7?-1:1
  }
  b.lines.refresh();b.bridges.refresh(0)
  for(const u of b.units){u.hp=0;u.state='dead'}
  return b
}

test('a fresh town push can use a shorter road than an existing order at its relay',()=>{
  const b=divided(),h=b.points[7],dh=b.bridges.between(3,7)!
  b.update(0,{...b.points[3],side:'human',heading:0,ride:'foot',hp:100})
  b.order(dh.id)
  assert.equal(b.front('human').goal,b.points[3],'automatic return honours the named relay')
  const plan=approachTo(b,'human',h)
  assert.deepEqual(plan,{site:b.points[6],next:h,route:[6,7]})
  assert.equal(b.orderedRelay('human'),dh)
  b.order(h.id)
  assert.equal(b.front('human').goal,plan.site)
  assert.deepEqual(approachTo(b,'human',h),plan,'resuming the town order uses the same approach')
})

test('previewing a push can use a live relay on another approach without changing orders or spending relief',()=>{
  const b=divided()
  const q=b.bridges.between(9,6)!,g=b.points[6],c=b.points[2]
  b.update(0,{...b.points[10],side:'alien',heading:0,ride:'foot',hp:100})
  b.order(q.id)
  assert.equal(b.orderedRelay('alien'),q)
  const before=structuredClone(b.snapshot())
  assert.equal(approachTo(b,'alien',q),undefined)
  assert.deepEqual(approachTo(b,'alien',g),{site:b.points[7],next:g,route:[7,6]})
  assert.deepEqual(approachTo(b,'alien',c),{site:b.points[7],next:g,route:[7,6,2]})
  assert.deepEqual(b.snapshot(),before)

  const pair=b.units.filter(u=>u.side==='alien'&&!u.vehicle&&u.kind!=='drone').slice(0,2)
  for(const u of pair)Object.assign(u,q.stage.alien,{state:'idle',hp:u.maxHp})
  const plan=approachTo(b,'alien',c)
  assert.deepEqual(plan,{site:q,next:g,route:[9,6,2]})
  assert.equal(district(b.points,b.spawn('alien',plan.site.id)),b.points[9])
  assert.deepEqual(b.lines.route('alien',c.id),[7,6,2],'the cached operation is unchanged')
  q.owner='human'
  assert.equal(approachTo(b,'alien',c)?.site,b.points[7],'a lost relay closes the detour')
})
