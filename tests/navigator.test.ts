import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car} from '../src/drive/physics'
import {setupSpec} from '../src/drive/setups'
import {brakeCue} from '../src/race/brakeGuide'
import {crossringEvent,highLine} from '../src/race/crossring'
import {makeEvents,thirdLight,type Event} from '../src/race/events'
import {sample} from '../src/race/line'
import {Navigator,canCall,type PaceCall} from '../src/race/navigator'
import {pacePlan,prepareCrests} from '../src/race/pace'
import type {Session} from '../src/race/session'
import {world} from './world'

const {network:net,island}=world()
const all=[...makeEvents(net),...makeEvents(net,[thirdLight]),crossringEvent()]
const event=(id:string)=>all.find(e=>e.id===id)!

/** Isolate voice timing from traffic. Run the actual car and tyre
 * plan at a fixed approach speed along the actual marked race path. */
function fixture(e:Event,high=false,car=new Car()){
  const guidance=high?highLine(e):e.line,voice=new Navigator()
  const player={s:0,car,hiddenFor:0,finish:0}
  const race={elapsed:-.2,resets:0,player,event:e,guidance,wrongWay:0,offCourse:0,missed:false,result:false}
  function move(t:number,s:number,v=44){
    const p=sample(guidance,s)
    race.elapsed=t;player.s=s
    car.x=p.x;car.z=p.z;car.heading=p.heading
    car.speed=car.forwardSpeed=v
  }
  const read=(enabled=true)=>voice.update(race as unknown as Session,enabled)
  read()
  return {race,player,car,move,read}
}
function approach(id:string|Event,from:number,to:number,v:number,wet=false,high=false,car=new Car(),fps=60){
  const e=typeof id==='string'?event(id):id
  const {race,move,read}=fixture(e,high,car)
  const plan=pacePlan(race.guidance,wet,Number(wet),car.spec)
  car.wheels[0].damp=car.wheels[0].rain=Number(wet)
  const calls:PaceCall[]=[]
  let red=Infinity
  for(let frame=0;from+v*frame/fps<to;frame++){
    const t=10+frame/fps,s=from+v*frame/fps
    move(t,s,v)
    const call=read()
    if(call)calls.push(call)
    if(frame%Math.round(fps/10)===0&&brakeCue(race.guidance,plan,s,v).brake)red=Math.min(red,t)
  }
  return {calls,red,lead:red-calls[0]?.elapsed}
}

test('only marked courses request the voice bank, including solo laps and the jump oval',()=>{
  assert.equal(canCall(event('tide')),false)
  assert.equal(canCall({...event('harvest'),special:{kind:'solo'}}),false)
  assert.equal(canCall({...event('fyr'),special:{kind:'pin',gravel:0}}),false)
  assert.equal(canCall({...event('fyr'),special:{kind:'solo'}}),true)
  assert.equal(canCall(event('crossring')),true)
})
test('Third Light warns before braking. Wet and track tyres move the call with the actual grip envelope',()=>{
  const dry=approach('eclipse',840,1384,46)
  const wet=approach('eclipse',840,1384,46,true)
  const track=approach('eclipse',840,1384,46,false,false,new Car('gt',setupSpec('gt','tarmac')))
  for(const a of [dry,wet,track]){
    assert.equal(a.calls.length,1)
    assert.equal(a.calls[0].phrase,'turn right')
    assert.ok(Math.abs(a.calls[0].at-1384)<8)
    assert.ok(a.lead>=2&&a.lead<=5)
  }
  assert.ok(wet.calls[0].elapsed<dry.calls[0].elapsed-.3)
  assert.ok(track.calls[0].elapsed>dry.calls[0].elapsed)
  for(const fps of [30,120]){
    const q=approach('eclipse',840,1384,46,false,false,new Car(),fps)
    assert.equal(q.calls.length,1)
    assert.ok(Math.abs(q.calls[0].elapsed-dry.calls[0].elapsed)<.15)
  }
})
test('one linked call keeps the winding approach distinct from the actual junction',()=>{
  const q=approach('hammer',900,1300,42)
  assert.deepEqual(q.calls.map(c=>[c.phrase,c.next]),[['left','turn right']])
  assert.ok(q.calls[0].secondAt!>q.calls[0].at)
  const r=approach('eclipse',2230,2776,50)
  assert.deepEqual(r.calls.map(c=>[c.phrase,c.next]),[['right','turn right']])
})
test('a crest tightening the same left arc does not consume the junction call at its exit',()=>{
  const hill={...event('hammer'),line:event('hammer').line.slice()}
  prepareCrests(hill.line,island)
  const q=approach(hill,850,1300,51)
  assert.deepEqual(q.calls.map(c=>[c.phrase,c.next]),[['left','turn right']])
  assert.ok(Math.abs(q.calls[0].at-1192)<6&&Math.abs(q.calls[0].secondAt!-1300)<6)
  assert.ok(q.lead>=2&&q.lead<=5)
})
test('on the coast, call the fast right kink before the long left. The shared braking envelope is continuous',()=>{
  const q=approach('coastal',1800,2568,56)
  assert.equal(q.calls[0]?.phrase,'right')
  assert.ok(Math.abs(q.calls[0].at-2420)<6)
})
test('the short finish kink earns a call only on the fast approach. A flat straight and unmarked cross-country jumps are quiet',()=>{
  const q=approach('fyr',3450,3950,52)
  assert.equal(q.calls[0]?.phrase,'right')
  assert.ok(q.lead>=2&&q.lead<=5)
  assert.equal(approach('fyr',3450,3950,31).calls.length,0)
  for(const id of ['express','harvest','tide']){
    assert.equal(approach(id,0,event(id).length,51).calls.length,0)
  }
})
test('both laps of Dirt Circuit call the four banked rights. No command to pick or abandon the high lane',()=>{
  for(const high of [false,true]){
    const q=approach('crossring',0,event('crossring').length,23,false,high)
    assert.equal(q.calls.length,4)
    for(const c of q.calls){
      assert.equal(c.phrase,'hairpin right')
      assert.equal(c.next,undefined)
    }
    assert.ok(q.calls[2].at>event('crossring').lapLength)
  }
})
test('countdown, mute, a missed checkpoint, recovery, reverse and airborne skids stay quiet. No stale call when re-enabled late',()=>{
  const blank=fixture(event('eclipse'))
  blank.move(-1,1157);assert.equal(blank.read(),undefined)
  blank.move(.7,1157);assert.equal(blank.read(),undefined)
  blank.move(4,1157);assert.equal(blank.read(false),undefined)
  blank.move(6,1300);assert.equal(blank.read(),undefined)
  for(const change of [
    ({race}:ReturnType<typeof fixture>)=>{race.wrongWay=1},
    ({race})=>{race.offCourse=.2},
    ({race})=>{race.missed=true},
    ({race})=>{race.result=true},
    ({player})=>{player.hiddenFor=.12},
    ({player})=>{player.finish=4},
    ({car})=>{car.slip=.56},
    ({car})=>{car.grounded=false},
    ({car})=>{car.controls.reverse=true},
    ({car})=>{car.forwardSpeed=-34},
    ({car})=>{car.handbrake=.85},
    ({car})=>{car.brake=.95;car.longitudinal=-7},
    ({car})=>{car.heading+=Math.PI},
    ({car})=>{car.x+=25},
  ] as Array<(f:ReturnType<typeof fixture>)=>void>){
    const f=fixture(event('eclipse'))
    f.move(6,1157);change(f)
    assert.equal(f.read(),undefined)
  }
  const clean=fixture(event('eclipse'))
  clean.move(6,1157);assert.equal(clean.read()?.phrase,'turn right')
  clean.move(12,1157);assert.equal(clean.read(),undefined)
  clean.race.resets++;clean.move(12.5,1157);assert.equal(clean.read(),undefined)
  clean.move(15,1157);assert.equal(clean.read()?.phrase,'turn right')
})
test('a time-trial restart gets fresh calls and one delivery per bend even with a stalled frame',()=>{
  const f=fixture({...event('kirke'),field:1,special:{kind:'solo'}})
  f.move(8,871)
  const c=f.read()
  assert.equal(c?.elapsed,8)
  for(let i=0;i<60;i++)assert.equal(f.read(),undefined)
  f.move(-1,3);assert.equal(f.read(),undefined)
  f.move(8,871);assert.deepEqual(f.read(),c)
})
