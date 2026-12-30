import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {GameAudio} from '../src/audio'
import {dispatchBank,dispatchEnd} from '../src/audio/dispatchBank'
import {Campaign} from '../src/front/gameplay'
import {Dispatch} from '../src/front/dispatch'
import type {Side} from '../src/front/battleTypes'
import {net,island,obstacles} from './defence-terrain'

test('both crews have complete, captioned takes in a guarded lossless bank',()=>{
  const read=(suffix:string)=>readFileSync(new URL('../public/sound/dispatch.'+suffix,import.meta.url))
  const wav=read('wav'),flac=read('flac')
  const hz=wav.readUInt32LE(24)
  assert.equal(wav.readUInt16LE(22),1)
  assert.equal(wav.readUInt16LE(34),16)
  assert.equal(hz,24000)
  assert.equal(flac.toString('ascii',0,4),'fLaC')
  assert.equal(flac.readUInt32BE(22),(wav.length-44)/2)
  assert.deepEqual(Object.keys(dispatchBank.human),Object.keys(dispatchBank.alien))
  let end=0,count=0
  for(const side of Object.values(dispatchBank)){
    for(const lines of Object.values(side)){
      assert.ok(lines.length>0)
      for(const [at,n,words] of lines){
        assert.ok(at>=end+.009)
        assert.ok(words.length>3&&words.length<57)
        assert.ok(n>.4&&n<3)
        count++
        end=at+n
      }
    }
  }
  assert.equal(count,52)
  assert.ok(Math.abs(end-dispatchEnd)<1e-6&&end+.009<=(wav.length-44)/2/hz)
})

test('comms wait for audio, coalesce requests and retry a short FLAC as PCM',async()=>{
  const previous=global.fetch
  const files:string[]=[]
  const api=new GameAudio()
  let reads=0
  global.fetch=async url=>{files.push(String(url));return new Response(new Uint8Array(8))}
  try{
    await api.preloadSquad(dispatchEnd)
    const ctx={currentTime:0,state:'running',decodeAudioData:async()=>
      ({duration:dispatchEnd+(++reads===1?-.1:.01),numberOfChannels:1})}
    Object.assign(api,{ctx,stage:{},muted:true})
    await api.preloadSquad(dispatchEnd)
    Object.assign(api,{muted:false,volume:0})
    await api.preloadSquad(dispatchEnd)
    assert.equal(files.length,0)
    Object.assign(api,{volume:1})
    await Promise.all([api.preloadSquad(dispatchEnd),api.preloadSquad(dispatchEnd)])
    await api.preloadSquad(dispatchEnd)
    assert.deepEqual(files,['./sound/dispatch.flac','./sound/dispatch.wav'])
    assert.equal(reads,2)
  }finally{global.fetch=previous}
})

function setup(side:Side='human',mode=0){
  const c=new Campaign(island,net,obstacles)
  c.deploy({side,point:side==='human'?3:10,ride:'foot',kit:'line'})
  const spoken:(number|boolean)[][]=[],requests:number[]=[]
  let stopped=0
  const d=new Dispatch({
    preloadSquad:n=>{requests.push(n)},
    squadCall:(at,s,override=false)=>{spoken.push([at,s,override]);return true},
    stopSquad:()=>{stopped++}
  })
  d.prepare(mode);d.start(c)
  function tick(t:number){c.war.time=t;d.update(c,mode);return d.text}
  return {c,d,spoken,requests,tick,stops:()=>stopped}
}
test('deployment, squad acknowledgements, priority, repetition and end of match',()=>{
  const {c,d,spoken,tick,stops}=setup()
  const b=dispatchBank.human
  assert.equal(tick(.12),'')
  assert.equal(tick(.51),b.deploy[0][2])
  assert.deepEqual(spoken[0],[...b.deploy[0].slice(0,2),false])
  assert.ok(c.command(9))
  assert.equal(tick(2),b.deploy[0][2])
  assert.equal(tick(3.34),b.move[0][2])
  assert.equal(tick(5.3),'')
  assert.ok(c.command(10))
  assert.equal(tick(7.5),b.move[1][2])
  d.clear()
  assert.equal(stops(),2)
  assert.equal(tick(9),'')
  assert.ok(c.command(2))
  assert.equal(tick(10),b.hold[0][2])
  tick(13)
  assert.ok(c.command())
  assert.equal(tick(13.1),b.regroup[0][2])
  c.war.score.winner='alien'
  d.result(c,0)
  assert.equal(d.text,b.defeat[0][2])
  assert.equal(spoken.at(-1)?.[2],true)
})
test('silent radio and captions are independent, and do not request audio',()=>{
  for(const mode of [1,2,3]){
    const {tick,requests,spoken}=setup('alien',mode)
    assert.equal(tick(1),mode===2?dispatchBank.alien.deploy[0][2]:'')
    assert.deepEqual(requests,mode===1?[dispatchEnd]:[])
    assert.equal(spoken.length,mode===1?1:0)
  }
})
test('air warning can break in, then gives the pilot room and checks the actual winner',()=>{
  const {c,d,tick,spoken}=setup('alien')
  const b=dispatchBank.alien
  c.deploy({side:'alien',kit:'line',ride:'fighter',entry:'portal'})
  d.start(c)
  assert.equal(tick(1),b.deploy[0][2])
  c.air.danger=.15
  assert.equal(tick(1.2),b.danger[0][2])
  assert.equal(spoken.at(-1)?.[2],true)
  assert.equal(tick(5.6),'')
  assert.equal(spoken.length,2)
  c.war.score.winner='alien'
  d.result(c,0)
  assert.equal(d.text,b.win[0][2])
})
test('low reserve and nearby captures suppress stale and unrelated calls',()=>{
  const {c,tick,spoken}=setup()
  const b=dispatchBank.human
  tick(.4)
  c.weapons.belt[0].reserve=0
  assert.equal(tick(7),b.low[0][2])
  assert.equal(tick(46),'')
  const e={id:1,kind:'capture' as const,time:46,source:8,target:-2,point:-1,weapon:'none',side:c.p.side,
    damage:0,size:0,x:c.p.x+2300,y:0,z:c.p.z}
  c.war.events.push(e)
  assert.equal(tick(47),'')
  c.war.events.push({...e,id:2,x:c.p.x})
  assert.equal(tick(48),b.secured[0][2])
  assert.equal(spoken.length,3)
})
