import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {FIXED_DT} from '../src/drive/physics'
import {Career} from '../src/profile'
import {makeEvents,thirdLight,type Event} from '../src/race/events'
import {project,sample} from '../src/race/line'
import {Session} from '../src/race/session'
import {surveyRoadside} from '../src/render/roadside'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {network,island,events}=world()
const coastal:Event={...makeEvents(network,[thirdLight])[0],special:{kind:'eclipse'}}
const solid=new Obstacles()
surveyRoadside(island,network,solid)
island.wet=true
const keys={throttle:1,brake:0,handbrake:false,steer:1,steerResponse:1,stability:.44,cornerHelp:0}

// After the right at 3.86 km a wide exit can put the car outside the
// long seaward rail. Start on its far side and drive back towards the road.
function approach(at:number,offset=-8.51,speed=8,event=coastal,obstacles=solid){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const s=new Session(event,career,island,obstacles)
  s.elapsed=120
  const p=s.player,q=sample(event.line,at,offset)
  p.s=at;p.next=event.gates.findIndex(g=>g.s>at)
  p.gateTimes=Array.from({length:p.next},(_,i)=>i+1)
  p.car.reset(q.x,q.z,q.heading,island.ground,speed)
  return s
}

test('driving into the outside of the coastal rail offers a reset then returns the car to clear asphalt',()=>{
  const race=approach(3982),p=race.player,gate=race.gate
  for(let i=0;i<1/FIXED_DT;i++)race.tick(keys)
  assert.ok(race.offCourse>.76&&!race.missed&&!race.resets)
  for(let i=0;i<3/FIXED_DT&&!race.resets;i++)race.tick(keys)
  assert.equal(race.resets,1)
  assert.equal(race.gate,gate)
  assert.ok(p.s<=gate.s-29&&p.hiddenFor>1&&p.car.controls.parked)
  assert.ok(project(coastal.line,p.car.x,p.car.z,p.s).distance<.01)
  assert.equal(p.car.surface,'asphalt')
  assert.equal(race.offCourse,0)
})

test('crossing the timing beam through the guardrail cannot collect a checkpoint',()=>{
  const race=approach(4032),p=race.player,n=p.next
  let missed=false
  for(let i=0;i<4/FIXED_DT&&!race.resets;i++){race.tick(keys);missed||=race.missed}
  assert.ok(missed&&race.resets===1)
  assert.equal(p.next,n)
  assert.equal(p.gateTimes.length,n)
  const straight={...keys,steer:0}
  for(let i=0;i<5/FIXED_DT&&p.next===n;i++)race.tick(straight)
  assert.equal(p.next,n+1)
  assert.equal(p.gateTimes.length,n+1)
})

test('normal verge travel, a gap ahead and off-road events keep their existing freedom',()=>{
  // Two 12 m sections with a usable 6 m gap between them.
  const short=new Obstacles()
  for(const s of [4118,4136]){
    const p=sample(coastal.line,s,-7.27)
    short.add('rail',p.x,island.height(p.x,p.z),p.z,12,.305,Math.PI*.5-p.heading,.77)
  }
  const cross=events.find(e=>e.kind==='cross')!
  const rally=events.find(e=>e.kind==='rally')!
  // Compare the same physical position under each set of course rules.
  const route={line:coastal.line,gates:coastal.gates,length:coastal.length}
  const loose={...coastal,line:coastal.line.map(v=>({...v,surface:'gravel' as const}))}
  for(const s of [
    approach(4118,-6),approach(4118,8.51),approach(4118,-8.51,8,coastal,short),
    approach(4118,-8.51,8,{...cross,...route}),approach(4118,-8.51,8,{...rally,...route}),
    approach(4118,-8.51,8,loose)
  ]){
    const coast={...keys,steer:0,throttle:0}
    for(let i=0;i<4/FIXED_DT;i++){
      s.tick(coast)
      assert.equal(s.offCourse,0)
    }
    assert.equal(s.resets,0)
  }
})

test('backing out or carrying speed past a barrier keeps the recovery timer clear',()=>{
  for(const speed of [-6,28]){
    const s=approach(4118,-8.51,speed)
    const coast={...keys,steer:0,throttle:0}
    for(let i=0;i<1/FIXED_DT;i++){
      s.tick(coast)
      assert.equal(s.offCourse,0)
    }
  }
})
