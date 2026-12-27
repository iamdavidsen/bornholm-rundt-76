import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Car,FIXED_DT,SPECS,type Surface,type Ground,type Body} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {world} from './world'

const {island}=world()
const gas={...handlingModes[1],throttle:1,brake:0,steer:0,handbrake:0}
const bodies=Object.keys(SPECS) as Body[]
const routes=[
  {x:2530,z:5550,bearing:130,place:'Vestermarie meadow',surface:'grass'},
  {x:4824,z:7348,bearing:130,place:'Boderne wheat field',surface:'grass'},
  {x:2530,z:5674,bearing:100,place:'grain field',surface:'grass'},
  {x:2220,z:5426,bearing:120,place:'Vestermarie uphill',surface:'grass'},
  {x:5382,z:8464,bearing:100,place:'Pedersker sand',surface:'sand'}
] as const

/** Shared island triangles and contact coefficients. Steering consists only
 * of 100 ms A/D taps aimed along an arbitrary bearing across the field. */
function across(body:Body,path:typeof routes[number],start:number){
  const {x,z,bearing}=path,h=bearing*Math.PI/180,u=Math.sin(h),v=-Math.cos(h)
  const c=new Car(body).reset(x,z,h,island.ground,start/3.6)
  let steer=0,peakOffset=0,metres=0
  for(let i=0;i<34/FIXED_DT&&metres<480;i++){
    const side=-(c.x-x)*v+(c.z-z)*u
    if(i%12===0){
      const err=c.heading-h+c.yawRate*.35+c.slip*.66+side/Math.max(14,c.speed*.9)
      steer=Math.abs(err)>.035?-Math.sign(err):0
    }
    c.step({...gas,steer},island.ground)
    metres=(c.x-x)*u+(c.z-z)*v
    peakOffset=Math.max(peakOffset,Math.abs(side))
    // This test must never borrow speed from an intersecting road.
    assert.equal(c.surface,path.surface)
    assert.ok(c.wheels.every(w=>w.surface!=='asphalt'&&w.surface!=='gravel'))
  }
  return {speed:c.speed*3.6,metres,peakOffset}
}
for(const body of bodies)test(body+' can cross real fields and soft sand without a road',()=>{
  for(const path of routes)for(const start of [0,125]){
    const {speed,metres,peakOffset}=across(body,path,start)
    const tag=body+' '+path.place+' from '+start+' km/h'
    assert.ok(metres>=480,tag+' did not reach 480 m')
    assert.ok(peakOffset<6,tag+' departed by '+peakOffset+' m')
    assert.ok(speed>(path.surface==='sand'?94:120),tag+' slowed to '+speed+' km/h')
  }
})

test('GT can launch with W alone and still slide with power on grass',()=>{
  const {x,z,bearing}=routes[0]
  const car=new Car('gt').reset(x,z,bearing*Math.PI/180,island.ground)
  for(let i=0;i<14/FIXED_DT;i++){
    car.step(gas,island.ground)
    assert.equal(car.surface,'grass')
  }
  assert.ok(car.speed*3.6>114)
  let angle=0
  for(let i=0;i<2/FIXED_DT;i++){
    car.step({...gas,steer:1},island.ground)
    angle=Math.max(angle,Math.abs(car.slip))
  }
  assert.ok(angle>.12&&angle<.88)
})

test('power, tyre compound and surface resistance determine speed without a terrain speed cap',()=>{
  const top=(body:Body,surface:Surface)=>{
    const g:Ground=()=>({height:0,surface})
    const c=new Car(body).reset(0,0,0,g)
    for(let i=0;i<45/FIXED_DT;i++)c.step(gas,g)
    return c.speed*3.6
  }
  const gt=top('gt','grass')
  assert.ok(gt>148&&gt<165)
  assert.ok(top('wedge','grass')>gt+3)
  assert.ok(top('gt','sand')<gt-15)
  assert.ok(top('gt','gravel')>gt+8)
})

