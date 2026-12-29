import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distance} from '../src/math'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {Drive} from '../src/race/drive'
import type {Event as Race} from '../src/race/events'
import {project,sample} from '../src/race/line'
import {Session} from '../src/race/session'
import {IslandClock} from '../src/race/sky'
import {FIXED_DT} from '../src/drive/physics'
import {net,island,obstacles} from './defence-terrain'
import {readExhibition,exhibitionURL} from '../src/race/exhibitions'
import {rivalOffer,finishLink} from '../src/race/rivalOffer'

function fresh(id=0){
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  c.data.cash=30000
  assert.ok(c.select(id))
  return new Drive(island,net,obstacles,c)
}

function classification(d:Drive,e:Race,place=1){
  const s=d.session=new Session(e,d.career,island,obstacles)
  d.car=s.player.car
  s.elapsed=130
  s.player.finish=s.elapsed
  for(const [i,r] of s.entrants.filter(t=>t!==s.player).entries()){
    if(i<place-1)r.finish=128+i*.35
  }
  s.result={time:s.elapsed,place,base:0,bonus:0,total:0,balance:d.career.data.cash,firstRun:true,personalBest:true,best:s.elapsed}
  return s
}

test('links only lead to standalone briefings and leave the career intact',()=>{
  const d=fresh()
  const original=JSON.stringify(d.career.data)
  for(const event of [d.split,d.crossring,d.eclipse,d.exhibition]){
    const link=exhibitionURL(d,event)!
    assert.ok(link.startsWith('#event='))
    const key=readExhibition(link)!
    assert.equal(d[key],event)
    assert.equal(readExhibition(link+'-'),undefined)
  }
  for(const event of d.events)assert.equal(exhibitionURL(d,event),undefined)
  for(const k of ['#event=fyr','#event=','constructor','toString','#event=__proto__'])assert.equal(readExhibition(k),undefined)
  assert.equal(d.session,null)
  assert.equal(JSON.stringify(d.career.data),original)
})

test('rematch uses the nearest driver in front, or the runner-up after a win, including car id zero',()=>{
  const d=fresh(),e=d.events[0]
  const beaten=classification(d,e,3)
  const rival=beaten.standings[1]
  assert.equal(rivalOffer(d)?.rival.id,rival.id)
  const winner=classification(d,e)
  const before=JSON.stringify(d.career.data)
  const q=rivalOffer(d)!
  assert.equal(q.rival.number,33)
  assert.equal(q.destination.id,'kirke')
  assert.equal(d.session,winner)
  assert.equal(JSON.stringify(d.career.data),before)
  assert.equal(rivalOffer(d)?.event.id,q.event.id)
  const rs=fresh(1)
  classification(rs,rs.eclipse)
  assert.equal(rivalOffer(rs)?.rival.id,0)
  classification(rs,rs.exhibition)
  assert.equal(rivalOffer(rs)?.rival.id,0)
  classification(d,d.exhibition)
  assert.equal(rivalOffer(d)?.rival.number,33)
})

test('invitations never interrupt an active itinerary, repeat a pin duel or count a time trial or cup',()=>{
  const d=fresh(),e=d.events[0]
  assert.equal(rivalOffer(d),undefined)
  assert.ok(d.begin(e))
  assert.equal(rivalOffer(d),undefined)
  d.end()
  assert.ok(d.startTrip(d.trips[0]))
  classification(d,e)
  assert.equal(rivalOffer(d),undefined)
  d.end()
  assert.ok(d.pauseTrip())
  classification(d,e)
  const q=rivalOffer(d)!
  classification(d,q.event)
  assert.equal(rivalOffer(d),undefined)
  for(const special of [{kind:'solo'},{kind:'cup',id:'coast',round:0,difficulty:0}] as const){
    classification(d,{...e,special})
    assert.equal(rivalOffer(d),undefined)
  }
  classification(d,d.eclipse)
  const first=rivalOffer(d)!
  assert.equal(first.destination.id,'harbour')
  d.career.data.visited.push(first.destination.id)
  assert.equal(rivalOffer(d)?.destination.id,'kirke')
  d.career.data.visited=d.starts.map(t=>t.id)
  assert.equal(rivalOffer(d)?.destination.id,'harbour')
  const result={place:3,time:134.01,car:0,runs:1,earned:3200}
  const book=d.career.data.records
  book.harbour=result
  assert.equal(rivalOffer(d)?.destination.id,'kirke')
  book.kirke={...result,place:1}
  assert.equal(rivalOffer(d)?.destination.id,'harbour')
  book.harbour={...result,place:1,runs:7}
  assert.equal(rivalOffer(d)?.destination.id,'kirke')
  classification(d,d.events[0])
  assert.equal(rivalOffer(d)?.destination.id,'kirke')
})

test('every curated route has a usable grid near the finish and arrives inside a different undiscovered start',()=>{
  const d=fresh()
  let count=0
  for(const e of [...d.starts,d.exhibition]){
    const exit=sample(e.line,e.length-2,1.9)
    // The approach to a flag already discovers other starts along the road.
    const found=d.starts.filter(v=>project(e.line,v.marker.x,v.marker.z,0,Infinity).distance<62)
    d.career.data.visited=['fyr',...found.map(v=>v.id)]
    classification(d,e)
    let choices=0
    for(let offer=rivalOffer(d);offer&&!d.career.data.visited.includes(offer.destination.id);offer=rivalOffer(d)){
      const {destination,event,rival}=offer,key=e.id+' → '+destination.id
      assert.notEqual(destination,e,key)
      assert.ok(!d.career.data.visited.includes(destination.id),key)
      assert.equal(event.rival,rival.id,key)
      assert.equal(event.special?.kind,'pin',key)
      assert.ok(event.id.startsWith('pin-'),key)
      assert.equal(event.kind,'duel',key)
      assert.equal(event.field,2,key)
      assert.ok(event.prize>0&&event.length>=700&&event.length<=3800,key)
      assert.ok(distance(exit,event.marker)<77,key)
      for(const q of [sample(event.line,3,1.95),sample(event.line,6.94,-1.95)]){
        assert.ok(['gravel','asphalt'].includes(island.ground(q.x,q.z).surface),key)
        assert.equal(obstacles.at(q.x,q.z,1.6),undefined,key)
      }
      for(const s of [19.36,event.length])for(const side of [-1,1]){
        const p=sample(event.line,s,side*(sample(event.line,s).width*.5+.81))
        assert.equal(obstacles.at(p.x,p.z,.65),undefined,key)
      }
      const arrive=sample(event.line,event.length-2,1.9)
      assert.ok(distance(arrive,destination.marker)<35,key)
      let last=0
      for(const gate of event.gates){
        assert.ok(gate.s>last+85,key)
        last=gate.s
      }
      d.career.data.visited.push(destination.id)
      choices++
      count++
    }
    assert.ok(choices>0,e.name)
  }
  assert.ok(count>=30)
})

function compete(d:Drive,event:Race,clock:IslandClock){
  island.setConditions(clock.locked?clock.sample():clock.start(event.id))
  assert.ok(d.begin(event))
  const s=d.session!,p=s.player
  const pilot=new Driver(event.line,1,.9,island.ground,p.id,true)
  pilot.reset(p.s)
  while(!s.result&&s.elapsed<210){
    island.setConditions(clock.tick(FIXED_DT))
    d.tick(pilot.update(p.car,p.s,s.cars,p.s,FIXED_DT))
    if(pilot.needsReset){s.recover();pilot.reset(p.s)}
  }
  assert.ok(s.result)
  return s
}

test('a full First Light continuation discovers a new start through driving and pays only the Quick race prize',()=>{
  const d=fresh()
  const clock=new IslandClock(d.career)
  const first=compete(d,d.events[0],clock)
  const q=rivalOffer(d)!
  assert.equal(q.rival.id,first.standings[first.position===1?1:first.position-2].id)
  island.setConditions(clock.finish())
  d.end()
  const cash=d.career.data.cash
  assert.ok(!d.career.data.visited.includes(q.destination.id))
  const s=compete(d,q.event,clock),p=s.player
  assert.deepEqual(s.ids,[q.rival.id,d.career.data.current])
  assert.ok(s.result)
  assert.equal(s.resets,0)
  assert.ok(s.entrants.every(e=>!e.resets))
  assert.equal(s.result.bonus,0)
  assert.equal(d.career.data.cash,cash+d.career.prize(q.event,s.position).base)
  assert.equal(d.career.data.records[q.destination.id],undefined)
  assert.equal(d.career.data.records[q.event.id],undefined)
  assert.ok(d.career.data.visited.includes(q.destination.id))
  assert.equal(p.next,q.event.gates.length)
  assert.equal(rivalOffer(d),undefined)
  assert.deepEqual(finishLink(d),{destination:q.destination})
  island.setConditions(clock.finish())
  d.end()
  assert.equal(d.nearby,q.destination)
})

test('Split Second offers the nearest rival and delivers both drivers to a new start',()=>{
  const {split}=fresh()
  for(const [i,target] of ['mill','kirke','harbour'].entries()){
    const d=fresh(),clock=new IslandClock(d.career)
    d.career.data.visited.push(...['mill','kirke'].slice(0,i))
    const result=classification(d,split,3)
    const q=rivalOffer(d)!
    assert.equal(q.destination.id,target)
    assert.equal(q.rival.id,result.standings[1].id)
    const plan=d.career.forecast(split.id)
    d.end()
    d.career.pinForecast={id:q.event.id,plan}
    const duel=compete(d,q.event,clock)
    assert.equal(duel.ids[0],q.rival.id)
    assert.equal(duel.resets,0)
    assert.equal(duel.player.gateTimes.length,q.event.gates.length)
    assert.deepEqual(finishLink(d),{destination:q.destination})
    d.end()
    assert.equal(d.nearby,q.destination)
  }
})

test('the Third Light invitation can continue its wet night without changing the free drive clock',()=>{
  const d=fresh(),clock=new IslandClock(d.career)
  d.career.options.difficulty=2
  const free={...clock.free}
  compete(d,d.eclipse,clock)
  const q=rivalOffer(d)!
  assert.equal(q.destination.id,'harbour')
  const plan={...clock.live},night={...clock.sample()}
  assert.ok(night.night>.7&&night.damp>.7)
  island.setConditions(clock.finish())
  d.end()
  d.career.pinForecast={id:q.event.id,plan}
  const start=clock.start(q.event.id)
  assert.equal(start.hour,night.hour)
  assert.equal(start.night,night.night)
  assert.equal(start.damp,night.damp)
  assert.deepEqual(clock.live,plan)
  const duel=compete(d,q.event,clock)
  assert.equal(duel.ids[0],q.rival.id)
  assert.equal(duel.resets,0)
  assert.ok(clock.live.phase>plan.phase)
  island.setConditions(clock.finish())
  d.end()
  assert.equal(d.nearby,q.destination)
  assert.deepEqual(clock.free,free)
})
