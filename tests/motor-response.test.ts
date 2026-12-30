import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car, type Body} from '../src/drive/physics'
import {dryClips,motors} from '../src/audio/bank'
import {Motor} from '../src/audio/motor'

// Follow the clip markers and gains at the source, before the room and
// compressor. A short aftershock must not be mistaken for another shift.
function listen(body:Body,fps=60,rate=1,sampleRate=48000,hero:boolean|'trackside'=true) {
  const events:{name:string,time:number,gain:number}[]=[]
  const loops=new Map<string,{gain:AudioParam,pitch:{value:number}}>()
  const param=()=>({value:0,setTargetAtTime(target:number){this.value=target},setValueAtTime(){},
    linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}})
  const context={
    sampleRate,
    createGain:()=>({context,gain:param(),connect(){}}),
    createBiquadFilter:()=>({context,gain:param(),frequency:param(),Q:param(),connect(){}}),
    createStereoPanner:()=>({context,pan:param(),connect(){}}),
    createOscillator:()=>({frequency:param(),connect(){},start(){}}),
    createBufferSource(){
      let output:GainNode
      return {playbackRate:param(),loop:false,loopStart:0,connect(node:GainNode){output=node},stop(){},
        start(at:number,offset:number){
          if(this.loop){
            const start=Math.round(this.loopStart*32000)
            const take=motors[body].find(([name])=>dryClips[name][0]===start)
            if(take)loops.set(take[0],{gain:output.gain,pitch:this.playbackRate})
            return
          }
          const name=Object.entries(dryClips).find(([,region])=>region[0]===Math.round(offset*32000))?.[0]
          if(name)events.push({name,time:at*rate,gain:output.gain.value})
        }}
    }
  }
  const car=new Car(body).reset(0,0,0,undefined,24)
  car.gear=2
  car.rpm=car.spec.redline*.86
  const motor=new Motor(car,{context} as unknown as AudioNode,[{} as AudioBuffer,{} as AudioBuffer,undefined],0,0,hero)
  let frame=0
  function hold(seconds:number,throttle:number,cabin=false){
    const start=events.length
    car.throttle=throttle
    for(let i=0;i<Math.round(fps*seconds);i++){
      motor.update(frame++/fps/rate,car,0,cabin,rate===1?0:rate)
      car.shiftTime=Math.max(0,car.shiftTime-1/fps)
    }
    return events.slice(start)
  }
  return {car,hold,loops}
}

test('the GT firing note follows crank speed and softens in the cabin and on lift-off',()=>{
  const {car,hold,loops}=listen('gt')
  const gain=(name:string)=>loops.get(name)?.gain.value??0
  car.rpm=motors.gt[2][1]
  hold(.2,1)
  assert.ok(gain('gt2')>.999)
  car.rpm=motors.gt[3][1]
  hold(.2,1)
  assert.ok(gain('gt2')<.03 && gain('gt3')>.999)
  for(const rpm of [4800,5200,5600,6200,6800,7400]){
    car.rpm=rpm
    hold(.2,1)
    const rpm2=loops.get('gt2')!.pitch.value*motors.gt[2][1]
    for(const [name,marker] of motors.gt.slice(3,6)){
      if(gain(name)>.01)assert.ok(Math.abs(loops.get(name)!.pitch.value*marker-rpm2)<2.5)
    }
    const level=gain('gt2')
    if(rpm===4800)assert.ok(level>0 && level<.05)
    if(rpm>=6200)assert.ok(level>.18 && level<.20)
  }
  const chase=gain('gt2')
  assert.ok(gain('gt5')>.93 && gain('gt5')<.97)
  hold(.2,1,true)
  assert.ok(gain('gt2')>.5*chase && gain('gt2')<.7*chase)
  hold(.2,.3)
  assert.ok(gain('gt2')>0 && gain('gt2')<.3*chase)
  hold(.3,0)
  assert.equal(gain('gt2'),0)
})

test('only the player GT reinforces the upper revs and backs off when playback bandwidth falls',()=>{
  function level(body:Body,hz:number,rate:number,hero:boolean|'trackside'=true){
    const {car,hold,loops}=listen(body,60,rate,hz,hero)
    car.rpm=car.spec.redline*.98
    hold(.2,1)
    return loops.get(motors[body][2][0])?.gain.value??0
  }
  const normal=level('gt',48000,1)
  assert.ok(normal>.18)
  assert.equal(level('gt',44100,1),normal)
  assert.equal(level('gt',48000,.5),normal)
  assert.ok(level('gt',32000,1)<normal*.6)
  assert.ok(level('gt',32000,3)<normal*.03)
  assert.equal(level('gt',48000,1,false),0)
  assert.equal(level('gt',48000,1,'trackside'),0)
  for(const body of Object.keys(motors) as Body[])if(body!=='gt')assert.equal(level(body,48000,1),0,body)
})

test('loaded upshifts and full lifts keep the flame clock while taps spend less fuel',()=>{
  for(const body of Object.keys(motors) as Body[])for(const [fps,rate] of [[30,1],[60,1],[120,1],[60,.5]]){
    const {car,hold}=listen(body,fps,rate)
    hold(1.2,1)
    car.gear++
    car.shiftTime=car.spec.setup?.shift??.168
    const [click,bang]=hold(1.2,1)
    assert.match(click.name,/^shift/)
    assert.ok(click.gain>.2)
    assert.match(bang.name,/^pop/)
    assert.ok(Math.abs(bang.time-1.223)<1e-6 && bang.gain>.35)
    const [lift]=hold(.4,0)
    assert.match(lift.name,/^pop/)
    assert.ok(Math.abs(lift.time-2.444)<1e-6 && lift.gain>.27)
    for(let i=0;i<5;i++){
      hold(.2,1)
      const taps=hold(.4,0)
      assert.equal(taps.length,1,body)
      assert.match(taps[0].name,/^pop/)
      assert.ok(taps[0].gain>0 && taps[0].gain<lift.gain*.5)
    }
  }
})

test('rapid taps cannot bank a full backfire, and a reset cannot release one',()=>{
  const {car,hold}=listen('arrow')
  hold(1.3,1)
  hold(.1,0)
  for(let i=0;i<10;i++){
    hold(.2,1)
    for(const tap of hold(.1,0))assert.ok(tap.gain<.15)
  }
  hold(1.2,1)
  car.x+=80
  car.gear++
  assert.deepEqual(hold(.6,0),[])
  hold(.2,1)
  assert.ok(hold(.3,0)[0].gain<.15)
})

test('switching seats keeps shift and lift sparks in sync and brings the selector closer',()=>{
  for(const body of Object.keys(motors) as Body[]){
    const drive=(inside:boolean)=>{
      const {car,hold}=listen(body)
      hold(.6,1)
      assert.deepEqual(hold(.6,1,inside),[])
      car.gear++
      car.shiftTime=car.spec.setup?.shift??.168
      const [click,...shift]=hold(1.2,1,inside)
      const lift=hold(.4,0,inside)
      return {click,shift,lift}
    }
    const outside=drive(false),cabin=drive(true)
    assert.match(cabin.click.name,/^shift/)
    assert.equal(cabin.click.time,outside.click.time)
    assert.ok(cabin.click.gain>outside.click.gain)
    assert.deepEqual(cabin.shift,outside.shift)
    assert.deepEqual(cabin.lift,outside.lift)
  }
})

test('a brief pedal correction leaves some loaded exhaust, a full lift reaches overrun',()=>{
  for(const body of Object.keys(motors) as Body[])for(const [fps,rate] of [[30,1],[60,1],[120,1],[60,.5],[60,2]]){
    const {hold,loops}=listen(body,fps,rate)
    const coast=()=>loops.get(motors[body][7][0])?.gain.value??0
    hold(.3,1)
    assert.equal(coast(),0)
    hold(.2,0)
    const short = coast()
    assert.ok(body==='gt' ? short>.49 && short<.56 : short>.63 && short<.73,body)
    hold(.3,0)
    assert.ok(Math.abs(coast()-.89)<1e-6,body)
    hold(1/fps,1)
    assert.equal(coast(),0)
    hold(.1,0,true)
    assert.ok(coast()>.34 && coast()<short-.04,body)
  }
})

test('shifting, braking, leaving the ground and respawning immediately clear the exhaust load',()=>{
  for(const change of [
    (c:Car)=>{ c.shiftTime=.16; c.gear++ }, (c:Car)=>{ c.brake=1 },
    (c:Car)=>{ c.handbrake=1 }, (c:Car)=>{ c.grounded=false },
    (c:Car)=>{ c.x+=80 }, (c:Car)=>{ c.gear=-1 }, (c:Car)=>{ c.speed=5 }
  ]){
    const {car,hold,loops}=listen('gt')
    hold(.4,1)
    change(car)
    hold(1/60,0)
    assert.ok(Math.abs(loops.get('gt7')!.gain.value-.89)<1e-6)
  }
  const {hold,loops}=listen('gt',60,1,48000,'trackside')
  hold(.4,1)
  hold(.1,0)
  assert.ok(Math.abs(loops.get('gt7')!.gain.value-.89)<1e-6)
})

test('at steady high load the RS keeps two crank-locked takes at equal total power',()=>{
  for(const fps of [30,60,120]){
    const {car,hold,loops}=listen('rs',fps)
    const gain=(name:string)=>loops.get(name)?.gain.value??0
    for(const n of [.79,.81,.86,.92,.98]){
      car.rpm=car.spec.redline*n
      hold(.45,1)
      assert.ok(Math.abs(gain('rs4')**2+gain('rs5')**2-1)<1e-5)
      const a=loops.get('rs4')!.pitch.value*motors.rs[4][1]
      const b=loops.get('rs5')!.pitch.value*motors.rs[5][1]
      assert.ok(Math.abs(a-b)<2.5)
    }
    assert.ok(gain('rs5')>.43 && gain('rs5')<.45)
    hold(.45,0)
    assert.equal(gain('rs4'),0)
    assert.ok(gain('rs7')>.88)
    hold(1/fps,1)
    assert.ok(gain('rs5')>.80)
  }
})

test('the RS overlap backs off at limited bandwidth and leaves rivals and light throttle alone',()=>{
  function blend(hz:number,rate:number,throttle:number,hero:boolean|'trackside'=true){
    const {car,hold,loops}=listen('rs',60,rate,hz,hero)
    car.rpm=car.spec.redline*.98
    hold(.7,throttle)
    return loops.get('rs4')?.gain.value??0
  }
  const ordinary=blend(48000,1,1)
  assert.ok(ordinary>.88 && ordinary<.91)
  assert.equal(blend(44100,1,1),ordinary)
  assert.equal(blend(16000,1,1),0)
  assert.ok(blend(32000,3,1)<ordinary*.9)
  assert.equal(blend(22050,3,1),0)
  assert.equal(blend(48000,1,.4),0)
  assert.equal(blend(48000,1,1,false),0)
  assert.equal(blend(48000,1,1,'trackside'),0)
})
