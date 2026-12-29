import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,SPECS,type Body} from '../src/drive/physics'
import {Afterfire,echoDelay} from '../src/drive/exhaust'
import {StopLamp} from '../src/render/stopLamp'

test('a light service brake is as legible as a stop, independent of display rate',()=>{
  for(const fps of [30,60,120]){
    const lamp=new StopLamp()
    assert.equal(lamp.sample(0,0),0)
    assert.ok(lamp.sample(.07,1/fps)>0)
    assert.ok(lamp.sample(.1,.1)>.9)
    for(let i=1;i<=fps;i++){
      const pressure=i%2?.13:.032
      assert.equal(lamp.sample(pressure,.1+i/fps),1)
    }
    assert.ok(lamp.sample(0,1.1+1/fps)>0)
    assert.equal(lamp.sample(0,1.3),0)
  }
})

test('a quick tap heats the filament once and cannot flash on and off as the pedal chatters',()=>{
  const lamp=new StopLamp()
  lamp.sample(0,0)
  const levels=Array.from({length:50},(_,i)=>lamp.sample(i===0||i===5?.12:0,(i+1)/60))
  assert.ok(levels[0]>.25&&levels[0]<.7)
  assert.ok(levels.slice(2,7).every(b=>b>.75))
  assert.equal(levels.at(-1),0)
})

test('a paused lamp freezes and a seek, static view or change of car starts with the right exposure',()=>{
  const lamp=new StopLamp(),car={},other={}
  lamp.sample(0,0,car)
  const warm=lamp.sample(.12,.03,car)
  assert.ok(warm>0&&warm<1)
  assert.equal(lamp.sample(.12,.03,car),warm)
  assert.equal(lamp.sample(0,-2,car),0)
  assert.equal(lamp.sample(.12,1,car),1)
  assert.equal(lamp.sample(0,1,other),0)
  assert.equal(lamp.sample(.18),1)
  assert.equal(lamp.sample(0),0)
})

test('ten actual gearboxes fire on loaded shifts and small hot downshifts, never on a cold stop',()=>{
  const ground=()=>({height:0,surface:'asphalt' as const})
  for(const body of Object.keys(SPECS) as Body[]){
    const car=new Car(body),spark=new Afterfire(car)
    let up=0,down=0
    for(let i=0;i<60*27;i++){
      const brake=i>=60*20
      const input={throttle:+!brake,brake:+brake,steer:0,handbrake:false}
      car.step(input,ground,1/60)
      const change=car.gear-spark.gear,moving=spark.gear>0&&car.gear>0
      const emitted=spark.step(car,1/60,true)
      if(change){
        assert.equal(emitted,moving&&car.rpm/car.spec.redline>.48,body)
        if(emitted){
          assert.equal(spark.delay,.023)
          assert.equal(spark.age,0)
          if(change>0){assert.ok(spark.level>.32,body);up++}
          else{assert.ok(spark.level<.22,body);down++}
        }
      }
    }
    assert.ok(up>=3&&down>0,body)
  }
})

test('sound and light follow matching pipe and aftershock order without sharing mutable state',()=>{
  const car=new Car().reset(0,0,0,undefined,35)
  const a=new Afterfire(car),b=new Afterfire(car)
  car.rpm=.82*car.spec.redline
  for(let i=0;i<360;i++){
    car.throttle=i<70||i>110&&i%45<8?1:0
    const fresh=a.step(car,1/60,true)
    assert.equal(b.step(car,1/60,true),fresh)
    if(fresh){
      assert.equal(a.delay,.044)
      assert.equal(a.level,b.level)
      assert.equal(a.echo,b.echo)
      assert.equal(a.event,b.event)
      assert.equal(a.outlet,b.outlet)
      if(i===70){assert.ok(a.level>.25);assert.equal(echoDelay,.099)}
      if(i>110){assert.ok(a.level<.12);assert.equal(a.echo,0)}
    }
  }
  car.gear++
  a.reset(car)
  assert.equal(a.step(car,1/60,true),false)
  assert.equal(a.level,0)
})

test('a restarted mixer rejoins the same bank and aftershock sequence',()=>{
  const car=new Car().reset(0,0,0,undefined,35)
  const view=new Afterfire(car),mix=new Afterfire(car)
  car.rpm=.91*car.spec.redline
  let doubles=0
  const hold=(frames:number)=>{
    for(let i=0;i<frames;i++){
      view.step(car,1/60,true)
      mix.step(car,1/60,true)
      car.z-=35/60
    }
  }
  for(let i=0;i<10;i++){
    car.throttle=1
    if(i===1)mix.reset(car)
    hold(92)
    car.throttle=0
    hold(1)
    assert.equal(view.outlet,mix.outlet)
    assert.equal(!!view.echo,!!mix.echo)
    if(view.echo)doubles++
    hold(3)
  }
  assert.ok(doubles>0&&doubles<10)
})
