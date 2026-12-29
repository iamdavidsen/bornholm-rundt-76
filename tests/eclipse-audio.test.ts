import {test} from 'node:test'
import assert from 'node:assert/strict'
import {GameAudio} from '../src/audio'
import {prepareEclipse} from '../src/audio/eclipse'
import {FlightMix} from '../src/audio/flight'
import {soundSpeed,travel} from '../src/audio/acoustics'
import type {Stage} from '../src/audio/voices'
import {Airspace,localPoint,type AirCue} from '../src/race/airspace'

// Keep the real flight clock and PCM, observing only the Web Audio commands.
function rig(){
  const buffers:Float32Array[][]=[], starts:{at:number,end?:number,buffer:AudioBuffer}[]=[]
  const pans:number[][]=[]
  const param=()=>({value:0,setTargetAtTime(){}})
  const bank={} as AudioBuffer
  const ctx={
    state:'running',currentTime:0,decodeAudioData:async()=>bank,
    createGain:()=>({context:ctx,gain:param(),connect(){}}),
    createDelay:()=>({context:ctx,delayTime:param(),connect(){}}),
    createBiquadFilter:()=>({context:ctx,frequency:param(),Q:param(),connect(){}}),
    createStereoPanner(){
      const steps:number[]=[]
      pans.push(steps)
      return {context:ctx,connect(){},pan:{value:0,setValueAtTime(v:number){steps.push(v)},
        linearRampToValueAtTime(v:number){steps.push(v)}}}
    },
    createBuffer(channels:number,length:number,hz:number){
      const samples=Array.from({length:channels},()=>new Float32Array(length))
      buffers.push(samples)
      return {length,duration:length/hz,getChannelData:(n:number)=>samples[n]}
    },
    createBufferSource(){
      let i=0
      return {connect(){},playbackRate:param(),buffer:bank,
        start(at:number){i=starts.push({at,buffer:this.buffer})-1},
        stop(end:number){starts[i].end=end}}
    }
  }
  const stage={world:{context:ctx},volume(){},pause(){}} as unknown as Stage
  const air=new Airspace({height:()=>0}),ear={x:0,y:0,z:0,vx:0,vz:0,heading:0}
  const audio=new GameAudio()
  Object.assign(audio,{ctx,stage,mix:{clear(){}}})
  air.mode=2
  function frame(t:number,cue?:AirCue){
    ctx.currentTime=air.time=t
    air.cues.length=0
    if(cue)air.cues.push(cue)
    audio.flight(air,ear,0,false)
  }
  return {audio,air,ear,bank,ctx,stage,buffers,pans,starts,frame}
}

test('the Invasion brief warms one bank in small tasks after a prior drive, respecting mute',async()=>{
  const {audio,stage,bank,starts,buffers}=rig()
  Object.assign(audio,{wing:new FlightMix(stage,bank)})
  audio.setPaused(true)
  await audio.preloadFlight()
  audio.setMuted(true)
  await audio.preloadFlight(true)
  audio.setVolume(0)
  audio.setMuted(false)
  await audio.preloadFlight(true)
  assert.equal(buffers.length,0)
  audio.setVolume(.84)
  const warm=audio.preloadFlight(true)
  assert.ok(warm)
  assert.ok(buffers.every(b=>b.every(channel=>channel.every(v=>v===0))))
  await Promise.all([warm,audio.preloadFlight(true)])
  assert.equal(starts.length,0)
  assert.equal(buffers.length,3)
  assert.equal(buffers.flat().reduce((n,b)=>n+b.length,0),98160)
  for(const [left,right=left] of buffers){
    let energy=0,mono=0
    for(let i=0;i<left.length;i++){
      energy+=(left[i]**2+right[i]**2)/2
      mono+=((left[i]+right[i])/2)**2
    }
    assert.ok(energy>1&&mono>.75*energy)
    assert.ok(Math.abs(left[0])+Math.abs(left.at(-1)!)<.0001)
  }
})

test('the opening survives a slow aircraft download without replaying on late decode',async t=>{
  const {audio,ctx,frame,ear,starts}=rig()
  let release!:()=>void,requests=0
  t.mock.method(globalThis,'fetch',()=>new Promise<Response>(resolve=>{
    requests++
    release=()=>resolve(new Response(new ArrayBuffer(16)))
  }))
  const cue:AirCue={...localPoint(ear,-.324,0,358,87),kind:'awaken',time:0,id:1,size:1}
  frame(0,cue)
  await prepareEclipse(ctx as unknown as BaseAudioContext)
  frame(.54)
  assert.equal(starts.length,0)
  const arrival=travel(cue,ear)/soundSpeed
  frame(arrival-.012)
  assert.equal(starts.length,1)
  assert.ok(Math.abs(starts[0].at-arrival)<1e-6)
  const ready=audio.preloadFlight(true)
  release()
  await ready
  frame(arrival+.01,cue)
  assert.equal(requests,1)
  assert.equal(starts.length,1)
  assert.equal(starts[0].end,undefined)
  audio.setMuted(true)
  assert.ok(starts[0].end!<arrival+.061)
})

test('signed Anvil passes follow listener motion and retire on seek, Jets or Off',async()=>{
  const {air,ear,ctx,stage,bank,starts,pans,frame,audio,buffers}=rig()
  Object.assign(audio,{wing:new FlightMix(stage,bank)})
  const cue:AirCue={...localPoint(ear,0,0,50,103),kind:'cross',time:0,id:2,size:-1}
  air.mode=0
  frame(0,cue)
  air.mode=1
  frame(.01,cue)
  frame(.34)
  assert.equal(buffers.length,0)
  assert.equal(starts.length,0)
  air.mode=2
  frame(0,cue)
  await prepareEclipse(ctx as unknown as BaseAudioContext)
  ear.z=-18
  const arrival=travel(cue,ear)/soundSpeed
  frame(arrival-.01)
  assert.ok(Math.abs(starts[0].at-arrival)<1e-6)
  assert.deepEqual(pans.at(-1),[-.55,.55*.73,.55])
  frame(.04)
  assert.ok(starts[0].end!<.1)
  frame(.1,{...cue,time:.1,id:3,size:1})
  frame(.1+arrival)
  assert.deepEqual(pans.at(-1),[.55,-.55*.73,-.55])
  frame(.5,{...cue,kind:'collapse',time:.5,id:4,size:1})
  air.mode=1
  frame(.51)
  assert.ok(starts[1].end!<.57)
  air.mode=2
  frame(.5+arrival)
  assert.equal(starts.length,2)
})
