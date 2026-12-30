import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {angle,distSq} from '../src/math'
import {Car,FIXED_DT} from '../src/drive/physics'
import {sample} from '../src/race/line'
import {Battle} from '../src/front/battle'
import type {VehicleKind} from '../src/front/battleTypes'
import {member} from '../src/front/combat'
import {roll} from '../src/front/movement'
import {Operator} from '../src/front/operator'
import {still,type Orders} from '../src/front/sides'
import {Transport} from '../src/front/transport'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {net,island,obstacles} from './defence-terrain'

/** Drive the production hull controller on the runway without AI fire. */
function runway(kind:VehicleKind){
  const walls=new Obstacles(),war=new Battle(island,net,walls)
  const p=new Operator(),road=new Transport(island,net,walls,new Car())
  const {x,z,heading}=airfield.strip
  p.deploy(kind==='skimmer'?'alien':'human','line',{x,z,heading,y:island.height(x,z)})
  war.units.length=0
  war.update(0,p)
  assert.ok(road.mount(p,war,war.spawnVehicle(kind,p.side,p).id))
  const run=(seconds:number,patch:Partial<Orders>)=>{
    const orders={...still(),...patch}
    for(let i=0;i<Math.round(seconds/FIXED_DT);i++){
      road.track(p,orders,war,FIXED_DT)
      war.time+=FIXED_DT
    }
  }
  const speed=()=>p.vx*Math.sin(p.heading)-p.vz*Math.cos(p.heading)
  return {p,war,run,speed,heading}
}

for(const kind of ['tank','aa','skimmer'] as const){
  test(kind+' keeps steering the way it travels through braking, reverse and coasting',()=>{
    const {p,run,speed,heading}=runway(kind)
    run(2.4,{forward:1})
    run(.5,{side:1,forward:-1})
    assert.ok(speed()>9&&angle(p.heading-heading)>.18)
    run(3,{forward:-1})
    const reverse=p.heading
    run(.4,{side:1})
    assert.ok(speed()<-6&&angle(p.heading-reverse)<-.2)
    run(3,{})
    const rest=p.heading
    run(.6,{side:1})
    assert.ok(angle(p.heading-rest)>.3)
    assert.ok(Math.abs(angle(p.aimHeading-heading))<.001,'turret stays on the original sight line')
  })

  test(kind+' registers one hard nose impact with a stationary enemy hull and rebounds',()=>{
    const {p,war,run,speed,heading}=runway(kind)
    run(2.4,{forward:1})
    const u=war.spawnVehicle(kind==='skimmer'?'tank':'skimmer',p.side==='alien'?'human':'alien',{
      x:p.x+Math.sin(heading)*13,y:p.y,z:p.z-Math.cos(heading)*13,heading:heading+Math.PI
    })
    for(let i=0;i<60&&u.hp===u.maxHp;i++)run(FIXED_DT,{forward:1})
    assert.ok(u.maxHp-u.hp>25&&u.maxHp-u.hp<75)
    assert.ok(speed()<-.5&&speed()>-3.2)
    run(1.7,{forward:1})
    assert.equal(war.events.filter(e=>e.kind==='hit'&&e.weapon==='ram').length,1)
  })

  test(kind+' follows steering until manual aim, then waits for clear forward driving',()=>{
    const {p,war,run,heading}=runway(kind)
    run(2,{forward:1,side:1})
    assert.ok(Math.abs(angle(p.heading-heading))>1.3)
    assert.ok(Math.abs(angle(p.aimHeading-p.heading))<.035)
    run(.4,{forward:1,yaw:.012,pitch:.003})
    const sight=p.aimHeading,pitch=p.aimPitch
    run(1.4,{forward:1,side:-1})
    assert.ok(Math.abs(angle(p.aimHeading-sight))<.001)
    assert.ok(Math.abs(p.aimPitch-pitch)<.001)
    run(2,{forward:1,aim:true})
    const threat=member(war.units.length,'rifle',p.side==='human'?'alien':'human',-1)
    Object.assign(threat,{hp:100,state:'aiming',target:-1})
    war.units.push(threat)
    run(2,{forward:1})
    assert.ok(Math.abs(angle(p.aimHeading-sight))<.001)
    threat.target=-2
    run(1.5,{forward:1})
    assert.ok(Math.abs(angle(p.aimHeading-sight))<.001)
    run(.2,{forward:1})
    assert.ok(Math.abs(angle(p.aimHeading-sight))<.2,'no snap on return')
    run(2.9,{forward:1})
    assert.ok(Math.abs(angle(p.aimHeading-p.heading))<.06)
    assert.ok(Math.abs(p.aimPitch)<.01)
  })
}

test('opposing Guard tanks clear the shared road northeast of Almindingen',()=>{
  const {land}=new Battle(island,net,obstacles)
  const east=land.path(6,10,4),west=land.path(9,6,5)
  // Two real poses from a blocked column, with the original 1.9 m offset.
  for(const dt of [1/60,1/20,7/60]){
    const a=member(27,'tank','human',8),b=member(51,'tank','human',14)
    Object.assign(a,{x:4542.65,z:4790.44,heading:32.12*Math.PI/180,routeS:546.05})
    Object.assign(b,{x:4543.83,z:4781.37,heading:211.77*Math.PI/180,routeS:1068.14})
    const pair=[a,b]
    for(const u of pair){u.hp=u.maxHp;u.state='idle'}
    for(let time=0;time<12;time+=dt){
      const before=pair.map(u=>({x:u.x,z:u.z}))
      roll(land,pair,undefined,a,east,time,dt,false)
      roll(land,pair,undefined,b,west,time,dt,false)
      for(const [i,u] of pair.entries()){
        assert.ok(distSq(before[i],u)<(22.01*dt)**2)
        assert.ok(land.fits(u,u.kind,u.heading))
      }
      assert.ok(distSq(a,b)>3.8**2)
    }
    assert.ok(a.routeS>600&&b.routeS>1120)
  }
})

test('sliding along an enemy hull or hitting a friendly does not deal ram damage',()=>{
  for(const scrape of [true,false]){
    const {p,war,run,heading}=runway('tank')
    run(2.4,{forward:1})
    const across=scrape?3.56:0,ahead=scrape?0:12
    const u=war.spawnVehicle('skimmer',scrape?'alien':'human',{
      x:p.x+Math.sin(heading)*ahead+Math.cos(heading)*across,y:p.y,
      z:p.z-Math.cos(heading)*ahead+Math.sin(heading)*across,heading
    })
    run(1.1,{forward:1})
    assert.equal(u.hp,u.maxHp)
    if(scrape)assert.ok(p.speed>17,'side contact preserves speed along the wall')
    else assert.ok(p.speed<2,'a friendly hull still blocks the driver')
  }
})

test('an offset waypoint inside the AA hull does not trap it in a turn',()=>{
  const {land}=new Battle(island,net,obstacles),road=land.path(9,5,8),dt=7/60
  const u=member(31,'aa','human',9)
  Object.assign(u,{x:4057.0671,z:3455.0033,heading:-.7889,routeS:956.4718,
    hp:u.maxHp,state:'moving',divertX:2.57,divertZ:975})
  for(let t=0;t<20&&u.routeS<1000;t+=dt){
    roll(land,[u],undefined,u,road,t,dt,false)
    assert.ok(land.fits(u,u.kind,u.heading))
  }
  assert.ok(u.routeS>=1000)
})

test('one tank yields at the Rø to Østerlars hairpin and both keep their routes',()=>{
  const {land}=new Battle(island,net,obstacles),dt=7/60
  const paths=[land.path(5,9),land.path(9,5)]
  const start=paths[0].at(-1)!.s*.5-31
  const pair=paths.map((path,i)=>{
    const u=member(27+24*i,'tank','human',8+i)
    return Object.assign(u,sample(path,start,1.9),{hp:u.maxHp,state:'moving' as const,pace:17,routeS:start})
  })
  for(let t=0;t<30;t+=dt){
    for(const [i,u] of pair.entries()){
      roll(land,pair,undefined,u,paths[i],t,dt,false)
      assert.ok(land.fits(u,u.kind,u.heading))
    }
    assert.ok(distSq(pair[0],pair[1])>3.8**2)
    if(pair.every(u=>u.routeS>start+49))return
  }
  assert.fail('both tanks should pass the bend')
})

test('a yielding Manta can back up with a following crew without moving parked or engaged vehicles',()=>{
  const {land}=new Battle(island,net,obstacles),road=land.path(1,4),s=road.at(-1)!.s*.5
  for(const dt of [1/60,1/20,7/60])for(const mode of ['moving','engaged','parked','opposing']){
    const pair=[94,90].map((id,i)=>{
      const u=member(id,'skimmer',mode==='opposing'&&i?'human':'alien',i)
      const routeS=s-i*7.7
      Object.assign(u,sample(road,routeS,1.9),{routeS,state:'moving',hp:u.maxHp})
      return u
    })
    const [lead,tail]=pair
    if(mode==='parked')tail.state='parked'
    if(mode==='engaged')tail.target=12
    // The tight bend has made this crew give way to an oncoming hull.
    lead.divertUntil=3;lead.stopAt=5
    const heading=lead.heading,origin={x:lead.x,z:lead.z}
    for(let time=0;time<3;time+=dt){
      for(const u of pair){
        if(u.state==='parked')continue
        roll(land,pair,undefined,u,road,time,dt,u.target!==-2)
        assert.ok(land.fits(u,u.kind,u.heading))
      }
      assert.ok(distSq(lead,tail)>6.7**2)
    }
    if(mode==='moving'){
      const reverse=(origin.x-lead.x)*Math.sin(heading)-(origin.z-lead.z)*Math.cos(heading)
      assert.ok(reverse>7,'the crew has enough clearance to finish yielding')
      assert.equal(tail.divertUntil,lead.divertUntil)
      assert.ok(tail.stopAt>lead.stopAt)
    }else{
      assert.equal(tail.stopAt,0)
    }
  }
})

test('a tank backed against a Gudhjem building can free its tail and rejoin the road',()=>{
  const {land}=new Battle(island,net,obstacles),road=land.path(8,5,9)
  for(const dt of [1/60,1/20,7/60]){
    const u=member(47,'tank','human',13)
    Object.assign(u,{x:5027.99832,z:2774.48082,heading:-1.36503,
      routeS:27.3811,hp:u.maxHp,state:'idle'})
    for(let time=0;time<14&&u.routeS<100;time+=dt){
      const {x,z,heading}=u
      roll(land,[u],undefined,u,road,time,dt,false)
      assert.ok(Math.abs(angle(heading-u.heading))<=1.31*dt)
      assert.ok(distSq({x,z},u)<(22.01*dt)**2)
      assert.ok(land.fits(u,u.kind,u.heading))
    }
    assert.ok(u.routeS>=100,'blocked at step '+dt)
  }
})

test('a stopped player leaves a safe route past on an open road',()=>{
  const {land}=new Battle(island,net,obstacles),dt=1/60
  const path=land.path(1,4),s=path.at(-1)!.s*.5
  for(const ride of ['foot','car','tank'] as const){
    const p=new Operator(),at=sample(path,s,1.9)
    p.deploy('human','line',{...at,y:island.height(at.x,at.z)})
    if(ride!=='foot')p.board(ride,p)
    const u=member(27,'tank','human',8)
    Object.assign(u,sample(path,s-51,1.9),{hp:u.maxHp,state:'moving',pace:17,routeS:s-51})
    for(let time=0;time<25&&u.routeS<s+18;time+=dt){
      land.conform(u,u.kind)
      roll(land,[u],p,u,path,time,dt,false)
      assert.ok(distSq(u,p)>(ride==='foot'?2.3:3.58)**2)
      assert.ok(land.fits(u,u.kind,u.heading))
    }
    assert.ok(u.routeS>s+17,ride)
  }
})
