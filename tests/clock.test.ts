import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,restore} from '../src/profile'
import {IslandClock,nearestMoment} from '../src/race/sky'
import {forecasts,advance,modes,worldPlan,moments,patterns,eventPlan,
  skyAt,localWeather,outlook,timeText} from '../src/world/conditions'
import {weatherGrip} from '../src/drive/spec'
import {pacePlan} from '../src/race/pace'
import type {RouteSample} from '../src/race/line'

function savedGame(){
  let stored=''
  const store={getItem(){return stored||null},setItem(_k:string,v:string){stored=v}}
  return ()=>new Career(store)
}
test('a held clock and changing weather can run independently across midnight',()=>{
  const p=worldPlan(23.75,'changing',24)
  advance(p,30)
  assert.equal(timeText(p.hour),'00:15')
  p.cycle=0
  advance(p,181)
  assert.equal(timeText(p.hour),'00:15')
  assert.equal(localWeather(p),'rain')
  assert.equal(skyAt(p).night,1)
  assert.equal(outlook(p)?.kind,'damp')
  advance(p,72)
  assert.equal(skyAt(p).damp,1)
  assert.equal(skyAt(p).rain,0)
  advance(p,1200-283)
  assert.deepEqual(p,worldPlan(.25,'changing',0))
  assert.equal(nearestMoment(23.75),3)
  for(const [i,m] of moments.entries())assert.equal(nearestMoment(m.hour),i)
})
test('forecast blend channels stay finite and continuous on the island and in every event',()=>{
  assert.equal(Object.keys(forecasts).length,23)
  assert.deepEqual(eventPlan('split'),{hour:18.5,weather:'clear',course:'split',phase:0,cycle:48})
  assert.deepEqual(eventPlan('crossring'),{hour:16.75,weather:'clear',course:'crossring',phase:0,cycle:48})
  assert.deepEqual(eventPlan('eclipse'),{hour:21.25,weather:'damp',course:'eclipse',phase:0,cycle:48})
  assert.equal(eventPlan('mako').weather,'damp')
  for(const p of [worldPlan(),...Object.keys(forecasts).map(eventPlan)]){
    let before=skyAt(p)
    for(let i=0;i<2410;i++){
      advance(p,.5)
      const now=skyAt(p)
      for(const field of ['night','mist','wind','rain','damp','cloud'] as const){
        assert.ok(now[field]>=0&&now[field]<=1)
        assert.ok(Math.abs(now[field]-before[field])<.063)
      }
      before=now
    }
  }
})
test('menus and photography preview the atmosphere without changing an event or save',()=>{
  const load=savedGame(),c=load(),clock=new IslandClock(c)
  clock.edit()
  clock.changeTime(-.5)
  clock.changeCycle(0)
  clock.changeWeather('damp')
  clock.apply()
  const free={...clock.free}
  assert.deepEqual(free,load().data.sky)
  clock.edit('rundt')
  clock.changeTime(3)
  clock.apply()
  assert.equal(load().forecast('rundt').course,'rundt')
  assert.equal(clock.start('rundt').hour,3)
  assert.equal(clock.locked,true)
  const wet=clock.tick(311)
  assert.equal(localWeather(clock.live),'rain')
  assert.equal(wet.damp,patterns.rain.damp)
  assert.equal(clock.step(),undefined)
  const live={...clock.live}
  clock.photograph(true)
  clock.edit()
  clock.changeWeather('fog')
  clock.changeTime(12)
  clock.apply()
  assert.equal(clock.shown.weather,'fog')
  assert.equal(clock.sample().hour,12)
  clock.photograph(false)
  assert.deepEqual(clock.live,live)
  assert.equal(clock.start('rundt').damp,0)
  assert.equal(clock.live.phase,0)
  clock.finish()
  assert.deepEqual(clock.live,free)
  clock.edit('rundt')
  clock.reset()
  clock.apply()
  assert.deepEqual(load().forecast('rundt'),eventPlan('rundt'))
})
test('all fixed forecasts save per-event, including a held sunrise after matching free roam',()=>{
  const load=savedGame(),c=load(),clock=new IslandClock(c)
  c.data.sky=worldPlan(5.75,'damp',0)
  for(const mode of modes){
    clock.edit('town')
    clock.changeWeather(mode)
    clock.changeTime(20.5)
    clock.apply()
    const reload=load()
    assert.equal(reload.forecast('town').weather,mode)
    assert.equal(reload.forecast('town').hour,20.5)
    assert.equal(reload.forecast('town').course,undefined)
    assert.deepEqual(reload.forecast('rundt'),eventPlan('rundt'))
  }
  clock.edit('town')
  clock.reset(false)
  clock.apply()
  assert.deepEqual(load().forecast('town'),clock.free)
  clock.edit('fyr')
  clock.changeWeather('fog')
  clock.cancel()
  assert.deepEqual(load().forecast('fyr'),eventPlan('fyr'))
})
test('old saves keep their chosen light and surface, corrupt clock channels fall back',()=>{
  const s=restore(JSON.stringify({cash:14321,options:{light:2,wet:true},sky:{hour:24,cycle:-1,weather:'dust'},
    skies:{town:{hour:110,course:'town'},bad:{}}}))
  assert.equal(s.cash,14321)
  assert.deepEqual(s.sky,worldPlan(20.75,'damp'))
  assert.deepEqual(s.skies,{})
})
test('GPS, chevrons and bend targets follow intermediate moisture and standing water',()=>{
  const road:RouteSample[]=Array.from({length:201},(_,i)=>{
    const a=Math.max(0,i-120)/36
    return {x:36*(1-Math.cos(a)),z:-Math.min(120,i)-36*Math.sin(a),s:i,width:8,surface:'asphalt'}
  })
  const dry=pacePlan(road)
  for(const damp of [0,.001,.125,.25,.5,.75,.99,1])for(const rain of [0,.56,1]){
    const p=pacePlan(road,damp,rain)
    const actual=(p.limit(140)/dry.limit(140))**2
    assert.ok(Math.abs(actual-weatherGrip('asphalt',damp,rain))<1e-5)
    assert.ok(p.next(20,50)!.speed<=dry.next(20,50)!.speed+.001)
  }
})
