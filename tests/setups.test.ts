import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT as dt,SPECS,type Body,type CarSpec,type Ground} from '../src/drive/physics'
import {setups,setupSpec,type Setup} from '../src/drive/setups'
import {angle} from '../src/math'
import {handlingModes,showroom} from '../src/profile'

const asphalt:Ground=()=>({height:0,surface:'asphalt'})
const storm:Ground=()=>({height:0,surface:'asphalt',damp:1,rain:1})
const gravel:Ground=()=>({height:0,surface:'gravel'})
const hill:Ground=(_,z)=>({height:-z*.075,surface:'grass'})
const sport={...handlingModes[1],steer:0,throttle:0,brake:0,handbrake:false}
const deg=180/Math.PI
const start=(body:Body,setup:Setup,ground=asphalt,kmh=0)=>
  new Car(body,setupSpec(body,setup)).reset(0,0,0,ground,kmh/3.6)

test('every setup is immutable and shared, without changing showroom cars or their engines',()=>{
  assert.deepEqual(setups,['factory','tarmac','gravel','slide'])
  const stock=structuredClone(SPECS)
  for(const body of showroom){
    const variants:CarSpec[]=setups.map(k=>setupSpec(body,k))
    assert.equal(new Set(variants).size,4)
    assert.deepEqual(variants[0],stock[body])
    for(const setup of setups){
      const car=start(body,setup),s=car.spec
      assert.equal(s,setupSpec(body,setup))
      assert.equal(car.transmission.spec,s)
      assert.ok(car.wheels.every(w=>w.spec===s))
      assert.ok(Object.isFrozen(s)&&Object.isFrozen(s.gears))
      if(s.setup)assert.ok(Object.isFrozen(s.setup)&&Object.isFrozen(s.setup.bar)&&Object.isFrozen(s.setup.tread))
      for(const field of ['engine','power','redline','mass','drive','cdA','aero','front','cg','wheelbase','track','radius'] as const)
        assert.equal(s[field],stock[body][field],body+' '+setup+' '+field)
      assert.ok(s.gears.every((v,i)=>v>0&&(!i||v>s.gears[i-1])))
      if(setup==='slide'&&s.drive==='AWD')assert.ok(s.split>0&&s.split<stock[body].split)
      else assert.equal(s.split,stock[body].split)
    }
    const a=start(body,'factory',storm,80),b=new Car(body).reset(0,0,0,storm,80/3.6)
    for(let i=0;i<3/dt;i++){
      const input={...sport,steer:i*dt<.8?1:0,throttle:i*dt<2?1:0,handbrake:i*dt<.2,brake:i*dt>2?1:0}
      a.step(input,storm)
      b.step(input,storm)
    }
    assert.deepEqual(a,b,body+' factory trajectory')
  }
  assert.deepEqual(SPECS,stock)
})

function stoppingDistance(body:Body,setup:Setup,ground:Ground){
  const car=start(body,setup,ground,100),input={...sport,brake:1}
  for(let i=0;i<8/dt&&car.speed>.5;i++)car.step(input,ground)
  assert.ok(car.speed<=.5&&-car.z>20,body+' '+setup+' braking')
  return -car.z
}

// Measure how quickly the velocity vector turns. Yaw alone would reward spins.
function cornerG(body:Body,setup:Setup,ground:Ground,kmh:number){
  const car=start(body,setup,ground,kmh),input={...sport,steer:1}
  let g=0,count=0
  for(let i=0;i<1.15/dt;i++){
    const before=Math.atan2(car.vx,-car.vz)
    car.step(input,ground)
    if(i*dt<.4)continue
    g+=angle(Math.atan2(car.vx,-car.vz)-before)*car.speed/(dt*9.81)
    count++
  }
  return g/count
}

test('Tarmac and Gravel both gain grip on their intended surface and pay for it elsewhere',()=>{
  for(const body of showroom){
    for(const surface of [asphalt,storm,gravel]){
      const stock=stoppingDistance(body,'factory',surface)
      const road=stoppingDistance(body,'tarmac',surface)
      const dirt=stoppingDistance(body,'gravel',surface)
      const [best,worst]=surface===gravel?[dirt,road]:[road,dirt]
      assert.ok(best<stock-1&&worst>stock+1,body+' '+surface.name+' stops '+[best,stock,worst])
    }
    assert.ok(cornerG(body,'tarmac',asphalt,165)>cornerG(body,'factory',asphalt,165)+.04,body+' asphalt grip')
    assert.ok(cornerG(body,'gravel',gravel,90)>cornerG(body,'factory',gravel,90)+.03,body+' gravel grip')
    const climb=(setup:Setup)=>{
      const car=start(body,setup,hill),input={...sport,throttle:1}
      for(let i=0;i<9/dt;i++)car.step(input,hill)
      return -car.z
    }
    const stock=climb('factory')
    assert.ok(climb('gravel')>stock+3&&climb('tarmac')<stock-3,body+' uphill field')
  }
})

test('close ratios accelerate cleanly through five gears and sacrifice top speed',()=>{
  for(const body of showroom){
    const run=(setup:Setup)=>{
      const car=start(body,setup),input={...sport,throttle:1}
      let t100=0,gear=1
      for(let i=0;i<38/dt;i++){
        car.step(input,asphalt)
        if(!t100&&car.speed*3.6>=100)t100=(i+1)*dt
        if(car.gear!==gear){
          assert.equal(car.gear,gear+1,body+' '+setup+' shift')
          gear=car.gear
        }
      }
      assert.ok(t100>3&&t100<8&&gear===5&&Math.abs(car.x)<.1,body+' '+setup+' straight')
      return {t100,kmh:car.speed*3.6}
    }
    const stock=run('factory'),road=run('tarmac'),dirt=run('gravel')
    assert.ok(road.t100<stock.t100&&road.kmh<stock.kmh-3,body+' road gears')
    assert.ok(dirt.kmh<stock.kmh-6,body+' gravel gears')
  }
})

function turn(body:Body,setup:Setup,pull:number,steer=1){
  const lift=SPECS[body].drive==='FWD'
  const car=start(body,setup,asphalt,lift?95:70),input={...sport}
  let peak=0,late=0,minimum=Infinity
  for(let i=0;i<3.6/dt;i++){
    const t=i*dt
    input.steer=t<(lift?.82:.8)?steer:0
    input.throttle=lift?+(t<.27||t>.94):+(t<1.8)
    input.handbrake=t<pull
    car.step(input,asphalt)
    const slip=-car.slip*deg
    if(!lift||(t>=.27&&t<.92))peak=Math.max(peak,slip)
    if(i===Math.round(1.55/dt))late=slip
    minimum=Math.min(minimum,car.forwardSpeed)
  }
  assert.ok(minimum>0&&peak<50&&Math.abs(car.slip)*deg<2,body+' '+setup+' recovery')
  return {peak,late}
}

test('Slide rotates on lift in front-drive cars and under power in rear and all-wheel cars',()=>{
  for(const body of showroom){
    const stock=turn(body,'factory',0),loose=turn(body,'slide',0)
    if(SPECS[body].drive==='FWD'){
      assert.ok(loose.peak>stock.peak+1.4,body+' lift-off')
      assert.ok(turn(body,'slide',0,.78).peak>turn(body,'factory',0,.78).peak+.5,body+' stick lift-off')
    }else{
      const hold=turn(body,'slide',.25).late-turn(body,'factory',.25).late
      assert.ok(hold>0&&Math.max(hold,loose.peak-stock.peak)>2,body+' powered rotation')
    }
  }
  let last=0
  for(const duration of [0,.15,.25,.35,.45]){
    const {peak}=turn('gt','slide',duration)
    assert.ok(peak>last+2,'progressive pull '+duration+' '+peak)
    last=peak
  }
})

test('all rear-drive Slide cars can hold a powered donut and accelerate out',()=>{
  for(const body of showroom){
    if(SPECS[body].drive!=='RWD')continue
    const car=start(body,'slide'),input={...sport,steer:1,throttle:1}
    let turns=0,slip=0,path=0,spin=0
    for(let i=0;i<8/dt;i++){
      car.step(input,asphalt)
      if(i*dt<2)continue
      turns+=car.yawRate*dt/(2*Math.PI)
      slip-=car.slip*deg*dt/6
      path+=car.speed*dt
      spin+=(car.wheels[2].tread+car.wheels[3].tread)*.5*dt
    }
    assert.ok(turns>1&&slip>30&&slip<60&&spin>1.5*path,body+' orbit '+[turns,slip,spin/path])
    input.steer=0
    for(let i=0;i<3/dt;i++)car.step(input,asphalt)
    assert.ok(Math.abs(car.slip)*deg<2&&car.forwardSpeed>6,body+' exit')
  }
})

test('high-speed steering taps settle on all four setups and all levels of assistance',()=>{
  for(const body of showroom)for(const setup of setups)for(const mode of handlingModes){
    for(const ground of [asphalt,storm,gravel]){
      const car=start(body,setup,ground,setupSpec(body,setup).gears[4]*.93)
      const input={...sport,...mode,throttle:.8,steer:mode.name==='Sport'?.62:1}
      let peak=0
      for(let i=0;i<4/dt;i++){
        if(i*dt>=.125)input.steer=0
        car.step(input,ground)
        peak=Math.max(peak,Math.abs(car.slip)*deg)
      }
      assert.ok(peak<10&&car.forwardSpeed>20&&Math.abs(car.slip)*deg<3,body+' '+setup+' '+mode.name+' '+ground.name+' '+peak)
    }
  }
})
