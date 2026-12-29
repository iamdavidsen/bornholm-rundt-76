import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,collideCars,FIXED_DT as dt,type Ground} from '../src/drive/physics'
import {updateTow} from '../src/drive/slipstream'
import {showroom,handlingModes} from '../src/profile'
import {Driver} from '../src/race/ai'

// A human driver makes an emergency stop without signalling a lane change.
// The following driver gets only the current chassis state, as in a race.
// Use the full tyre, drivetrain and collision models on both cars.
for(const wet of [false,true]){
  for(const [kmh,range,width] of [[80,10,11],[180,24,8]]){
    test(`a rival in the tow avoids a sudden stop at ${kmh} km/h on ${wet?'wet':'dry'} tarmac`,()=>{
      const rain=wet?1:0
      const ground:Ground=()=>({height:0,surface:'asphalt',damp:rain,rain})
      const line=Array.from({length:360},(_,i)=>({x:0,z:-2*i,s:2*i,width,surface:'asphalt' as const}))
      for(const body of showroom){
        const leader=new Car('gt').reset(0,-range,0,ground,kmh/3.6)
        const follower=new Car(body).reset(0,0,0,ground,kmh/3.6)
        const driver=new Driver(line,0,.91,ground)
        const cars=[follower,leader],field=cars.map(car=>({car,finish:0,hiddenFor:0}))
        const input={...handlingModes[1],steer:0,throttle:0,brake:1,handbrake:false}
        let edge=0,peak=0,passed=false
        for(let i=0;i<8.5/dt;i++){
          const command=driver.update(follower,-follower.z,cars,-leader.z)
          updateTow(field,dt)
          if(leader.speed<.5){input.brake=0;input.handbrake=true}
          follower.step(command,ground)
          leader.step(input,ground)
          peak=Math.max(peak,collideCars(leader,follower))
          const {heading,spec}=follower
          const span=spec.width*Math.abs(Math.cos(heading))+spec.length*Math.abs(Math.sin(heading))
          edge=Math.max(edge,Math.abs(follower.x)+span*.5)
          if(follower.z<leader.z-spec.length){passed=true;break}
        }
        assert.equal(peak,0,body+' rear-ended a braking car')
        assert.ok(edge<=width*.5,body+' left the road to avoid traffic')
        assert.ok(passed&&!driver.needsReset,body+' failed to drive around a stopped car')
      }
    })
  }
}
