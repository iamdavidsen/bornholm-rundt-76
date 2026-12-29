import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career} from '../src/profile'
import {VEHICLES} from '../src/render/vehicles'
import {entryList} from '../src/race/session'
import {Drive} from '../src/race/drive'
import {IslandClock} from '../src/race/sky'
import {PinPlanner,pinEvent,surfaceName} from '../src/race/pinCourse'
import {Obstacles} from '../src/world/obstacles'
import {Driver} from '../src/race/ai'
import {FIXED_DT} from '../src/drive/physics'
import {world} from './world'
import {distance} from '../src/math'

const {network,island}=world()
function start(){
  let stored=''
  const store={getItem(){return stored||null},setItem(_k:string,v:string){stored=v}}
  const career=new Career(store)
  const d=new Drive(island,network,new Obstacles(),career)
  const p=new PinPlanner()
  p.start(d)
  const clock=new IslandClock(career)
  return {d,p,clock,career,reload:()=>new Career(store)}
}

test('map routes switch between towns, respect available road and remember a preferred grid',()=>{
  const {p,d}=start()
  assert.ok(p.route&&p.event&&p.active)
  const initial=p.event.id,seen=new Set<string>()
  assert.equal(p.field,6)
  assert.ok(p.routes.scenic&&p.alternate===p.routes.scenic)
  p.adjust('pin-20')
  assert.equal(p.field,p.route.maxField)
  p.adjust('pin-scenic')
  assert.ok(p.event.id!==initial)
  assert.equal(p.route.style,'scenic')
  assert.equal(p.field,p.route.maxField)
  p.adjust('pin-quick')
  assert.equal(p.event.id,initial)
  assert.equal(p.field,p.route.maxField)
  p.pick(d,d.car)
  assert.ok(!p.route&&!p.event&&p.routes.reason==='near')
  const ids=new Map<string,number>()
  for(let i=0;i<network.towns.length;i++){
    p.cycle(d,1)
    const course=p.routes.quick!
    seen.add(course.to)
    assert.ok(course)
    for(const choice of [course,p.routes.scenic])if(choice){
      for(const size of [2,6,10,20] as const){
        if(size>choice.maxField){
          assert.throws(()=>pinEvent(choice,size))
          continue
        }
        const event=pinEvent(choice,size)
        assert.equal(event.special?.kind,'pin')
        assert.equal(event.gates.filter(g=>g.finish).length,1)
        assert.ok(distance(event.gates.at(-1)!,choice.finish)<.01)
        assert.ok(event.gates.every((g,i)=>!i||g.s>event.gates[i-1].s))
        if(ids.has(event.id))assert.equal(event.length,ids.get(event.id))
        ids.set(event.id,event.length)
        for(const v of VEHICLES){
          const roster=entryList(event,v.id)
          assert.equal(new Set(roster).size,size)
          assert.ok(roster.includes(v.id))
          if(size===20)for(const id of roster)assert.ok(roster.includes(VEHICLES[id].teammate))
        }
      }
    }
  }
  assert.ok(seen.size>20&&ids.size>36)
  assert.equal(surfaceName(900,1),'Road')
  assert.equal(surfaceName(900,892),'Gravel')
  assert.equal(surfaceName(900,181),'Mixed')
})

test('custom conditions follow only the chosen route and are never saved as permanent events',()=>{
  const {p,clock,career,reload,d}=start()
  const e=p.event!
  clock.edit()
  clock.changeTime(5)
  clock.changeWeather('fog')
  clock.apply()
  const base={...clock.free}
  assert.deepEqual(career.forecast(e.id),base)
  clock.edit(e.id)
  clock.changeTime(19)
  clock.changeWeather('squall')
  clock.apply()
  assert.equal(career.forecast(e.id).weather,'squall')
  clock.start(e.id)
  clock.tick(34)
  assert.equal(clock.live.weather,'squall')
  assert.equal(clock.free.weather,'fog')
  clock.finish()
  assert.deepEqual(clock.free,base)
  assert.equal(career.forecast(e.id).hour,19)
  career.save()
  assert.deepEqual(reload().data.skies,{})
  p.cycle(d,1)
  assert.deepEqual(career.forecast(p.event!.id),base)
  clock.edit(e.id);clock.reset();clock.apply()
  assert.deepEqual(career.forecast(e.id),base)
})

test('a map race uses real physics, pays once and drops the driver at the finish without changing records',()=>{
  const {p,clock,career,d,reload}=start()
  p.pick(d,network.towns.find(t=>t.name==='Årsdale')!)
  p.adjust('pin-2')
  const event=p.event!,cash=career.data.cash
  island.setConditions(clock.start(event.id))
  assert.ok(d.begin(event))
  const s=d.session!
  const ai=new Driver(event.line,1,.75,island.ground)
  for(let i=0;i<120*190&&!s.result;i++){
    island.setConditions(clock.tick(FIXED_DT))
    d.tick(ai.update(d.car,s.player.s,s.cars,s.player.s))
  }
  assert.equal(s.player.next,event.gates.length)
  assert.ok(s.result&&s.result.base>0)
  assert.equal(s.result.bonus,0)
  const balance=cash+s.result.total
  assert.equal(balance,career.data.cash)
  for(let i=0;i<20;i++)d.tick({throttle:0,brake:1,steer:0,handbrake:false})
  assert.equal(balance,career.data.cash)
  d.end()
  assert.ok(distance(d.car,p.route!.finish)<4)
  assert.equal(reload().data.cash,balance)
  assert.deepEqual(reload().data.records,{})
  assert.deepEqual(reload().data.season,{})
  assert.equal(d.events.length,19)
})
