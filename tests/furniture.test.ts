import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {Car,FIXED_DT} from '../src/drive/physics'
import {sample} from '../src/race/line'
import {promenade} from '../src/render/promenade'
import {Scatter} from '../src/render/scatter'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {world} from './world'

const types=['bench','bollard','lamp','mast'] as const
const near=(x:number,y:number)=>assert.ok(Math.abs(x-y)<1e-6,`${x} differs from ${y}`)

test('street furniture takes momentum off the car and responds to the actual strike point',()=>{
  for(const kind of types)for(const offset of [0,.62,-.62]){
    const world=new Obstacles(),c=new Car().reset(0,0,0,undefined,22)
    const prop=world.furniture.add(kind,offset,0,-2.16,0,()=>{})
    const m=c.spec.mass,p=prop.shape.mass
    const hit=world.solve(c)
    assert.ok(hit>1&&hit<6&&c.speed>20&&c.speed<22)
    assert.equal(c.impact,hit)
    near(c.x,0);near(c.z,0)
    near(m*c.vx+p*prop.velocity.x,0)
    near(m*c.vy+p*prop.velocity.y,0)
    near(m*c.vz+p*prop.velocity.z,-22*m)
    const body=m*(c.speed**2+c.vy**2+c.inertia*c.yawRate**2)
    const loose=p*(prop.velocity.lengthSq()+prop.shape.gyr**2*prop.omega.lengthSq())
    assert.ok(body+loose<m*22**2)
    if(offset===0)near(c.yawRate,0)
    else assert.ok(c.yawRate*offset>0)
    assert.ok(world.furniture.awake===1&&prop.omega.length()>0)
    for(let i=0;i<1200&&prop.awake;i++)world.tick(FIXED_DT)
    assert.equal(world.furniture.awake,0)
    assert.ok(prop.position.z< -4&&prop.position.y>0)
    assert.equal(world.solve(c),0)
  }
})

test('a fast glancing blow catches the bumper and the detached post cannot pass through a wall',()=>{
  const world=new Obstacles(),c=new Car().reset(0,0,0,undefined,64)
  const p=world.furniture.add('bollard',.86,0,-1.84,0,()=>{})
  world.add('building',0,0,-10,50,4,0,9)
  c.y=1.3
  assert.equal(world.solve(c),0)
  c.y=0
  assert.ok(world.solve(c)>0)
  for(let i=0;i<1200&&p.awake;i++){
    world.tick(FIXED_DT)
    assert.ok(p.position.z> -8.1)
  }
  assert.ok(p.position.z< -2.5&&!p.awake)
})

test('a moving bench updates its instanced mesh, leaves its old tile and can be struck again',()=>{
  const street=new Scatter('Street'),world=new Obstacles()
  const model=street.model('Seat',[{geometry:new T.BoxGeometry(),material:new T.MeshBasicMaterial()}],32,1,1)
  const item=street.place(model,42,0,66)
  const prop=world.furniture.add('bench',42,0,66,0,(p,q)=>street.move(item,p,q))
  const camera=new T.PerspectiveCamera(),m=new T.Matrix4()
  const draw=()=>{
    camera.position.copy(prop.position)
    camera.position.z+=4
    street.update(camera,1)
    assert.equal(model.lod[0].mesh.count,1)
    model.lod[0].mesh.getMatrixAt(0,m)
    const origin=new T.Vector3(0,prop.shape.cg,0).applyMatrix4(m)
    assert.ok(origin.distanceTo(prop.position)<.0001)
  }
  draw()
  const car=new Car().reset(42,68.16,0,undefined,22)
  assert.ok(world.solve(car)>0)
  for(let i=0;i<1200&&prop.awake;i++){
    world.tick(FIXED_DT)
    if(i%5===0)draw()
  }
  assert.ok(!prop.awake&&prop.position.z<64)
  draw()
  assert.equal(world.solve(car),0)
  car.reset(prop.position.x,prop.position.z+4,0,undefined,10)
  for(let i=0;i<36&&!prop.awake;i++){
    car.z-=FIXED_DT*10
    world.solve(car)
  }
  assert.ok(prop.awake)
  street.dispose()
})

test('both road edges and every paved centreline stay clear, while the Svaneke benches yield',()=>{
  const {network,island}=world()
  const solid=new Obstacles(),towns=makeTowns(island,network,solid)
  promenade(island,network,towns,solid)
  const c=new Car('wedge')
  for(const road of network.roads){
    if(road.kind==='gravel')continue
    for(const side of [-1,0,1])for(let s=0;s<road.length;s++){
      const p=sample(road.line,s,side*(road.width*.5-1.09))
      c.x=p.x;c.z=p.z;c.y=island.height(p.x,p.z);c.heading=p.heading
      c.vx=47*Math.sin(p.heading);c.vz=-47*Math.cos(p.heading)
      c.refreshVelocity()
      assert.equal(solid.furniture.solve(c),0)
    }
  }
  const h=.363084+Math.PI*.5-.27
  const gt=new Car().reset(7897.676-7*Math.sin(h),5053.435+7*Math.cos(h),h,island.ground,20)
  for(let i=0;i<40;i++){
    solid.tick(FIXED_DT)
    gt.step({steer:0,throttle:0,brake:0,handbrake:false},island.ground)
    solid.solve(gt)
  }
  assert.ok(solid.furniture.awake===1&&gt.speed>17&&gt.impact>0)
})
