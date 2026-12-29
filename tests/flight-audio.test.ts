import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {Flyby,earHeight,soundSpeed,obstruction} from '../src/audio/acoustics'
import {flightHz,flightBank} from '../src/audio/flightBank'

const listener={x:0,y:0,z:0,vx:0,vz:0,heading:0}
const jet={x:100,y:earHeight,z:0,vx:0,vy:0,vz:0,power:.77}

test('aircraft bank holds circular seams and separately padded reports at every hardware rate',()=>{
  const data=readFileSync(new URL('../public/audio/flight/intercept.wav',import.meta.url))
  assert.equal(data.toString('ascii',0,4),'RIFF')
  assert.equal(data.readUInt16LE(22),1)
  assert.equal(data.readUInt32LE(24),flightHz)
  assert.equal(data.readUInt16LE(34),16)
  assert.ok(data.byteLength<1_800_000)
  let end=0
  for(const [clip,[start,len]] of Object.entries(flightBank)){
    assert.ok(start-end>=2400)
    assert.ok(start+len<=(data.length-44)/2-1200)
    for(const hz of [32000,44100,48000,96000]){
      assert.ok(Number.isInteger(start*hz/flightHz))
      assert.ok(Number.isInteger(len*hz/flightHz))
    }
    const a=44+2*start,b=a+2*len
    const front=data.subarray(a-2400,a),rear=data.subarray(b,b+2400)
    if(['burner','intake','needle','talon','anvil','rocket'].includes(clip)){
      assert.deepEqual(front,data.subarray(b-2400,b))
      assert.deepEqual(rear,data.subarray(a,a+2400))
    }else{
      assert.ok(!front.some(Boolean)&&!rear.some(Boolean))
    }
    end=start+len
  }
})

test('heard bearing, pitch and source death follow the arriving wavefront',()=>{
  const a=new Flyby()
  for(let i=0;i<60;i++)a.record(i/60,jet)
  const flight=100/soundSpeed
  assert.ok(!a.sample(flight-.005,listener,0))
  assert.ok(a.sample(flight+.005,listener,0))
  assert.ok(a.side>.84)
  assert.ok(a.sample(flight+.005,listener,Math.PI)&&a.side<-.84)
  assert.ok(Math.abs(a.pitch-1)<.00001)
  a.stop(1)
  assert.ok(a.sample(1+flight-.01,listener,0))
  assert.ok(!a.sample(1+flight+.01,listener,0))
})

test('retarded position remains continuous at 30, 60 and 120 fps, including a frame ring wrap',()=>{
  for(const fps of [30,60,120]){
    const a=new Flyby()
    for(let i=0;i<=fps*7;i++)a.record(i/fps,{...jet,x:800-100*i/fps,vx:-100})
    assert.ok(a.sample(7,listener,0))
    assert.ok(Math.abs(a.heard.x-100*soundSpeed/(soundSpeed-100))<.002)
    assert.ok(a.pitch>1.3&&a.pitch<1.46)
    assert.ok(a.sample(7,{...listener,vx:-100},0))
    assert.ok(Math.abs(a.pitch-1)<.00001)
  }
})

test('a microphone climbing alongside its subject keeps pitch and speed matched',()=>{
  const a=new Flyby()
  for(let i=0;i<=60;i++)a.record(i/60,{...jet,x:0,y:earHeight+30+40*i/60,vy:40})
  const ear={...listener,y:40,vy:40}
  assert.ok(a.sample(1,ear,0))
  assert.ok(Math.abs(a.pitch-1)<.00001&&Math.abs(a.radial)<.001)
  assert.ok(a.sample(1,{...ear,vy:0},0))
  assert.ok(a.pitch<.91&&a.radial>39.9)
})

test('inbound rocket overrun stays finite and an obstructing hill darkens ground crews',()=>{
  const a=new Flyby()
  for(let i=0;i<60;i++)a.record(i/60,{...jet,x:531-354*i/60,vx:-354})
  assert.ok(a.sample(1.59,listener,0,true))
  assert.ok(a.pitch<2&&a.pitch>1.6)
  const hill={height:(x:number)=>x>26&&x<78?12:0}
  assert.equal(obstruction(hill,listener,jet),1)
  assert.equal(obstruction(hill,listener,{...jet,y:120}),0)
})
