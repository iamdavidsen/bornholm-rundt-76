import {test} from 'node:test'
import assert from 'node:assert/strict'
import {GameAudio, type Cue} from '../src/audio'
import type {Session} from '../src/race/session'
import type {SplitChoice} from '../src/race/split'

const at=9.5, first=4, shared=12

function race(next:number,way?:SplitChoice) {
  return {split:{first,shared},player:{next,way}} as Session
}

// Capture timing at the UI output with neither the music nor the engine
// banks loaded. These two tones must also work on the first cold start.
function listen(race?:Session|null,type:Cue='gate',off?:'mute'|'volume') {
  const tones:{hz:number;on:number;end:number;power:number}[]=[]
  const context={
    currentTime:at,
    createGain(){
      const gain={
        value:0, peak:0,
        setValueAtTime(){}, exponentialRampToValueAtTime(){},
        linearRampToValueAtTime(v:number){this.peak=Math.max(this.peak,v)}
      }
      return {gain,connect(out:unknown){assert.equal(out,ui)}}
    },
    createOscillator(){
      const note={hz:0,on:0,end:0,power:0}
      tones.push(note)
      return {
        frequency:{setValueAtTime(hz:number){note.hz=hz},exponentialRampToValueAtTime(){}},
        connect(node:{gain:{peak:number}}){note.power=node.gain.peak},
        start(time:number){note.on=time},stop(time:number){note.end=time}
      }
    }
  }
  const ui={context}, audio=new GameAudio()
  Object.assign(audio,{stage:{ui,volume(){}}})
  if(off==='mute')audio.setMuted(true)
  if(off==='volume')audio.setVolume(0)
  audio.cue(type,race)
  return tones
}

test('ordinary gates and provisional route choices keep the familiar checkpoint',()=>{
  const ordinary=listen()
  assert.deepEqual(ordinary.map(t=>[t.hz,t.on]),[[1174.66,at],[1760,at+.047]])
  for(const s of [null,{} as Session,race(first+1),race(first+1,'open'),race(shared+1,'open'),
    race(first,'gravel'),race(first+2,'gravel'),race(shared,'tarmac'),race(shared+2,'tarmac')]){
    assert.deepEqual(listen(s),ordinary)
  }
})

test('crossing the first branch gate gives either road the same rising interval',()=>{
  const gravel=listen(race(first+1,'gravel')), tarmac=listen(race(first+1,'tarmac'))
  for(const pair of [gravel,tarmac]){
    assert.deepEqual(pair.map(t=>t.on),[at,at+.095])
    assert.ok(Math.abs(pair[1].hz/pair[0].hz-4/3)<.002)
    assert.ok(pair.every(t=>t.end<at+.35 && t.power>0 && t.power<=.08))
  }
  assert.ok(gravel[0].hz<tarmac[0].hz)
  assert.deepEqual(gravel.map(t=>t.power),tarmac.map(t=>t.power))
})

test('both routes resolve together on the same D with a short octave',()=>{
  const tones=listen(race(shared+1,'gravel'))
  assert.deepEqual(tones,listen(race(shared+1,'tarmac')))
  assert.deepEqual(tones.map(t=>[t.hz,t.on]),[[1174.66,at],[2349.32,at]])
  assert.ok(tones[0].power>2*tones[1].power && tones[1].end<tones[0].end && tones[0].end<at+.35)
})

test('split markers honour master mute and zero volume and leave other signals alone',()=>{
  for(const s of [race(first+1,'tarmac'),race(shared+1,'gravel')]){
    assert.deepEqual(listen(s,'gate','mute'),[])
    assert.deepEqual(listen(s,'gate','volume'),[])
    assert.deepEqual(listen(s,'error'),listen(undefined,'error'))
  }
})
