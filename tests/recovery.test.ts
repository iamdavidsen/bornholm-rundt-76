import {test} from 'node:test'
import assert from 'node:assert/strict'
import {angle,clamp} from '../src/math'
import {FIXED_DT as dt} from '../src/drive/spec'
import {Campaign} from '../src/front/gameplay'
import {range,still} from '../src/front/sides'
import {localPoint,stations} from '../src/race/airspace'
import {airfield} from '../src/world/airfield'
import {carrier,deckHeight,parked,shipMark} from '../src/world/flotilla'
import {net,island,obstacles} from './defence-terrain'

function deploy(entry:'ronne'|'deck'|'front'|'portal'){
  const c=new Campaign(island,net,obstacles)
  const alien=entry==='portal'
  c.deploy({side:alien?'alien':'human',kit:'line',ride:alien?'fighter':'jet',entry})
  return c
}

for(const base of ['ronne','deck'] as const){
  test(base+' launch, hand-flown circuit, coupled final and relaunch stay continuous',()=>{
    const c=deploy(base),{air,p}=c,r=air.recovery
    // From spawn, follow only the current HUD cue at 10 Hz. The pilot
    // cannot see a hidden waypoint or pre-plan when to turn onto final.
    const a=still()
    let turns=0,pitch=0,passed=false,armed=false,relaunch=false,landed=false,complete=false
    let launch=0,nearest=Infinity
    for(let i=0;i<80/dt&&p.living;i++){
      a.grenade=!armed&&!air.rolling
      if(a.grenade)armed=true
      a.forward=r.phase==='ready'?1:0
      a.counter=air.danger>0&&!air.flare
      if(r.phase==='armed'){
        assert.equal(r.site,base)
        if(r.aligning)passed=true
        if(passed){
          assert.equal(r.x,r.touchdown.x)
          assert.equal(r.z,r.touchdown.z)
        }
        const x=r.x-p.x,z=p.z-r.z,d=Math.hypot(x,z)
        const y=r.y+(r.aligning?0:Math.min(70,d*.06))
        if(i%12===0){
          turns=clamp(angle(Math.atan2(x,z)-p.heading-air.headingError)*.96,-.38,.38)/12
          pitch=clamp(Math.atan2(y-p.y,d)-p.pitch-air.pitchError,-.28,.28)/12
        }
        a.yaw=turns;a.pitch=pitch
      }else a.yaw=a.pitch=0
      const x=p.x,y=p.y,z=p.z,heading=p.heading
      c.tick(a)
      assert.ok(Math.hypot(p.x-x,p.y-y,p.z-z)<1.02,'unexpected position change')
      assert.ok(Math.abs(angle(heading-p.heading))<.035,'unexpected heading change')
      if(r.phase==='final'){
        assert.ok(!air.canFire&&air.canEject)
        assert.ok(r.altitude>=1.9)
      }
      if(r.phase==='rollout'){
        assert.ok(!air.canEject&&!air.canFire&&!p.airborne)
        assert.equal(air.gear,1)
        if(!landed)assert.ok(Math.hypot(r.touchdown.x-p.x,r.touchdown.z-p.z)<.01)
        landed=true
        if(base==='deck'){
          assert.ok(Math.abs(p.y-deckHeight-stations.deck.stand)<.01)
          for(const o of parked)if(o!==parked[7]&&o!==parked[8])nearest=Math.min(nearest,range(o,p))
        }
      }
      if(r.phase==='ready'){
        assert.ok(landed)
        assert.equal(p.hp,p.maxHp)
        assert.equal(air.speed,0);assert.equal(air.boost,1)
        if(base==='deck')assert.ok(Math.hypot(p.x-stations.deck.x,p.z-stations.deck.z)<.01)
        else assert.ok(Math.abs(airfield.uv(p.x,p.z).v-airfield.center)<.01)
        launch=p.heading
      }
      if(r.phase==='lift')relaunch=true
      if(relaunch&&r.phase==='flight'){
        assert.ok(Math.abs(angle(p.heading-launch))<.01)
        assert.ok(p.airborne&&air.canFire&&air.canEject&&air.speed>90)
        complete=true
        break
      }
    }
    assert.ok(passed&&complete,'guidance handoff and return circuit completed')
    if(base==='deck')assert.ok(nearest>13,'clear of parked aircraft during taxi')
    else assert.ok(Math.abs(angle(launch-airfield.strip.heading))>3,'landed on the reciprocal runway')
  })
}

function approach(distance:number,yaw=0,speed=90){
  const c=deploy('front'),f=c.air.pilot!
  const t=shipMark(carrier,-7.2,-112,deckHeight,8.5)
  Object.assign(f,localPoint(t,t.heading,0,-distance,1.947+distance*.143))
  f.moving(speed,t.heading+yaw,-.12)
  return c
}
test('the entry cue hands off to the deck without coupling a fast pass, then resets on go-around',()=>{
  const c=approach(668,0,168),{air}=c,r=air.recovery
  const a=still()
  a.forward=1;a.grenade=true
  c.tick(a)
  assert.ok(r.aligning&&r.distance>650)
  a.grenade=false
  for(let n=0;n<4/dt&&r.aligning;n++){
    c.tick(a)
    assert.equal(r.phase,'armed')
  }
  assert.equal(r.hint,'Go around')
  assert.ok(!r.aligning&&r.distance>440)
  assert.ok(air.canFire&&air.canEject)
})
test('a slow pass with thrust held asks the pilot to release it before coupling',()=>{
  const c=approach(530,0,81),r=c.air.recovery
  c.tick({...still(),grenade:true,forward:1})
  assert.equal(r.phase,'armed')
  assert.equal(r.hint,'Release thrust')
  c.tick(still())
  assert.equal(r.phase,'final')
})
test('bad passes remain under manual control and G does not spend the decoy',()=>{
  for(const [d,angle,v] of [[90,0,85],[340,1.18,89],[450,0,173]]){
    const c=approach(d,angle,v),{air}=c
    const f=air.pilot!,start={x:f.x,y:f.y,z:f.z}
    c.tick({...still(),grenade:true})
    assert.equal(air.recovery.phase,'armed')
    assert.ok(air.recovery.hint&&range(start,f)<1)
    assert.equal(air.flare,0)
    c.tick({...still(),grenade:true})
    assert.equal(air.recovery.phase,'flight')
  }
})
test('a steep carrier dive cannot couple through the stern even inside the entry window',()=>{
  const c=approach(258,-.336,106),{air}=c,f=air.pilot!
  f.y-=23
  f.moving(106,f.heading,-.348)
  c.tick({...still(),grenade:true})
  assert.equal(air.recovery.phase,'armed')
  assert.equal(air.recovery.hint,'Below glide')
  assert.ok(air.canFire&&air.canEject)
})
test('throttle or gear cancels a coupled approach and E still ejects in flight',()=>{
  for(const change of [{forward:1},{grenade:true},{use:true}]){
    const c=approach(375),{air,p}=c
    c.tick({...still(),grenade:true})
    assert.equal(air.recovery.phase,'final')
    const before={x:p.x,y:p.y,z:p.z}
    c.tick({...still(),...change})
    assert.equal(air.recovery.phase,'flight')
    if(change.use)assert.ok(p.glide&&!air.pilot&&!air.parked)
    else assert.ok(air.canFire&&range(before,p)<1)
  }
})
test('a late hit can destroy a landing aircraft without leaving the next pilot coupled',()=>{
  const c=approach(360),{air,p}=c
  c.tick({...still(),grenade:true})
  p.protect(0)
  c.war.hit(-1,p.maxHp,'pulse',10009)
  c.tick(still())
  assert.ok(!p.living)
  c.deploy({kit:'line',ride:'jet',entry:'front',side:'human'})
  assert.ok(!air.parked&&air.canFire&&air.canEject)
  assert.equal(air.recovery.phase,'flight')
})
test('Talon hover can strafe clear of woodland and land without a gate or an airstrip',()=>{
  const c=deploy('portal'),{p,air}=c,r=air.recovery
  const a=still();a.forward=-1
  let shifted=false,descended=false
  for(let i=0;i<30/dt&&p.living;i++){
    a.grenade=i===Math.round(1/dt)
    if(a.grenade){
      // The portal now faces the live front. Use a fixed treeline for
      // the hover test so a clear launch lane cannot skip the side cue.
      const f=air.pilot!
      f.x=4673;f.z=4716;f.heading=-2.275;f.moving(0,0)
    }
    a.side=r.hint==='Clear land left'?-1:r.hint==='Clear land right'?1:0
    a.counter=air.danger>0&&!air.flare
    if(a.side)shifted=true
    c.tick(a)
    if(r.phase==='descent')descended=true
    if(r.phase==='ready')break
  }
  assert.equal(r.phase,'ready')
  assert.ok(shifted&&descended&&r.grounded)
  assert.equal(r.site,'ground')
  assert.ok(p.y-island.height(p.x,p.z)>2.1&&!p.airborne)
})
test('Talon refuses to settle on water or an occupied roof, and throttle releases hover',()=>{
  for(const q of [{x:510,z:510},airfield.pos(-151,-91)]){
    const c=deploy('portal'),{air,p}=c,f=air.pilot!
    f.x=q.x;f.z=q.z;f.y=60;f.moving(0,0)
    const a=still();a.forward=-1
    for(let i=0;i<4.2/dt;i++){
      a.grenade=i===0;c.tick(a)
    }
    assert.ok(p.living&&p.airborne)
    assert.equal(air.recovery.phase,'hover')
    assert.ok(air.recovery.altitude>10)
    c.tick({...still(),forward:1})
    assert.equal(air.recovery.phase,'flight')
  }
})
test('returning through an ageing gateway holds it open, recharges, and launches outwards',()=>{
  const c=deploy('portal'),{air,p}=c,g=air.gate,f=air.pilot!
  Object.assign(f,localPoint(g,g.heading,12,-141,8))
  f.moving(84,g.heading,-.06);g.age=11
  const serial=g.serial
  p.hp=118;air.boost=.15
  for(let i=0;i<8/dt&&p.living;i++){
    const h=f.heading
    c.tick({...still(),grenade:i===0})
    assert.ok(!g.closing&&g.serial===serial)
    assert.ok(Math.abs(angle(h-f.heading))<.03)
    if(air.recovery.phase==='ready')break
  }
  assert.equal(air.recovery.phase,'ready')
  assert.equal(air.recovery.site,'portal')
  assert.equal(p.hp,p.maxHp);assert.equal(air.boost,1)
  assert.ok(!air.park()&&p.airborne&&air.canEject)
  const a=still();a.forward=1
  for(let i=0;i<1.6/dt;i++)c.tick(a)
  assert.ok(air.canFire&&p.airborne&&range(f,g)>65)
  assert.equal(air.recovery.phase,'flight')
})
