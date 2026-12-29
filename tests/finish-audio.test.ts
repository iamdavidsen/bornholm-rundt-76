import {test} from 'node:test'
import assert from 'node:assert/strict'
import {GameAudio} from '../src/audio'
import {dryClips} from '../src/audio/bank'
import {DrivingMix} from '../src/audio/driving'
import type {Stage} from '../src/audio/voices'
import {Car} from '../src/drive/physics'
import type {Session} from '../src/race/session'

// Keep the real mixer and record what it schedules on the audio clock.
function photo(speed=50, mako=false) {
  const param=()=>({
    value:0, events:[] as number[][],
    setTargetAtTime(v:number,t:number,glide:number){this.value=v;this.events.push([v,t,glide])},
    cancelScheduledValues(at:number){this.events=this.events.filter(e=>e[1]<at)}
  })
  const node=()=>({context,gain:param(),frequency:param(),pan:param(),Q:param(),connect(){},start(){},stop(){}})
  const dry={} as AudioBuffer
  const loops:{name:string,pitch:ReturnType<typeof param>,initial:number,stops:number[]}[]=[]
  const context={
    currentTime:1,sampleRate:48000,state:'running',
    createGain:node,createBiquadFilter:node,createStereoPanner:node,createOscillator:node,
    createBufferSource(){
      const pitch=param(),stops:number[]=[]
      return {playbackRate:pitch,loop:false,loopStart:0,buffer:null as AudioBuffer|null,connect(){},
        start(){
          if(!this.loop||this.buffer!==dry)return
          const sample=Math.round(this.loopStart*32000)
          const clip=Object.entries(dryClips).find(([,v])=>v[0]===sample)
          if(clip)loops.push({name:clip[0],pitch,initial:pitch.value,stops})
        },
        stop(t:number){stops.push(t)}
      }
    }
  }
  const stage={world:node(),motor:node(),ui:node(),view(){},pause(){},volume(){}} as unknown as Stage
  const mix=new DrivingMix(stage,[dry,{} as AudioBuffer,undefined])
  const audio=new GameAudio()
  Object.assign(audio,{ctx:context,stage,mix})
  const car=new Car('gt').reset(0,0,0,undefined,speed)
  const rival=new Car('rs').reset(3,0,0,undefined,speed)
  car.rpm=5340
  car.throttle=1
  const race={mako:mako?{}:undefined,result:undefined} as unknown as Session
  audio.update(car,[car,rival],{race})
  // The mixer schedules the first rev target just after starting each loop.
  for(const loop of loops)loop.initial=loop.pitch.value
  const started=loops.length
  context.currentTime=1.02
  function cross(){
    Object.assign(race,{result:{place:2}})
    audio.setPaused(true)
    return audio['finishSound']?.gain as unknown as ReturnType<typeof param>|undefined
  }
  return {audio,loops,started,context,cross}
}

test('a finish photo keeps only the live exhaust, with the speed of the crossing',()=>{
  for(const speed of [23,51]){
    const {cross,loops,started,context}=photo(speed)
    const finish=cross(),t=context.currentTime
    assert.ok(finish)
    assert.equal(loops.length,started)
    const player=loops.filter(l=>l.name.startsWith('gt'))
    assert.ok(player.length>=2 && loops.some(l=>l.name.startsWith('rs')))
    for(const l of player){
      assert.deepEqual(l.stops,[t+1.4])
      assert.ok(Math.abs(l.pitch.value-l.initial*343/(343+speed))<.001)
    }
    for(const l of loops)if(!player.includes(l))assert.ok(l.stops[0]<t+.15)
    assert.ok(finish.events[0][0]>0 && finish.events.at(-1)![0]===0)
  }
})

test('an unfinished pause, a slow crossing and the Mako podium keep their own sound',()=>{
  const grid=photo()
  grid.audio.setPaused(true)
  assert.equal(grid.audio['finishSound'],undefined)
  for(const r of [grid,photo(4),photo(50,true)]){
    if(r!==grid)assert.equal(r.cross(),undefined)
    assert.ok(r.loops.every(l=>l.stops[0]<r.context.currentTime+.15))
  }
})

test('returning to play or muting retires the finish sound even during its attack',()=>{
  for(const action of ['resume','mute','volume']){
    const {cross,context,audio}=photo()
    const finish=cross()!
    context.currentTime+=.009
    if(action==='resume')audio.setPaused(false)
    if(action==='mute')audio.setMuted(true)
    if(action==='volume')audio.setVolume(0)
    assert.equal(audio['finishSound'],undefined)
    assert.deepEqual(finish.events.at(-1),[0,context.currentTime,.006])
    assert.ok(finish.events.every(e=>e[1]<=context.currentTime))
  }
})
