import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career} from '../src/profile'
import {Drive} from '../src/race/drive'
import {Session} from '../src/race/session'
import {Driver} from '../src/race/ai'
import {readGhost,writeGhost,soloEvent,poseAt,Stopwatch,stride,maxGhostBytes} from '../src/race/ghost'
import {GhostStore} from '../src/race/ghostStore'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,network,island}=world()
const event=soloEvent(events[0])
const career=new Career({getItem:()=>null,setItem:()=>{}})
const solid=new Obstacles()
const run=()=>{
  const d=new Drive(island,network,solid,career)
  assert.ok(d.begin(event))
  const s=d.session!
  const pilot=new Driver(event.line,0,.8,island.ground)
  while(!s.result&&s.elapsed<240)d.tick(pilot.update(d.car,s.player.s,s.cars,s.player.s))
  assert.ok(s.result&&s.result.time>40)
  assert.equal(s.result.total,0)
  assert.equal(s.result.time,s.player.gateTimes.at(-1))
  assert.ok(d.watch?.completed)
  return d.watch.completed
}
let cached:ReturnType<typeof run>
const record=()=>cached??=run()

test('a solo grid stays centred with no partner or career reward, even in a duel',()=>{
  for(const e of events){
    const s=new Session(soloEvent(e),career,island,solid)
    assert.equal(s.entrants.length,1)
    assert.equal(s.ids[0],career.data.current)
    assert.equal(s.cars[0],s.player.car)
  }
  const tape=record()
  assert.equal(career.data.cash,3500)
  assert.equal(career.data.total,0)
  assert.deepEqual(career.data.records,{})
  assert.equal(tape.gates.length,event.gates.length)
  assert.ok(Math.abs(tape.frames.length/stride-tape.time*20)<2)
  assert.deepEqual(readGhost(writeGhost(tape,event),events),tape)
})
test('interpolation cuts over recovery and takes the short way around north',()=>{
  const a=record()
  const b={...a,frames:new Float32Array(stride*2)}
  const data=b.frames,output=new Float32Array(stride)
  data[stride]=.05
  data[4]=3.1;data[stride+4]=-3.1
  data[1]=7;data[stride+1]=9
  poseAt(b,.025,output)
  assert.ok(Math.abs(output[4]-Math.PI)<.00001)
  assert.ok(Math.abs(output[1]-8)<.00001)
  data[stride+11]=1
  assert.equal(poseAt(b,.045,output)[1],7)
  assert.equal(poseAt(b,.055,output)[1],9)
})
test('the comparison clock and imported run are spectators with no effect on the solver',()=>{
  const a=record()
  const s=new Session(event,career,island,solid)
  const watch=new Stopwatch(a,true)
  const mid=Math.floor(a.frames.length/stride*.5)*stride
  s.elapsed=a.frames[mid]+.25
  s.player.s=a.frames[mid+9]
  assert.ok(Math.abs(watch.delta(s)!-.25)<.01)
  s.player.gateTimes=[a.gates[0]-.12]
  s.player.next=1
  assert.ok(Math.abs(watch.split(s)!+.12)<.001)
  assert.equal(s.cars.length,1)
  assert.equal(s.position,1)
})
test('reject mismatched courses, truncation, forged headers and NaN transforms',()=>{
  const tape=record(),file=writeGhost(tape,event)
  assert.throws(()=>readGhost(file,events.slice(1)))
  assert.throws(()=>readGhost(file.slice(0,-1),events))
  assert.throws(()=>readGhost(new ArrayBuffer(maxGhostBytes+1),events))
  for(const invalid of [{driver:500},{course:'__proto__'},{time:0},{gates:[1]},{driver:'0'}])
    assert.throws(()=>readGhost(writeGhost({...tape,...invalid} as typeof tape,event),events))
  const bad=new DataView(file)
  bad.setFloat32(4+bad.getUint32(0,true)+4,NaN,true)
  assert.throws(()=>readGhost(file,events))
})
test('in-memory best remains usable without storage permissions',async()=>{
  const store=new GhostStore(),a=record()
  await store.keep(event,a)
  await store.keep(event,{...a,time:a.time+1})
  assert.equal(await store.best(event),a)
  assert.equal(await store.best(events[1]),null)
})
