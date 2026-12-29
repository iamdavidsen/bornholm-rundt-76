import {fountains} from '../src/world/markets'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quays, dockScreen, type TownSurvey } from '../src/audio/harbour'
import type { Banks } from '../src/audio/voices'
import type { Listening } from '../src/audio/driving'
import type { Passage } from '../src/render/architecture'
import { Obstacles } from '../src/world/obstacles'
import { GameAudio } from '../src/audio'
import { Car } from '../src/drive/physics'

function param(value=0) {
  return {value,setTargetAtTime(v:number){ this.value=v }}
}
type Reader = {
  playbackRate:ReturnType<typeof param>
  level?:ReturnType<typeof param>
  startAt?:number
  stopAt?:number
}
function rig() {
  const starts:Reader[]=[],pan:number[]=[],filters:ReturnType<typeof param>[]=[],clips:Float32Array[]=[]
  const ctx={
    state:'running',
    currentTime:0,
    createGain(){return {context:this,gain:param(1),connect(){}}},
    createStereoPanner(){
      const i=pan.length
      pan.push(0)
      return {context:this,connect(){},pan:{set value(v:number){pan[i]=v},setTargetAtTime(v:number){pan[i]=v}}}
    },
    createBiquadFilter(){
      const frequency=param()
      filters.push(frequency)
      return {context:this,connect(){},frequency,Q:param()}
    },
    createBuffer(_channels:number,n:number,hz:number){
      const samples=new Float32Array(n)
      clips.push(samples)
      return {duration:n/hz,getChannelData:()=>samples}
    },
    createBufferSource(){
      const reader:Reader={playbackRate:param(1)}
      return Object.assign(reader,{
        connect(to:{gain:ReturnType<typeof param>}){reader.level=to.gain},
        start(at:number){reader.startAt=at;starts.push(reader)},
        stop(at:number){reader.stopAt=at}
      })
    }
  }
  const banks=[{},{}] as unknown as Banks
  const world={context:ctx} as unknown as AudioNode
  const field=new Obstacles()
  const ear={x:100,y:2.35,z:120,heading:0,vx:0,vz:0,speed:0}
  const point={x:0,z:100,yaw:-Math.PI/2}
  let count=0
  const path:Passage={speed:3,period:160,radius:36,sample(t){
    count++
    point.x=100+(10-t)*3
    return point
  }}
  const towns:TownSurvey={
    boats:[],
    placements:[{x:100,y:0,z:100,name:'cutter2',passage:path}]
  }
  const q=new Quays(towns,field)
  function run(begin:number,duration:number,o:Listening={},fps=60){
    for(let i=0;i<Math.round(fps*duration);i++){
      ctx.currentTime=begin+i/fps
      q.frame(ctx.currentTime,world,banks,ear,{sceneTime:ctx.currentTime,...o})
    }
  }
  return {q,starts,world,pan,filters,clips,ear,field,towns,banks,ctx,run,samples:()=>count}
}

test('quays add no readers or generated PCM inland, at speed, above the harbour or without a scene clock',()=>{
  const r=rig()
  r.ear.x=3900
  r.run(0,3)
  r.ear.x=100
  r.ear.speed=30
  r.run(3,3)
  r.ear.speed=0
  r.ear.y=25
  r.run(6,3)
  r.ear.y=2.35
  r.run(9,3,{sceneTime:undefined})
  assert.equal(r.samples(),0)
  assert.equal(r.clips.length,0)
  assert.equal(r.starts.length,0)
})

test('the exhaust crosses first, the stern follows the same route, and a camera reversal swaps both sides',()=>{
  for(const fps of [30,60,120]){
    const r=rig()
    r.run(0,2,{},fps)
    assert.equal(r.starts.length,3)
    assert.equal(r.clips.length,1)
    assert.ok(r.clips[0].byteLength<200_000)
    assert.ok(r.clips[0].every(Number.isFinite))
    assert.ok(r.clips[0].some(v=>Math.abs(v)>.2))
    assert.ok(r.pan[0]>.6&&r.pan[1]>.6)
    r.run(2,9,{},fps)
    assert.ok(r.pan[0]<0&&r.pan[1]>0)
    r.run(11,7,{},fps)
    assert.ok(r.pan[0]<-.6&&r.pan[1]<-.44)
    r.run(18,.3,{heading:Math.PI},fps)
    assert.ok(r.pan[0]>.6&&r.pan[1]>.44)
    assert.equal(r.starts.length,3)
    assert.ok(r.starts.every(s=>Number.isFinite(s.playbackRate.value)))
  }
})

test('masonry screens the diesel, while low edges stay open and the cabin trims the outside sound',()=>{
  const r=rig()
  const p={x:100,z:100}
  r.field.add('rail',100,0,110,16,2,0,1.3)
  r.field.add('building',100,0,110,16,3,0,1.6)
  assert.equal(dockScreen(r.ear,p,r.field),0)
  r.run(0,1,{sceneTime:10})
  const open=r.starts[0].level!.value,hz=r.filters[0].value
  r.run(1,.5,{sceneTime:10,view:'Cockpit'})
  assert.ok(r.starts[0].level!.value<open*.46)
  assert.ok(r.filters[0].value<hz*.67)
  r.field.add('building',100,0,110,16,7,.35,9)
  assert.ok(dockScreen(r.ear,p,r.field)>.95)
  r.run(1.5,.5,{sceneTime:10})
  assert.ok(r.starts[0].level!.value<open*.3)
  assert.ok(r.filters[0].value<hz*.57)
})

test('wind and rain lift the wake, with no speed chatter near the exit threshold',()=>{
  const r=rig()
  r.run(0,1,{sceneTime:10})
  const spray=r.starts[2].level!.value,rate=r.starts[2].playbackRate.value
  r.run(1,.5,{sceneTime:10,rain:.91,wind:.94})
  assert.ok(r.starts[2].level!.value>spray*1.5)
  assert.ok(r.starts[2].playbackRate.value>rate)
  r.ear.speed=22
  r.run(1.5,.1)
  assert.ok(!r.q.busy)
  assert.ok(r.starts.every(s=>s.stopAt!<1.63))
  r.ear.speed=21.5
  r.run(2,.5)
  assert.equal(r.starts.length,3)
  r.ear.speed=10
  r.run(2.5,.3)
  assert.equal(r.starts.length,6)
  assert.equal(r.clips.length,1)
})

test('the optional mast waits for a quiet berth and never repeats on a small clock change',()=>{
  const r=rig()
  const contact={x:96,z:119,y:0,name:'sailboat'} as const
  const q=new Quays({placements:[],boats:[contact,{x:103,y:0,z:116,name:'cutter'}]},r.field)
  const calls:number[]=[]
  const venue={rigging(at:number){calls.push(at);return true}}
  for(let i=0;i<1200;i++){
    const at=i/60
    q.frame(at,r.world,r.banks,r.ear,{sceneTime:at,wind:.3,race:i<300?{} as never:undefined},venue)
  }
  assert.equal(calls.length,1)
  assert.ok(calls[0]>6&&calls[0]<11)
  assert.equal(r.clips.length,0)
})

test('a live harbour is released on pause, mute, zero volume, replay and replacement',()=>{
  for(const action of ['pause','mute','level','replay','replace']){
    const r=rig(),api=new GameAudio()
    const stage={world:r.world,pause(){},volume(){}}
    Object.assign(api,{ctx:r.ctx,stage,mix:{banks:r.banks,frame(){},clear(){}},venuesAfter:Infinity})
    const car=new Car('gt')
    Object.assign(car,r.ear)
    api.setHarbours(r.towns,r.field)
    for(let i=0;i<60;i++){
      r.ctx.currentTime=i/60
      api.update(car,[],{sceneTime:i/60})
    }
    assert.equal(r.starts.length,3)
    r.ctx.currentTime=1
    if(action==='pause')api.setPaused(true)
    if(action==='mute')api.setMuted(true)
    if(action==='level')api.setVolume(0)
    if(action==='replay')api.replay(car,[],{} as never,0,true)
    if(action==='replace')api.setHarbours(r.towns,r.field)
    assert.ok(r.starts.every(s=>s.stopAt!<=1.12))
  }
})

test('market water is absent at racing speed, outside the square, during races and without a scene clock',()=>{
  const r=rig(),p=fountains[1]
  Object.assign(r.ear,{x:p.x,y:2.4,z:p.z-22})
  r.run(0,1.5)
  r.ear.z=p.z-5
  r.ear.speed=16
  r.run(1.5,1.5)
  r.ear.speed=0
  r.run(3,1.5,{race:{} as NonNullable<Listening['race']>})
  r.run(4.5,1.5,{sceneTime:undefined})
  assert.equal(r.clips.length,0)
  assert.equal(r.starts.length,0)
  assert.equal(r.q.busy,false)
})

test('the two basins share one bounded loop and follow the ear, speed and weather',()=>{
  for(const fps of [30,60,120]){
    const r=rig(),p=fountains[0]
    Object.assign(r.ear,{x:p.x-5,y:7.4,z:p.z})
    r.run(0,2,{},fps)
    assert.equal(r.starts.length,1)
    assert.equal(r.clips.length,1)
    assert.ok(r.clips[0].byteLength<512_000)
    assert.ok(r.clips[0].every(v=>Number.isFinite(v)&&Math.abs(v)<.95))
    assert.ok(r.q.busy&&r.pan[0]>.6)
    const jet=r.starts[0],gain=jet.level!.value
    assert.ok(gain>.2&&gain<.6)
    r.run(2,.2,{heading:Math.PI,view:'cockpit'},fps)
    assert.ok(r.pan[0]<-.6&&jet.level!.value<gain*.5)
    r.run(2.2,.2,{rain:1},fps)
    assert.ok(jet.level!.value<gain*.21)
    r.ear.speed=11
    r.run(2.4,.2,{},fps)
    assert.equal(jet.level!.value,0)
    r.ear.speed=14
    r.run(2.6,.2,{},fps)
    assert.ok(!r.q.busy&&jet.stopAt!<2.67)
    const next=fountains[1]
    Object.assign(r.ear,{x:next.x,y:2.4,z:next.z-5,speed:0})
    r.run(2.8,.2,{},fps)
    assert.equal(r.clips.length,1)
    assert.equal(r.starts.length,2)
    assert.ok(r.starts[1].playbackRate.value>jet.playbackRate.value)
    r.q.clear(3)
    assert.ok(!r.q.busy&&r.starts[1].stopAt!<3.06)
  }
})

test('a cutter can leave Nexø without restarting the nearby fountain',()=>{
  const r=rig(),p=fountains[1]
  Object.assign(r.ear,{x:p.x,y:2.4,z:p.z-5})
  const path:Passage={speed:3,period:160,radius:36,sample(t){
    return {x:p.x+101+4*t,z:p.z,yaw:0}
  }}
  const q=new Quays({placements:[{x:p.x+100,y:0,z:p.z,name:'cutter2',passage:path}],boats:[]},r.field)
  let playing=0
  for(let i=0;i<60*9;i++){
    r.ctx.currentTime=i/60
    q.frame(i/60,r.world,r.banks,r.ear,{sceneTime:i/60})
    if(i===120)playing=r.starts.length
  }
  assert.equal(r.clips.length,2)
  assert.ok(playing>=3)
  assert.equal(r.starts.length,playing)
  assert.equal(r.starts.filter(s=>s.stopAt===undefined).length,1)
  assert.ok(q.busy)
  q.clear(9)
  assert.equal(r.starts.filter(s=>s.stopAt===undefined).length,0)
})
