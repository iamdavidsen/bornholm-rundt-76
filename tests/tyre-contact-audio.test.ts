import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {AxleSlip} from '../src/audio/grip'

const asphalt=()=>({height:0,surface:'asphalt' as const})
const keys={...handlingModes[1],steer:0,steerResponse:1,brake:0,throttle:0,handbrake:0}

test('countersteering through a slide does not turn sideways travel into wheelspin',()=>{
  const c=new Car('gt').reset(0,0,0,asphalt,15.52)
  const front=new AxleSlip(0),w=c.wheels[0]
  c.wheels[1].grounded=false
  c.sideSpeed=-20.30
  c.yawRate=.71
  w.steer=-.68
  const u=c.forwardSpeed-c.yawRate*w.right,v=c.sideSpeed+c.yawRate*w.arm
  w.tread=u*Math.cos(w.steer)+v*Math.sin(w.steer)
  w.scrubbing=Math.abs(v*Math.cos(w.steer)-u*Math.sin(w.steer))
  w.slip=.86
  w.fy=.88*w.load
  assert.ok(w.tread>c.forwardSpeed+8)
  front.read(c)
  const rolling=front.bend
  // Replay the same contact with the body aligned to the wheel.
  c.forwardSpeed=w.tread
  c.sideSpeed=w.scrubbing
  c.yawRate=w.steer=0
  front.read(c)
  assert.ok(Math.abs(front.bend-rolling)<1e-8)
  w.tread+=10
  front.read(c)
  assert.ok(front.bend>rolling+.12)
  w.tread=0
  front.read(c)
  assert.ok(front.bend<rolling-.12)
})

test('rolling ABS favours scrub, a locked rear axle sings, and the final grab fades',()=>{
  const c=new Car('gt').reset(0,0,0,asphalt,165/3.6)
  const front=new AxleSlip(0),rear=new AxleSlip(2)
  let rolling=0,stopping=0
  for(let i=0;i<650&&c.speed>.24;i++){
    c.step({...keys,brake:1},asphalt)
    front.read(c)
    if(c.speed>36&&c.speed<42&&c.brake>.98){
      assert.ok(c.wheels[0].tread>.8*c.speed)
      assert.ok(front.brush>.75&&front.howl<.5)
      rolling++
    }
    if(c.speed<2.4){
      assert.ok(front.howl<.4&&front.brush<.5)
      stopping++
    }
  }
  assert.ok(rolling>20&&stopping>10)
  c.reset(0,0,0,asphalt,125/3.6)
  for(let i=0;i<60;i++)c.step({...keys,handbrake:1},asphalt)
  rear.read(c)
  assert.ok(c.speed>25&&Math.abs(c.wheels[2].tread)<.5)
  assert.ok(rear.howl>.8)
})

test('full throttle brings out the driven axle and leaves gravel to its own recordings',()=>{
  for(const body of ['gt','rs','estate','dune','muscle'] as const){
    const c=new Car(body)
    const front=new AxleSlip(0),rear=new AxleSlip(2)
    for(const surface of ['asphalt','gravel'] as const){
      const road=()=>({height:0,surface})
      c.reset(0,0,0,road)
      let f=0,r=0
      for(let i=0;i<360;i++){
        c.step({...keys,throttle:1},road)
        front.read(c)
        rear.read(c)
        f=Math.max(f,front.howl)
        r=Math.max(r,rear.howl)
        if(surface==='gravel')assert.equal(front.brush+rear.brush+f+r,0)
      }
      if(surface==='gravel')continue
      if(body==='estate')assert.ok(f<.12&&r<.12)
      else if(body==='rs')assert.ok(f>.65&&r<.05)
      else assert.ok(f<.05&&r>.7,body)
    }
  }
})

test('a stopped chassis can spin its tyres, but contact is still required',()=>{
  const c=new Car('gt'),rear=new AxleSlip(2)
  for(const w of c.wheels.slice(2)){
    w.slip=1
    w.tread=w.scrubbing=12
    w.fx=w.load*.94
  }
  rear.read(c)
  assert.ok(rear.howl>.9&&rear.brush>.9)
  for(const w of c.wheels.slice(2))w.grounded=false
  rear.read(c)
  assert.equal(rear.howl+rear.brush,0)
})
