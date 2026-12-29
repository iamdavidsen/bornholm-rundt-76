import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {exportCareer,readCareer} from '../src/careerFile'
import {angle,distance,type XZ} from '../src/math'
import {Career,restore} from '../src/profile'
import {Drive} from '../src/race/drive'
import {project,sample} from '../src/race/line'
import {destination} from '../src/race/sights'
import {tripDestination,tripRoad} from '../src/race/trips'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {network,island}=world()
const idle={throttle:0,brake:0,steer:0,handbrake:false}
function profile(){
  const saved=new Map<string,string>()
  const store={getItem:(k:string)=>saved.get(k)??null,setItem:(k:string,v:string)=>saved.set(k,v)}
  const reload=()=>new Drive(island,network,new Obstacles(),new Career(store))
  return {d:reload(),reload}
}
/** Exercise the real 120 Hz scan, including the normal free-drive systems. */
function park(d:Drive,p:XZ){
  d.car.reset(p.x,p.z,0,island.ground)
  d.car.controls.parked=true
  for(let i=0;i<32;i++)d.tick(idle)
}

test('all 23 sights have one route with connected roads and no forced turnarounds',()=>{
  const {d}=profile()
  const stops=d.trips.flatMap(t=>t.stops)
  assert.equal(stops.length,23)
  assert.deepEqual(new Set(stops),new Set(d.places))
  assert.equal(new Set(d.trips.map(t=>t.id)).size,d.trips.length)
  for(const trip of d.trips){
    assert.ok(trip.stops.length>=4)
    assert.equal(trip.legs.length,trip.stops.length-1)
    assert.ok(trip.stops.every((p,i)=>d.tripFor(p)===trip&&distance(tripDestination(trip,i),p)<p.r))
    let length=0,gravel=0
    for(const [i,leg] of trip.legs.entries()){
      const end=leg.at(-1)!
      assert.ok(distance(leg[0],tripDestination(trip,i).via)<.1)
      assert.ok(distance(end,tripDestination(trip,i+1).via)<.1)
      assert.equal(leg[0].s,0)
      assert.ok(end.s>100)
      length+=end.s
      if(i){
        const prev=trip.legs[i-1]
        assert.ok(Math.abs(angle(sample(prev,Infinity).heading-sample(leg,0).heading))<2.25,trip.name)
      }
      for(let j=1;j<leg.length;j++){
        const p=leg[j],ds=p.s-leg[j-1].s
        assert.ok(ds>0&&Math.abs(ds-distance(p,leg[j-1]))<1e-6)
        if(p.surface==='gravel')gravel+=ds
        const turn=angle(sample(leg,p.s+4).heading-sample(leg,p.s-4).heading)
        assert.ok(Math.abs(turn)<2.25,trip.name+' at '+p.s)
      }
      for(let s=0;s<end.s;s+=21){
        const p=sample(leg,s)
        assert.ok(network.nearest(p.x,p.z).distance<.1,trip.name)
      }
    }
    assert.equal(trip.length,length)
    assert.equal(trip.gravel,gravel)
    if(['granite','south'].includes(trip.id))assert.ok(gravel>500)
  }
})

test('live GPS follows the scenic road, trims on rejoining and keeps the preview immutable',()=>{
  const {d}=profile()
  const keys=['ibsr','nordhavn','plads','krattet','havn']
  const seen=new Set<string>()
  for(const trip of d.trips){
    for(const [i,leg] of trip.legs.entries()){
      const original=structuredClone(leg),end=leg.at(-1)!.s
      const route=tripRoad(network,tripDestination(trip,i),trip,i+1)
      for(const key of keys){
        const [x,z]=network.data.nodes[key]
        if(project(leg,x,z,0,Infinity).distance<.2){
          assert.ok(project(route,x,z,0,Infinity).distance<.2)
          seen.add(key)
        }
      }
      const entry=sample(leg,end*.55)
      const remaining=tripRoad(network,entry,trip,i+1)
      assert.ok(distance(remaining[0],entry)<.1)
      assert.ok(Math.abs(remaining.at(-1)!.s-end*.45)<.1)
      assert.ok(distance(remaining.at(-1)!,leg.at(-1)!)<.1)
      route.pop()
      assert.deepEqual(leg,original)
    }
  }
  assert.deepEqual(seen,new Set(keys))
})

test('a fresh GT can take the first postcard from the grid with throttle alone',()=>{
  const {d}=profile()
  d.startTrip(d.trips[0])
  const launch={...idle,throttle:1}
  for(let n=0;n<1200&&!d.tripNext;n++)d.tick(launch)
  assert.equal(d.tripNext,1)
  assert.deepEqual(d.notice?.visit,{trip:'east',index:0,paid:true})
  assert.equal(d.guide?.target.spot,'roegeri')
})

test('turning in from a side street never requires backtracking to the previous junction',()=>{
  const {d}=profile()
  for(const trip of d.trips)for(const [index,stop] of trip.stops.slice(0,-1).entries()){
    for(const road of network.roads){
      let last=-15
      for(const origin of road.line){
        if(origin.s-last<15||distance(origin,stop)>stop.r+29)continue
        last=origin.s
        const leg=tripRoad(network,origin,trip,index+1)
        if(leg.length<2)continue
        for(const p of leg){
          if(p.s>300)break
          const turn=angle(sample(leg,p.s+4).heading-sample(leg,p.s-4).heading)
          assert.ok(Math.abs(turn)<2.6,stop.name+' from '+road.name)
        }
      }
    }
  }
})

test('changing guidance at the first point in each discovery radius never sends the driver straight back',()=>{
  const {d}=profile()
  let heading:number|undefined=d.car.heading
  for(const trip of d.trips){
    d.startTrip(trip)
    for(const [index,stop] of trip.stops.entries()){
      const {line,roadEnd}=d.guide!
      if(heading!==undefined)assert.ok(Math.abs(angle(sample(line,0).heading-heading))<.4,stop.name)
      const arrival=line.find(p=>distance(p,stop)<stop.r)!
      assert.ok(arrival,stop.name)
      for(const p of line){
        if(p===arrival)break
        assert.ok(!d.places.some(q=>!d.career.data.spots.includes(q.id)&&distance(p,q)<q.r),stop.name)
      }
      // Leaving a courtyard by a different exit can change the heading.
      heading=arrival.s<=roadEnd?sample(line,arrival.s).heading:undefined
      park(d,arrival)
      assert.deepEqual(d.notice?.visit,{trip:trip.id,index,paid:true},stop.name)
    }
  }
})

test('first visits pay once, replay keeps stamps and every postcard reports the stop just reached',()=>{
  const {d,reload}=profile()
  const data=d.career.data,cash=data.cash
  for(const replay of [false,true]){
    for(const trip of d.trips){
      assert.ok(d.startTrip(trip))
      for(const [index,spot] of trip.stops.entries()){
        assert.equal(d.tripNext,index)
        assert.equal(d.guide?.target.spot,spot.id)
        assert.equal(d.guide?.target.trip,trip.id)
        assert.equal(data.trips[trip.id]?.done,replay)
        const before=data.cash
        park(d,tripDestination(trip,index))
        assert.equal(data.cash-before,replay?0:450,spot.name)
        assert.deepEqual(d.notice?.visit,{trip:trip.id,index,paid:!replay},spot.name)
        assert.deepEqual(data.trips[trip.id],{next:index+1,done:replay||index+1===trip.stops.length})
      }
      assert.equal(d.guide,null)
      assert.equal(d.trip,null)
      assert.equal(data.activeTrip,undefined)
    }
    assert.equal(data.cash,cash+450*d.places.length)
    assert.equal(data.total,450*d.places.length)
    assert.deepEqual(reload().career.data.trips,data.trips)
    assert.deepEqual(readCareer(exportCareer(data),d).trips,data.trips)
  }
})

test('solo and out-of-order visits still count only as discoveries until the right stop is reached',()=>{
  const {d}=profile(),trip=d.trips[0]
  const postcard=()=>d.notice?.visit
  const [a,b,c]=trip.stops.map(destination)
  d.setDestination(a)
  park(d,a)
  assert.equal(postcard(),undefined)
  assert.deepEqual(d.career.data.trips,{})
  assert.ok(d.startTrip(trip))
  park(d,a)
  assert.equal(postcard()?.paid,false)
  park(d,c)
  assert.equal(d.tripNext,1)
  assert.equal(d.guide?.target.spot,b.spot)
  assert.equal(postcard(),undefined)
  park(d,b)
  park(d,c)
  assert.equal(d.tripNext,3)
  assert.equal(d.career.data.total,3*450)
  assert.ok(d.startTrip(trip,true))
  assert.equal(d.tripNext,0)
  assert.equal(d.career.data.total,3*450)
})

test('bookmarks survive reloads, test drives, racing, recovery and a change of itinerary',()=>{
  const {d,reload}=profile()
  d.startTrip(d.trips[1])
  park(d,destination(d.trips[1].stops[0]))
  const live=reload(),trip=live.trips[1]
  const onward=()=>assert.equal(live.guide?.target.spot,trip.stops[1].id)
  onward()
  live.reset()
  onward()
  assert.ok(live.tryVehicle(1))
  assert.equal(live.trip,null)
  assert.equal(live.startTrip(trip),false)
  assert.equal(live.pauseTrip(),false)
  live.returnVehicle()
  onward()
  assert.ok(live.begin(live.exhibition))
  assert.equal(live.trip,null)
  assert.equal(live.startTrip(trip),false)
  assert.equal(live.pauseTrip(),false)
  live.end()
  onward()
  live.reset() // recovery on the runway also preserves the road trip
  onward()
  live.startTrip(live.trips[2])
  assert.equal(live.tripNext,0)
  assert.ok(live.pauseTrip())
  assert.equal(live.pauseTrip(),false)
  assert.equal(reload().guide,null)
  live.startTrip(trip)
  onward()
  assert.equal(live.career.data.total,450)
})

test('competing GPS, clear, fast travel and practice park the trip without losing a stop',()=>{
  const {d,reload}=profile(),trip=d.trips[0]
  d.startTrip(trip)
  park(d,destination(trip.stops[0]))
  for(const action of [
    ()=>d.setDestination(null),
    ()=>d.routeTo(d.events[0]),
    ()=>d.setDestination(destination(trip.stops[2])),
    ()=>assert.ok(d.visit(trip.stops[0])),
    ()=>assert.ok(d.travel(d.events[0])),
    ()=>assert.ok(d.practice())
  ]){
    d.startTrip(trip)
    action()
    assert.equal(d.trip,null)
    assert.equal(d.guide?.target.trip,undefined)
    const saved=reload().career.data
    assert.equal(saved.activeTrip,undefined)
    assert.deepEqual(saved.trips[trip.id],{next:1,done:false})
    assert.equal(saved.total,450)
  }
})

test('imports keep valid progress, accept earlier careers and reject orphan or malformed trips',()=>{
  const {d}=profile(),trip=d.trips[0]
  d.startTrip(trip)
  park(d,destination(trip.stops[0]))
  const file=JSON.parse(exportCareer(d.career.data))
  const progress=readCareer(JSON.stringify(file),d)
  assert.equal(progress.activeTrip,trip.id)
  assert.deepEqual(progress.trips,d.career.data.trips)
  for(const trips of [null,7,[],{unknown:{next:1,done:false}},{east:null},{east:{next:1}},
    {east:{next:-1,done:false}},{east:{next:1.9,done:false}},{east:{next:1,done:true}},
    {east:{next:2,done:false}},{east:{next:trip.stops.length,done:false}}]){
    const career={...file.career,trips}
    assert.throws(()=>readCareer(JSON.stringify({...file,career}),d),/trip/)
    const local=restore(JSON.stringify(career))
    assert.deepEqual(local.trips,{})
    assert.equal(local.activeTrip,undefined)
  }
  for(const activeTrip of ['granite','__proto__',null,[]]){
    const career={...file.career,activeTrip}
    assert.throws(()=>readCareer(JSON.stringify({...file,career}),d),/trip/)
    assert.equal(restore(JSON.stringify(career)).activeTrip,undefined)
  }
  delete file.career.trips
  delete file.career.activeTrip
  assert.deepEqual(readCareer(JSON.stringify(file),d).trips,{})
})
