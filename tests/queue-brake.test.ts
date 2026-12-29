import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {collideCars,FIXED_DT} from '../src/drive/physics'
import {Career,handlingModes} from '../src/profile'
import {BrakeGuide} from '../src/race/brakeGuide'
import {sample,project} from '../src/race/line'
import {pacePlan} from '../src/race/pace'
import {Session} from '../src/race/session'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,island}=world()
island.wet=true
const event=events.find(e=>e.id==='harbour')!,line=event.line,plan=pacePlan(line,1)
function approach(){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const race=new Session({...event,field:2},career,island,new Obstacles())
  race.elapsed=16
  const display=new BrakeGuide(),me=race.player,other=race.entrants[0]
  function place(s:number,offset=0,speed=10.8){
    const p=sample(line,s,offset)
    other.s=s
    other.car.reset(p.x,p.z,p.heading,island.ground,speed)
  }
  const start=sample(line,254)
  me.s=start.s
  me.car.reset(start.x,start.z,start.heading,island.ground,17.2)
  place(268)
  const read=(enabled=true)=>display.update(line,plan,me.s,me.car.speed,enabled?race:undefined)
  return {me,other,place,read}
}

test('a slower queue brings the hairpin warning forward without changing the turn or its speed',()=>{
  const {me,other,read}=approach()
  const road=read(false)
  assert.ok(road.bend&&road.bend.angle>2&&!road.brake)
  const note=read()
  assert.ok(note.traffic&&note.brake)
  assert.deepEqual(note.bend,road.bend)
  assert.deepEqual(read(false),road)
  assert.equal(me.car.brake,0)
  assert.equal(other.car.brake,0)
  // The actual corner braking point remains the priority.
  me.s=280
  const bend=read()
  assert.ok(bend.brake&&!bend.traffic)
  assert.deepEqual(read(false),bend)
})

test('passing lanes, a car behind, the return leg and a ghosted recovery stay quiet',()=>{
  const {me,other,place,read}=approach()
  const quiet=()=>assert.ok(!read().brake)
  for(const side of [-3,3]){place(268,side);quiet()}
  place(250);quiet()
  place(317,0,1);quiet()
  place(268,0,17);quiet()
  place(268)
  other.hiddenFor=.4;quiet()
  other.hiddenFor=0;other.finish=32;quiet()
  other.finish=0;other.car.y+=8;quiet()
  place(268)
  me.hiddenFor=.5;quiet()
  me.hiddenFor=0;me.car.grounded=false;quiet()
  me.car.grounded=true
  assert.ok(read().traffic)
})

test('small steering corrections do not flicker a queue warning, and opening a lane clears it',()=>{
  const {me,other,place,read}=approach()
  const width=(me.car.spec.width+other.car.spec.width)*.5
  place(268,width+.56)
  assert.ok(!read().brake)
  place(268,width+.3)
  assert.ok(read().traffic)
  place(268,width+.56)
  assert.ok(read().traffic)
  place(268,width+1)
  assert.ok(!read().brake)
})

test('a 450 ms keyboard reaction can avoid contact on the damp Gudhjem approach',()=>{
  const gas={...handlingModes[1],throttle:1,brake:0,steer:0,handbrake:false}
  const brake={...gas,throttle:0,brake:1},coast={...gas,throttle:0}
  function run(enabled:boolean){
    const {me,other,read}=approach(),a=me.car,b=other.car
    // The lead car coasts along the approach tangent. The GT stays on
    // the accelerator until the first red card plus the driver's reaction.
    b.reset(b.x,b.z,a.heading,island.ground,10.8)
    let warned=Infinity,clearance=Infinity
    for(let i=0;i<3/FIXED_DT;i++){
      const t=i*FIXED_DT
      me.s=project(line,a.x,a.z,me.s,12).s
      other.s=project(line,b.x,b.z,other.s,12).s
      if(i%12===0&&read(enabled).brake)warned=Math.min(t,warned)
      a.step(t>=warned+.45?brake:gas,island.ground)
      b.step(coast,island.ground)
      const gap=(b.x-a.x)*Math.sin(a.heading)-(b.z-a.z)*Math.cos(a.heading)
      clearance=Math.min(clearance,gap-(a.spec.length+b.spec.length)*.5)
      const impact=collideCars(a,b)
      if(impact||a.speed<b.speed)return {warned,clearance,impact}
    }
    throw Error('Neither contact nor matched pace on approach')
  }
  const base=run(false),traffic=run(true)
  assert.ok(traffic.warned<base.warned-.45)
  assert.ok(base.impact>5)
  assert.equal(traffic.impact,0)
  assert.ok(traffic.clearance>1)
})
