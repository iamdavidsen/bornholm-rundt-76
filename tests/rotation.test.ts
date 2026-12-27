import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Car,FIXED_DT as dt,type Ground} from '../src/drive/physics'
import {handlingModes} from '../src/profile'

const pad:Ground=()=>({height:0,surface:'asphalt'})
const [,sport]=handlingModes
const deg=180/Math.PI

test('handbrake frees the rear of the starter, stronger with a longer pull, and catches on release',()=>{
  for(const side of [-1,1])for(const kmh of [70,90,120]){
    let before=0
    for(const pull of [0,.25,.35,.5]){
      const c=new Car('gt').reset(0,0,0,pad,kmh/3.6)
      let locked=0,peak=0,late=0
      for(let i=0;i<3.6/dt;i++){
        c.step({...sport,steer:i<.8/dt?side:0,throttle:i<1.8/dt?1:0,brake:0,handbrake:i<pull/dt},pad)
        const [fl,fr,rl,rr]=c.wheels
        const slip=-side*deg*c.slip
        peak=Math.max(peak,slip)
        if(i===Math.round(1.55/dt))late=slip
        if(rl.ratio<-.85&&rr.ratio<-.85)locked+=dt
        assert.equal(fl.brakeTorque+fr.brakeTorque,0)
      }
      const id=side+' '+kmh+' '+pull+' s'
      if(pull){
        assert.ok(locked>pull-.14,id+' rear lock')
        assert.ok(peak>before+3&&peak>19&&peak<58,id+' peak '+peak)
        if(pull>=.35)assert.ok(late>8,id+' under power '+late)
      }
      assert.ok(Math.abs(c.slip)*deg<2&&Math.abs(c.yawRate)*deg<3,id+' release')
      before=peak
    }
  }
})

test('GT can orbit under engine torque alone, then drive straight out at different points in the arc',()=>{
  for(const side of [-1,1])for(const duration of [9,10,11,12]){
    const c=new Car('gt').reset(0,0,0,pad)
    let travel=0,yaw=0,spin=0,angle=0
    for(let i=0;i<duration/dt;i++){
      c.step({...sport,steer:side,throttle:1,brake:0,handbrake:false},pad)
      assert.equal(c.brake,0)
      const [fl,fr,rl,rr]=c.wheels
      assert.equal(fl.driveTorque+fr.driveTorque,0)
      if(i<(duration-4)/dt)continue
      travel+=c.speed*dt
      yaw+=side*c.yawRate*dt
      spin+=(rl.tread+rr.tread)*.5*dt
      angle-=c.slip*side*deg*dt/4
      assert.ok(side*c.yawRate>.6&&c.speed>2)
    }
    const radius=travel/yaw
    assert.ok(radius>1.5&&radius<5&&yaw>4.5,'orbit '+radius)
    assert.ok(spin>1.7*travel&&angle>32&&angle<64,'powered angle '+angle)
    const start=c.heading
    for(let i=0;i<2.1/dt;i++)c.step({...sport,steer:0,throttle:1,brake:0,handbrake:false},pad)
    assert.ok(Math.abs(c.heading-start)*deg<70,'exit '+(c.heading-start)*deg)
    assert.ok(Math.abs(c.slip)<.035&&c.speed>5,'rear grip returns on exit')
    const recovered=c.speed
    for(let i=0;i<.85/dt;i++)c.step({...sport,steer:0,throttle:1,brake:0,handbrake:false},pad)
    assert.ok(c.speed>10&&c.speed>recovered+3,'pulls away under power')
  }
})
