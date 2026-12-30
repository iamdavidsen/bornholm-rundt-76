import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Battle,type Side} from '../src/front/battle'
import {enemy,sign} from '../src/front/armature'
import {openTo,linked} from '../src/front/lines'
import {control,controlWin,controlSectors,countdown,campaignLimit,battleLimit} from '../src/front/victory'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {island,net,obstacles} from './defence-terrain'

const copy=<T>(q:T):T=>JSON.parse(JSON.stringify(q))
const absent={x:-4000,z:1000,y:0,heading:1,side:'alien' as const,hp:0}
const make=()=>new Battle(island,net,obstacles)
function set(b:Battle,id:number,s:Side|'neutral'){
  const q=b.points[id]
  q.owner=s;q.capture=s==='neutral'?0:sign(s)
}
function shape(b:Battle,s:Side){
  // Remove combat noise, while including the live logistics, victory,
  // save, countdown and control checks at the regular rate.
  for(const g of b.squads)g.readyAt=Number.MAX_SAFE_INTEGER
  for(const u of b.units){u.hp=0;u.state='dead'}
  for(const id of s==='human'?[5,6,7,8]:[4,5,6,7])set(b,id,s)
  b.lines.refresh()
  assert.equal(b.lines.income(s),9)
}

test('at nine sectors the losing team can break the hold at any pressured flag',()=>{
  for(const s of ['human','alien'] as const){
    const b=make(),score=b.score
    score.limit=campaignLimit
    const layout=s==='human'?'HHHHHHHHHAAAA':'AHHHHAAAAAAAA'
    for(const [id,m] of Array.from(layout).entries())set(b,id,m==='H'?'human':'alien')
    b.lines.refresh()
    const cut=b.points[5],near=b.points[6]
    const foe=enemy(s)
    assert.equal(b.lines.income(s),9)
    assert.equal(b.lines.stakes(cut,foe).cut,1)
    assert.equal(b.lines.stakes(near,foe).cut,0)
    for(const q of b.points)q.human=q.alien=0
    assert.equal(control(score,b.points,b.lines,12)?.point,cut.id)
    near[foe]=3;near.capture=.21*sign(s)
    assert.equal(control(score,b.points,b.lines,30)?.point,near.id)
    assert.equal(score.control?.since,12)
    // Ten supplied positions means a single isolated loss is no longer
    // enough. Take the junction that also disconnects other positions.
    set(b,s==='human'?12:1,s);b.lines.refresh()
    assert.equal(b.lines.income(s),10)
    const target=control(score,b.points,b.lines,48)!.point
    assert.ok(b.lines.stakes(b.points[target],foe).cut>=1)
    assert.equal(score.control?.since,12)
  }
})

test('every Campaign alert points at a reachable road and chooses a decisive cut when one exists',()=>{
  const b=make(),{lines,score}=b
  score.limit=campaignLimit
  const towns=b.points.filter(q=>!q.base)
  const owners=['neutral','human','alien'] as const
  // Enumerate all eleven flags. The two headquarters never change hands.
  for(let mask=0;mask<3**towns.length;mask++){
    let r=mask
    for(const q of towns){set(b,q.id,owners[r%3]);r=Math.floor(r/3)}
    lines.refresh()
    delete score.control
    const hold=control(score,b.points,lines,0)
    if(!hold)continue
    const target=b.points[hold.point],foe=enemy(hold.side)
    assert.ok(target&&!target.base&&openTo(target,foe)&&openTo(target,hold.side),String(mask))

    // Neutralise every accessible enemy flag in turn. Compare the
    // recommendation to the resulting income, independently of stakes().
    let possible=false,decisive=false
    for(const q of towns){
      if(!linked(q,hold.side)||!openTo(q,foe))continue
      set(b,q.id,'neutral');lines.refresh()
      if(lines.income(hold.side)<controlSectors){
        possible=true
        if(q===target)decisive=true
      }
      set(b,q.id,hold.side);lines.refresh()
    }
    assert.ok(!possible||decisive,String(mask))
  }
})

test('standard battle stays at 4500 and never ends by holding nine flags',()=>{
  const b=make()
  shape(b,'human')
  b.update(91,absent)
  assert.equal(b.score.limit,battleLimit)
  assert.equal(b.score.winner,undefined)
  assert.equal(b.score.control,undefined)
  assert.equal(b.score.human,819)
})

test('either team can win with a continuous linked hold from behind on points',()=>{
  for(const side of ['human','alien'] as const){
    const b=make(),s=b.score
    s.limit=campaignLimit
    s[enemy(side)]=5000
    shape(b,side)
    b.update(.25,absent)
    assert.equal(s.control?.side,side)
    const q=b.points[s.control!.point]
    assert.ok(q&&!q.base&&q.owner===side&&q.attackable?.[enemy(side)])
    assert.equal(countdown(s,b.time),90)
    b.update(89.75,absent)
    assert.equal(s.winner,undefined)
    assert.equal(countdown(s,b.time),1)
    const saved=copy(b.snapshot()),resume=make()
    assert.ok(resume.restore(saved))
    for(const w of [b,resume]){
      w.update(.25,{...absent,side})
      assert.equal(w.score.winner,side)
      assert.ok(controlWin(w.score))
      assert.ok(w.score[enemy(side)]>w.score[side])
      assert.equal(countdown(w.score,w.time),0)
      const won=copy(w.score)
      set(w,6,'neutral');w.update(11,absent)
      assert.deepEqual(copy(w.score),won)
      assert.ok(make().restore(copy(w.snapshot())))
    }
  }
})

test('a late neutralisation severs supply, cancels the hold and restarts it from zero on recovery',()=>{
  const b=make()
  b.score.limit=campaignLimit
  shape(b,'human')
  b.update(90,absent)
  set(b,5,'neutral')
  b.update(.25,absent)
  assert.equal(b.score.winner,undefined)
  assert.equal(b.score.control,undefined)
  assert.ok(!b.points[8].supplied)
  assert.equal(b.lines.income('human'),7)
  assert.ok(b.events.some(e=>e.kind==='broken'&&e.side==='alien'))
  set(b,5,'human')
  b.update(1.25,absent)
  assert.equal(countdown(b.score,b.time),89)
  b.update(88.75,absent)
  assert.equal(b.score.winner,undefined)
  b.update(.25,absent)
  assert.equal(b.score.winner,'human')
})

test('the first points win still has priority over an unfinished hold',()=>{
  const b=make()
  b.score.limit=campaignLimit
  shape(b,'alien')
  b.update(42,absent)
  b.score.human=b.score.limit-.01
  b.update(.25,absent)
  assert.equal(b.score.winner,'human')
  assert.equal(b.score.human,b.score.limit)
  assert.equal(b.score.control,undefined)
  assert.ok(!controlWin(b.score))
})

test('campaign checkpoint records the hold, rejects invalid timers and keeps a team switch honest',()=>{
  const c=new Campaign(island,net,obstacles)
  c.war.score.limit=campaignLimit
  c.deploy({side:'human',kit:'line',ride:'foot',point:3})
  shape(c.war,'human')
  for(let n=0;n<151;n++)c.tick(still())
  assert.equal(c.history.series().filter(e=>e.kind==='control').length,1)
  const save=copy(c.checkpoint())
  for(const e of [{side:'other'},{since:-1},{since:5000},{point:13},{point:1.75}]){
    const invalid=copy(save)
    Object.assign(invalid.battle.score.control!,e)
    assert.ok(!new Campaign(island,net,obstacles).restore(invalid))
  }
  const short=copy(save)
  short.battle.score.limit=4500
  assert.ok(!make().restore(short.battle))
  const other=new Campaign(island,net,obstacles)
  assert.ok(other.restore(save))
  other.deploy({side:'alien',kit:'line',ride:'foot',point:10})
  assert.equal(other.war.score.limit,campaignLimit)
  assert.deepEqual(copy(other.war.score),copy(c.war.score))
  assert.deepEqual(copy(other.history.snapshot()),copy(c.history.snapshot()))
})
