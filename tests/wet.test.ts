import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT as dt,SPECS,type Body,type Ground,type Surface} from '../src/drive/physics'
import {Career,handlingModes} from '../src/profile'
import {Driver} from '../src/race/ai'
import {sample} from '../src/race/line'
import {Session} from '../src/race/session'
import {Obstacles} from '../src/world/obstacles'
import {corners} from './ai-course'
import {world} from './world'

const bodies=Object.keys(SPECS) as Body[]
const flat=(wet:boolean,surface:Surface='asphalt'):Ground=>()=>({height:0,surface,wet})
const coast={...handlingModes[1],throttle:0,steer:0,brake:0,handbrake:0}
const brake={...coast,brake:1}
const gas={...coast,throttle:1}
const steer={...coast,steer:1}

test('island weather reaches both the player and rivals without changing the dry sample',()=>{
  const {island,events}=world(),e=events[0]
  const {x,z}=e.marker
  const ground=island.ground
  const original=ground(x,z)
  assert.equal(island.wet,false)
  assert.deepEqual(original,{height:island.height(x,z),surface:island.surface(x,z)})
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  for(const wet of [true,false]){
    island.wet=wet
    assert.deepEqual(ground(x,z),wet?{...original,wet:true,damp:1,rain:0}:original)
    const race=new Session(e,career,island,new Obstacles())
    assert.ok(race.cars.length>1)
    for(const c of race.cars)assert.ok(c.wheels.every(w=>w.wet===wet))
  }
  const race=new Session(e,career,island,new Obstacles())
  race.elapsed=1
  for(const damp of [0,.03,.5,.75,1,.65,0]){
    island.setConditions({damp,rain:damp*.5,mist:0,night:.75})
    race.tick(gas)
    for(const c of race.cars)for(const w of c.wheels){
      assert.equal(w.damp,damp)
      assert.equal(w.wet,damp>0)
      assert.equal(w.rain,damp*.5)
    }
  }
})

test('split wet braking develops a contact moment towards the dry tyres',()=>{
  for(const side of [-1,1]){
    const split:Ground=x=>({height:0,surface:'asphalt',wet:x*side>0})
    const car=new Car().reset(0,0,0,split,100/3.6)
    for(let i=0;i<.4/dt;i++)car.step(brake,split)
    for(const w of car.wheels)assert.equal(w.wet,w.right*side>0)
    assert.ok(car.yawRate*side<-.025&&Math.abs(car.yawRate)<.1)
    car.step(coast,()=>({height:0,surface:'asphalt'}))
    assert.ok(car.wheels.every(w=>w.wet===false))
  }
})

function stopAndTurn(body:Body,damp:number,rain=0){
  const g:Ground=()=>({height:0,surface:'asphalt',damp,rain})
  const straight=new Car(body).reset(0,0,0,g,100/3.6)
  for(let i=0;i<5/dt&&straight.forwardSpeed>.1;i++)straight.step(brake,g)
  assert.ok(Math.abs(straight.forwardSpeed)<.15&&Math.abs(straight.x)<.001,body+' stop')
  const car=new Car(body).reset(0,0,0,g,100/3.6)
  let force=0,count=0
  for(let i=0;i<1.2/dt;i++){
    car.step(steer,g)
    if(i>.55/dt){
      // Project acceleration perpendicular to the actual path of the car.
      force+=(car.lateral*car.forwardSpeed-car.longitudinal*car.sideSpeed)/car.speed
      count++
    }
  }
  assert.ok(Math.abs(car.slip)<.25,body+' steady corner')
  for(let i=0;i<2/dt;i++)car.step(coast,g)
  assert.ok(Math.abs(car.yawRate)<.015&&Math.abs(car.slip)<.01,body+' release')
  return {distance:-straight.z,lateral:force/count}
}

test('wet tarmac gives every chassis longer stops and less lateral grip under a held key',()=>{
  for(const body of bodies){
    const dry=stopAndTurn(body,0),wet=stopAndTurn(body,1)
    const stop=wet.distance/dry.distance,corner=wet.lateral/dry.lateral
    assert.ok(stop>1.08&&stop<1.16,body+' braking distance ratio '+stop)
    assert.ok(corner>.85&&corner<.94,body+' lateral force ratio '+corner)
  }
})

test('grip builds back continuously as the rain clears and the road dries',()=>{
  let prev=stopAndTurn('gt',1,1)
  for(let i=19;i>=0;i--){
    const next=stopAndTurn('gt',Math.min(1,i/10),Math.max(0,i/10-1))
    assert.ok(prev.distance>next.distance&&prev.distance-next.distance<.6)
    assert.ok(prev.lateral<next.lateral&&next.lateral-prev.lateral<.2)
    prev=next
  }
})

test('partial dampness varies per wheel even when all wet flags are set',()=>{
  const car=new Car().reset(0,0,0,x=>({height:0,surface:'asphalt',wet:true,damp:x<0 ? .25 : .75}))
  const [l,r]=car.wheels
  assert.ok(l.wet&&r.wet)
  assert.equal(l.damp,.25)
  assert.equal(r.damp,.75)
  assert.ok(l.adhesion>r.adhesion)
})

test('the shower preserves high-powered field runs',()=>{
  for(const body of bodies){
    function speed(wet:boolean){
      const g=flat(wet,'grass'),c=new Car(body).reset(0,0,0,g)
      for(let i=0;i<25/dt;i++)c.step(gas,g)
      return c.speed*3.6
    }
    const dry=speed(false),wet=speed(true)
    assert.ok(wet>145&&Math.abs(wet-dry)<2,body+' grass km/h '+wet)
  }
})

test('rivals brake earlier for the same turn after rain and discard the wet plan when it dries',()=>{
  const line=corners(),s=350,p=sample(line,s)
  let wet=false
  const ground:Ground=()=>({height:0,surface:'asphalt',wet})
  function replay(){
    const car=new Car().reset(p.x,p.z,p.heading,ground,26)
    const driver=new Driver(line,0,1,ground)
    const cmd=driver.update(car,s,[car],s)
    return {brake:cmd.brake,target:driver.targetSpeed}
  }
  const dry=replay()
  wet=true
  const damp=replay()
  assert.equal(dry.brake,0)
  assert.ok(damp.brake>0&&damp.target<dry.target)
  wet=false
  assert.deepEqual(replay(),dry)
})

test('a rival responds to changing visibility and adhesion during a single run',()=>{
  const line=corners(),conditions={damp:0,rain:0,mist:0,night:0}
  const g:Ground=Object.assign(()=>({height:0,surface:'asphalt' as const,...conditions}),{conditions})
  const driver=new Driver(line,0,1,g)
  const position=(s:number)=>{
    const p=sample(line,s),c=new Car().reset(p.x,p.z,p.heading,g,26)
    return ()=>{
      driver.update(c,s,[c],s)
      assert.equal(c.speed,26)
      return driver.targetSpeed
    }
  }
  const straight=position(50),clear=straight()
  conditions.night=1
  const dark=straight()
  conditions.mist=1
  const fog=straight()
  assert.ok(clear>dark&&dark>fog&&fog>18)
  conditions.night=conditions.mist=0
  assert.equal(straight(),clear)
  const bend=position(350)
  let last=bend()
  for(let i=1;i<=20;i++){
    conditions.damp=Math.min(i/10,1)
    conditions.rain=Math.max(i/10-1,0)
    const now=bend()
    assert.ok(now<last&&last-now<.25,'abrupt planned speed change')
    last=now
  }
})

test('a trailing car in a hairpin queue leaves room for turn-in unless it is closing',()=>{
  const line=corners(),s=1300 // 30 m before the left hairpin
  const g=flat(true)
  function place(progress:number,offset:number,speed=3){
    const p=sample(line,progress,offset)
    return new Car().reset(p.x,p.z,p.heading,g,speed)
  }
  function plannedOffset(speed:number){
    const driver=new Driver(line,5,.49,g),car=place(s,-2)
    const pack=[place(s+7,1),car,place(s-6.5,0,speed)]
    for(let i=0;i<1.6/dt;i++)driver.update(car,s,pack,s)
    return driver.offset
  }
  assert.ok(plannedOffset(3)>1,'car should take the outside approach')
  assert.ok(plannedOffset(6)<0,'car should hold its lane in front of a closing rival')
})
