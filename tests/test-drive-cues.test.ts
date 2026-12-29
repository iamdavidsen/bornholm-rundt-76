import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,handlingModes,showroom} from '../src/profile'
import {setups,setupSpec} from '../src/drive/setups'
import {Drive,testAreas} from '../src/race/drive'
import {VEHICLES} from '../src/render/vehicles'
import {driverHint} from '../src/ui/hud'
import {Obstacles} from '../src/world/obstacles'
import {prepareAirfield} from '../src/world/airfield'
import {preparePlayground} from '../src/world/playground'
import {world} from './world'

const {network,island}=world()
const solid=new Obstacles()
prepareAirfield(island,solid,new Map())
preparePlayground(island,network,solid,new Map())
const drive=()=>new Drive(island,network,solid,new Career({getItem:()=>null,setItem:()=>{}}))
const hint=(d:Drive)=>driverHint(d,false,false)

test('test area and label follow both the saved kit and an unsaved preview on every car',()=>{
  const d=drive(),c=d.career
  c.data.owned=[...showroom]
  for(const body of showroom)for(const kit of setups){
    const id=VEHICLES.find(v=>v.body===body)!.id
    assert.ok(d.switchVehicle(id,kit))
    const saved=JSON.stringify(c.data),car=d.car
    const area=kit==='factory'?(['dune','pickup'].includes(body)?2:['wedge','arrow','estate'].includes(body)?1:0):
      kit==='tarmac'?1:kit==='gravel'?2:0
    assert.ok(d.tryVehicle(id))
    assert.equal(d.trial?.area,area)
    assert.equal(d.car.spec,setupSpec(body,kit))
    assert.ok(d.notice?.detail.toLowerCase().includes(kit))
    assert.ok(d.notice?.detail.includes(d.car.spec.drive))
    d.returnVehicle()
    const preview=kit==='gravel'?'slide':'gravel'
    assert.ok(d.tryVehicle(id,undefined,preview))
    assert.equal(d.trial?.area,preview==='gravel'?2:0)
    d.testStart(1)
    assert.equal(d.car.x,testAreas[1].pose.x)
    assert.equal(d.car.spec,setupSpec(body,preview))
    d.returnVehicle()
    assert.equal(d.car,car)
    assert.equal(JSON.stringify(c.data),saved)
  }
})

test('the opening cue matches the driveline, selected aid and actual input device',()=>{
  const d=drive()
  for(const body of showroom){
    const id=VEHICLES.find(v=>v.body===body)!.id
    assert.ok(d.tryVehicle(id,0))
    const axle=d.car.spec.drive
    assert.match(hint(d),axle==='FWD'?/Space/:axle==='AWD'?/Turn in/:/Donut/)
    assert.match(driverHint(d,true,false),axle==='FWD'?/RB/:/RT/)
    assert.equal(driverHint(d,false,true),'Garage to return')
    d.tick({...handlingModes[1],steer:1,throttle:1,brake:0,handbrake:false})
    assert.match(hint(d),/Esc.*Reset/)
    d.returnVehicle()
  }
  d.career.options.handling=2
  assert.ok(d.tryVehicle(0))
  assert.match(hint(d),/corner braking/)
  d.testStart(1)
  assert.match(hint(d),/400 m/)
  d.career.options.units='mph'
  assert.match(hint(d),/437 yd/)
  d.career.options.manual=true
  assert.match(hint(d),/E.*Shift up/)
  assert.match(driverHint(d,true,false),/D-pad/)
  d.notice=null
  assert.match(hint(d),/Esc.*Reset/)
})

test('free roam gives a recovery hint that works outside a race',()=>{
  const d=drive()
  d.snap.distance=122
  assert.match(hint(d),/R to reset/)
  assert.match(driverHint(d,true,false),/X to reset/)
  assert.doesNotMatch(hint(d),/rewind/)
})

test('the jump hint belongs to the practice launch, never the Dirt Circuit return straight',()=>{
  const d=drive()
  assert.ok(d.practice('jumps'))
  assert.match(hint(d),/high jump/)
  d.car.heading+=Math.PI
  assert.doesNotMatch(hint(d),/jump/)
  assert.ok(d.begin(d.crossring))
  d.end()
  assert.ok(d.atCrossring)
  assert.doesNotMatch(hint(d),/jump|Launch/)
  assert.doesNotMatch(driverHint(d,true,false),/jump|Launch/)
  assert.ok(d.tryVehicle(0,undefined,'gravel'))
  assert.match(hint(d),/high jump/)
})
