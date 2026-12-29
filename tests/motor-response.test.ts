import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car, type Body} from '../src/drive/physics'
import {dryClips,motors} from '../src/audio/bank'
import {Motor} from '../src/audio/motor'

// Follow the clip markers and gains at the source, before the room and
// compressor. A short aftershock must not be mistaken for another shift.
function listen(body:Body,fps=60,rate=1) {
  const events:{name:string,time:number,gain:number}[]=[]
  const param=()=>({value:0,setTargetAtTime(){},setValueAtTime(){},
    linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}})
  const context={
    sampleRate:48000,
    createGain:()=>({context,gain:param(),connect(){}}),
    createBiquadFilter:()=>({context,gain:param(),frequency:param(),Q:param(),connect(){}}),
    createStereoPanner:()=>({context,pan:param(),connect(){}}),
    createOscillator:()=>({frequency:param(),connect(){},start(){}}),
    createBufferSource(){
      let output:GainNode
      return {playbackRate:param(),loop:false,connect(node:GainNode){output=node},stop(){},
        start(at:number,offset:number){
          if(this.loop)return
          const name=Object.entries(dryClips).find(([,region])=>region[0]===Math.round(offset*32000))?.[0]
          if(name)events.push({name,time:at*rate,gain:output.gain.value})
        }}
    }
  }
  const car=new Car(body).reset(0,0,0,undefined,24)
  car.gear=2
  car.rpm=car.spec.redline*.86
  const motor=new Motor(car,{context} as unknown as AudioNode,[{} as AudioBuffer,{} as AudioBuffer,undefined],0,0,true)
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
  return {car,hold}
}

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
