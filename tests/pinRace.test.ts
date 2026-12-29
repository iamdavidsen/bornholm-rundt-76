import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,collideCars,FIXED_DT as dt} from '../src/drive/physics'
import {angle,distance,random,type XZ} from '../src/math'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {project,sample,type RoutePoint} from '../src/race/line'
import {pinEvent} from '../src/race/pinCourse'
import {grids,pinRoutes,type PinRoute} from '../src/race/pinRace'
import {entryList,Session} from '../src/race/session'
import {skyAt,worldPlan} from '../src/world/conditions'
import {Obstacles} from '../src/world/obstacles'
import {events,island,net,obstacles} from './defence-terrain'

const start=events[0].marker
const town=(name:string)=>net.towns.find(t=>t.name===name)!
const plan=(a:XZ,b:XZ)=>pinRoutes(net,island,obstacles,a,b)

test('a short pin, invalid input and a blocked start cannot produce a race',()=>{
  const road=net.roads.find(r=>r.kind==='main'&&r.length>1200)!
  const a=sample(road.line,144)
  assert.deepEqual(plan(a,a),{reason:'near'})
  assert.deepEqual(plan(a,sample(road.line,624)),{reason:'near'})
  assert.deepEqual(plan(a,{x:NaN,z:0}),{reason:'unsafe'})
  const wall=new Obstacles()
  wall.add('building',a.x,island.height(a.x,a.z),a.z,280,280,0,9)
  const b=sample(road.line,1100)
  assert.ok(plan(a,b).quick)
  assert.deepEqual(pinRoutes(net,island,wall,a,b),{reason:'unsafe'})
})

test('the scenic choice uses different roads and respects a partially traversed first road',()=>{
  const pair=plan(start,town('Rønne'))
  assert.ok(pair.quick&&pair.scenic)
  const {quick,scenic}=pair
  assert.ok(scenic.length>quick.length)
  assert.deepEqual(plan(start,town('Rønne')),pair)
  for(const [a,b] of [[quick,scenic],[scenic,quick]]){
    let different=0
    for(let s=0;s<a.length;s+=50){
      const p=sample(a.line,s)
      if(project(b.line,p.x,p.z,0,Infinity).distance>20)different+=50
    }
    assert.ok(different>.18*quick.length)
    assert.ok(distance(a.marker,start)<100)
    assert.ok(distance(a.finish,net.nearest(town('Rønne').x,town('Rønne').z))<93)
  }
})

function checkTower(p:RoutePoint){
  for(const side of [-1,1]){
    const radius=side*(p.width*.5+.81)
    const x=p.x+radius*Math.cos(p.heading),z=p.z+radius*Math.sin(p.heading)
    assert.equal(obstacles.at(x,z,.65),undefined)
    assert.ok(island.height(x,z)>island.waterline(x,z)+.09)
  }
}

// The pickup has the longest body. Fill every slot with one and confirm
// the contact solver never has to move a stationary car out of another.
const cars=Array.from({length:20},()=>new Car('pickup'))
function checkGrid(route:PinRoute){
  checkTower(route.finish)
  for(const field of grids){
    if(field>route.maxField)break
    const event=pinEvent(route,field)
    assert.equal(entryList(event,0).length,field)
    const front=3+(field-1)*3.94
    checkTower(sample(route.line,front+(field===2?12.42:6.96)))
    for(let i=0;i<field;i++){
      const p=sample(route.line,front-i*3.94,(i%2===0?-1:1)*(field===2?1.95:1.75))
      const car=cars[i].reset(p.x,p.z,p.heading,island.ground)
      assert.ok(car.wheels.every(w=>w.surface==='asphalt'||w.surface==='gravel'))
      assert.equal(obstacles.at(car.x,car.z,1.5),undefined)
      for(let j=0;j<i;j++)collideCars(car,cars[j])
      assert.equal(distance(p,car),0)
    }
  }
}

test('every island road can host a safe course with spaced gates and usable grids',()=>{
  const rng=random(76),times:number[]=[]
  const sizes=new Set<number>()
  let alternatives=0
  for(const road of net.roads){
    const src=sample(road.line,road.length*rng(),rng()*8-4)
    if(road.id%2)src.heading+=Math.PI
    const target=net.towns[(road.id*7)%net.towns.length]
    const dst=distance(src,target)>1200?target:net.towns.find(t=>distance(src,t)>3400)!
    const before=process.cpuUsage()
    const pair=plan(src,dst)
    const elapsed=process.cpuUsage(before)
    times.push((elapsed.user+elapsed.system)/1000)
    assert.ok(pair.quick,'missing start on '+road.name+' '+road.id)
    if(pair.scenic){
      alternatives++
      assert.ok(pair.scenic.length>pair.quick.length)
    }
    for(const route of [pair.quick,pair.scenic]){
      if(!route)continue
      const {line,length,marker,finish,gravel,maxField}=route
      sizes.add(maxField)
      assert.ok(length>=500&&gravel>=0&&gravel<=length+.01)
      assert.ok(distance(marker,net.nearest(src.x,src.z))<100)
      assert.ok(distance(finish,net.nearest(dst.x,dst.z))<93)
      assert.equal(line[0].s,0)
      assert.equal(line.at(-1)!.s,length)
      let yaw=marker.heading
      for(let i=1;i<line.length;i++){
        const a=line[i-1],b=line[i]
        const h=Math.atan2(b.x-a.x,a.z-b.z)
        assert.ok(Math.abs(angle(h-yaw))<2.001)
        assert.ok(b.s-a.s>.09&&b.s-a.s<3.2)
        yaw=h
      }
      const {gates}=pinEvent(route,maxField)
      let s=0
      for(const gate of gates){
        assert.ok(gate.s-s>100&&gate.s<=length)
        s=gate.s
      }
      assert.equal(s,length)
      assert.ok(gates.at(-1)!.finish)
      checkGrid(route)
    }
  }
  assert.ok(alternatives>net.roads.length*.65)
  assert.ok(sizes.has(6)&&sizes.has(10)&&sizes.has(20))
  // Measure CPU time to avoid counting time spent waiting for other suites.
  const warm=times.slice(4).sort((a,b)=>a-b)
  assert.ok(warm[Math.floor(.5*warm.length)]<50)
})

test('six real drivers complete both courses from First Light to Listed, including a wet run',()=>{
  const {quick,scenic}=plan(start,town('Listed'))
  assert.ok(quick&&scenic)
  try {
    for(const route of [quick,scenic]){
      const wet=route===scenic
      const career=new Career({getItem:()=>null,setItem:()=>{}})
      career.options.difficulty=wet?2:0
      island.setConditions(skyAt(worldPlan(wet?23:14,wet?'squall':'clear')))
      const race=new Session(pinEvent(route,6),career,island,obstacles)
      const me=race.player
      const driver=new Driver(route.line,race.entrants.indexOf(me),.62,island.ground)
      while(!race.result&&race.elapsed<route.length/7+60){
        const cmd=driver.update(me.car,me.s,race.cars,me.s)
        // Leave the human-controlled slot last so every rival has to finish.
        if(me.s>80&&me.car.speed>10)cmd.throttle=0
        obstacles.tick(dt)
        race.tick(cmd)
      }
      assert.ok(race.result)
      for(const row of race.entrants){
        assert.equal(row.resets,0)
        assert.ok(row.finish>0)
        assert.equal(row.next,race.event.gates.length)
      }
      obstacles.breakables.restore()
    }
  }finally{
    island.setConditions(skyAt(worldPlan(14,'clear')))
  }
})
