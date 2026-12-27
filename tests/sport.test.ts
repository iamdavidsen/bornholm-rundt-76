import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Car, FIXED_DT, SPECS, type Body, type Ground } from '../src/drive/physics'
import { fresh, handlingModes, restore } from '../src/profile'

const t = (time:number) => Math.round(time/FIXED_DT)
const asphalt:Ground=()=>({height:0,surface:'asphalt'})
const deg = 180/Math.PI
const [raw,sport,assisted]=handlingModes
const bodies=Object.keys(SPECS) as Body[]
const input=(steer:number,throttle:number,mode=sport,brake=0)=>({steer,throttle,brake,handbrake:0,...mode})

test('the game selects Sport on a fresh save and preserves progress across the controls update',()=>{
  const data=fresh(), old={...data,cash:8220,options:{cornerHelp:2,muted:true}}
  const moved=restore(JSON.stringify(old))
  assert.equal(handlingModes[data.options.handling],sport)
  assert.equal(handlingModes[moved.options.handling],sport)
  assert.equal(moved.cash,8220)
  assert.equal(moved.options.muted,true)
  moved.options.handling=0
  assert.equal(handlingModes[restore(JSON.stringify(moved)).options.handling],raw)
})

test('no brake or hidden throttle reduction on turn-in before the tyres break away',()=>{
  for(const body of bodies){
    const c=new Car(body).reset(0,0,0,asphalt,80/3.6)
    for(let i=0;i<t(1.5);i++){
      c.step(input(.24,1),asphalt)
      assert.equal(c.brake,0)
      for (const w of c.wheels)assert.equal(w.brakeTorque,0)
      if(i>t(.35)&&c.controls.traction<.01)assert.ok(c.throttle>.95)
    }
  }
})

// Same keys on every car. A brief lift loads the front. Reapply power,
// ease the steering off, then make one small correction. Never use Space.
function drive(body:Body,kmh:number,onGas:boolean,surface:'asphalt'|'gravel',side=1){
  const road:Ground=()=>({height:0,surface})
  const c=new Car(body).reset(0,0,0,road,kmh/3.6)
  let slip=0,rotation=0,rear=0,turn=0,peakSpin=0,load=0,braked=0
  for(let i=0;i<t(1.65);i++){
    const steer=i<t(.9)||i>=t(1.1)&&i<t(1.3)?side:0
    const a=Math.atan2(c.vx,-c.vz)
    c.step(input(steer,i>=t(.25)&&onGas?1:0),road)
    const b=Math.atan2(c.vx,-c.vz)
    turn+=side*deg*Math.atan2(Math.sin(b-a),Math.cos(b-a))
    const [fl,fr,rl,rr]=c.wheels
    load=Math.max(load,((side>0?fl:fr).load+(side>0?rl:rr).load)/c.spec.mass/9.81)
    braked+=fl.brakeTorque+fr.brakeTorque+rl.brakeTorque+rr.brakeTorque
    slip=Math.max(slip,-side*c.slip*deg)
    const spin=(rl.load*rl.ratio+rr.load*rr.ratio)/Math.max(1,rl.load+rr.load)
    const angle=(rl.load*rl.angle+rr.load*rr.angle)/Math.max(1,rl.load+rr.load)
    peakSpin=Math.max(peakSpin,spin)
    rear=Math.max(rear,-side*angle*deg)
    if(-side*c.slip*deg>8&&spin>.09)rotation+=FIXED_DT
  }
  for(let i=0;i<t(1.4);i++)c.step(input(0,0),road)
  return {slip,rotation,rear,turn,peakSpin,load,braked,settled:c.slip*deg,yaw:c.yawRate*deg}
}
test('power moves the tail of a loaded GT and prototype, while the front-drive car pulls out',()=>{
  for(const surface of ['asphalt','gravel'] as const)for(const kmh of [60,85])for(const side of [1,-1]){
    const fwd=drive('rs',kmh,true,surface,side)
    for(const body of ['gt','wedge'] as const){
      const on=drive(body,kmh,true,surface,side),off=drive(body,kmh,false,surface,side)
      const id=body+' '+surface+' '+kmh+' '+side
      assert.equal(on.braked,0,id)
      assert.ok(on.slip>10&&on.slip<40&&on.rear>10,id+' slip '+on.slip)
      assert.ok(on.slip>off.slip+3&&on.slip>fwd.slip+4,id+' coast '+off.slip+' powered '+on.slip)
      assert.ok(on.peakSpin>.13&&on.rotation>.24,id+' powered slide time '+on.rotation)
      assert.ok(on.load>.61&&on.turn>9,id+' load transfer with path change')
      assert.ok(Math.abs(on.settled)<1.5&&Math.abs(on.yaw)<2,id+' recovery')
    }
  }
})
test('Raw leaves throttle and steering to the driver, including an unrecovered spin',()=>{
  const c=new Car('gt').reset(0,0,0,asphalt,82/3.6)
  let angle=0
  for(let i=0;i<t(2);i++){
    c.step({...raw,throttle:1,brake:0,handbrake:0,steer:1},asphalt)
    assert.equal(c.controls.correction,0)
    assert.equal(c.controls.traction,0)
    assert.ok(c.steer>0)
    if(i>t(.5))assert.ok(c.throttle>.99)
    angle=Math.max(angle,Math.abs(c.slip)*deg)
  }
  assert.ok(angle>46)
})
test('braking assist is confined to the Assisted profile',()=>{
  for(const mode of [raw,sport,assisted]){
    const c=new Car().reset(0,0,0,asphalt,110/3.6)
    let stop=0
    for(let i=0;i<t(.85);i++){
      c.step({...mode,steer:-1,throttle:1,brake:0,handbrake:0},asphalt)
      stop=Math.max(stop,c.brake)
    }
    assert.ok(mode===assisted?stop>.2:stop===0)
  }
})
test('opening clutch retains launch revs and full flywheel torque never arrives on a light upshift',()=>{
  for(const body of bodies){
    const c=new Car(body),p=c.transmission
    for(let i=0;i<t(2);i++)p.stage(FIXED_DT,1)
    assert.ok(p.rpm>c.spec.redline*.45&&p.rpm<c.spec.redline*.69)
    assert.ok(p.torque.every(n=>n===0))
    const revs=p.rpm
    c.step(input(0,1),asphalt)
    assert.ok(Math.abs(c.rpm-revs)<200)
    c.reset(0,0,0,asphalt,c.spec.gears[0]*.955/3.6)
    let peak=0
    for(let i=0;i<t(3);i++){
      c.step(input(0,.222),asphalt)
      if(c.gear===2)peak=Math.max(peak,c.longitudinal)
    }
    assert.equal(c.gear,2)
    assert.ok(peak>.4&&peak<2.8,body+' surges to '+peak+' m/s²')
  }
})
