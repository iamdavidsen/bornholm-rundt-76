import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Campaign} from '../src/front/gameplay'
import {angle,distSq} from '../src/math'
import {still,seatHealth,floorRig} from '../src/front/sides'
import {parkedJet} from '../src/front/apron'
import {clearDeck} from '../src/front/deck'
import {localPoint,stations} from '../src/race/airspace'
import {FIXED_DT} from '../src/drive/spec'
import {net,island,obstacles} from './defence-terrain'

const deck={side:'human',ride:'foot',entry:'deck',kit:'line'} as const
const use={...still(),use:true}
const wait=still()
const run={...still(),forward:1,sprint:true}
const launch={...still(),forward:1}

for(const [i,plan] of [
  [0,{side:'human',point:3,ride:'foot',kit:'line'}],
  [1,deck],
  [2,{side:'alien',point:10,ride:'foot',kit:'line'}]
] as const){
  test(['Rønne','Carrier deck','Svaneke'][i]+' • walk, board in place, leave, reboard and launch',()=>{
    const c=new Campaign(island,net,obstacles)
    c.deploy(plan)
    const {p,apron,air,war}=c,f=apron.stands[i]
    assert.equal(p.ride,'foot')
    assert.ok(f.active&&f.available)
    assert.equal(war.extra.filter(v=>v.id===f.id).length,1)
    if(i===1){
      assert.ok(clearDeck(p))
      assert.equal(c.near?.id,parkedJet)
      assert.equal(war.trace(p.eye,f)?.target,f.id)
      const wing=war.trace(localPoint(f,f.heading,10,-2.5,0),localPoint(f,f.heading,0,-2.5,0))
      assert.equal(wing?.target,f.id)
      assert.ok(wing.distance<4.2)
    }
    const a={...run}
    for(let n=0;n<24/FIXED_DT&&distSq(p,f)>9.7**2;n++){
      a.yaw=angle(Math.atan2(f.x-p.x,p.z-f.z)-p.heading)
      c.tick(a)
    }
    for(let n=0;n<16;n++)c.tick(wait)
    assert.equal(c.near?.id,parkedJet)
    assert.equal(c.near?.kind,f.kind)
    if(i===0){
      assert.ok(!war.drops.some(d=>d.side!==p.side&&distSq(d.destination,f)<135**2),
        'the operator approaching a friendly flight line must not summon a new hostile patrol')
      assert.equal(p.hp,p.maxHp)
    }
    // The stand and the reparked airframe can both catch stray fire.
    // Account only for real incoming impacts on this hull.
    let remaining=f.hp-21
    assert.equal(f.body.hit(21),false)
    assert.equal(f.hp,remaining)
    const transfer=(order:typeof wait)=>{
      const last=war.events.at(-1)?.id??0
      c.tick(order)
      for(const e of war.events)if(e.id>last&&e.kind==='hit'&&
        (e.target===parkedJet||e.target===-1&&air.pilot))remaining-=e.damage
    }
    const clock=air.time,serial=air.gate.serial
    transfer(use)
    assert.equal(air.gate.serial,serial)
    assert.ok(Math.abs(air.time-clock-FIXED_DT)<1e-8)
    assert.equal(p.ride,f.kind)
    assert.equal(p.hp,remaining)
    assert.equal(p.airborne,false)
    assert.equal(air.recovery.site,f.site)
    assert.equal(air.recovery.phase,'ready')
    assert.equal(air.pilot?.number,f.number)
    assert.equal(distSq(f,p),0)
    assert.equal(f.y,p.y)
    assert.ok(!f.active&&!war.extra.some(v=>v.id===f.id))
    for(let n=0;n<48;n++)transfer(wait)
    transfer(use)
    assert.equal(p.ride,'foot')
    assert.equal(air.parked?.number,f.number)
    assert.ok(!f.active&&war.extra.includes(apron.body))
    for(let n=0;n<48;n++)transfer(wait)
    transfer(use)
    assert.equal(p.hp,remaining)
    assert.equal(distSq(p,f),0)
    let peak=0
    const beforeLaunch=p.hp
    assert.ok(!p.invulnerable,'waiting in the seat gives no protection')
    for(let n=0;n<12/FIXED_DT&&!air.canFire;n++){
      const x=p.x,y=p.y,z=p.z
      c.tick(launch)
      if(!air.canFire){
        assert.ok(p.invulnerable)
        assert.equal(war.hit(-1,20,'rifle'),0)
        assert.equal(p.hp,beforeLaunch)
      }
      peak=Math.max(peak,Math.hypot(p.x-x,p.y-y,p.z-z))
    }
    assert.equal(air.recovery.phase,'flight')
    assert.ok(!p.invulnerable&&air.canFire,'vulnerable once the weapons and flight controls unlock')
    assert.ok(p.airborne&&p.living&&air.speed>75&&air.agl>12)
    assert.ok(peak<1,'physical takeoff without a position jump')
  })
}

test('the shore keeps ambient launches, the deck waits safely for a moving wing, and redeploy frees the lane',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy({side:'human',ride:'foot',kit:'line',point:0})
  const {p,air,apron}=c,f=apron.stands[1]
  assert.ok(f.available&&!f.active)
  for(let n=0;n<1.17/FIXED_DT;n++)c.tick(wait)
  const moving=air.aircraft.find(q=>q.origin==='deck'&&q.phase==='launch')
  assert.ok(moving)
  c.deploy(deck)
  assert.ok(!f.active&&clearDeck(p))
  assert.equal(apron.near(p),undefined)
  const {heading:h}=stations.deck
  for(let n=0;n<3/FIXED_DT&&!f.active;n++){
    const side:number=(p.x-moving.x)*Math.cos(h)+(p.z-moving.z)*Math.sin(h)
    assert.ok(side>7.5)
    c.tick(wait)
  }
  for(let n=0;n<16;n++)c.tick(wait)
  assert.ok(f.active&&p.hp===p.standing)
  assert.equal(c.near?.id,parkedJet)
  c.tick(use)
  for(let n=0;n<4.2/FIXED_DT;n++)c.tick(launch)
  assert.ok(p.airborne)
  c.deploy(deck)
  assert.ok(f.active&&!air.pilot&&!air.parked)
  assert.equal(c.near?.id,parkedJet)
  c.tick(use)
  assert.equal(air.recovery.phase,'ready')
})

test('the plane stops a rally car and can be approached after dismounting',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy({side:'human',point:3,ride:'car',kit:'line'})
  const {p,car,apron}=c,f=apron.stands[0]
  assert.ok(f.active)
  const at=localPoint(f,f.heading,0,21,0)
  car.reset(at.x,at.z,f.heading-Math.PI,island.ground)
  for(let n=0;n<3.2/FIXED_DT;n++)c.tick(launch)
  const along=(p.x-f.x)*Math.sin(f.heading)-(p.z-f.z)*Math.cos(f.heading)
  assert.ok(along>9.7&&along<10.4)
  c.tick(use)
  assert.equal(p.ride,'foot')
  for(let n=0;n<1.15/FIXED_DT&&c.near?.kind!=='jet';n++){
    c.tick({...launch,yaw:angle(Math.atan2(f.x-p.x,p.z-f.z)-p.heading)})
  }
  for(let n=0;n<48;n++)c.tick(wait)
  assert.equal(c.near?.kind,'jet')
  c.tick(use)
  assert.equal(p.ride,'jet')
})

test('a moving exit does not let the abandoned rally car coast under a parked aircraft',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy({side:'human',point:3,ride:'car',kit:'line'})
  const {p,car,apron,road}=c,f=apron.stands[0]
  const at=localPoint(f,f.heading,0,14,0)
  car.reset(at.x,at.z,f.heading-Math.PI,island.ground,13)
  c.tick(wait)
  c.tick(use)
  assert.equal(p.ride,'foot')
  assert.ok(road.hasCar)
  for(let n=0;n<2/FIXED_DT;n++){
    c.tick(wait)
    assert.ok(distSq(car,f)>9.7**2)
    assert.equal(distSq(road.parked,car),0)
  }
})

test('armoured vehicles of either faction stop at the nose and the crew can transfer on foot',()=>{
  for(const ride of ['tank','aa','skimmer'] as const){
    const c=new Campaign(island,net,obstacles),alien=ride==='skimmer'
    c.deploy({side:alien?'alien':'human',point:alien?10:3,ride,kit:'line'})
    const {p,apron}=c,f=apron.stands[alien?2:0]
    const at=localPoint(f,f.heading,0,22,0)
    p.stop({...at,y:island.height(at.x,at.z),heading:f.heading-Math.PI})
    for(let n=0;n<4/FIXED_DT;n++)c.tick(run)
    const separation=(f.body.box!.length+floorRig[ride].length)/2
    assert.ok(Math.abs(Math.sqrt(distSq(p,f))-separation)<.05)
    c.tick(use)
    assert.equal(p.ride,'foot')
    for(let n=0;n<2/FIXED_DT;n++)c.tick({...run,yaw:angle(Math.atan2(f.x-p.x,p.z-f.z)-p.heading)})
    c.tick(use)
    assert.equal(p.ride,f.kind)
  }
})

test('destroyed and opposing stands cannot be boarded, and a fresh deck deployment restores the catapult',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy(deck)
  const {p,air,apron}=c,f=apron.stands[1]
  assert.equal(f.body.hit(600),true)
  c.tick(use)
  assert.ok(!air.pilot&&!f.active&&!f.available)
  c.deploy(deck)
  assert.ok(f.active&&f.hp===seatHealth.jet)
  c.deploy({side:'alien',ride:'foot',kit:'line',point:10})
  p.stop(apron.deckSpawn())
  c.tick(use)
  assert.equal(p.ride,'foot')
  assert.ok(!air.pilot&&!f.available&&!f.active)
})

test('boarding with forward held carries the input into the launch roll',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy(deck)
  c.tick({...run,use:true})
  assert.equal(c.p.ride,'jet')
  assert.ok(c.air.rolling)
  assert.equal(c.air.recovery.phase,'lift')
  assert.equal(c.air.stats.deck,1)
  assert.ok(!c.air.canEject)
})
