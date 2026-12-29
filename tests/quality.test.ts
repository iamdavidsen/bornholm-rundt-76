import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Career} from '../src/profile'
import {Quality} from '../src/render/quality'
import type {Stage} from '../src/render/stage'

function simulation(cinematic:boolean,quality=0,resolution=1,width=1920){
  const height=Math.round(width*9/16)
  Object.assign(globalThis,{innerWidth:width,innerHeight:height,devicePixelRatio:1,window:{addEventListener(){}}})
  let ratio=1
  const screen={width,height},tiers:number[]=[]
  const renderer={
    getPixelRatio:()=>ratio,
    setPixelRatio:(value:number)=>{ratio=value;screen.width=Math.round(width*ratio);screen.height=Math.round(height*ratio)},
    domElement:screen
  }
  const career=new Career()
  Object.assign(career.options,{quality,resolution})
  const film={cinematic,configure:(tier:number)=>tiers.push(tier),setResolution(){}}
  const q=new Quality({film,renderer} as unknown as Stage,career)
  function run(fps:number,seconds:number,driving=true){
    for(let i=0;i<Math.round(fps*seconds);i++)q.check(1/fps,driving)
  }
  return {q,run,tiers,screen}
}

for(const [cinematic,ceiling] of [[false,3],[true,4]] as const){
  const backend=cinematic?'WebGPU':'WebGL 2'
  test(backend+' Auto returns to the starting tier after a heavy field clears',()=>{
    const {q,run,tiers}=simulation(cinematic)
    run(60,70)
    assert.deepEqual(tiers,[ceiling])
    run(45,4)
    assert.equal(q.tier,ceiling-1)
    run(60,50,false)
    run(60,19)
    assert.equal(q.tier,ceiling-1,'wait for sustained spare frames during play')
    run(60,65)
    assert.deepEqual(tiers,[ceiling,ceiling-1,ceiling])
    assert.equal(q.scale,1)
  })
  test(backend+' keeps the explicit tier while recovering native resolution',()=>{
    const {q,run,screen}=simulation(cinematic,4,0,3840)
    run(37,3)
    assert.ok(q.scale<.8)
    assert.equal(q.tier,4)
    assert.equal(screen.width,cinematic?3840:Math.round(q.scale*3840))
    run(60,140)
    assert.equal(q.tier,4)
    assert.equal(q.scale,1)
    assert.ok(q.label.endsWith('3840 × 2160'))
    assert.equal(screen.width,3840)
    const restore=q.limitReplay(1920)
    assert.equal(screen.width,1920)
    restore()
    assert.equal(screen.width,3840)
  })
  test(backend+' ignores isolated stalls and honours a fixed quality and render scale',()=>{
    const {q,run,tiers}=simulation(cinematic)
    for(let n=0;n<10;n++){run(60,3);q.check(.12,true)}
    assert.deepEqual(tiers,[ceiling])
    const fixed=simulation(cinematic,4,3)
    fixed.run(23,120)
    fixed.run(60,120)
    assert.deepEqual(fixed.tiers,[4])
    assert.ok(fixed.q.label.endsWith('1280 × 720'))
  })
}
