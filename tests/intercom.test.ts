import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GameAudio } from '../src/audio'
import { paceBank } from '../src/audio/paceBank'
import { Career, noteLevels, restore } from '../src/profile'

test('spoken navigation remains opt-in when loading a legacy or malformed save',()=>{
  let saved:string|null=null
  const store={getItem:()=>saved,setItem:(_:string,s:string)=>{saved=s}}
  for(const notes of [undefined,null,true,{},'Loud','2',-1,4,1.5,65536]){
    assert.equal(restore(JSON.stringify({options:{notes}})).options.notes,0)
  }
  const career=new Career(store)
  assert.equal(noteLevels[career.options.notes],'Off')
  for(const [i,preset] of noteLevels.entries()){
    career.options.notes=i
    career.save()
    assert.equal(noteLevels[new Career(store).options.notes],preset)
  }
})

function rig() {
  const marker={duration:18.088,numberOfChannels:1}
  function level(value:number) {
    return {
      value, events:[] as {at:number,value:number}[],
      cancelScheduledValues(at:number){this.events=this.events.filter(e=>e.at<at)},
      setTargetAtTime(value:number,at:number){this.events.push({value,at})}
    }
  }
  type Start={at:number,offset:number,length:number,to:ReturnType<typeof level>,stop?:number,ended:()=>void}
  const starts:Start[]=[]
  const ctx={
    currentTime:0,state:'running',async close(){this.state='closed'},
    async decodeAudioData(data:ArrayBuffer){return data.byteLength===1?{...marker,duration:1}:marker},
    createGain(){return {context:this,gain:level(1),connect(){}}},
    createBufferSource(){
      let play:Start, to:ReturnType<typeof level>
      return {
        onended:()=>{},
        connect(node:{gain:ReturnType<typeof level>}) {to=node.gain},
        start(at:number,offset:number,length:number){
          play={at,offset,length,to,ended:()=>this.onended()}
          starts.push(play)
        },
        stop(at:number){play.stop=at}
      }
    }
  }
  const filter=level(0),music=level(1),ui=ctx.createGain()
  const stage={focus:{gain:filter},music:{gain:music},ui,cockpit:false,pause(){},volume(){}}
  const audio=new GameAudio()
  Object.assign(audio,{ctx,stage,mix:{clear(){}}})
  return {stage,starts,filter,music,ctx,audio}
}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,String(a)+' vs '+b)
const file=async()=>new Response(new ArrayBuffer(4))

test('navigator markers span 24 complete mono takes with padded ends',()=>{
  const pcm=readFileSync(new URL('../public/sound/navigator.wav',import.meta.url))
  const hz=pcm.readUInt32LE(24), start=pcm.indexOf('data')+8
  assert.equal(pcm.readUInt16LE(22),1)
  assert.equal(hz,24000)
  assert.equal(pcm.readUInt16LE(34),16)
  const clips=Object.values(paceBank).flat()
  assert.equal(clips.length,24)
  let end=0
  for(const [offset,length] of clips){
    close(offset,end)
    assert.ok(length>.1 && length<=1.28)
    end=offset+length
    for(const frame of [Math.round(offset*hz),Math.round(end*hz)-1]){
      assert.ok(Math.abs(pcm.readInt16LE(start+2*frame))<=2)
    }
  }
  assert.ok((pcm.length-start)/(hz*2)>end+.01)
})

test('warm once while paused, recover from partial FLAC and never replay a late call',async t=>{
  const {audio,starts}=rig()
  const files:string[]=[]
  let release!:()=>void
  t.mock.method(globalThis,'fetch',(path:string)=>{
    files.push(path)
    if(path.endsWith('.wav'))return file()
    return new Promise<Response>(resolve=>{
      release=()=>resolve(new Response(new ArrayBuffer(1)))
    })
  })
  audio.setMuted(true)
  await audio.preloadPace()
  audio.setVolume(0)
  audio.setMuted(false)
  await audio.preloadPace()
  audio.setVolume(.84)
  assert.equal(audio.pace('right',undefined,0),false)
  assert.equal(files.length,0)
  audio.setPaused(true)
  const ready=audio.preloadPace()
  assert.equal(ready,audio.preloadPace())
  audio.setPaused(false)
  assert.equal(audio.pace('left'),false)
  release()
  await ready
  await audio.preloadPace()
  assert.deepEqual(files,['./sound/navigator.flac','./sound/navigator.wav'])
  assert.equal(starts.length,0)
  assert.ok(audio.pace('right'))
  close(starts[0].offset,paceBank.right[0][0])
})

test('one continuous dip across a pair, with a different lead and a complete linked read',async t=>{
  t.mock.method(globalThis,'fetch',file)
  const {audio,stage,starts,music,filter}=rig()
  await audio.preloadPace()
  assert.ok(audio.pace('right','tight left',3))
  assert.equal(audio.pace('left'),false)
  assert.equal(starts.length,2)
  const [a,b]=starts
  close(a.at,.055)
  close(a.offset,paceBank.right[1][0])
  close(a.length,paceBank.right[1][1])
  close(b.at,a.at+a.length+.067)
  close(b.offset,paceBank['tight left'][2][0])
  assert.equal(a.to,b.to)
  close(a.to.value,.98)
  close(filter.events[0].value,-5.7)
  close(music.events[0].value,.422)
  for(const p of [music,filter]){
    assert.equal(p.events.length,2)
    close(p.events[1].at,b.at+b.length+.026)
    close(p.events[1].value,p.value)
  }
  assert.equal(stage.ui.gain.value,1)
  assert.deepEqual(stage.ui.gain.events,[])
})

test('soft, normal and loud leave more room in the cockpit, off cancels both takes',async t=>{
  t.mock.method(globalThis,'fetch',file)
  for(const cockpit of [false,true]){
    const {audio,stage,starts,ctx}=rig()
    stage.cockpit=cockpit
    await audio.preloadPace()
    for(const level of [1,2,3]){
      ctx.currentTime+=4
      assert.ok(audio.pace('tight right','left',level))
      const [a,b]=starts.slice(-2)
      const gains=cockpit?[.49,.69,.85]:[.57,.80,.98]
      close(a.to.value,gains[level-1])
      ctx.currentTime+=.25
      assert.equal(audio.pace('left',undefined,0),false)
      close(a.stop!,ctx.currentTime+.021)
      close(b.stop!,ctx.currentTime+.021)
    }
  }
})

test('pause, mute, zero volume, rewind, explicit stop and disposal drop a queued direction',async t=>{
  t.mock.method(globalThis,'fetch',file)
  for(const mode of ['pause','mute','volume','rewind','stop','dispose']){
    const {audio,starts,music,filter,ctx}=rig()
    await audio.preloadPace()
    audio.pace('hairpin left','turn right')
    ctx.currentTime=mode==='pause'?.02:mode==='stop'?.91:.35
    if(mode==='pause')audio.setPaused(true)
    if(mode==='mute')audio.setMuted(true)
    if(mode==='volume')audio.setVolume(0)
    if(mode==='rewind')audio.replay({} as never,[],{} as never,0,true)
    if(mode==='stop')audio.stopPace()
    if(mode==='dispose')audio.dispose()
    for(const s of starts)close(s.stop!,ctx.currentTime+.021)
    for(const p of [music,filter]){
      close(p.events.at(-1)!.at,ctx.currentTime)
      close(p.events.at(-1)!.value,p.value)
    }
    audio.setPaused(false)
    audio.setVolume(.84)
    audio.setMuted(false)
    assert.equal(starts.length,2)
    if(mode!=='dispose'){
      assert.ok(audio.pace('right'))
      starts[1].ended()
      assert.equal(audio.pace('left'),false)
    }
  }
})

test('a failed optional bank backs off and retries without delaying gameplay',async t=>{
  const {audio,starts,ctx}=rig()
  let count=0
  t.mock.method(globalThis,'fetch',async()=>{
    if(++count<3)throw new Error('offline')
    return file()
  })
  await audio.preloadPace()
  await audio.preloadPace()
  assert.equal(count,2)
  ctx.currentTime=11
  await audio.preloadPace()
  assert.equal(count,3)
  assert.equal(starts.length,0)
  assert.ok(audio.pace('right'))
})
