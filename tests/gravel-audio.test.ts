import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car,type Surface} from '../src/drive/physics'
import {StoneWake,rattle} from '../src/audio/gravel'

function follow(setup?:(driver:Car,lead:Car)=>void,fps=60,rate=1,swerve=false){
  const gravel=()=>({height:0,surface:'gravel' as const})
  const driver=new Car().reset(0,0,0,gravel,20)
  const lead=new Car().reset(0,-8,0,gravel,20)
  setup?.(driver,lead)
  const wake=new StoneWake(),hits=[]
  for(let i=0;i<fps*3;i++){
    if(swerve&&i===5)driver.x+=5
    wake.read(i/fps,driver,[driver,lead],rate)
    if(wake.level)hits.push({at:i/fps,level:wake.level,side:wake.side})
    for(const c of [driver,lead]){
      const dz=c.vz*rate/fps
      c.z+=dz
      for(const wheel of c.wheels)wheel.z+=dz
    }
  }
  return hits
}

test('a trailing driver reaches thrown gravel after a short flight, unless they pull out',()=>{
  const counts=[]
  for(const fps of [30,60,120,165]){
    const taps=follow(undefined,fps)
    counts.push(taps.length)
    assert.ok(taps[0].at>.16&&taps[0].at<.28)
    assert.ok(taps.length>=4&&taps.length<=10)
    assert.ok(taps.every(hit=>hit.level>0&&hit.level<=1))
  }
  assert.ok(Math.max(...counts)-Math.min(...counts)<=1)
  assert.equal(follow(undefined,60,1,true).length,0)
  assert.ok(follow(undefined,60,.5)[0].at>.37)
  assert.equal(follow(undefined,60,0).length,0)
})

test('only the loaded rear tyre throws stones, with weaker impacts when wet',()=>{
  const left=follow((_,lead)=>{lead.wheels[3].surface='asphalt'})
  const right=follow((_,lead)=>{lead.wheels[2].load=0})
  assert.ok(left[0].side<-.4&&right[0].side>.4)
  const wet=follow((_,lead)=>{for(const w of lead.wheels)w.damp=1})
  assert.ok(wet[0].level<.6*left[0].level)
  for(const surface of ['asphalt','rock','sand','grass'] as Surface[]){
    assert.equal(follow((_,lead)=>{
      for(const w of lead.wheels)if(!w.front){w.surface=surface;w.damp=1}
    }).length,0)
  }
})

test('no rattle at rest, airborne, above the road, alongside, behind or oncoming',()=>{
  for(const setup of [
    (driver:Car)=>{driver.forwardSpeed=0},
    (driver:Car)=>{driver.grounded=false},
    (driver:Car)=>{driver.y+=2},
    (driver:Car)=>{driver.x+=4},
    (driver:Car)=>{driver.z-=14},
    (_:Car,lead:Car)=>{lead.grounded=false},
    (_:Car,lead:Car)=>{lead.vz=20},
  ])assert.deepEqual(follow(setup),[])
})

test('one burst reuses the dry bank and all fragments stop within 155 ms',()=>{
  let end=0,readers=0
  const bank={} as AudioBuffer
  const param={value:0,setValueAtTime(){},linearRampToValueAtTime(){}}
  const ctx={
    createGain:()=>({context:ctx,gain:param,connect(){}}),
    createStereoPanner:()=>({context:ctx,pan:param,connect(){}}),
    createBufferSource:()=>({
      buffer:null,playbackRate:{value:1},connect(){},
      start(at:number){assert.equal(this.buffer,bank);assert.ok(at>=2);readers++},
      stop(at:number){end=Math.max(end,at)}
    })
  }
  let first=true
  rattle({context:ctx} as unknown as AudioNode,bank,2,0,1,()=>{
    if(!first)return .999
    first=false
    return 0
  })
  assert.equal(readers,5)
  assert.ok(end>2.145&&end<2.155)
})
