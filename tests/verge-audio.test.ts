import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car} from '../src/drive/physics'
import {Obstacles} from '../src/world/obstacles'
import {dryClips,stereoClips} from '../src/audio/bank'
import {DrivingMix} from '../src/audio/driving'
import {Roadside} from '../src/audio/roadside'
import {decode,type Stage} from '../src/audio/voices'

// Inspect the targets sent to the audio clock before smoothing or compression.
function pass(kmh=200){
  const param=()=>({value:0,setTargetAtTime(v:number){this.value=v}})
  const node=()=>({context,gain:param(),pan:param(),frequency:param(),Q:param(),
    playbackRate:param(),connect(){},start(){},stop(){}})
  const context={sampleRate:48000,createGain:node,createBiquadFilter:node,
    createStereoPanner:node,createBufferSource:node,createOscillator:node}
  const stage={world:node(),motor:node(),view(){}} as unknown as Stage
  const car=new Car('gt').reset(0,0,0,undefined,kmh/3.6)
  const solids=new Obstacles(),roadside=new Roadside()
  solids.add('rail',3.15,0,0,.3,60,0,.77)
  solids.add('building',75,0,0,3,28,0,6)
  roadside.set({boards:[],posts:[]},solids)
  const mix=new DrivingMix(stage,[{} as AudioBuffer,{} as AudioBuffer,undefined],roadside)
  const gain=()=>mix['road']!['layers'].stream.node.gain.value
  const pan=()=>mix['road']!['windowSide'].pan.value
  return {car,mix,street:roadside.street!,gain,pan}
}

test('a rail stays on the car side through an orbit and cannot follow a replay camera',()=>{
  const {car,mix,street,gain,pan}=pass()
  mix.frame(0,car,[])
  const steady=gain(),right=pan()
  assert.ok(right>.5 && street.airRight>.8 && !street.airLeft)
  assert.equal(street.side,0)
  mix.frame(.02,car,[],{heading:Math.PI})
  assert.equal(pan(),-right)
  mix.frame(.04,car,[],{heading:Math.PI/2})
  assert.ok(Math.abs(pan())<1e-6)
  assert.equal(gain(),steady)
  const ear={x:80,y:1,z:0,vx:0,vz:0,heading:0}
  mix.replay(.06,car,[],ear,1,true)
  assert.ok(street.side<-.5)
  assert.equal(street.airLeft+street.airRight,0)
  mix.replay(.08,car,[],{...ear,cockpit:true},1,true)
  assert.ok(pan()>0 && !street.airLeft)
  assert.equal(street.side,0)
  mix.frame(.1,car,[])
  assert.equal(gain(),steady)
  car.x=44
  mix.frame(.12,car,[])
  assert.equal(pan(),0)
  assert.ok(gain()<steady)
  // Resume on the other side after a pause. A new reading must replace
  // both sides and settle without an extra arrival.
  car.x=6.3
  mix.frame(1,car,[])
  assert.ok(Math.abs(pan()+right)<1e-6 && street.airLeft>.8 && !street.airRight)
  assert.ok(Math.abs(gain()-steady)<1e-6)
})

test('approaching a rail gives a brief speed-dependent rush at 30, 60 and 120 Hz',()=>{
  function run(kmh:number,fps:number){
    const {car,mix,gain}=pass(kmh)
    let start=0,peak=0,total=0,steady=0
    for(let i=0;i<fps*2;i++){
      car.z=50-car.speed*i/fps
      mix.frame(i/fps,car,[])
      if(i===0)start=gain()
      if(Math.abs(car.z)<1)steady=gain()-start
      peak=Math.max(peak,gain()-start)
      total+=(gain()-start)/fps
    }
    return {peak,total,steady}
  }
  const fast=run(200,60)
  assert.ok(fast.steady>0 && fast.peak>fast.steady*1.5)
  assert.ok(fast.peak>run(100,60).peak)
  assert.equal(run(32,60).peak,0)
  for(const fps of [30,120]){
    const v=run(200,fps)
    assert.ok(Math.abs(v.total-fast.total)<.025)
    assert.ok(Math.abs(v.peak-fast.peak)<.08)
  }
})

test('wind repairs preserve stereo alignment and leave neighbouring clips and loop ends intact',async()=>{
  for(const hz of [32000,44100,48000]){
    const bank=(channels:number,start:number,count:number,click:number)=>{
      const lo=Math.round(start*hz), hi=Math.round((start+count)*hz)
      const at=Math.round((start+click)*hz)
      const data=Array.from({length:channels},(_,i)=>{
        const x=new Float32Array(hi+2)
        x.fill(i?-.25:.25,lo-1,hi+1)
        x[at]=1
        return x
      })
      const buffer={sampleRate:hz,duration:200,numberOfChannels:channels,getChannelData:(i:number)=>data[i]}
      return {data,buffer,at,lo,hi}
    }
    const dry=bank(1,dryClips.paving[0]/32000,dryClips.paving[1]/32000,1.809)
    const stereo=bank(2,stereoClips.wind[0]/24000,stereoClips.wind[1]/24000,.978)
    const a=new ArrayBuffer(1),b=new ArrayBuffer(1)
    const ctx={decodeAudioData:async(data:ArrayBuffer)=>data===a?dry.buffer:stereo.buffer}
    await decode(ctx as unknown as BaseAudioContext,[{data:a},{data:b},undefined])
    for(const {data,at,lo,hi} of [dry,stereo]){
      for(const i of [lo-1,lo,at,hi-1,hi])assert.equal(data[0][i],.25)
    }
    const [left,right]=stereo.data
    for(let i=stereo.lo;i<stereo.hi;i+=13)assert.equal(left[i],-right[i])
  }
})
