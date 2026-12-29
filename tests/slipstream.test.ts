import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT as dt,type Ground} from '../src/drive/physics'
import {updateTow} from '../src/drive/slipstream'
import {Career,handlingModes} from '../src/profile'
import {sample} from '../src/race/line'
import {Session} from '../src/race/session'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const road:Ground=()=>({height:0,surface:'asphalt'})
const gas={...handlingModes[1],steer:0,throttle:1,brake:0,handbrake:false}
const runner=(car:Car)=>({car,finish:0,hiddenFor:0})
const gt=(distance=0,side=0,speed=50,heading=0)=>new Car('gt').reset(side,-distance,heading,road,speed)

test('a tow helps close the gap at speed, without adding power or moving the leader',()=>{
  const reference=gt(),leader=gt(16),follower=gt()
  const field=[runner(leader),runner(follower)]
  for(let i=0;i<6/dt;i++){
    updateTow(field,dt)
    for(const c of [leader,reference,follower])c.step(gas,road)
  }
  const kmh=(follower.speed-reference.speed)*3.6
  const metres=reference.z-follower.z
  assert.ok(kmh>3&&kmh<6.5,'six-second speed gain '+kmh)
  assert.ok(metres>2&&metres<5,'six-second gain in metres '+metres)
  assert.equal(leader.speed,reference.speed)
  assert.equal(leader.tow,0)
  assert.ok(follower.tow>.6&&follower.tow<1)

  const speed=follower.speed
  for(let i=0;i<.4/dt;i++){
    updateTow(field,dt)
    for(const c of [leader,follower])c.step({...gas,throttle:0},road)
  }
  assert.ok(follower.speed<speed&&follower.tow>.6)
  leader.x+=3.5
  updateTow(field,dt)
  assert.ok(follower.tow>.5,'the wake should ease out on lane change')
  for(let i=0;i<.35/dt;i++)updateTow(field,dt)
  assert.ok(follower.tow<.04)
  follower.reset(0,0,0,road)
  assert.equal(follower.tow,0)
})

test('use the strongest wake only, with body size, separation and road grade taken into account',()=>{
  const strength=(...cars:Car[])=>{
    const f=gt(),field=[runner(f),...cars.map(runner)]
    for(let i=0;i<.6/dt;i++)updateTow(field,dt)
    return f.tow
  }
  const truck=new Car('pickup').reset(0,-16,0,road,50)
  const sprint=new Car('sprint').reset(0,-16,0,road,50)
  const near=gt(12),far=gt(24)
  assert.ok(strength(truck)>strength(sprint))
  assert.ok(strength(near)>strength(far))
  assert.ok(strength(near)>strength(gt(12,1.3)))
  assert.equal(strength(near,far),strength(near))
  assert.equal(strength(far,near),strength(near))
  const hill:Ground=(_,z)=>({height:-.12*z,surface:'asphalt'})
  const f=gt().reset(0,0,0,hill,50),l=gt().reset(0,-22,0,hill,50)
  const field=[runner(f),runner(l)]
  for(let i=0;i<.6/dt;i++)updateTow(field,dt)
  assert.ok(f.tow>.4)
})

test('no drafting a ghost, airborne car, opposite lane, side-by-side car, overpass or stalled traffic',()=>{
  const f=gt(),air=gt(12),bridge=gt(12)
  air.grounded=false
  bridge.y+=6
  const field=[f,air,bridge,gt(0,2.2),gt(10,3.8),gt(60),gt(-8),gt(16,0,50,Math.PI),
    gt(16,0,-50),gt(12,0,10),gt(10,0,0)].map(runner)
  field.push({...runner(gt(9)),hiddenFor:1},{...runner(gt(18)),finish:2})
  for(let i=0;i<.6/dt;i++)updateTow(field,dt)
  assert.equal(f.tow,0)
  for(const key of ['finish','hiddenFor'] as const){
    const subject=runner(gt())
    subject[key]=1
    updateTow([subject,runner(gt(16))],dt)
    assert.equal(subject.car.tow,0)
  }
})

test('the actual duel awards a tow to either driver when following, independent of grid order',()=>{
  const {events,island}=world()
  const event=events.find(e=>e.id==='duel')!
  for(const ahead of [true,false]){
    const career=new Career({getItem:()=>null,setItem:()=>{}})
    const session=new Session(event,career,island,new Obstacles())
    session.elapsed=6
    const lead=session.entrants.find(e=>(e===session.player)===ahead)!
    const follow=session.entrants.find(e=>e!==lead)!
    for(const entry of session.entrants){
      entry.s=entry===lead?96:80
      const p=sample(event.line,entry.s)
      entry.car.reset(p.x,p.z,p.heading,island.ground,45)
      entry.pace?.reset(entry.s)
    }
    for(let i=0;i<.33/dt;i++)session.tick(gas)
    assert.equal(lead.car.tow,0)
    assert.ok(follow.car.tow>.4)
  }
})
