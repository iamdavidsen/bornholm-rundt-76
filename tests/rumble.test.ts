import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car,FIXED_DT as dt} from '../src/drive/physics'
import {Rumble} from '../src/rumble'
import {Career,padFeedback,restore} from '../src/profile'

test('controller feedback is opt-in and saved on this browser',()=>{
  let saved:string|null=null
  const store={getItem:()=>saved,setItem:(_:string,s:string)=>{saved=s}}
  for(const rumble of [undefined,null,true,{},'3',-1,4,1.5,65536]){
    assert.equal(restore(JSON.stringify({options:{rumble}})).options.rumble,0)
  }
  const career=new Career(store)
  assert.equal(padFeedback[career.options.rumble].gain,0)
  for(const [i,p] of padFeedback.entries()){
    career.options.rumble=i
    career.save()
    assert.equal(padFeedback[new Career(store).options.rumble].gain,p.gain)
  }
})

function controller(){
  const packets:GamepadEffectParameters[]=[]
  let stops=0
  const motor={
    effects:['dual-rumble'],
    playEffect(type:string,params:GamepadEffectParameters){
      assert.equal(type,'dual-rumble')
      packets.push(params)
      return Promise.resolve('complete')
    },
    reset(){stops++;return Promise.resolve('complete')}
  }
  const pad={index:0,id:'test',connected:true,mapping:'standard',vibrationActuator:motor} as unknown as Gamepad
  return {pad,motor,packets,get stops(){return stops}}
}

function ready(){
  const driver=controller(),mix=new Rumble(),car=new Car()
  mix.flush(driver.pad,1,0,true)
  mix.sample(car)
  return {driver,mix,car}
}

test('short infantry pulses track cadence, scale by weapon and honour stop and opt-out',()=>{
  const {pad,packets}=controller(),mix=new Rumble()
  mix.flush(pad,0,0,true,.2)
  mix.flush(pad,1,1,false,.2)
  assert.equal(packets.length,0)
  for(let i=0;i<5;i++)mix.flush(pad,1,70+i*77,true,.2)
  mix.flush(pad,1,381,true,.2)
  assert.equal(packets.length,5)
  mix.flush(pad,1,479,true,1)
  assert.equal(packets.length,6)
  assert.ok(packets[0].duration!<40&&packets[5].duration!<=80)
  assert.ok(packets[0].strongMagnitude!<packets[5].strongMagnitude!)
  mix.stop()
  mix.flush(pad,1,490,true)
  assert.equal(packets.length,6)
})

test('loaded wheels distinguish loose ground, paired kerb taps and a single fast pass',()=>{
  for(const fps of [30,60,120,165]){
    function run(surface:'asphalt'|'grass'|'gravel',speed=110,kerb=0){
      const {pad,packets}=controller(),mix=new Rumble()
      const v=speed/3.6
      const ground=(x:number,z:number)=>{
        const a=-z-v*.8
        const rise=x>0?kerb*Math.max(0,Math.min(1,a/.14,(1.5-a)/.17)):0
        return {height:rise,surface}
      }
      const c=new Car('gt').reset(0,0,0,ground,v)
      let tick=0
      for(let f=0;f<=fps*3;f++){
        while((tick+1)*dt<=f/fps){
          c.step({steer:0,brake:0,handbrake:0,throttle:.18},ground)
          mix.sample(c)
          tick++
        }
        mix.flush(pad,1,1000*f/fps,true)
      }
      return packets
    }
    assert.equal(run('asphalt').length,0)
    assert.equal(run('asphalt',110,.006).length,0)
    assert.equal(run('asphalt',110,.025).length,2)
    assert.equal(run('asphalt',180,.065).length,1)
    const dirt=run('gravel'),grass=run('grass')
    assert.ok(dirt.length>grass.length&&grass.length>2)
    assert.ok(dirt.reduce((sum,p)=>sum+p.duration!,0)<600)
  }
})

test('coasting retains a real landing and a hit briefly while ordinary chatter stops',()=>{
  const {mix,car,driver}=ready()
  car.speed=30
  for(const w of car.wheels)w.surface='gravel'
  for(let t=10;t<=5000;t+=10){
    car.landedAfter=t===2400?.7:0
    car.landing=t===2400?9:0
    if(t===3500||t===4800){car.impactStamp++;car.impact=70}
    else car.impact=0
    mix.sample(car)
    mix.flush(driver.pad,2,t,false)
  }
  assert.equal(driver.packets.length,2)
  const [landing,impact]=driver.packets
  assert.ok(landing.strongMagnitude!>.55)
  assert.equal(impact.strongMagnitude,.8)
  assert.equal(impact.weakMagnitude,.52)
  assert.equal(impact.duration,112)
  assert.equal(impact.startDelay,0)
})

test('pause, takeover, disconnect, disable and a stalled clock cancel without replaying stale hits',()=>{
  for(const leave of ['pause','keyboard','swap','lost','off','stall','seek']){
    const {driver,mix,car}=ready()
    car.impactStamp++
    car.impact=25
    mix.sample(car)
    mix.flush(driver.pad,.5,20,true)
    assert.equal(driver.packets[0].strongMagnitude,.4)
    if(leave==='pause')mix.stop()
    else if(leave==='keyboard')mix.flush(undefined,1,30,false)
    else if(leave==='swap')mix.flush(controller().pad,1,30,true)
    else if(leave==='lost')mix.flush({...driver.pad,connected:false},1,30,false)
    else if(leave==='off')mix.flush(driver.pad,0,30,true)
    else mix.flush(driver.pad,1,leave==='stall'?600:0,true)
    assert.equal(driver.stops,1,leave)
    mix.flush(driver.pad,1,640,true)
    mix.sample(car)
    mix.flush(driver.pad,1,660,true)
    mix.stop()
    assert.equal(driver.packets.length,1,leave)
    assert.equal(driver.stops,1,leave)
  }
})

test('unsupported or denied effects stay silent and a late rejection cannot stop a replacement',async()=>{
  for(const fault of ['unsupported','throw','denied','late']){
    const {driver,mix,car}=ready()
    let reject!:(error:Error)=>void,calls=0
    if(fault==='unsupported')driver.motor.effects=['trigger-rumble']
    driver.motor.playEffect=()=>{
      calls++
      if(fault==='throw')throw Error('disabled')
      if(fault==='late')return new Promise<string>((_,fail)=>{reject=fail})
      return Promise.reject(Error('denied'))
    }
    driver.motor.reset=()=>Promise.reject(Error('unplugged'))
    car.impactStamp++
    car.impact=20
    mix.sample(car)
    mix.flush(driver.pad,1,10,true)
    await Promise.resolve()
    const replacement=controller()
    mix.flush(replacement.pad,1,20,true)
    mix.sample(car)
    car.impactStamp++
    car.impact=30
    mix.sample(car)
    mix.flush(replacement.pad,1,30,true)
    if(fault==='late')reject(Error('previous pad disconnected'))
    await Promise.resolve()
    assert.equal(calls,fault==='unsupported'?0:1)
    assert.equal(replacement.packets.length,1)
    assert.equal(replacement.stops,0)
    mix.stop()
    assert.equal(replacement.stops,1)
  }
})
