import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car,FIXED_DT} from '../src/drive/physics'
import {RenderPoses} from '../src/render/poses'
import {angle} from '../src/math'

function near(v:number,y:number,eps=1e-8){
  assert.ok(Math.abs(v-y)<eps,`${v} expected near ${y}`)
}

test('rounded frame timestamps keep the camera and wheel hubs on a continuous path',()=>{
  const poses=new RenderPoses(), car=new Car()
  const speed=50, dx=speed*FIXED_DT
  let a=0,steps=0,previous=0,worstRaw=0,worstDisplayed=0
  for(let i=1;i<=1800;i++){
    const t=Math.round(i*1e4/60)/1e4
    a+=t-previous
    previous=t
    for(;a>=FIXED_DT;a-=FIXED_DT){
      if(a<2*FIXED_DT)poses.remember(car,[],0)
      steps++
      car.x+=dx
      for(const wheel of car.wheels){wheel.x+=dx;wheel.spin-=dx/.32}
    }
    poses.present(a/FIXED_DT,0)
    const p=poses.view(car)
    worstRaw=Math.max(worstRaw,Math.abs(car.x-speed*t))
    worstDisplayed=Math.max(worstDisplayed,Math.abs(p.x-speed*(t-FIXED_DT)))
    near(p.wheels[0].x,p.x+p.wheels[0].right)
    near(p.wheels[2].spin,-p.x/.32)
    near(steps*dx,car.x)
  }
  assert.ok(worstRaw>.4)
  assert.ok(worstDisplayed<1e-7)
})

test('interpolation crosses north by the shortest arc and never writes to the solver',()=>{
  const poses=new RenderPoses(), car=new Car(), other=new Car('rs')
  car.heading=Math.PI-.05
  poses.remember(car,[{car},{car:other}],2)
  car.heading=-Math.PI+.05
  car.y=.20
  car.steer=.21
  car.wheels[1].spin=2.1
  other.x=.4
  const untouched=JSON.stringify(car)
  poses.present(.25,2)
  const p=poses.view(car),r=poses.view(other)
  near(angle(p.heading-Math.PI),-.025)
  near(p.y,.05)
  near(p.steer,.21*.25)
  near(p.wheels[1].spin,2.1*.25)
  near(r.x,.10)
  assert.equal(p.body,'gt')
  assert.equal(r.body,'rs')
  assert.ok(p instanceof Car)
  assert.notEqual(p,car)
  assert.notEqual(p.wheels,car.wheels)
  assert.notEqual(p.wheels[0],car.wheels[0])
  poses.present(.8,2)
  assert.equal(poses.view(car),p)
  near(p.y,.16)
  assert.equal(JSON.stringify(car),untouched)
})

test('resets, teleports and entrants returning after a gap use the current pose',()=>{
  const poses=new RenderPoses(), car=new Car(), other=new Car()
  poses.remember(car,[{car:other}],1)
  car.z+=400
  poses.present(.18,1)
  near(poses.view(car).z,400)
  poses.remember(car,[],1)
  other.x=.34
  car.z+=.39
  poses.present(.07,2)
  near(poses.view(car).z,car.z)
  near(poses.view(other).x,other.x)
  poses.remember(car,[],2)
  car.heading+=Math.PI/2
  poses.present(0,2)
  near(poses.view(car).heading,car.heading)
  near(poses.view(other).x,other.x)
})
