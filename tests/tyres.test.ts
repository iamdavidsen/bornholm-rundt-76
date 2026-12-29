import {strict as assert} from 'node:assert'
import {test,type TestContext} from 'node:test'
import * as T from 'three/webgpu'
import {Car,type Ground,type Surface} from '../src/drive/physics'
import {TyreEffects} from '../src/render/tyres'
import {twilight} from '../src/render/lighting'
import {Wake} from '../src/render/wake'
import {handlingModes} from '../src/profile'
import {VEHICLES,type VehicleVisual} from '../src/render/vehicles'
import type {Island} from '../src/world/terrain'

const height=(x:number,z:number)=>.03*x-.025*z
const surface=(kind:Surface):Ground=>(x,z)=>({height:height(x,z),surface:kind})
const asphalt=surface('asphalt'),gravel=surface('gravel')
const island={height,cell:()=>0,shade:new Uint8Array(1)} as unknown as Island
const rig=()=>({body:new T.Group(),spec:VEHICLES[0],quality:'hero'} as VehicleVisual)
const size=(mesh:T.Mesh)=>mesh.geometry.drawRange.count/6

function setup(t:TestContext){
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.DataTexture(new Uint8Array(4),1,1))
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  const world={...island,wet:false} as Island
  const fx=new TyreEffects(scene,world)
  const [lines,spray]=scene.children as T.Mesh[]
  const entry={car:new Car(),rig:rig()}
  function draw(dt:number,quality=1){
    const {car,rig}=entry
    rig.body.position.set(car.x,car.y,car.z)
    camera.position.set(car.x,car.y+2.42,car.z+6.9)
    fx.update(dt,camera,[entry],quality)
  }
  return {fx,world,scene,camera,lines,spray,entry,car:entry.car,draw}
}

test('only slipping contacts leave rubber, on the exact ground at each edge',t=>{
  const {fx,draw,car,camera,lines,spray}=setup(t)
  for(let i=0;i<60;i++){
    car.reset(0,-i*.45,0,asphalt,27)
    if(i>20)for(const w of car.wheels){w.grounded=false;w.slip=1}
    draw(1/60)
  }
  assert.equal(size(lines)+size(spray),0)
  for(let i=60;i<120;i++){
    car.reset(0,-i*.45,0,asphalt,27)
    car.wheels[2].slip=1
    draw(1/60)
  }
  assert.ok(size(lines)>60&&size(spray)>5)
  const p=lines.geometry.getAttribute('position')
  for(let i=0;i<size(lines)*4;i++){
    assert.ok(p.getX(i)<0)
    assert.ok(Math.abs(p.getY(i)-height(p.getX(i),p.getZ(i))-.009)<1e-5)
  }
  for(let i=0;i<16;i++)fx.update(.25,camera,[])
  assert.ok(lines.visible&&!spray.visible)
  for(let i=0;i<150;i++)fx.update(.25,camera,[])
  assert.ok(!lines.visible)
})

test('distance-sampled gravel paths and particle budgets across frame rates',t=>{
  const {fx,car,draw,lines,spray}=setup(t)
  for(const fps of [10,24,30,60,144,240]){
    fx.clear()
    for(let i=0;i<=fps*2;i++){
      car.reset(0,-27*i/fps,0,gravel,27)
      draw(1/fps)
    }
    assert.equal(size(lines),2*Math.floor(54/.55))
    assert.ok(size(spray)>85&&size(spray)<220)
    const p=spray.geometry.getAttribute('position')
    for(let i=0;i<size(spray)*4;i++)assert.ok(Number.isFinite(p.getX(i)+p.getY(i)+p.getZ(i)))
  }
})

test('teleports, swapped rigs and omitted entrants never bridge tyre strips',t=>{
  const {fx,entry,draw,camera,lines}=setup(t)
  const car=entry.car
  for(let i=0;i<20;i++){
    car.reset(0,-i,0,gravel,30)
    draw(1/30)
  }
  const n=size(lines)
  assert.ok(n>0)
  car.reset(70,-21,0,gravel,30)
  draw(1/30)
  entry.rig=rig()
  car.reset(71,-21,0,gravel,30)
  draw(1/30)
  fx.update(1/30,camera,[])
  car.reset(72,-21,0,gravel,30)
  draw(1/30)
  assert.equal(size(lines),n)
})

test('hot gear cuts and lifts briefly light the outlets, impacts decay',t=>{
  const {fx,draw,car,spray,entry}=setup(t)
  for(const lift of [false,true]){
    fx.clear()
    car.reset(0,0,0,asphalt,18)
    car.throttle=.92
    draw(.01)
    if(lift)car.throttle=.08
    else car.gear++
    draw(.01)
    assert.equal(size(spray),0)
    draw(.05)
    assert.ok(size(spray)>=entry.rig.spec.exhausts.length)
    draw(.21)
    assert.equal(size(spray),0)
    car.gear=-1
    draw(.01)
    draw(.05)
    assert.equal(size(spray),0)
  }
  car.contact(0,1,.05)
  draw(.01)
  assert.ok(size(spray)>4&&size(spray)<21)
  for(let i=0;i<60;i++)draw(1/60)
  assert.equal(size(spray),0)
})

test('real gearbox upshifts and handbrake lockups trigger at low and high frame rates',t=>{
  const {fx,draw,car,spray,lines}=setup(t)
  const flat:Ground=()=>({height:0,surface:'asphalt'})
  for(const fps of [8,30,60,144]){
    fx.clear()
    car.reset(0,0,0,flat,17)
    const dt=1/fps
    let up=-1,flash=-1
    draw(dt)
    for(let i=0;i<fps*1.35;i++){
      car.step({throttle:1,brake:0,handbrake:false,steer:0},flat,dt)
      draw(dt)
      if(up<0&&car.gear===2)up=i
      if(flash<0&&spray.visible)flash=i
    }
    assert.ok(up>=0&&flash>=up&&(flash-up)*dt<=.023+dt)
    assert.ok(!lines.visible&&!spray.visible)
    for(let i=0;i<fps*.43;i++){
      car.step({throttle:0,brake:0,handbrake:true,steer:.25},flat,dt)
      draw(dt)
    }
    assert.ok(lines.visible&&spray.visible)
  }
})

test('a saturated twenty-car field stays within two fixed buffers and resets cleanly',t=>{
  const {fx,camera,lines,spray,scene}=setup(t)
  const field=Array.from({length:20},()=>({car:new Car(),rig:rig()}))
  for(let i=0;i<100;i++){
    camera.position.set(0,2.4,-i+6.9)
    for(let j=0;j<20;j++){
      const car=field[j].car.reset(j%2?-1:1,-i-4*j,0,gravel,30)
      for(const w of car.wheels)w.slip=1
    }
    fx.update(1/30,camera,field,1.3)
  }
  assert.equal(scene.children.length,2)
  assert.equal(lines.geometry.drawRange.count,lines.geometry.index!.count)
  assert.ok(spray.geometry.drawRange.count<=spray.geometry.index!.count)
  fx.clear()
  assert.equal(size(spray)+size(lines),0)
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('sand imprints follow the rolling circumference and are carried briefly back onto tarmac',t=>{
  const {draw,car,lines,spray}=setup(t)
  const beach=surface('sand')
  for(let i=0;i<60;i++){
    car.reset(0,-i*.35,0,beach,21)
    draw(1/60)
  }
  const n=size(lines)
  const ink=lines.geometry.getAttribute('ink'),uv=lines.geometry.getAttribute('uv')
  assert.ok(n>60&&size(spray)>20)
  for(let i=0;i<n*4;i+=4){
    assert.equal(ink.getY(i),2)
    assert.ok(Math.abs(uv.getY(i+2)-uv.getY(i)-.42/(2*Math.PI*car.spec.radius))<1e-6)
  }
  for(let i=60;i<120;i++){
    car.reset(0,-i*.35,0,asphalt,21)
    draw(1/60)
  }
  assert.ok(size(lines)>n&&size(lines)<n+60)
  for(let i=n*4;i<size(lines)*4;i++)assert.equal(ink.getY(i),5)
})

test('fresh mown grass, loose gravel and dry sand emit their own debris',t=>{
  const {draw,fx,car,spray}=setup(t)
  for(const kind of ['grass','gravel','sand'] as const){
    const patch=surface(kind)
    fx.clear()
    for(let i=0;i<80;i++){
      car.reset(0,-i*.32,0,patch,19.2)
      draw(1/60)
    }
    const uv=spray.geometry.getAttribute('uv')
    const tiles=new Set<number>()
    for(let i=0;i<size(spray)*4;i+=4)tiles.add(Math.floor(uv.getX(i)*4)+4*Math.floor(uv.getY(i)*8))
    assert.ok([...tiles].some(n=>kind==='sand'?n>=20&&n<24:kind==='grass'?n>=16&&n<20:n===13||n===14))
    if(kind==='sand')assert.ok([...tiles].some(n=>n>=28))
  }
})

test('sustained rear wheelspin builds smoke at low speed and the wake dissipates',t=>{
  const {draw,fx,car,camera,spray,lines}=setup(t)
  const flat:Ground=()=>({height:0,surface:'asphalt'})
  const sport=handlingModes.find(m=>m.name==='Sport')!
  car.reset(0,0,0,flat)
  draw(1/60)
  for(let i=0;i<420;i++){
    car.step({...sport,steer:1,throttle:1,brake:0,handbrake:0},flat,1/60)
    draw(1/60)
  }
  assert.ok(car.speed<12&&Math.abs(car.yawRate)>.55)
  assert.ok(size(spray)>60&&size(spray)<300)
  for(let i=0;i<20;i++)fx.update(.2,camera,[])
  assert.equal(size(spray),0)
  assert.ok(size(lines)>100)
})

test('the first spark burst starts at an off-centre impact, away from the bumper midpoint',t=>{
  const {car,spray,draw}=setup(t)
  car.reset(0,0,0,asphalt,20)
  draw(1/60)
  car.contact(0,1,.04,.62,-2.16)
  draw(.001)
  const p=spray.geometry.getAttribute('position')
  assert.ok(size(spray)>5)
  for(let i=0;i<size(spray)*4;i+=4){
    const x=(p.getX(i)+p.getX(i+3))*.5
    const z=(p.getZ(i)+p.getZ(i+3))*.5
    assert.ok(Math.abs(x-.62)<.04&&Math.abs(z+2.16)<.14)
  }
})

test('grass under the floor springs back before the two tyre paths, and changing cars clears both',()=>{
  const trail=new Wake()
  const grass=surface('grass')
  const car=new Car().reset(0,0,0,grass)
  const pixels=(trail as unknown as {pixels:Uint8Array}).pixels
  const centre=(x:number,z:number)=>pixels[4*(Math.round(127.5+x*5)+256*Math.round(127.5+z*5))]
  const {x,z}=car.wheels[2]
  trail.update([car],0,0)
  assert.ok(centre(0,0)>157)
  car.reset(0,-5,0,asphalt)
  for(let i=1;i<=9;i++)trail.update([car],i/15,0)
  // The moving patch has shifted by five metres with the car.
  assert.ok(centre(0,5)>0&&centre(0,5)<100)
  assert.ok(centre(x,z+5)>190)
  trail.update([car],1,1)
  assert.ok(pixels.every(n=>n===0))
})

const afterRain=(surface:Surface):Ground=>(x,z)=>({height:height(x,z),surface,wet:true})

test('only wet loaded wheels fling water, even on one side of the car',t=>{
  const {world,draw,car,fx,camera,spray,lines}=setup(t)
  const split:Ground=(x,z)=>({height:height(x,z),surface:'asphalt',wet:x<0})
  world.wet=true
  car.reset(0,0,0,split)
  draw(.02)
  assert.equal(size(spray)+size(lines),0)
  for(let i=0;i<60;i++){
    car.reset(0,-i*.45,0,split,27)
    car.wheels[0].grounded=false
    draw(1/60)
  }
  assert.ok(size(lines)>50&&size(spray)>9)
  const ink=lines.geometry.getAttribute('position')
  for(let i=0;i<size(lines)*4;i++)assert.ok(ink.getX(i)<0)
  const p=spray.geometry.getAttribute('position'),uv=spray.geometry.getAttribute('uv')
  let jets=0
  for(let i=0;i<size(spray)*4;i+=4){
    const tile=Math.floor(uv.getX(i)*4)+4*Math.floor(uv.getY(i)*8)
    if(tile<24)continue
    jets++
    const {x,z}=car.wheels[2]
    assert.ok(Math.abs((p.getX(i)+p.getX(i+2))*.5-x)<1e-4)
    assert.ok(Math.abs((p.getZ(i)+p.getZ(i+2))*.5-z)<1e-4)
    assert.ok(p.getZ(i+1)>p.getZ(i))
  }
  assert.equal(jets,2)
  for(let i=0;i<6;i++)fx.update(.2,camera,[])
  assert.equal(size(spray),0)
  assert.ok(size(lines)>0)
  for(let i=0;i<12;i++)fx.update(.2,camera,[])
  assert.equal(size(lines),0)
})

test('paused weather changes immediately clear all contacts and swap atlases only once',t=>{
  const {world,draw,car,spray,lines,fx}=setup(t)
  const material=spray.material as T.MeshBasicNodeMaterial
  const clear=material.map
  for(let i=0;i<90;i++){
    car.reset(0,-i*.43,0,gravel,26)
    draw(1/60)
  }
  assert.ok(size(spray)>70&&size(lines)>0)
  world.wet=true
  draw(0)
  const rain=material.map!
  assert.ok(rain&&rain!==clear)
  assert.equal(size(spray)+size(lines),0)
  const wet=afterRain('asphalt')
  for(let i=90;i<180;i++){
    car.reset(0,-i*.43,0,wet,26)
    draw(1/60)
  }
  assert.ok(size(spray)>10&&size(lines)>0)
  const p=spray.geometry.getAttribute('position')
  const xs=()=>Array.from({length:size(spray)*4},(_,i)=>p.getX(i))
  const before=xs()
  draw(0)
  assert.deepEqual(xs(),before)
  world.wet=false
  draw(0)
  assert.equal(size(spray)+size(lines),0)
  assert.equal(material.map,clear)
  world.wet=true
  draw(0)
  assert.equal(material.map,rain)
  const release=t.mock.method(rain,'dispose')
  fx.dispose()
  assert.equal(release.mock.callCount(),1)
})

test('a full wet grid fits the same two buffers, with no spray behind the cockpit',t=>{
  const {world,scene,camera,fx,lines,spray}=setup(t)
  world.wet=true
  const ground=afterRain('asphalt')
  const grid=Array.from({length:20},()=>({car:new Car(),rig:rig()}))
  for(let i=0;i<90;i++){
    camera.position.set(0,1.08,-i)
    for(let j=0;j<20;j++){
      grid[j].car.reset(j%2?-1:1,6-i-3.8*j,0,ground,30)
    }
    fx.update(1/30,camera,grid,1.3)
  }
  assert.equal(scene.children.length,2)
  assert.equal(lines.geometry.drawRange.count,lines.geometry.index!.count)
  assert.ok(size(spray)>100&&spray.geometry.drawRange.count<=spray.geometry.index!.count)
  const p=spray.geometry.getAttribute('position')
  for(let i=0;i<size(spray)*4;i+=4){
    const centre=(p.getZ(i)+p.getZ(i+3))*.5
    assert.ok(centre<camera.position.z)
  }
})


test('night spray responds to the actual tail lamp switch and brake independently',t=>{
  const {world,draw,car,entry,spray}=setup(t)
  world.wet=true
  const old=twilight.value
  try{
    twilight.value=1
    car.reset(0,0,0,afterRain('asphalt'),24)
    Object.assign(entry.rig,{lampsOn:false})
    function read(){
      draw(0)
      const n=size(spray)
      assert.equal(n,6)
      const colors=spray.geometry.getAttribute('color')
      return [colors.getX(0),colors.getX(4*(n-1))]
    }
    const [front,unlit]=read()
    Object.assign(entry.rig,{lampsOn:true})
    const [same,lit]=read()
    assert.equal(same,front)
    assert.ok(lit>unlit)
    Object.assign(entry.rig,{lampsOn:false})
    assert.equal(read()[1],unlit)
    car.brake=1
    assert.ok(read()[1]>lit)
  }finally{twilight.value=old}
})


test('wheel jets build progressively with local film depth instead of toggling for a damp flag',t=>{
  const {world,draw,car,entry,spray}=setup(t)
  world.wet=true
  Object.assign(entry.rig,{lampsOn:false})
  car.reset(0,0,0,afterRain('asphalt'),27)
  for(const w of car.wheels)w.grounded=false
  const rear=car.wheels[3]
  rear.grounded=true
  function pressure(damp:number){
    rear.damp=damp
    draw(0)
    if(!size(spray))return 0
    assert.equal(size(spray),2)
    return spray.geometry.getAttribute('color').getW(0)
  }
  assert.equal(pressure(.05),0)
  const light=pressure(.23),heavy=pressure(.62),soaked=pressure(1)
  assert.ok(light>0&&light<heavy&&heavy<soaked)
  rear.grounded=false
  assert.equal(pressure(1),0)
})

test('a wet-to-dry transition during a parked cockpit shot removes the weather batch and residual tracks',t=>{
  const {world,scene,draw,car,fx,entry}=setup(t)
  Object.assign(world,{surface:()=> 'asphalt',damp:1,wet:true})
  const sky={hour:7,time:1.55,night:0,wind:.56,cloud:1,mist:.4,damp:1,rain:1}
  fx.setConditions(sky,true)
  const wet=afterRain('asphalt')
  for(let i=0;i<60;i++){
    car.reset(0,-i*.45,0,wet,27)
    draw(1/60)
  }
  assert.equal(scene.children.length,3)
  assert.ok(scene.children.every(o=>o.visible))
  Object.assign(world,{damp:0,wet:false})
  fx.setConditions({...sky,damp:0,rain:0},false)
  draw(0)
  assert.ok(scene.children.every(o=>!o.visible))
  fx.setConditions(sky,false,entry)
  draw(0)
  assert.ok(scene.children[2].visible)
  assert.ok(!scene.children[0].visible&&!scene.children[1].visible)
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('after-rain tyre sheets vary smoothly with road drainage and build to full size in a downpour',t=>{
  const {world,draw,car,spray}=setup(t)
  world.wet=true
  function sheet(z:number,rain=0,grade=0,surface:Surface='asphalt'){
    world.height=(_x,z)=>z*grade
    car.reset(0,z,0,(x,z)=>({height:world.height(x,z),surface,damp:1,rain}),52)
    draw(0) // Freeze animation and load so only the water at this spot changes.
    assert.equal(size(spray),6)
    const p=spray.geometry.getAttribute('position'),rgba=spray.geometry.getAttribute('color')
    return {length:p.getZ(9)-p.getZ(8),opacity:rgba.getW(8)}
  }
  const road=Array.from({length:121},(_,i)=>sheet(i).opacity)
  assert.ok(Math.max(...road)-Math.min(...road)>.12)
  for(let i=1;i<road.length;i++)assert.ok(Math.abs(road[i]-road[i-1])<.05)
  const z=road.indexOf(Math.max(...road))
  const slope=sheet(z,0,.14),level=sheet(z),shower=sheet(z,.54),storm=sheet(z,1)
  for(const key of ['length','opacity'] as const){
    assert.ok(slope[key]<level[key]&&level[key]<shower[key]&&shower[key]<storm[key])
  }
  assert.equal(level.opacity,road[z])
  // Paved-road drainage never thins the off-road spray.
  for(const kind of ['sand','grass','gravel','rock'] as const)
    assert.deepEqual(sheet(z,0,.14,kind),sheet(z,1,.14,kind))
})
