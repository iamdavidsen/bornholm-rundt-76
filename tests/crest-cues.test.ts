import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car} from '../src/drive/physics'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {brakeCue,brakeLimit} from '../src/race/brakeGuide'
import {project,sample,type RouteSample} from '../src/race/line'
import {pacePlan,prepareCrests} from '../src/race/pace'
import {pinEvent} from '../src/race/pinCourse'
import {pinRoutes} from '../src/race/pinRace'
import {Session} from '../src/race/session'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {network,island}=world()
const coast=network.course([[0,'vstop','tejn',true]])
const speed=190/3.6

test('a Quick race warns before the downhill right into Sandvig, even after a flat preview',()=>{
  const solid=new Obstacles()
  const route=pinRoutes(network,island,solid,sample(coast,223),sample(coast,1623)).quick
  assert.ok(route&&route.maxField>=6)
  const event=pinEvent(route,6),line=event.line
  const crest=project(line,1907,610,0,Infinity)
  assert.ok(crest.distance<4)
  // Cache both the speed profile and short corner list before the grid.
  const approach=crest.s-95,preview=pacePlan(line,1)
  assert.equal(brakeCue(line,preview,approach,speed).brake,false)
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  new Session(event,career,island,solid)
  const plan=pacePlan(line,1)
  const cue=brakeCue(line,plan,approach,speed)
  assert.ok(cue.brake&&cue.bend&&cue.bend.direction===1)
  assert.ok(Math.abs(cue.bend.s-crest.s)<8)
  assert.ok(cue.bend.speed*3.6>132&&cue.bend.speed*3.6<146)
  assert.ok(brakeLimit(plan,approach,speed)<speed)
  assert.equal(brakeCue(line,plan,approach,122/3.6).brake,false)
  assert.equal(brakeCue(line,plan,crest.s-170,speed).brake,false)
  assert.ok(pacePlan(line,1,1).limit(crest.s)<plan.limit(crest.s))
  assert.ok(plan.limit(crest.s)<pacePlan(line).limit(crest.s))
  prepareCrests(line,island)
  assert.equal(pacePlan(line,1),plan)
  // An unrelated GPS path following the same road stays unmodified.
  assert.equal(pacePlan(line.slice(),1).limit(crest.s),preview.limit(crest.s))
})

test('flat roads, gravel roads and straight jumps keep the existing notes',()=>{
  const jump:RouteSample[]=Array.from({length:201},(_,i)=>
    ({x:0,z:-3*i,s:3*i,width:10,surface:'asphalt'}))
  const gravel=coast.map(p=>({...p,surface:'gravel' as const}))
  for(const [line,land] of [[coast.slice(),{height:()=>12}],[gravel,island],
    [jump,{height:(_:number,z:number)=>30-Math.abs(z+320)*.25}]] as const){
    const original=pacePlan(line)
    prepareCrests(line,land)
    const active=pacePlan(line)
    for(let s=0;s<line.at(-1)!.s;s+=4)assert.equal(active.limit(s),original.limit(s))
  }
})

test('the AI retains its own independent crest speed and commands',()=>{
  const focus=project(coast,1907,610,0,Infinity).s
  const drive=(line:RouteSample[])=>{
    const driver=new Driver(line,0,1,island.ground,1,true)
    const p=sample(line,focus-65)
    const car=new Car('rs').reset(p.x,p.z,p.heading,island.ground,speed)
    const command=driver.update(car,p.s,[car],p.s)
    return {speed:driver.targetSpeed,command}
  }
  const line=coast.slice(),before=drive(coast)
  prepareCrests(line,island)
  assert.deepEqual(drive(line),before)
})
