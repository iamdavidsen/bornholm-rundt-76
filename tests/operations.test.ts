import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {distSq,angle} from '../src/math'
import {Car,FIXED_DT} from '../src/drive/physics'
import {Campaign} from '../src/front/gameplay'
import {still,fronts,flying,armour,range,seatHealth,type Orders} from '../src/front/sides'
import {aircraftId} from '../src/front/flights'
import {intercept,target} from '../src/front/ballistics'
import {net,island,obstacles} from './defence-terrain'

const newBattle=()=>new Campaign(island,net,obstacles,new Car('rs'))
const input=(patch:Partial<Orders>={})=>({...still(),...patch})
const run=(s:Campaign,seconds:number,patch?:Partial<Orders>)=>{
  const a=input(patch)
  for(let i=0;i<Math.round(seconds/FIXED_DT);i++)s.tick(a)
}

for(const side of ['human','alien'] as const){
  test(side+' can deploy across the map, give a squad orders and keep each vehicle independent',()=>{
    for(const ride of fronts[side]){
      const s=newBattle()
      const p=s.p
      s.deploy({side,ride,kit:'line'})
      assert.equal(p.ride,ride)
      assert.equal(p.side,side)
      assert.equal(p.hp,ride==='foot'?p.standing:seatHealth[ride])
      assert.equal(s.war.points.length,13)
      assert.ok(s.war.units.some(u=>u.hp>0&&u.side!==side&&distSq(p,u)<(flying(ride)?970:195)**2))
      assert.ok(s.order)
      assert.ok(s.command(s.order.id))
      assert.equal(s.war.command?.side,side)
      const from={x:p.x,z:p.z}
      run(s,1.42,{forward:1,sprint:true})
      assert.ok(distSq(p,from)>1.3,ride+' should move')
      assert.equal(s.car.body,'rs')
      assert.ok(Number.isFinite(p.x+p.y+p.z+p.vy+p.heading+p.roll+p.pitch))
      if(ride==='foot')assert.equal(s.weapons.weapon,side==='human'?'rifle':'pulse')
      else if(armour(ride)){
        assert.equal(s.war.mounted?.side,side)
        assert.equal(s.war.mounted?.state,'mounted')
        const before=p.aimHeading
        run(s,.3,{side:1})
        assert.ok(Math.abs(angle(p.heading-before))>.05)
      }
    }
  })
}
test('loadouts, slot changes, recoil and held fire consume the correct magazine at 120 Hz',()=>{
  const s=newBattle()
  s.deploy({side:'human',ride:'foot',point:2,kit:'line'})
  run(s,.42)
  assert.equal(s.weapons.mag.loaded,30)
  run(s,.96,{fire:true,aim:true})
  const fired=s.weapons.shotCount
  assert.ok(fired>=10&&fired<=11)
  assert.equal(s.weapons.mag.loaded,30-fired)
  assert.equal(s.p.invulnerable,false)
  assert.ok(s.weapons.kick>0)
  s.tick(input({reload:true}))
  assert.ok(s.weapons.loading)
  s.tick(input({slot:2}))
  assert.equal(s.weapons.weapon,'launcher')
  assert.equal(s.weapons.loading,0)
  run(s,.49)
  s.tick(input({fire:true}))
  assert.equal(s.ball.rounds[0].kind,'launcher')
  assert.equal(s.weapons.mag.loaded,0)
  s.tick(input({slot:0}))
  run(s,.4)
  assert.equal(s.weapons.mag.loaded,30-fired)
  s.tick(input({grenade:true}))
  assert.ok(s.ball.rounds.some(r=>r.kind==='grenade'))
  assert.equal(s.weapons.grenades,1)
  run(s,2.51)
  assert.ok(!s.ball.rounds.some(r=>r.kind==='grenade'))
  s.tick(input({reload:true}))
  run(s,2)
  assert.equal(s.weapons.mag.loaded,30)
})
test('exiting an occupied tracked vehicle leaves a tangible hull and preserves both health pools',()=>{
  const s=newBattle()
  s.deploy({side:'human',ride:'tank',point:3,kit:'recon'})
  const u=s.war.mounted!
  s.p.protect(0)
  s.p.hurt(s.time,102)
  s.tick(input({use:true}))
  assert.equal(s.p.ride,'foot')
  assert.equal(s.p.hp,100)
  assert.equal(s.war.mounted?.id,undefined)
  assert.equal(u.hp,seatHealth.tank-102)
  assert.ok(distSq(u,s.p)>4)
  run(s,.36)
  s.tick(input({use:true}))
  assert.equal(s.p.ride,'tank')
  assert.equal(s.p.hp,seatHealth.tank-102)
  assert.equal(s.war.mounted?.id,u.id)
})
test('aerial proxies are team aware, award kills once, and disappear after a life ends',()=>{
  const s=newBattle()
  s.deploy({side:'alien',kit:'line',ride:'fighter',entry:'portal'})
  const friend=s.war.extra.find(q=>q.side==='alien'&&q.airborne)!
  const enemy=s.war.extra.find(q=>q.side==='human'&&q.airborne)!
  assert.equal(s.war.hit(friend.id,1000,'missile'),0)
  s.war.hit(enemy.id,1000,'missile')
  s.tick(input())
  assert.equal(s.air.aircraft[enemy.id-aircraftId].active,false)
  assert.equal(s.stats.air,1)
  assert.equal(target(s.war,enemy.id),undefined)
  assert.equal(s.war.hit(enemy.id,1000,'missile'),0)
  s.tick(input({use:true}))
  assert.equal(s.p.ride,'foot')
  assert.ok(s.p.glide)
  assert.equal(s.air.pilot,undefined)
  const y=s.p.y
  run(s,1.6)
  assert.ok(s.p.y<y&&s.p.y>y-15)
})
test('the catapult and runway hand control to the real pilot and keep the deck or ground clear',()=>{
  for(const entry of ['ronne','deck'] as const){
    const s=newBattle()
    s.deploy({side:'human',kit:'line',ride:'jet',entry})
    assert.ok(s.air.rolling)
    const p=s.p,h=p.heading
    assert.ok(Math.abs(s.air.gear-1)<.01)
    const start={x:p.x,z:p.z}
    s.tick(input())
    assert.ok(distSq(p,start)<1)
    assert.equal(s.air.pilot?.origin,entry)
    run(s,entry==='deck'?5.4:11.5)
    assert.equal(s.air.pilot?.phase,'combat')
    assert.ok(!s.air.rolling)
    assert.equal(s.air.gear,0)
    assert.ok(s.air.agl>10)
    run(s,.49,{side:-1,sprint:true})
    assert.ok(angle(p.heading-h)<-.1)
    assert.ok(s.air.boost<1)
  }
})
test('checkpoint preserves ground control and scores across a side change without mounting the old body',()=>{
  const s=newBattle()
  s.deploy({side:'alien',kit:'breach',ride:'skimmer'})
  run(s,4.7,{fire:true})
  const id=s.war.mounted!.id
  const pack=s.checkpoint()
  assert.equal(s.war.mounted?.id,id)
  assert.equal(pack.battle.mounted,-1)
  const resumed=newBattle()
  assert.ok(!resumed.restore({version:1}))
  assert.ok(!resumed.restore({...pack,plan:{...pack.plan,side:'human'}}))
  assert.ok(resumed.restore(JSON.parse(JSON.stringify(pack))))
  assert.equal(resumed.time,s.time)
  assert.deepEqual(resumed.war.score,{winner:undefined,...s.war.score})
  assert.deepEqual(resumed.plan,{point:undefined,entry:undefined,...s.plan})
  assert.equal(resumed.war.units[id].state,'parked')
  resumed.deploy({side:'human',kit:'recon',ride:'foot'})
  assert.equal(resumed.p.side,'human')
  assert.equal(resumed.weapons.weapon,'marksman')
  assert.equal(resumed.war.mounted,undefined)
  assert.ok(!resumed.restore(pack))
})
test('intercept is a positive crossing time including for a target faster than the shot',()=>{
  const origin={x:0,y:50,z:0}
  const t={id:1,epoch:1,radius:5,airborne:true,x:260,y:60,z:0,vx:-75,vy:1,vz:48}
  for(const speed of [78,255,500,700]){
    const p=intercept(origin,t,speed)
    const seconds=range(t,p)/Math.hypot(t.vx,t.vy,t.vz)
    assert.ok(Math.abs(range(p,origin)-speed*seconds)<1e-6)
  }
})

test('seat changes preserve turret aim, cooldown, stock and the hull identity',()=>{
  const s=newBattle()
  s.deploy({side:'human',ride:'aa',point:3,kit:'line'})
  const start=s.p.aimHeading
  run(s,.12)
  assert.ok(Math.abs(angle(s.p.aimHeading-start))<.001)
  s.tick(input({fire:true,jump:true}))
  const stock=s.turret.stock
  assert.ok(stock<s.turret.profile.mag)
  assert.equal(s.turret.missiles,1)
  s.tick(input({use:true}))
  assert.equal(s.p.ride,'foot')
  s.tick(input({use:true}))
  assert.equal(s.p.ride,'foot')
  run(s,.42)
  s.tick(input({use:true}))
  assert.equal(s.p.ride,'aa')
  assert.equal(s.turret.stock,stock)
  assert.equal(s.turret.missiles,1)
  assert.ok(s.turret.refill>0)
  assert.ok(!s.p.invulnerable)
})

test('the parked rally car blocks the body even without a render frame',()=>{
  const s=newBattle()
  s.deploy({side:'alien',kit:'line',ride:'foot'})
  assert.ok(s.road.hasCar)
  const {p,car}=s,h=car.heading
  p.x=car.x+Math.cos(h)*(car.spec.width*.5+.115)
  p.z=car.z+Math.sin(h)*(car.spec.width*.5+.115)
  p.y=car.y
  s.road.separateCar(p)
  assert.ok(Math.sqrt(distSq(p,car))>=car.spec.width*.5+.32)
})

for(const side of ['human','alien'] as const){
  test(side+' can steer, dive, slow down and land after an airdrop',()=>{
    const s=newBattle()
    const point=side==='human'?3:10
    s.deploy({side,kit:'line',ride:'foot',point,airdrop:true})
    const {p}=s
    assert.ok(p.glide&&p.airborne&&p.y-island.height(p.x,p.z)>115)
    assert.equal(s.near,undefined)
    const saved=s.checkpoint(),resumed=newBattle()
    assert.ok(resumed.restore(saved))
    assert.equal(resumed.plan.airdrop,true)
    assert.ok(!newBattle().restore({...saved,plan:{...saved.plan,airdrop:3}}))
    run(s,.9,{forward:-1})
    assert.ok(p.speed<3&&p.vy>-6)
    const h=p.heading
    run(s,.8,{side:1})
    assert.ok(p.vx*Math.cos(h)+p.vz*Math.sin(h)>6)
    run(s,2.1,{forward:1,sprint:true})
    assert.ok(p.speed>22&&p.vy<-20&&p.dive>.93)
    // Keep an unrelated ground fight from interrupting the landing.
    p.protect(20)
    const start=s.time
    while(p.glide&&s.time<start+12)s.tick(input({forward:1,sprint:true}))
    assert.ok(p.living&&!p.glide&&!p.airborne)
    assert.ok(p.land<.55,'the canopy should round out before impact')
    assert.ok(p.swim||Math.abs(p.y-island.height(p.x,p.z))<.2)
    s.deploy({side,ride:'foot',kit:'line',point})
    assert.ok(!p.glide&&!p.airborne&&!p.dive)
  })
}

test('holding a dive tracks the landing marker without changing the map clock',()=>{
  const s=newBattle()
  s.deploy({side:'human',ride:'foot',point:3,kit:'line',airdrop:true})
  const a=input({forward:1,sprint:true})
  s.p.protect(20)
  s.tick(a)
  assert.ok(s.time<.02)
  const aim=s.landing!
  assert.ok(aim&&aim.seconds>5&&aim.seconds<11)
  assert.equal(aim.water,false)
  for(let i=0;i<1440&&s.p.glide;i++)s.tick(a)
  assert.equal(s.p.swim,aim.water)
  assert.ok(Math.abs(s.time-aim.seconds)<.15)
  assert.ok(distSq(s.p,aim)<1)
  assert.equal(s.landing,undefined)
})

test('aim speed follows the equipped optic, including after a weapon swap',()=>{
  function turn(kit:'line'|'recon',slot:number){
    const s=newBattle()
    s.deploy({side:'human',ride:'foot',point:3,kit})
    s.tick(input({slot}))
    run(s,.56,{aim:true})
    const before=s.p.aimHeading
    s.tick(input({aim:true,yaw:.25}))
    return Math.abs(angle(s.p.aimHeading-before))
  }
  assert.ok(turn('recon',0)<turn('line',0)*.5)
  for(const slot of [1,2])assert.ok(Math.abs(turn('recon',slot)-turn('line',slot))<1e-6)
})

test('empty Q brings help here even if a town is on the skyline, while the map can send allies across the island',()=>{
  for(const side of ['human','alien'] as const){
    const c=newBattle()
    c.deploy({side,ride:'foot',point:6,kit:'line'})
    const p=c.p
    const far=c.war.points[side==='human'?12:0]
    assert.ok(distSq(p,far)>2000**2)
    p.heading=p.aimHeading=Math.atan2(far.x-p.x,p.z-far.z)
    p.aimPitch=.18
    c.tick(input({ping:true}))
    assert.equal(c.war.command?.mode,'assist')
    assert.equal(c.war.command?.point,-1)
    assert.notEqual(c.order?.id,far.id)
    assert.ok(c.nextCommand>0)
    assert.ok(c.command(far.id),'a deliberate map order can replace a quick call while paused')
    assert.equal(c.war.command?.goal,far.id)
    assert.equal(c.war.command?.point,side==='human'?7:5)
    assert.equal(c.war.command?.mode,'advance')
  }
})

test('Q can reinforce the current nearby sector, and cannot accidentally redirect that squad on a double tap',()=>{
  const c=newBattle()
  c.deploy({side:'human',ride:'foot',point:5,kit:'line'})
  const p=c.p,q=c.order!
  p.heading=p.aimHeading=Math.atan2(q.x-p.x,p.z-q.z)
  p.aimPitch=Math.atan2(q.y+4-p.eye.y,Math.sqrt(distSq(q,p)))
  assert.equal(c.quickPost,q)
  c.tick(input({ping:true}))
  assert.equal(c.war.command?.point,q.id)
  assert.equal(c.war.command?.mode,'advance')
  p.aimPitch=-.85
  c.tick(input({ping:true}))
  assert.equal(c.war.command?.point,q.id)
})
