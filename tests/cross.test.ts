import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distance} from '../src/math'
import {Career} from '../src/profile'
import {Drive} from '../src/race/drive'
import {sample} from '../src/race/line'
import {eventDetails,mapView} from '../src/ui/panels'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {island,network,events}=world()
const races=[['tide','Sand',140],['harvest','Fields',110]] as const

for(const [id,label,spacing] of races)test(id+' is reachable by GPS and unlocks at its road start',()=>{
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const drive=new Drive(island,network,new Obstacles(),career)
  const event=drive.events.find(e=>e.id===id)!
  assert.equal(event.kind,'cross')
  assert.ok(eventDetails(drive,event).includes('>'+label+'<'))
  assert.ok(mapView(drive).includes('Off road'))
  assert.equal(event.gates.length,Math.ceil(event.length/spacing))
  assert.ok(event.gates.at(-1)!.finish)
  assert.ok(distance(event.gates.at(-1)!,event.line.at(-1)!)<.01)

  drive.routeTo(event)
  const guide=drive.guide!
  assert.ok(distance(guide.line.at(-1)!,event.marker)<.01)
  assert.equal(guide.remaining,guide.roadEnd)
  assert.equal(drive.travel(event),false)
  const p=drive.spawn(event)
  drive.car.reset(p.x,p.z,p.heading,island.ground)
  for(let i=0;i<32;i++)drive.tick({steer:0,brake:1,throttle:0,handbrake:1})
  assert.equal(drive.nearby?.id,id)
  assert.equal(drive.travel(event),true)
  assert.equal(drive.begin(event),true)
  assert.equal(drive.session!.cars.length,6)
  assert.ok(drive.session!.cars.every(car=>island.surface(car.x,car.z)==='asphalt'))
})

test('White Sands follows the dry beach and finishes near a road',()=>{
  const race=events.find(e=>e.id==='tide')!
  let sand=0
  for(let s=0;s<race.length;s++){
    const p=sample(race.line,s)
    if(island.surface(p.x,p.z)==='sand')sand++
    for(const side of [-.5,0,.5]){
      const {x,z}=sample(race.line,s,p.width*side)
      assert.ok(island.height(x,z)>1.5)
    }
  }
  assert.ok(sand>race.length*.8)
  const finish=race.line.at(-1)!
  assert.ok(network.nearest(finish.x,finish.z).distance<50)
})
