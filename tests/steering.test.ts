import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Car,FIXED_DT as dt,type Body,type Ground} from '../src/drive/physics'
import {Career,fresh,restore,SAVE_KEY,showroom,handlingModes,steeringModes} from '../src/profile'

const road:Ground=()=>({height:0,surface:'asphalt'})
const [smooth,direct,quick]=steeringModes
const rad=180/Math.PI

test('existing careers gain Direct steering without changing assists or progress',()=>{
  const data=fresh()
  assert.equal(steeringModes[data.options.steering],direct)
  const {steering:_,...legacy}=data.options
  const files=new Map([[SAVE_KEY,JSON.stringify({...data,cash:7970,options:{...legacy,handling:0}})]])
  const store={getItem:(k:string)=>files.get(k)??null,setItem:(k:string,v:string)=>{files.set(k,v)}}
  const career=new Career(store)
  assert.equal(career.data.cash,7970)
  assert.equal(career.options.handling,0)
  assert.equal(steeringModes[career.options.steering],direct)
  for(const [index,mode] of steeringModes.entries()){
    career.options.steering=index
    assert.ok(career.save())
    assert.equal(steeringModes[new Career(store).options.steering],mode)
  }
  for(const [value,index] of [[-5,0],[5,2],['fast',1],[null,1]]){
    assert.equal(restore(JSON.stringify({options:{steering:value}})).options.steering,index)
  }
})

// Fixed-speed start isolates steering from the approach and gear shifts.
// response-judge.ts also drives up to the test speed from a standing start.
function run(response:number|undefined,kmh=100,hold=.6,axis=1,body:Body='gt',handling=1,reverse=false){
  const c=new Car(body).reset(0,0,0,road,kmh/3.6)
  let force=0,travel=0,slip=0,cross=0,rack=0
  for(let i=0;i<240;i++){
    const steer=i*dt<hold?axis:reverse&&i*dt<2*hold?-axis:0
    c.step({...handlingModes[handling],steerResponse:response,steer,throttle:1,brake:0,handbrake:0},road)
    if(i===11)rack=c.steer
    if(i===59)travel=c.x
    if(!force&&c.lateral>=.3*9.81)force=(i+1)*dt
    if(reverse&&!cross&&i*dt>hold&&c.yawRate<-.001)cross=(i+1)*dt-hold
    if(handling<2)assert.equal(c.brake,0)
    if(handling===0)assert.equal(c.controls.traction,0)
    slip=Math.max(slip,Math.abs(c.slip)*rad)
  }
  return {force,travel,cross,rack,slip,angle:c.heading*rad}
}

test('quicker inputs shorten force build and move the car sooner in all handling modes',()=>{
  for(const mode of [0,1,2])for(const speed of [100,200]){
    const turn=(response?:number)=>run(response,speed,.6,1,'gt',mode)
    const [s,d,q]=steeringModes.map(m=>turn(m.response))
    assert.deepEqual(turn(),d)
    assert.ok(q.force>0 && q.force<d.force && d.force<s.force-.032)
    assert.ok(q.travel>d.travel && d.travel>s.travel*1.18)
    assert.ok(s.rack<d.rack && d.rack<q.rack)
  }
})

test('a keyboard reversal unwinds promptly while preserving the original Smooth choice',()=>{
  for(const speed of [100,200]){
    const turn=(response:number)=>run(response,speed,.4,1,'gt',1,true)
    const prior=turn(smooth.response)
    assert.ok(prior.cross>.25)
    for(const mode of [direct,quick]){
      const r=turn(mode.response)
      assert.ok(r.cross>.08 && r.cross<prior.cross-.09)
      assert.ok(r.slip<6 && Math.abs(r.angle)<3)
    }
  }
})

test('Quick preserves small keyboard taps and progressive analogue steering on all ten cars',()=>{
  for(const body of showroom){
    const short=run(quick.response,100,.05,1,body)
    const tap=run(quick.response,100,.1,1,body)
    assert.ok(short.angle>0 && short.angle<.7 && tap.angle>short.angle && tap.angle<2.5,body)
    let previous=0
    for(const axis of [.04,.2,.4,.6,.8,1]){
      const r=run(quick.response,100,.2,axis,body)
      assert.ok(r.angle>previous && r.slip<9,body+' '+axis)
      if(axis===.04)assert.ok(r.angle<.42,body+' near centre')
      previous=r.angle
    }
  }
})
