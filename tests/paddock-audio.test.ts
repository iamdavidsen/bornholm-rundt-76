import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Car} from '../src/drive/physics'
import {airExposure} from '../src/audio/driving'
import {blipDemand,selectorPitch,shaftSpeed} from '../src/audio/gearbox'
import {AxleSlip,treadPitch} from '../src/audio/grip'
import {Layer,move,type Banks} from '../src/audio/voices'
import {dryClips} from '../src/audio/bank'
import {venueBank} from '../src/audio/venueBank'

test('a tow reduces moving air by the square root of the pressure ratio',()=>{
  assert.equal(airExposure(60,0),1)
  assert.equal(airExposure(6,1),1)
  assert.equal(airExposure(60,1),Math.sqrt(.7))
  assert.equal(airExposure(60,1.3),airExposure(60,1))
  assert.ok(airExposure(60,.5)>airExposure(60,.9))
})

test('a lower gear demands a blip only while the driven axle needs more revs',()=>{
  const c=new Car('gt')
  const v=c.spec.gears[1]*.73/3.6
  c.reset(0,0,0,undefined,v)
  c.rpm=c.spec.redline*.52
  assert.equal(blipDemand(c),0)
  c.shiftTime=.088
  assert.equal(blipDemand(c),1)
  c.rpm=c.spec.redline*.67
  assert.ok(blipDemand(c)>.4&&blipDemand(c)<.5)
  c.rpm=c.spec.redline*.75
  assert.equal(blipDemand(c),0)
  c.rpm=c.spec.redline*.52
  c.handbrake=1
  assert.equal(blipDemand(c),0)
  c.handbrake=0
  c.wheels[2].omega=c.wheels[3].omega=0
  assert.equal(blipDemand(c),0)
})

test('gear whine follows driven hubs in forward, reverse, wheelspin and lockup',()=>{
  const c=new Car('rs').reset(0,0,0,undefined,15)
  const ratio=shaftSpeed(c)
  assert.ok(Math.abs(ratio-c.rpm/c.spec.redline)<1e-8)
  c.rpm=c.spec.redline*.4
  assert.equal(shaftSpeed(c),ratio)
  c.wheels[2].omega=c.wheels[3].omega=0
  assert.equal(shaftSpeed(c),ratio)
  c.wheels[0].omega=c.wheels[1].omega=0
  assert.equal(shaftSpeed(c),0)
  c.reset(0,0,0,undefined,-8)
  assert.ok(Math.abs(shaftSpeed(c)-c.rpm/c.spec.redline)<1e-8)
  c.reset(0,0,0)
  c.wheels[0].omega=c.wheels[1].omega=43
  assert.ok(shaftSpeed(c)>.5)
  const heavy=new Car('pickup'),sport=new Car('arrow')
  assert.ok(selectorPitch(heavy)<selectorPitch(sport)*.7)
  assert.ok(treadPitch(heavy,2)<treadPitch(sport,2)*.8)
})

test('grip warns before breakaway and follows the loaded tyre, lockup and recovery',()=>{
  const c=new Car('gt').reset(0,0,0,undefined,29)
  const front=new AxleSlip(0),rear=new AxleSlip(2)
  const fl=c.wheels[0],rr=c.wheels[3]
  fl.scrubbing=1.6
  fl.fy=fl.load*.79
  front.read(c)
  assert.ok(front.brush>.05&&front.pan<0)
  assert.equal(front.howl,0)
  rear.read(c)
  assert.equal(rear.brush,0)
  rr.scrubbing=18
  rr.slip=1
  rr.tread=0
  rear.read(c)
  assert.ok(rear.howl>.55&&rear.pan>.4)
  const locked=rear.bend,dry=rear.howl
  rr.tread=41
  rear.read(c,1)
  assert.ok(rear.bend>locked+.12&&rear.howl<dry*.75)
  rr.surface='sand'
  rear.read(c)
  assert.equal(rear.howl+rear.brush,0)
  c.grounded=false
  front.read(c)
  assert.equal(front.brush+front.howl,0)
})

test('a virtual band wakes in phase after a pitch glide, and holds its reader through a short dip',()=>{
  const starts:number[]=[],stops:number[]=[]
  const param=()=>({value:0,setTargetAtTime(){}})
  const context={
    createGain:()=>({context,gain:param(),connect(){}}),
    createBufferSource:()=>({playbackRate:param(),connect(){},
      start(_at:number,offset:number){starts.push(offset)},
      stop(at:number){stops.push(at)}})
  }
  const bus={context} as unknown as AudioNode
  const banks: Banks=[{} as AudioBuffer,{} as AudioBuffer,undefined]
  const band=new Layer(banks,'gt0',bus,0)
  band.set(.5,0,3,.02,.1)
  assert.equal(starts.length,0)
  const [offset,length]=dryClips.gt0
  const expected=.5+3*.5-2*.1*(1-Math.exp(-5))
  band.set(1,.8,3)
  assert.ok(Math.abs(starts[0]-(offset/32000+expected))<1e-10)
  band.set(1.05,0)
  band.set(1.23,.7)
  assert.deepEqual(stops,[])
  band.set(1.30,0)
  band.set(1.58,0)
  band.set(2,.6)
  assert.equal(starts.length,2)
  assert.deepEqual(stops,[1.58])
  const wrapped=(.5+3*1.5-2*.1*(1-Math.exp(-15)))%(length/32000)
  assert.ok(Math.abs(starts[1]-(offset/32000+wrapped))<1e-10)
})

test('audio-clock automation skips unchanged targets and preserves timing changes',()=>{
  const calls:number[]=[]
  const param={setTargetAtTime:(_v:number,at:number)=>{calls.push(at)}} as unknown as AudioParam
  move(param,.3,0)
  move(param,Math.fround(.3),.02)
  move(param,.3,.04,.055)
  move(param,.4,.06,.055)
  assert.deepEqual(calls,[0,.04,.06])
})

test('all nine local island effects fit the mono stream, separated by Opus padding',()=>{
  const bytes=readFileSync(new URL('../public/sound/venues.ogg',import.meta.url))
  assert.ok(bytes.length<390000)
  const header=bytes.indexOf('OpusHead')
  assert.ok(header>0)
  assert.equal(bytes[header+9],1)
  const frames=Number(bytes.readBigUInt64LE(bytes.lastIndexOf('OggS')+6))-bytes.readUInt16LE(header+10)
  let end=0
  assert.equal(Object.keys(venueBank).length,9)
  for(const [offset,length] of Object.values(venueBank)){
    assert.ok(offset-end>=4800&&length>.45*48000)
    end=offset+length
  }
  assert.ok(frames-end>=4800)
})
