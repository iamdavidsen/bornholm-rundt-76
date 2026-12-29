import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT as dt} from '../src/drive/physics'
import {angle,distance} from '../src/math'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {Cruise} from '../src/race/cruise'
import {Drive} from '../src/race/drive'
import {duelEvent,duelRival} from '../src/race/duel'
import {sample,type RouteSample} from '../src/race/line'
import {Session} from '../src/race/session'
import {VEHICLES} from '../src/render/vehicles'
import {skyAt,worldPlan} from '../src/world/conditions'
import {island,net,obstacles} from './defence-terrain'

function freeDrive(){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const drive=new Drive(island,net,obstacles,career)
  drive.nearby=null
  return drive
}

function place(c:Car,line:RouteSample[],s:number,lateral=1.6,speed=22){
  const p=sample(line,s,lateral)
  c.reset(p.x,p.z,p.heading,island.ground,speed)
}

// Place two invitations at precise distances on a real road. Live traffic
// and its evolving trips are exercised separately in the drive below.
function fixture(){
  const d=freeDrive(),roam=new Cruise(island,net,obstacles)
  const line=net.roads.find(r=>r.kind==='main'&&r.length>1200)!.line
  place(d.car,line,160)
  for(const [id,s] of [[1,201],[2,238]]){
    const car=new Car(VEHICLES[id].body)
    place(car,line,s,2.4)
    roam.entrants.push({id,car,trip:{line},s})
  }
  return {d,roam,line}
}

test('only same-road drivers can be challenged and normal interactions keep priority',()=>{
  const {d,roam,line}=fixture()
  assert.equal(duelRival(d,roam),1)
  assert.equal(duelRival(d,roam,2),2)
  place(d.car,line,222)
  assert.equal(duelRival(d,roam),2)
  assert.equal(duelRival(d,roam,1),1)
  place(d.car,line,256)
  assert.equal(duelEvent(d,roam,1),undefined)
  place(d.car,line,160,20)
  assert.equal(duelRival(d,roam),undefined)
  place(d.car,line,160,1,-4)
  assert.equal(duelRival(d,roam),undefined)
  place(d.car,line,160)
  d.car.heading+=Math.PI/2
  assert.equal(duelRival(d,roam),undefined)
  d.car.heading+=Math.PI/2
  assert.equal(duelRival(d,roam),undefined)
  place(d.car,line,160)
  d.nearby=d.events[0]
  assert.equal(duelRival(d,roam),undefined)
  assert.equal(duelEvent(d,roam,1),undefined)
  d.nearby=null
  assert.ok(d.tryVehicle(2))
  place(d.car,line,160)
  assert.equal(duelRival(d,roam),undefined)
})

test('the exact rival including id zero appears on the grid, with no side effects on preview',()=>{
  const {d,roam,line}=fixture()
  d.career.data.current=10
  const car=new Car('gt')
  place(car,line,201,2.4)
  roam.entrants[0]={id:0,car,trip:{line},s:201}
  const stock=structuredClone(d.career.data)
  const position=[car.x,car.z,d.car.x,d.car.z,line.length]
  assert.equal(duelRival(d,roam),0)
  const e=duelEvent(d,roam,0)
  assert.ok(e&&e.kind==='duel'&&e.special?.kind==='pin')
  assert.equal(e.rival,0)
  assert.ok(e.name.includes('#'+VEHICLES[0].number)&&e.description.includes(VEHICLES[0].driver))
  assert.deepEqual(duelEvent(d,roam,0),e)
  assert.deepEqual(d.career.data,stock)
  assert.deepEqual([car.x,car.z,d.car.x,d.car.z,line.length],position)
  assert.ok(d.begin(e))
  assert.deepEqual(d.session?.ids,[0,10])
  assert.equal(duelRival(d,roam),undefined)
})

test('cruising at First Light and between landmarks gives time to accept a passing invitation',()=>{
  const d=freeDrive()
  for(const line of [d.events[0].line,net.navigate(d.places[0].approach,d.places[2].approach)]){
    const roam=new Cruise(island,net,obstacles)
    let s=0,id:number|undefined,window=0
    for(let i=0;i<32/dt&&s<line.at(-1)!.s-10;i++){
      const speed=Math.min(28,i*dt*5)
      place(d.car,line,s,.15,speed)
      if(!i)roam.reset(d.car,0)
      roam.tick(d.car,dt)
      s+=speed*dt
      if(i%12)continue
      d.nearby=d.events.find(e=>distance(d.car,e.marker)<39)??null
      const next=duelRival(d,roam,id)
      if(next===undefined||id!==next)window=0
      id=next
      if(id===undefined)continue
      window+=12*dt
      if(window>=2){
        const event=duelEvent(d,roam,id)
        assert.equal(event?.rival,id)
        break
      }
    }
    assert.ok(window>=2,'two-second invitation')
  }
})

test('forward duels have safe nearby starts and consistent surfaces around the island',()=>{
  const d=freeDrive()
  let offered=0,planned=0,same=0
  for(const road of net.roads)for(const sign of [-1,1]){
    const p=sample(road.line,road.length*.37,sign*1.35)
    d.car.reset(p.x,p.z,p.heading+(sign<0?Math.PI:0),island.ground,23)
    const roam=new Cruise(island,net,obstacles)
    roam.reset(d.car,0)
    const foe=roam.entrants[0]
    const q=sample(foe.trip.line,foe.s-66,1.67)
    d.car.reset(q.x,q.z,q.heading,island.ground,23)
    const id=duelRival(d,roam)
    if(id===undefined)continue
    offered++
    const race=duelEvent(d,roam,id)
    if(!race)continue
    planned++
    const label=road.name+' '+road.id+' '+sign
    assert.equal(race.rival,id)
    assert.equal(race.field,2)
    assert.ok(race.length>=800&&race.length<=2900,label)
    assert.ok(Math.abs(angle(race.marker.heading-q.heading))<1,label)
    assert.ok(distance(race.marker,d.car)<77,label)
    if(race.marker.surface===q.surface)same++
    for(const slot of [sample(race.line,3,1.95),sample(race.line,6.94,-1.95)]){
      assert.equal(obstacles.at(slot.x,slot.z,1.5),undefined,label)
      assert.ok(['asphalt','gravel'].includes(island.ground(slot.x,slot.z).surface),label)
    }
    let last=0
    for(const gate of race.gates){
      assert.ok(gate.s>last+85,label)
      last=gate.s
    }
    assert.equal(last,race.length)
  }
  assert.ok(offered>net.roads.length*1.8)
  assert.ok(planned>=offered*.99)
  assert.ok(same>planned*.96)
})

test('the challenged driver runs the full route in a storm and the duel does not create records',()=>{
  const {d,roam}=fixture()
  const event=duelEvent(d,roam,1)!
  const before=structuredClone(d.career.data)
  try{
    island.setConditions(skyAt(worldPlan(21,'squall')))
    const race=new Session(event,d.career,island,obstacles),me=race.player
    const driver=new Driver(event.line,1,.62,island.ground)
    while(!race.result&&race.elapsed<event.length/7+60){
      const input=driver.update(me.car,me.s,race.cars,me.s)
      if(me.s>80&&me.car.speed>10)input.throttle=0
      obstacles.tick(dt)
      race.tick(input)
    }
    assert.ok(race.result)
    assert.equal(race.entrants[0].id,1)
    for(const e of race.entrants){
      assert.equal(e.next,event.gates.length)
      assert.equal(e.resets,0)
      assert.ok(e.finish>0)
    }
    assert.deepEqual(d.career.data.owned,before.owned)
    assert.deepEqual(d.career.data.records,before.records)
    assert.deepEqual(d.career.data.season,before.season)
    assert.equal(d.career.data.cash,before.cash+race.result.total)
  }finally{
    obstacles.breakables.restore()
    island.setConditions(skyAt(worldPlan(14,'clear')))
  }
})
