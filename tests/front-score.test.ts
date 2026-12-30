import {test} from 'node:test'
import assert from 'node:assert/strict'
import {GameAudio} from '../src/audio'
import {FrontScore} from '../src/audio/score'
import * as combatCode from '../src/audio/combat'
import type {CombatAudioFrame} from '../src/front/combatAudio'
import type {Stage} from '../src/audio/voices'
import type {BattlePoint} from '../src/front/battleTypes'

function studio(){
  const notes:{at:number,end:number}[]=[]
  const param=()=>({value:0,setValueAtTime(){},setTargetAtTime(){},setValueCurveAtTime(){},
    linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}})
  function node(){
    const cue={at:0,end:Infinity}
    return {context:ctx,gain:param(),frequency:param(),detune:param(),Q:param(),pan:param(),
      delayTime:param(),playbackRate:param(),connect(){},setPeriodicWave(){},
      start(at:number){cue.at=at;notes.push(cue)},stop(end:number){cue.end=end}}
  }
  const ctx={
    state:'running',currentTime:0,sampleRate:24000,
    createGain:node,createOscillator:node,createStereoPanner:node,createDelay:node,
    createBiquadFilter:node,createBufferSource:node,createConvolver:node,
    createPeriodicWave(){return {}},close:async()=>{},
    createBuffer(_channels:number,size:number){return {getChannelData:()=>new Float32Array(size)}}
  }
  const stage={world:node(),motor:node(),music:node(),ui:node(),view(){},volume(){},pause(){}} as unknown as Stage
  const score=new FrontScore(stage,false)
  const advance=(t:number)=>{ctx.currentTime=t;score.advance()}
  return {ctx,stage,notes,score,advance}
}

test('the briefing opens into the map on the same beat and fades on deploy',()=>{
  const {ctx,notes,score,advance}=studio()
  score.set('brief','human',true)
  const first=notes.length
  assert.ok(first>4)
  for(let n=0;n<60;n++)score.set('brief','human',true)
  score.set('map','human',true)
  assert.equal(notes.length,first)
  for(let n=0;n<40;n++)advance(n*.1)
  assert.ok(notes.length>first+20)
  score.set('field','human',true)
  const before=notes.length,end=ctx.currentTime
  assert.ok(notes.every(n=>n.end<end+.66))
  for(let n=0;n<40;n++)advance(n*.1+5)
  assert.equal(notes.length,before)
})

test('the two results end, and a suspended tab never plays a backlog of beats',()=>{
  for(const phase of ['win','loss'] as const){
    const {notes,score,advance}=studio()
    score.set(phase,'alien',true)
    for(let n=1;n<145;n++)advance(n*.1)
    const end=notes.length
    assert.ok(end>50&&notes.every(n=>n.end<13))
    score.set(phase,'alien',true)
    advance(900)
    assert.equal(notes.length,end)
  }
  const {notes,score,advance}=studio()
  score.set('brief','alien',true)
  const n=notes.length
  advance(14400)
  assert.ok(notes.length-n<32)
  assert.ok(notes.slice(n).every(note=>note.at>=14400))
})

test('music off keeps contact, lock and missile tones without a persistent alert loop',()=>{
  const {score,notes}=studio()
  score.set('field','human',false)
  score.sector(0,true)
  assert.equal(notes.length,0)
  score.hit(.1,false)
  assert.ok(notes.length>0)
  score.alerts(1,true,false)
  const count=notes.length
  for(let n=1;n<90;n++)score.alerts(1+n*.01,true,false)
  assert.equal(notes.length,count)
  score.alerts(2,true,true)
  const warned=notes.length
  assert.ok(warned>count&&score.warning(2.12)&&!score.warning(2.31))
  for(let n=1;n<90;n++)score.alerts(2+n*.01,true,true)
  assert.equal(notes.length,warned)
  score.alerts(3,false,false)
  assert.equal(notes.length,warned)
  score.set('off','human',false)
  score.hit(4,true)
  score.alerts(5,true,true)
  score.cue('deploy')
  assert.equal(notes.length,warned)
})

test('entry requires real progress, once per point, with orders delayed after a capture',()=>{
  for(const side of ['alien','human'] as const){
    const {score,notes}=studio(),sign=side==='human'?1:-1
    const point={id:1,capture:0,owner:'neutral'} as BattlePoint
    score.set('field',side,true)
    score.objective(.01,1,point)
    point.capture=-.09*sign
    score.objective(.19,1,point)
    assert.equal(notes.length,0)
    point.capture=.05*sign
    score.objective(.4,1,point)
    const entry=notes.length
    assert.ok(entry>0)
    point.capture=.7*sign
    score.objective(2,1,point)
    assert.equal(notes.length,entry)
    score.sector(4,true)
    const take=notes.length
    assert.ok(take>entry)
    score.objective(4,2,point)
    score.objective(4.5,2,point)
    score.sector(4.6,false)
    assert.equal(notes.length,take)
    score.objective(5.2,2,point)
    const order=notes.length
    assert.ok(order>take)
    score.objective(11,2,{...point,id:2,owner:side})
    assert.equal(notes.length,order)
  }
})

test('GameAudio menu respects the master, plays while paused, and drops late callbacks on dispose',async()=>{
  const {ctx,stage,notes,score}=studio()
  const audio=new GameAudio()
  Object.assign(audio,{ctx,stage,score})
  audio.setPaused(true)
  await audio.frontScore('brief','human',true)
  const first=notes.length
  assert.ok(first>0)
  audio.setMuted(true)
  audio.frontCue('select')
  assert.equal(notes.length,first)
  assert.ok(notes.every(n=>n.end<.2))
  audio.setMuted(false)
  const after=notes.length
  assert.ok(after>first)
  audio.setVolume(0)
  audio.frontCue('back')
  assert.equal(notes.length,after)
  audio.setVolume(.6)
  audio.frontScore('map','alien',false)
  const menu=notes.length
  audio.frontCue('select')
  assert.ok(notes.length>menu)
  audio.dispose()
  const before=notes.length
  await audio.frontScore('win','alien',true)
  assert.equal(notes.length,before)
})

test('campaign callbacks replace old stings and the result starts only one ending',()=>{
  const {ctx,stage,notes,score}=studio(),api=new GameAudio()
  Object.assign(api,{ctx,stage,score,combatCode,combatBank:{}})
  const frame:CombatAudioFrame={
    battle:{time:0,events:[],shots:[],units:[],extra:[]},
    player:{x:0,y:0,z:0,heading:0,side:'alien',hp:100},
    island:{height:()=>0,surface:()=>'grass'}
  }
  const cue=(kind:'neutral'|'capture'|'victory',side:'human'|'alien',at:number)=>{
    const b=frame.battle
    ctx.currentTime=b.time=at
    b.events.push({kind,id:b.events.length+1,time:at,side,source:-2,target:-2,point:0,
      x:0,y:0,z:0,size:1,damage:0,weapon:'none'})
    api.combat(frame)
  }
  api.frontScore('field','alien',false)
  cue('capture','alien',0)
  assert.equal(notes.length,0)
  api.frontScore('field','alien',true)
  cue('neutral','human',.1)
  const lost=notes.length
  assert.ok(lost>0)
  cue('capture','human',.2)
  assert.equal(notes.length,lost)
  api.frontScore('win','alien',true)
  const end=notes.length
  assert.ok(end>lost)
  cue('victory','alien',.3)
  assert.equal(notes.length,end)
  api.dispose()
})

test('a terrain warning leaves room for an incoming missile, even with music muted',()=>{
  const {score,notes}=studio()
  score.set('field','human',false)
  score.alerts(1,false,false,true)
  const n=notes.length
  assert.ok(n>0&&score.warning(1.14))
  for(let i=1;i<=15;i++)score.alerts(1+i/20,false,false,true)
  assert.equal(notes.length,n)
  score.alerts(1.81,false,true,true)
  assert.ok(notes.length>n&&score.warning(2))
  const warned=notes.length
  score.alerts(1.92,true,true,true)
  assert.equal(notes.length,warned)
  score.clearField(1.95)
  assert.ok(!score.warning(2))
})

test('the late push follows a close contest, stops on pause and does not replay a threshold',()=>{
  const {score,notes,ctx}=studio()
  score.set('field','alien',true)
  const points={limit:4500,human:3830,alien:3920}
  const tick=(t:number)=>{
    ctx.currentTime=t
    score.latePush(t,points,false)
  }
  tick(0)
  assert.equal(notes.length,0)
  points.alien=3962
  tick(.24)
  const strike=notes.length
  assert.ok(strike>1)
  for(let i=1;i<22;i++)tick(.24+i*.093)
  assert.ok(notes.length>strike)
  const before=notes.length
  score.clearField(ctx.currentTime)
  assert.ok(notes.every(n=>n.end<ctx.currentTime+.18))
  tick(15)
  assert.equal(notes.length,before)
  points.human=4300
  tick(18)
  assert.ok(notes.length>before)
  const second=notes.length
  score.set('field','alien',false)
  tick(18.9)
  points.human=4460
  tick(21)
  assert.equal(notes.length,second)
})

test('the first two phrases stay out of a runaway match and the final one ends once',()=>{
  const {score,notes,ctx}=studio()
  score.set('field','human',true)
  const points={limit:4500,human:3911,alien:2127}
  const tick=(t:number)=>{
    ctx.currentTime=t
    score.latePush(t,points,false)
  }
  tick(0)
  points.human=3990;tick(.1)
  points.human=4320;tick(7)
  assert.equal(notes.length,0)
  points.human=4440
  for(let n=0;n<150;n++)tick(15+n*.07)
  const finished=notes.length
  assert.ok(finished>32&&notes.every(n=>n.end<24))
  tick(120)
  assert.equal(notes.length,finished)
})

test('changing sides quickly releases older arrangements even if the player immediately leaves',()=>{
  const {score,notes,ctx}=studio()
  for(let n=0;n<16;n++){
    ctx.currentTime=n*.05
    score.set(n%2?'brief':'map',n%2?'alien':'human',true)
    const active=notes.filter(s=>s.end>ctx.currentTime)
    assert.ok(active.length<55)
  }
  score.set('off','alien',true)
  assert.ok(notes.every(s=>s.end<ctx.currentTime+.12))
})

test('the first field warning and hit reuse waveforms prepared on the map even without music',t=>{
  for(const enabled of [true,false]){
    const {ctx,notes,score,advance}=studio()
    const waves=t.mock.method(ctx,'createPeriodicWave')
    score.set('brief',enabled?'human':'alien',enabled)
    for(let i=1;i<=5;i++)advance(.124*i)
    if(!enabled)assert.equal(notes.length,0)
    const warmed=waves.mock.callCount(),brief=notes.length
    assert.ok(warmed>=3)
    score.set('field',enabled?'human':'alien',enabled)
    score.alerts(1,false,true)
    score.hit(1.3,true)
    assert.ok(notes.length>brief)
    assert.equal(waves.mock.callCount(),warmed)
  }
})
