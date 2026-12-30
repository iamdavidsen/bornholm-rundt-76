import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {angle,distSq} from '../src/math'
import {spotContact,Tracker,target} from '../src/front/ballistics'
import {still,toward,step} from '../src/front/sides'
import {Campaign} from '../src/front/gameplay'
import {Airspace} from '../src/race/airspace'
import {Battle,type BattlePlayer,type Side} from '../src/front/battle'
import {mid} from '../src/front/armature'
import {Sortie,aircraftId} from '../src/front/flights'
import {Operator} from '../src/front/operator'
import {AirSupport} from '../src/front/support'
import {net,island,obstacles} from './defence-terrain'

function crossing(side:Side='human'){
  const scenery=new Obstacles(),b=new Battle(island,net,scenery)
  const air=new Airspace(island),aid=new AirSupport(b,air)
  const enemy=side==='human'?'alien':'human'
  const f=air.aircraft[side==='human'?0:9]
  const at=airfield.pos(196,-22)
  const y=island.height(at.x,at.z)
  const p:BattlePlayer={x:at.x+19,y,z:at.z,heading:0,side,hp:100}
  b.update(0,p)
  for(const a of b.units){a.hp=0;a.state='dead'}
  const u=b.spawnVehicle(side==='human'?'skimmer':'tank',enemy,{x:at.x,y,z:at.z-28,heading:0})
  u.state='idle';u.readAt=999
  f.start('combat',0);f.x=at.x;f.y=y+56;f.z=at.z+188
  f.moving(130,0,-.17)
  const source=aircraftId+f.id
  const body={x:f.x,y:f.y,z:f.z,id:source,side,epoch:f.epoch,radius:5,airborne:true,hit:()=>false}
  b.extra=[body]
  const step=(seconds:number)=>{
    const notes:string[]=[]
    for(let i=0;i<Math.round(seconds*120);i++){
      b.update(1/120,p)
      const note=aid.update(p)
      if(note)notes.push(note)
    }
    return notes
  }
  return {scenery,b,air,p,aid,u,at,y,f,body,source,step}
}

test('Q reserves a single aligned friendly aircraft and the swept tracers fade after impact',()=>{
  for(const side of ['human','alien'] as const){
    const {b,p,aid,u,f,source,step}=crossing(side)
    assert.equal(aid.mark(p,-1),false)
    assert.equal(aid.mark(p,0),false)
    assert.equal(aid.mark(p,u.id),true)
    assert.equal(aid.mark(p,u.id),false)
    assert.equal(aid.target,u.id)
    assert.deepEqual(step(.5),[])
    assert.equal(aid.trails.length,0)
    assert.deepEqual(step(.3),['inbound'])
    assert.equal(u.hp,u.maxHp,'no instant damage')
    assert.ok(aid.trails.length>0&&aid.trails.length<=5)
    assert.ok(distSq(aid.trails[0].from,aid.trails[0].to)>100)
    assert.ok(f.nextFire>0&&f.heading===0&&f.speed===130)
    const first={...aid.trails[0].to}
    for(let i=0;i<200;i++)aid.update(p)
    assert.deepEqual(first,aid.trails[0].to,'the same paused frame never advances a shot')
    assert.deepEqual(step(.3),[])
    assert.ok(u.hp<u.maxHp)
    assert.ok(aid.trails.every(t=>t.pass===1&&t.source===source&&t.target===u.id))
    assert.deepEqual(step(1),[])
    assert.equal(aid.trails.length,0)
    assert.equal(u.maxHp-u.hp,130)
    const shots=b.events.filter(e=>e.kind==='fire'&&e.source===source)
    assert.equal(shots.length,5)
    assert.ok(shots.every(e=>e.side===side&&e.weapon===(side==='human'?'vulcan':'pulse')&&e.end))
    assert.ok(aid.readyIn(side)>30)
    assert.equal(aid.target,-2)
    aid.clear()
    assert.ok(aid.readyIn(side)>30)
    assert.equal(aid.mark(p,u.id),false)
    assert.equal(aid.readyIn(side==='human'?'alien':'human'),0)
  }
})

test('lack of a clear pass costs no charge and cannot bend an aircraft onto a target',()=>{
  const {p,aid,u,f,step}=crossing()
  f.moving(130,Math.PI,0)
  assert.ok(aid.mark(p,u.id))
  assert.deepEqual(step(8),['missed'])
  assert.equal(u.hp,u.maxHp)
  assert.equal(f.heading,Math.PI)
  assert.equal(aid.readyIn(p.side),0)
  assert.ok(aid.mark(p,u.id))
  step(.7)
  p.hp=0
  step(.05)
  assert.equal(aid.target,-2)
  assert.equal(aid.mark(p,u.id),false)
})

test('both squadrons strafe hostile armour without spending the spotter’s support request',()=>{
  for(const side of ['human','alien'] as const){
    const {b,air,aid,u,p,source,step}=crossing(side)
    air.mode=2;air.time=3
    assert.deepEqual(step(1.7),[])
    const shots=b.events.filter(e=>e.kind==='fire'&&e.source===source)
    assert.equal(shots.length,5)
    assert.ok(shots.every(e=>e.side===side&&e.end))
    assert.equal(u.maxHp-u.hp,95)
    assert.equal(aid.readyIn(side),0)
    assert.equal(aid.mark(p,u.id),true)
  }
})

test('a late obstruction, seat change and either respawn invalidate support damage',()=>{
  for(const change of ['wall','driver','target','aircraft','passer']){
    const {b,p,aid,u,step,at,y,body,scenery}=crossing()
    assert.ok(aid.mark(p,u.id))
    assert.deepEqual(step(.7),['inbound'])
    if(change==='wall')scenery.add('building',at.x,y,at.z,20,1,0,23)
    if(change==='driver')u.state='mounted'
    if(change==='target')u.epoch++
    if(change==='aircraft')body.epoch++
    if(change==='passer'){
      p.x=u.x;p.y=u.y+2;p.z=u.z+6;p.ride='jet';p.airborne=true
    }
    step(2)
    assert.equal(u.hp,u.maxHp,change)
    assert.equal(p.hp,100)
    if(change==='wall')assert.ok(b.events.some(e=>e.kind==='impact'&&e.material==='building'))
    assert.equal(aid.trails.length,0)
  }
})

test('both teams have a real opening flypast in the full island battle',()=>{
  for(const side of ['human','alien'] as const){
    const b=new Battle(island,net,obstacles),p=new Operator()
    const air=new Sortie(island),aid=new AirSupport(b,air)
    p.deploy(side,'line',b.spawn(side));b.update(0,p)
    air.reset(p,2)
    let id=-1,passes=0,last=0,source=-1,damage=0
    for(let i=0;i<12*120;i++){
      air.stepSky(b,p,1/120)
      b.extra.length=0;air.populate(b.extra)
      if(id<0&&i>=100){
        for(const u of b.units){
          if(!u.vehicle||u.side===side||u.hp<=0||distSq(p,u)>180**2)continue
          if(b.trace(p.eye,{x:u.x,y:mid(u),z:u.z})?.target!==u.id)continue
          if(aid.mark(p,u.id)){id=u.id;break}
        }
      }
      if(aid.update(p)==='inbound'){
        source=aid.trails[0].source;passes++
        const f=air.aircraft[source-aircraftId]
        assert.ok(f.engaged&&f.alien===(side==='alien'))
        assert.ok(distSq(f,aid.trails[0].from)<64)
      }
      b.update(1/120,p)
      for(let j=b.events.length-1;j>=0&&b.events[j].id>last;j--){
        const e=b.events[j]
        if(e.kind==='hit'&&e.source===source&&e.target===id)damage+=e.damage
      }
      last=b.events.at(-1)?.id??0
      if(passes&&!aid.trails.length)break
    }
    assert.ok(id>=0)
    assert.equal(passes,1,side)
    assert.ok(damage>0&&damage<=130,side)
  }
})

test('spotting tolerates a small miss but still tests the line of sight against cover and friendlies',()=>{
  for(const side of ['human','alien'] as const){
    const {b,p,u,y,scenery}=crossing(side)
    u.heading=Math.atan2(p.x-u.x,u.z-p.z)
    const at={...p,y:y+1.6},centre=target(b,u.id)!
    const lock=new Tracker()
    const offset=(d:number)=>toward(at,{...centre,x:centre.x-d,z:centre.z+d*.67})
    const aim=offset(0)
    assert.equal(spotContact(b,side,at,aim,lock)?.id,u.id)
    const edge=offset(2.04)
    assert.notEqual(b.trace(at,step(at,edge,90))?.target,u.id)
    assert.equal(spotContact(b,side,at,edge,lock)?.id,u.id)
    assert.equal(spotContact(b,side,at,offset(4.3),lock),undefined)
    const wall=step(at,aim,13)
    scenery.add('building',wall.x,y,wall.z,12,4,0,9)
    assert.equal(spotContact(b,side,at,aim,lock),undefined)
    assert.equal(spotContact(b,side,at,edge,lock),undefined)
    const fresh=crossing(side)
    fresh.b.spawnVehicle(side==='human'?'tank':'skimmer',side,{...wall,y,heading:0})
    assert.equal(spotContact(fresh.b,side,at,aim,lock),undefined)
    assert.equal(spotContact(fresh.b,side,at,edge,lock),undefined)
  }
})

test('a live air support pass keeps its team cooldown through a checkpoint and side changes',()=>{
  for(const side of ['human','alien'] as const){
    const c=new Campaign(island,net,obstacles),p=c.p
    c.deploy({side,kit:'line',ride:'foot'})
    for(let i=0;i<120*10&&!c.support.readyIn(side);i++){
      const a=still()
      if(i>=100&&!c.spot){
        const u=c.war.units.find(u=>u.vehicle&&u.side!==side&&u.hp>0&&distSq(p,u)<180**2&&
          c.war.trace(p.eye,{x:u.x,y:mid(u),z:u.z})?.target===u.id)
        if(u){
          a.ping=true
          a.yaw=angle(Math.atan2(u.x-p.x,p.z-u.z)-p.aimHeading)
          a.pitch=Math.atan2(mid(u)-p.eye.y,Math.sqrt(distSq(p,u)))-p.aimPitch
        }
      }
      c.tick(a)
    }
    assert.ok(c.support.trails.length>0,side)
    const wait=c.support.readyIn(side)
    assert.ok(wait>30)
    const resumed=new Campaign(island,net,obstacles)
    assert.ok(resumed.restore(JSON.parse(JSON.stringify(c.checkpoint()))))
    assert.equal(resumed.support.readyIn(side),wait)
    assert.equal(resumed.support.target,-2)
    assert.equal(resumed.support.trails.length,0)
    const other=side==='human'?'alien':'human'
    resumed.deploy({side:other,kit:'recon',ride:'foot'})
    assert.equal(resumed.support.readyIn(other),0)
    for(let i=0;i<120;i++)resumed.tick(still())
    resumed.deploy(c.plan)
    assert.ok(Math.abs(resumed.support.readyIn(side)-(wait-1))<1e-6)
  }
})

test('older saves and invalid air support times cannot lock a team out of a battle',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy({side:'human',ride:'foot',kit:'line'})
  const saved=c.checkpoint()
  for(const nextSupport of [undefined,null,{human:-1,alien:'bad'},{human:Infinity,alien:NaN}]){
    const resumed=new Campaign(island,net,obstacles)
    assert.ok(resumed.restore({...saved,nextSupport}))
    assert.equal(resumed.support.readyIn('human'),0)
    assert.equal(resumed.support.readyIn('alien'),0)
  }
  const clipped=new Campaign(island,net,obstacles)
  assert.ok(clipped.restore({...saved,nextSupport:{human:1e10,alien:12}}))
  assert.equal(clipped.support.readyIn('human'),34)
  assert.equal(clipped.support.readyIn('alien'),12)
})
