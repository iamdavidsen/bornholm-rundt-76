import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distance,mix} from '../src/math'
import {Career,difficulty} from '../src/profile'
import {Driver} from '../src/race/ai'
import {sample} from '../src/race/line'
import {Session} from '../src/race/session'
import {surveyRoadside} from '../src/render/roadside'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {world} from './world'

const {network,island,events}=world()
const solid=new Obstacles()
makeTowns(island,network,solid)
makeGeology(island,network,solid)
makeFlora(island,network,solid)
surveyRoadside(island,network,solid)

test('Harvest Run has a paved grid, open fields and a gravel finish',()=>{
  const course=events.find(e=>e.id==='harvest')!
  const {line,length}=course
  let loose=0,grain=0,pasture=0,high=-Infinity,low=Infinity
  for(let s=0;s<=length;s++){
    const p=sample(line,s),ground=island.ground(p.x,p.z)
    if(s<=30)assert.equal(ground.surface,'asphalt')
    if(s>length-20)assert.equal(ground.surface,'gravel')
    if(ground.surface==='grass'){
      const land=island.land(p.x,p.z)
      loose++
      if(land==='grain'||land==='wheat')grain++
      if(land==='pasture')pasture++
      high=Math.max(high,ground.height)
      low=Math.min(low,ground.height)
    }
  }
  assert.ok(loose>length*.86&&grain>500&&pasture>500)
  assert.ok(high-low>18)
})

for(const course of events.filter(e=>e.kind==='cross')){
test(course.name+' has clear gates and room to pass with scenery enabled',()=>{
  const {line,length,gates}=course
  for(let s=0;s<=length;s++){
    const p=sample(line,s)
    // At most 2 m between queries, including the edges of the racing corridor.
    const n=Math.ceil(p.width/2)
    for(let i=0;i<=n;i++){
      const {x,z}=sample(line,s,(i/n-.5)*p.width)
      const o=solid.at(x,z,2.5)
      assert.ok(!o,`${o?.kind} intrudes into the field at ${s} m`)
    }
  }
  // A driver looking across a bend straight at the next gate can take a
  // shorter line. Check that the direct approach also clears the scenery.
  for(const [i,p] of gates.entries()){
    const prev=gates[i-1]??course.marker
    const n=Math.ceil(distance(p,prev))
    for(let j=0;j<=n;j++){
      const x=mix(prev.x,p.x,j/n),z=mix(prev.z,p.z,j/n)
      const o=solid.at(x,z,3.8)
      assert.ok(!o,`${o?.kind} blocks the direct approach to gate ${i+1}`)
    }
  }
})

for(const [level,tier] of difficulty.entries())test(course.name+' with scenery on '+tier.name,()=>{
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  career.options.difficulty=level
  const race=new Session(course,career,island,solid)
  const me=race.player
  const driver=new Driver(course.line,race.entrants.indexOf(me),.6,island.ground)
  assert.equal(race.cars.length,6)
  for(let n=0;n<120*220&&!me.finish;n++){
    const input=driver.update(me.car,me.s,race.cars,me.s)
    // After the launch, follow at a steady 40 km/h so the session stays
    // open for every rival to cross the real finish plane.
    race.tick(me.s>130&&me.car.speed>11?{...input,throttle:0}:input)
  }
  for(const entry of race.entrants){
    assert.equal(entry.resets,0)
    assert.equal(entry.next,course.gates.length)
    assert.ok(entry.finish>0)
  }
})
}
