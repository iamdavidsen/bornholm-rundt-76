import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {SPECS,type Body} from '../src/drive/spec'
import {setups} from '../src/drive/setups'
import {distance} from '../src/math'
import {Career} from '../src/profile'
import {sample} from '../src/race/line'
import {makoEvent} from '../src/race/mako'
import {MakoFlight,makoPlan,makoSplits} from '../src/race/makoFlight'
import {Session} from '../src/race/session'
import {airfield} from '../src/world/airfield'
import {net,island,obstacles} from './defence-terrain'

const route=makoEvent(net),plan=makoPlan('gt','factory',1,0,0)
const throttle={steer:0,throttle:1,brake:0,handbrake:false}
function start(){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  career.options.difficulty=1
  const race=new Session(route,career,island,obstacles)
  assert.deepEqual(race.mako,plan)
  return race
}

test('Runway 29 stays on actual pavement, with clear flags and a safe finish run-out',()=>{
  assert.equal(route.id,'mako')
  assert.equal(route.special?.kind,'mako')
  assert.ok(route.length>3100&&route.length<3200)
  assert.ok(distance(route.marker,airfield.pos(408,-31))<.01)
  for(let s=0;s<route.length;s+=2)for(const side of [-3.6,0,3.6]){
    const p=sample(route.line,s,side)
    assert.equal(island.surface(p.x,p.z),'asphalt','pavement at '+s)
    if(side===0)assert.equal(obstacles.at(p.x,p.z,2.4),undefined,'racing line at '+s)
  }
  let prev=0
  for(const g of route.gates){
    assert.ok(g.s-prev>160&&g.s-prev<280)
    for(const dir of [-1,1])for(const offset of [g.width*.5+.785,g.radius]){
      const p=sample(route.line,g.s,dir*offset)
      assert.equal(obstacles.at(p.x,p.z,1),undefined,'flag at '+g.s)
    }
    prev=g.s
  }
  const end=route.gates.at(-1)!
  assert.ok(end.finish&&end.s===route.length)
  for(let s=0;s<=150;s+=3)for(const side of [-3.6,0,3.6]){
    const p=sample(route.line,route.length,side)
    const x=p.x+s*Math.sin(end.heading),z=p.z-s*Math.cos(end.heading)
    assert.equal(island.surface(x,z),'asphalt')
    assert.equal(obstacles.at(x,z,1),undefined)
  }
})

test('The sole driver starts alongside the Mako, clear of the arch and flags',()=>{
  const race=start(),car=race.player.car,flight=new MakoFlight(route.line,island,plan)
  assert.deepEqual(race.cars,[car])
  assert.ok(distance(car,airfield.pos(405,-31))<.01)
  const jet=flight.sample(race.elapsed)
  assert.ok(distance(jet,airfield.pos(371,-19))<.01)
  assert.ok(jet.speed===0&&jet.gear===1)
  // Start arch at 15.42 m, tail 6.76 m aft. The first flag has a
  // 0.46 m half-board, with the pole 0.785 m off the painted lane.
  const first=route.gates[0]
  assert.ok(airfield.uv(route.marker.x,route.marker.z).u-airfield.uv(jet.x,jet.z).u>15.42+6.76)
  const wing=5.6
  while(race.elapsed<flight.roll){
    const p=flight.sample(race.elapsed)
    const lateral=airfield.uv(p.x,p.z).v-airfield.uv(car.x,car.z).v
    assert.ok(lateral>wing+first.width*.5+.785+.46)
    assert.ok(Math.abs(p.y-island.height(p.x,p.z)-1.947)<.001)
    assert.equal(island.surface(car.x,car.z),'asphalt')
    assert.equal(car.airTime,0)
    race.tick(throttle)
  }
  assert.equal(race.impact,0)
  assert.equal(race.resets,0)
  assert.ok(car.speed>30)
  assert.equal(flight.sample(flight.roll+3).gear,0)
})

test('Every car and setup has ordered crossing clocks for all three classes, including wet and damp',()=>{
  for(const body of Object.keys(SPECS) as Body[])for(const tune of setups){
    const dry=[0,1,2].map(d=>makoPlan(body,tune,d,0,0))
    for(const tier of [0,1,2]){
      const damp=makoPlan(body,tune,tier,.5,0),wet=makoPlan(body,tune,tier,1,1)
      if(tier)assert.ok(dry[tier-1].finish>dry[tier].finish)
      assert.ok(dry[tier].finish<damp.finish&&damp.finish<wet.finish)
      for(const clock of [dry[tier],damp,wet]){
        assert.ok(clock.first>25&&clock.second-clock.first>12)
        assert.ok(clock.finish-clock.second>12&&clock.finish>60&&clock.finish<110)
      }
    }
  }
})

test('Two opposite low passes and the head-on finish coincide with the physical timing beams',()=>{
  const flight=new MakoFlight(route.line,island,plan)
  assert.deepEqual(flight.crossings,[plan.first,plan.second,plan.finish])
  const marks=[...makoSplits,route.length]
  for(const [i,s] of marks.entries()){
    const g=route.gates.find(g=>g.s===s)!
    const t:number=flight.crossings[i]
    const p=flight.sample(t)
    assert.ok(distance(g,p)<.01)
    assert.ok(Math.abs(p.y-island.height(g.x,g.z)-[27,24,32][i])<.01)
    if(i===2){
      assert.ok(Math.cos(g.heading-p.heading)<-.92)
      assert.ok(Math.abs(p.bank)<.85&&p.pitch>0)
    }else{
      const side=(time:number)=>{
        const q=flight.sample(time)
        return (q.x-g.x)*Math.cos(g.heading)+(q.z-g.z)*Math.sin(g.heading)
      }
      const sign=i===0?1:-1
      assert.ok(sign*side(t-.3)>20&&sign*side(t+.3)<-20)
    }
  }
  const replay=[-2,4.2,flight.roll,plan.first,plan.second,plan.finish,plan.finish+60]
    .map(t=>({t,pose:{...flight.sample(t)}}))
  assert.ok(distance(flight.sample(plan.finish+61),replay.at(-1)!.pose)>75)
  for(const {t,pose} of replay.reverse())assert.deepEqual(flight.sample(t),pose)
})

test('A fast prototype and slow wet rally build can fly the same line without jumps or clipping',()=>{
  for(const clock of [makoPlan('arrow','tarmac',2,0,0),plan,makoPlan('dune','gravel',0,1,1)]){
    const flight=new MakoFlight(route.line,island,clock),hz=60
    const q={...flight.sample(0)}
    for(let i=1;i<=(flight.finish+6)*hz;i++){
      const t=i/hz,p=flight.sample(t)
      const v=Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)*hz
      const g=Math.hypot((p.vx-q.vx)*hz,(p.vy-q.vy)*hz+9.81,(p.vz-q.vz)*hz)/9.81
      assert.ok(Math.abs(v-(p.speed+q.speed)*.5)<.25&&p.speed<225&&g<10,'jet dynamics at '+t)
      assert.ok(p.gear>=0&&p.gear<=1&&p.power>=0&&p.power<=1&&Math.abs(p.bank)<1.53)
      if(t>flight.roll+3.4)for(const side of [-5.6,0,5.6]){
        const x=p.x+side*Math.cos(p.heading),z=p.z+side*Math.sin(p.heading)
        const top=Math.max(island.height(x,z),obstacles.at(x,z,2)?.top??0)
        assert.ok(p.y-top>10,'airspace clearance at '+t)
      }
      Object.assign(q,p)
    }
  }
})

test('Missing a transponder does not award a split, even after the aircraft finishes',()=>{
  const race=start(),me=race.player
  me.next=route.gates.findIndex(g=>g.s===makoSplits[0])
  const {s,heading,radius}=race.gate
  race.elapsed=plan.first-.004
  me.s=s-.16
  const p=sample(route.line,me.s,radius+2)
  me.car.reset(p.x,p.z,heading,island.ground,40)
  race.tick(throttle)
  assert.equal(race.gate.s,s)
  assert.equal(me.gateTimes.length,0)
  race.elapsed=plan.finish+1
  race.recover()
  race.tick(throttle)
  assert.ok(me.s<s)
  assert.equal(race.result,null)
  assert.equal(race.position,2)
  assert.deepEqual(race.mako,plan)
})

test('Session scores only physical transponder crossings, including close wins, ties and losses',()=>{
  const marks=[0,...makoSplits,route.length],clocks=[0,plan.first,plan.second,plan.finish]
  for(const margin of [-.02,0,.02]){
    const race=start(),me=race.player
    for(const [i,g] of route.gates.entries()){
      const j=marks.findIndex(s=>s>=g.s)
      const u=(g.s-marks[j-1])/(marks[j]-marks[j-1])
      const t=clocks[j-1]+u*(clocks[j]-clocks[j-1])
      // Start 4 ms before the beam at 40 m/s and let a real physics tick
      // decide. A tie is a win to the displayed millisecond.
      race.elapsed=t+margin-.004
      me.s=g.s-.16
      me.car.reset(g.x-.16*Math.sin(g.heading),g.z+.16*Math.cos(g.heading),g.heading,island.ground,40)
      assert.equal(race.result,null)
      race.tick(throttle)
      assert.equal(me.next,i+1)
      if(g.s!==marks[j]||g.finish)assert.equal(race.checkpointDelta,null)
      else assert.ok(Math.abs(race.checkpointDelta!-margin)<.0005)
    }
    assert.equal(race.result?.place,margin>0?2:1)
    assert.equal(race.position,margin>0?2:1)
    assert.ok(Math.abs(me.finish-plan.finish-margin)<.0005)
  }
})

test('a stock GT closes on the rolling Mako before it accelerates clear for takeoff',()=>{
  const race=start(),flight=new MakoFlight(route.line,island,race.mako!)
  const launch={...throttle,stability:.44,steerResponse:1}
  while(race.grid)race.tick({...launch,throttle:0})
  const car=race.player.car
  let nearest=Infinity,atFive=Infinity
  while(race.elapsed<flight.roll){
    const jet=flight.sample(race.elapsed)
    const lead=airfield.uv(car.x,car.z).u-airfield.uv(jet.x,jet.z).u
    nearest=Math.min(nearest,lead)
    if(race.elapsed<5)atFive=lead
    race.tick(launch)
  }
  assert.ok(nearest>24&&nearest<33.5,'closes from 34 m without losing the jet from view')
  assert.ok(atFive>nearest&&atFive<48,'still close at five seconds')
  const lift=flight.sample(flight.roll)
  assert.ok(airfield.uv(car.x,car.z).u-airfield.uv(lift.x,lift.z).u>100)
  assert.ok(Math.abs(airfield.uv(lift.x,lift.z).u-43)<.01&&Math.abs(lift.speed-78)<.01)
  assert.ok(flight.sample(.7).power<.85&&flight.sample(3.5).power===1)
  assert.ok(flight.sample(1).speed<5&&flight.sample(4).speed>22)
})
