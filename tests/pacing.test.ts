import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {FramePacer} from '../src/render/pacing'

function run(hz:number,pacer=new FramePacer(),start=0,live=true){
  const frames=[],gaps=[]
  const step=1000/hz
  for(let i=0;i<Math.floor(hz*10);i++){
    const t=start+Math.round(i*step*10)*.1
    if(!pacer.draw(t,live)||i<Math.max(hz,40))continue
    if(frames.length)gaps.push(t-frames.at(-1)!)
    frames.push(t)
  }
  const fps=(frames.length-1)*1000/(frames.at(-1)!-frames[0])
  return {fps,shortest:Math.min(...gaps),longest:Math.max(...gaps)}
}

test('driving uses an even number of refreshes on common displays',()=>{
  for(const [hz,slots] of [[30,1],[50,1],[59.94,1],[60,1],[75,1],[119.88,2],[120,2],[144,2],
    [165,2],[180,3],[200,3],[240,4],[360,6],[480,8]]){
    const sample=run(hz)
    assert.ok(Math.abs(sample.fps-hz/slots)<.005,String(hz))
    assert.ok(sample.longest-sample.shortest<.11,String(hz))
  }
})

test('lack of a nearby display divisor keeps the cap, and menus stay at 20',()=>{
  for(const hz of [90,100,110]){
    const sample=run(hz)
    assert.ok(Math.abs(sample.fps-60)<.15)
    assert.ok(sample.longest<=2*1000/hz+.11)
  }
  for(const hz of [60,120,144,165,240]){
    assert.ok(Math.abs(run(hz,new FramePacer(),0,false).fps-20)<.08)
  }
})

test('one missed presentation never produces a rapid sequence of short frames',()=>{
  const p=new FramePacer()
  const step=1000/144
  for(let i=0;i<76;i++)p.draw(i*step,true)
  const mark=100*step
  assert.ok(p.draw(mark,true))
  assert.ok(!p.draw(mark+step,true))
  assert.ok(p.draw(mark+2*step,true))
  p.reset()
  assert.ok(p.draw(mark+2*step+.1,true))
})

test('switching monitors is detected without changing the simulated clock',()=>{
  const p=new FramePacer()
  for(const [i,hz] of [144,60,165,240,120,75].entries()){
    const s=run(hz,p,10000*i)
    assert.ok(s.longest-s.shortest<.11)
    assert.ok(s.fps>=59.5&&s.fps<=84)
  }
})
