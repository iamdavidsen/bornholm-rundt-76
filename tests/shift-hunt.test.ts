import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT,SPECS,type Body} from '../src/drive/physics'
import {Powertrain} from '../src/drive/powertrain'
import {handlingModes} from '../src/profile'
import {sample} from '../src/race/line'
import {world} from './world'

const bodies=Object.keys(SPECS) as Body[]

// Hold a steady chassis speed while the tyres spin on loose ground, then
// restore traction at that same road speed as soon as the upshift starts.
function regainGrip(body:Body,hz:number){
  const spec=SPECS[body],box=new Powertrain(spec)
  const speed=spec.gears[0]/3.6
  const wheels=Array.from({length:4},()=>({grounded:true,omega:0}))
  function step(road:number,turning=road){
    for(const wheel of wheels)wheel.omega=speed*turning/spec.radius
    box.step(1/hz,wheels,speed*road,1,0,0,false)
  }
  box.reset(speed*.72)
  for(let i=0;i<hz&&box.gear===1;i++)step(.72,1)
  assert.equal(box.gear,2,body+' needs an upshift at sustained high wheel speed')
  for(let i=0;i<hz;i++){
    step(.72)
    assert.equal(box.gear,2,body+' kicked down immediately after regaining grip')
  }
  return {box,step}
}

test('limiter upshifts survive the return of grip and allow a genuine downshift',()=>{
  for(const body of bodies)for(const hz of [240,480]){
    const {box,step}=regainGrip(body,hz)
    step(.64)
    assert.equal(box.gear,1,body+' should kick down when road speed falls')
    const normal=regainGrip(body,hz)
    normal.step(.86)
    normal.step(.72)
    assert.equal(normal.box.gear,1,body+' should resume ordinary kickdown after accelerating')
  }
})

test('manual selection, reverse and reset cannot retain an earlier automatic shift decision',()=>{
  for(const body of bodies){
    const {box,step}=regainGrip(body,480)
    box.manual=true
    step(.72)
    assert.equal(box.gear,2)
    box.manual=false
    step(.72)
    assert.equal(box.gear,1)
    const reset=regainGrip(body,480)
    reset.box.reset(SPECS[body].gears[0]/3.6)
    reset.step(.72)
    assert.equal(reset.box.gear,1)
    const parked=regainGrip(body,480)
    parked.box.step(1/480,Array(4).fill({grounded:true,omega:0}),0,1,0,0,true)
    assert.equal(parked.box.gear,-1)
    parked.step(0)
    assert.equal(parked.box.gear,1)
  }
})

test('holding W on Bornholm loose surfaces does not immediately undo an upshift',()=>{
  const {events,island}=world()
  const held={...handlingModes[1],throttle:1,brake:0,steer:0,handbrake:0}
  // Straight-line launches from the actual route tangent. The GT and wedge
  // run out into fields. The rally car stays on sand at White Sands.
  for(const [id,s,body] of [['summit',2430,'gt'],['harvest',1566,'wedge'],['tide',414,'rally']] as const){
    const event=events.find(e=>e.id===id)!
    const p=sample(event.line,s)
    const c=new Car(body).reset(p.x,p.z,p.heading,island.ground)
    let upAt=-Infinity,upSpeed=0
    for(let i=0;i<11/FIXED_DT;i++){
      const before=c.gear
      c.step(held,island.ground)
      if(c.gear>before){
        upAt=i*FIXED_DT
        upSpeed=c.speed
      }else if(c.gear<before&&i*FIXED_DT-upAt<.65){
        assert.ok(c.speed<upSpeed-.4,body+' lost drive at '+id+' after '+(i*FIXED_DT-upAt).toFixed(2)+' s')
      }
    }
    assert.ok(upAt>0,body+' should progress through the gears')
  }
})
