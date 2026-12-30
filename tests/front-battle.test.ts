import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {distSq,type XYZ} from '../src/math'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {Battle,type BattlePlayer,type BattleSave,type Side} from '../src/front/battle'
import {alive} from '../src/front/armature'
import {member} from '../src/front/combat'
import {roll} from '../src/front/movement'
import {Operator} from '../src/front/operator'
import {Transport} from '../src/front/transport'
import {Car} from '../src/drive/physics'
import {net,island,obstacles} from './defence-terrain'

const factions=['human','alien'] as const
const make=()=>new Battle(island,net,obstacles)
const start=airfield.pos(196,-22)
const at=(x:number,height:number,z:number):XYZ=>({
  x:start.x+x,y:island.height(start.x,start.z)+height,z:start.z+z
})
function arena(side:Side='human'){
  const scenery=new Obstacles(),b=new Battle(island,net,scenery)
  const p:BattlePlayer={...at(0,0,0),heading:0,side,hp:100}
  b.update(0,p)
  for(const a of b.units){a.hp=0;a.state='dead'}
  return {scenery,b,p}
}
function dummy(b:Battle,side:Side,z:number){
  const u=b.units.find(a=>!a.vehicle&&a.side===side&&a.state==='dead')!
  Object.assign(u,at(0,0,z))
  u.state='idle';u.hp=u.maxHp
  return u
}

test('the front uses actual passable Bornholm roads and both teams spawn with backup',()=>{
  const b=make()
  assert.equal(b.points.length,13)
  assert.equal(b.units.filter(a=>a.hp>0).length,476)
  assert.equal(b.squads.filter(g=>g.alive>0).length,102)
  assert.ok(b.units.every((u,id)=>u.id===id&&(u.hp>0||b.squads[u.squad].order==='reserve')))
  const network=b.land
  let links=0
  for(const p of b.points){
    assert.ok(network.open(p.x,p.z,.8))
    for(const next of p.links){
      assert.ok(b.points[next].links.includes(p.id))
      if(next<=p.id)continue
      links++
      const path=network.path(p.id,next)
      for(let d=0;d<path.at(-1)!.s;d+=4){
        const lane=network.lane(path,d,'tank')
        assert.ok(network.fits(lane,'tank',lane.heading),p.label+' to '+b.points[next].label+' at '+d)
      }
    }
  }
  assert.equal(links,23)
  for(const side of factions){
    const p=b.spawn(side)
    assert.ok(network.open(p.x,p.z,.55))
    const objective=b.points[p.point]
    assert.equal(objective.owner,'neutral')
    assert.ok(distSq(p,objective)>(objective.radius+4)**2,'an idle spawn cannot take the flag')
    assert.ok(b.units.some(u=>u.side===side&&alive(u)&&distSq(u,p)<25**2))
    assert.ok(b.units.some(u=>u.side!==side&&alive(u)&&distSq(u,p)<160**2))
    assert.ok(b.units.every(u=>u.side===side||!alive(u)||distSq(u,p)>26**2))
    for(const a of b.points)if(a.owner===side)assert.equal(b.spawn(side,a.id).point,a.id)
  }
})

for(const seed of [76,77])test('campaign '+seed+' opens outside each flag with AA spread across fronts',()=>{
  const b=new Battle(island,net,obstacles,seed)
  const ro=b.points[5]
  const lead=b.units.find(u=>u.vehicle&&u.side==='human'&&distSq(ro,u)<(ro.radius+15)**2)
  assert.equal(lead?.kind,seed===76?'tank':'aa')
  const coverage=new Set(b.units.filter(u=>u.kind==='aa'&&alive(u)).map(u=>b.squads[u.squad].point))
  assert.equal(coverage.size,3)
  for(const q of b.points.filter(p=>p.owner==='neutral')){
    assert.equal(q.alien+q.human,0)
    assert.ok(coverage.has(q.id))
    const margin=factions.map(side=>{
      const crew=b.units.filter(u=>u.side===side&&u.vehicle&&b.squads[u.squad].point===q.id)
      const lead=Math.min(...crew.map(u=>Math.sqrt(distSq(u,q))))
      assert.ok(lead>q.radius&&lead<q.radius+15)
      assert.ok(b.canSpawn(side,q.id))
      const p=b.spawn(side,q.id)
      assert.equal(p.point,q.id)
      assert.ok(distSq(p,q)>(q.radius+4)**2)
      assert.ok(crew.some(u=>distSq(u,p)<30**2))
      return lead-q.radius
    })
    assert.ok(Math.abs(margin[0]-margin[1])<2)
  }
})

test('enemy flags stay closed even to an assault squad, neutral sectors need a live linked fireteam',()=>{
  for(const side of factions){
    const b=make(),q=b.points[6]
    const foe=side==='human'?'alien':'human'
    const allies=b.units.filter(u=>u.side===side&&alive(u)&&!u.vehicle&&b.squads[u.squad].point===q.id).slice(0,2)
    const enemy=b.units.find(u=>u.side===foe&&alive(u)&&!u.vehicle)!
    for(const u of b.units)if(u.side===side&&!allies.includes(u))u.hp=0
    q.owner=foe
    for(const u of [...allies,enemy]){u.x=q.x;u.z=q.z;u.y=q.y}
    const ally=allies[1],squad=ally.squad
    assert.ok(!b.canSpawn(side,-1)&&!b.canSpawn(side,999))
    assert.ok(!b.canSpawn(side,q.id))
    const fallback=b.spawn(side,q.id)
    assert.equal(b.points[fallback.point].owner,side)
    assert.ok(q.links.includes(fallback.point)&&b.points[fallback.point].supplied)
    assert.ok(b.land.open(fallback.x,fallback.z,.63))
    assert.ok(distSq(q,fallback)>600**2)
    q.owner='neutral'
    assert.ok(b.canSpawn(side,q.id))
    const spawn=b.spawn(side,q.id)
    assert.equal(spawn.point,q.id)
    assert.ok(distSq(q,spawn)>(q.radius+4)**2)
    assert.ok(b.units.every(u=>u.side===side||!alive(u)||distSq(u,spawn)>25**2))
    ally.squad=-1
    assert.ok(!b.canSpawn(side,q.id))
    ally.squad=squad
    for(const state of ['aboard','mounted','parked'] as const){
      ally.state=state
      assert.ok(!b.canSpawn(side,q.id))
    }
    ally.state='moving';ally.x=q.x+q.radius+42.1
    assert.ok(!b.canSpawn(side,q.id))
    ally.x=q.x+q.radius+41.9
    assert.ok(b.canSpawn(side,q.id))
    ally.hp=0
    assert.ok(!b.canSpawn(side,q.id))
    const base=side==='human'?3:10
    for(const p of b.points)p.owner=foe
    assert.ok(b.canSpawn(side,base))
    assert.equal(b.spawn(side,q.id).point,base)
    const backup=b.spawn(side)
    assert.equal(backup.point,base)
    assert.ok(b.land.open(backup.x,backup.z,.63))
    assert.ok(b.units.every(u=>u.side===side||!alive(u)||distSq(u,backup)>25**2))
  }
})

test('a vehicle arriving at Hasle yields to the outgoing column without looping or jumping',()=>{
  const {land}=make()
  const incoming=land.path(4,1),outgoing=land.path(1,4)
  // Two real stationary poses at the bend. The inward vehicle has only
  // five metres to its stop, too little space for its neighbour to turn.
  for(const dt of [1/60,1/20,7/60]){
    const a=member(19,'aa','human',6),b=member(31,'aa','human',9)
    Object.assign(a,{x:831.49,z:3266.93,heading:-.84,routeS:1736.72})
    Object.assign(b,{x:829.89,z:3260.49,heading:-2.49,routeS:21.77})
    const pair=[a,b]
    for(const u of pair){u.hp=u.maxHp;u.state='idle'}
    for(let i=0;i<20/dt;i++){
      const before=pair.map(u=>({x:u.x,z:u.z}))
      roll(land,pair,undefined,a,incoming,i*dt,dt,false)
      roll(land,pair,undefined,b,outgoing,i*dt,dt,false)
      for(const [j,u] of pair.entries()){
        assert.ok(distSq(before[j],u)<(26*dt)**2)
        assert.ok(land.fits(u,u.kind,u.heading))
      }
      assert.ok(distSq(a,b)>3.25**2)
    }
    assert.ok(b.routeS>110&&a.routeS>1740)
  }
})

test('a moving column can pass a parked hull near Hasle and rejoin the road without clipping',()=>{
  const {land}=make()
  const road=land.path(1,2,4)
  for(const dt of [1/60,1/20,7/60]){
    const idle=member(23,'tank','human',7),lead=member(39,'tank','human',11)
    Object.assign(idle,{x:835.1,z:3270.2,heading:-.84,hp:idle.maxHp,state:'parked'})
    Object.assign(lead,{x:842.55,z:3276.92,heading:-.84,hp:lead.maxHp,state:'idle',routeS:-42.2})
    const both=[idle,lead]
    for(let i=0;i<24/dt;i++){
      const old={x:lead.x,z:lead.z}
      roll(land,both,undefined,lead,road,i*dt,dt,false)
      assert.ok(distSq(old,lead)<(23*dt)**2)
      assert.ok(distSq(idle,lead)>3.8**2)
      assert.ok(land.fits(lead,lead.kind,lead.heading))
    }
    assert.ok(lead.routeS>80)
  }
})

test('armour clears crosswise and oncoming parked hulls on both sides of the Rø junction',()=>{
  const {land}=make()
  for(const [from,to] of [[5,9],[9,5]])for(const yaw of [Math.PI/4,Math.PI/2,Math.PI]){
    const road=land.path(from,to),s=road.at(-1)!.s*.5,dt=7/60
    const obstacle=member(23,'tank','human',7),lead=member(39,'tank','human',11)
    const at=land.lane(road,s,'tank'),start=land.lane(road,s-53,'tank')
    Object.assign(obstacle,at,{heading:at.heading+yaw,hp:obstacle.maxHp,state:'parked'})
    Object.assign(lead,start,{hp:lead.maxHp,state:'moving',pace:22,routeS:s-53})
    for(let time=0;time<25&&lead.routeS<s+26;time+=dt){
      const old={x:lead.x,z:lead.z}
      roll(land,[obstacle,lead],undefined,lead,road,time,dt,false)
      assert.ok(distSq(old,lead)<(22.01*dt)**2)
      assert.ok(distSq(obstacle,lead)>3.8**2)
      assert.ok(land.fits(lead,lead.kind,lead.heading))
    }
    assert.ok(lead.routeS>s+25)
  }
})

test('foot patrols and armour steer around the parked rally car without treating it as a soldier',()=>{
  for(const kind of ['rifle','tank']){
    const b=make(),road=new Transport(island,net,obstacles,new Car())
    const unit=b.units.find(u=>u.kind===kind)!,g=b.squads[unit.squad]
    for(const a of b.units)if(a!==unit){a.hp=0;a.state='dead'}
    for(const squad of b.squads)if(squad!==g)squad.readyAt=Number.MAX_SAFE_INTEGER
    g.from=1;g.point=4;g.previous=-1
    const line=b.land.path(g.from,g.point),s=line.at(-1)!.s*.5
    const at=b.land.lane(line,s,'tank'),start=b.land.lane(line,s-(unit.vehicle?53:18),unit.kind)
    const pose={x:at.x,z:at.z,y:island.height(at.x,at.z),heading:at.heading+Math.PI/2}
    road.park(pose,'alien')
    b.extra=[road.parked]
    Object.assign(unit,{x:start.x,z:start.z,y:island.height(start.x,start.z),
      heading:start.heading,readAt:0,routeS:start.s})
    const player:BattlePlayer={...pose,hp:0,side:'human'}
    for(let i=0;i<24*60&&unit.routeS<s+12;i++){
      b.update(1/60,player)
      const a=pose.heading,dx=unit.x-pose.x,dz=unit.z-pose.z
      const across=Math.abs(dx*Math.cos(a)+dz*Math.sin(a))-road.car.spec.width*.5
      const along=Math.abs(dx*Math.sin(a)-dz*Math.cos(a))-road.car.spec.length*.5
      assert.ok(Math.hypot(Math.max(0,across),Math.max(0,along))>=(unit.vehicle?1.90:.36))
    }
    assert.ok(unit.routeS>=s+12)
    assert.equal(b.units.length,b.squads.reduce((n,g)=>n+g.members.length,0))
    assert.ok(!b.events.some(e=>e.kind==='fire'&&e.target===road.parked.id))
  }
})

test('a guard leaving Klemensker can cross Rønne and keep its order until the airfield',()=>{
  const b=make()
  const [town,field]=[b.points[4],b.points[3]]
  const patrol=b.squads.find(g=>!g.mobile&&g.point===town.id)!
  // Isolate navigation. A squad wiped out in a firefight should of course
  // lose its orders before reaching a distant town.
  for(const g of b.squads)if(g!==patrol){
    g.readyAt=Number.MAX_SAFE_INTEGER
    for(const id of g.members){b.units[id].hp=0;b.units[id].state='dead'}
  }
  const p:BattlePlayer={...town,side:'human',hp:100,invulnerable:true,heading:0}
  b.update(0,p)
  assert.equal(b.order(field.id),patrol)
  assert.equal(patrol.point,2)
  for(let i=0;i<120;i++){b.update(10,p);if(field.human)break}
  assert.ok(field.human>=1)
  assert.equal(b.command?.point,field.id)
  assert.equal(patrol.point,field.id)
  b.update(200,p)
  assert.equal(b.command,undefined)
})

test('the nearest body blocks a shot, friendlies take no damage, respawns retire old contacts',()=>{
  for(const side of factions){
    const {b}=arena(side)
    const target=dummy(b,side==='human'?'alien':'human',-18)
    const friend=dummy(b,side,-10)
    const ray=(y:number)=>b.trace(at(0,y,0),at(0,y,-30))!
    const contact=ray(1.1)
    assert.ok(contact.friendly)
    assert.equal(contact.target,friend.id)
    assert.equal(b.impact(contact,20,'rifle'),0)
    assert.equal(friend.hp,friend.maxHp)
    friend.x+=3
    const front=ray(1.1)
    assert.equal(front.target,target.id)
    assert.equal(b.impact(front,20,'rifle'),20)
    const head=ray(side==='human'?1.9:1.6)
    assert.ok(head.head)
    assert.equal(b.impact(head,20,'rifle'),38)
    target.epoch++
    assert.equal(b.impact(front,20,'rifle'),0)
    target.crouch=1
    assert.ok(!ray(1.9))
    assert.equal(b.hit(target.id,1000,'launcher'),target.maxHp-58)
    assert.equal(b.hit(target.id,1000,'launcher'),0)
    assert.equal(b.events.filter(e=>e.kind==='kill').length,1)
  }
})

test('terrain, trees and rotated walls shelter actors from shots and splash',()=>{
  const {b,scenery}=arena()
  const u=dummy(b,'alien',-14)
  const from=at(0,1.2,0),to=at(0,1.2,-26)
  assert.equal(b.trace(from,at(0,-1,-5))?.material,'terrain')
  b.blast(at(0,1,-9),9,22,'rocket')
  const hp=u.hp
  assert.ok(hp<u.maxHp)
  scenery.add('building',from.x,from.y-2,from.z-11,6,1,.41,7)
  const wall=b.trace(from,to)!
  assert.equal(wall.material,'building')
  b.blast(wall,9,22,'rocket')
  assert.equal(u.hp,hp)
  scenery.add('tree',from.x,from.y-2,from.z-4,.65,0,0,8)
  const tree=b.trace(from,to)!
  assert.equal(tree.material,'tree')
  assert.equal(b.impact(tree,50,'pulse'),0)
  assert.equal(b.events.at(-1)?.material,'tree')
})

test('skimmer clearance and hull orientation affect hits, armour resists small arms',()=>{
  const {b,p}=arena()
  const u=b.spawnVehicle('skimmer','alien',{...at(0,0,-12),heading:0})
  assert.equal(b.trace(at(0,.42,0),at(0,.42,-30)),undefined)
  const vertical=b.trace(at(0,1.5,0),at(0,1.5,-30))!
  assert.equal(vertical.target,u.id)
  u.heading=Math.PI/2
  const across=b.trace(at(0,1.5,0),at(0,1.5,-30))!
  assert.ok(across.distance>vertical.distance+1.4)
  for(const weapon of ['rifle','pulse','pistol','shotgun','marksman']){
    assert.equal(b.hit(u.id,100,weapon),39)
  }
  assert.equal(b.hit(u.id,100,'rocket'),100)
  p.ride='tank'
  b.extra.push({id:10001,side:'alien',radius:3.7,airborne:true,...at(0,88,0),hit:()=>false})
  assert.equal(b.hit(-1,74,'pulse',10001),74)
  assert.equal(p.hp,26)
})

test('the parked car protects its body and leaves the door clear for sight and boarding',()=>{
  const {b}=arena()
  const car={...at(0,.87,-6),id:11000,side:'human' as const,radius:1.55,
    box:{width:1.9,length:4.36,height:1.34,heading:Math.PI/2,pitch:.16,roll:-.08},
    hit:()=>false}
  b.extra=[car]
  const eye=at(0,1.52,-4.72)
  assert.equal(b.trace(eye,at(0,1.52,0)),undefined)
  const door=b.trace(eye,car)!
  assert.ok(door.friendly&&door.target===car.id&&door.distance>.3)
  assert.equal(b.trace(at(2,1.75,-2),at(2,1.75,-10))?.target,car.id)
  assert.equal(b.trace(at(-2,1.75,-2),at(-2,1.75,-10)),undefined)
  car.radius=0
  assert.equal(b.trace(eye,car),undefined)
})

test('an aircraft reports its own fatal hit once, including attacker, without double explosion',()=>{
  const {b,p}=arena('alien')
  let damage=0
  const enemy={...at(0,90,-70),side:'human' as const,id:10008,airborne:true,radius:4.2,epoch:1,
    hit:(n:number,origin?:XYZ,source?:number)=>{
      damage+=n
      assert.equal(source,-1);assert.equal(origin,p)
      enemy.radius=0
      return true
    }}
  b.extra=[enemy]
  const eye=at(0,1.6,0)
  const stale=b.trace(eye,enemy)!
  enemy.epoch++
  assert.equal(b.impact(stale,500,'rocket'),0)
  assert.equal(b.impact(b.trace(eye,enemy)!,500,'rocket'),500)
  assert.equal(b.hit(enemy.id,500,'rocket'),0)
  assert.equal(damage,500)
  assert.deepEqual(b.events.map(e=>e.kind),['impact','hit','kill'])
  assert.equal(b.events[2].side,'alien')
})

test('human AA engages live aircraft with physical shots and observes friendly teams',()=>{
  const {b,p}=arena()
  const aa=b.spawnVehicle('aa','human',{...at(8,0,0),heading:0})
  let damage=0
  const a={...at(8,54,-185),side:'alien' as Side,id:10002,airborne:true,radius:5,
    hit:(n:number)=>{damage+=n}}
  b.extra=[a]
  b.update(.5,p)
  assert.equal(aa.state,'parked')
  assert.equal(aa.target,-2)
  aa.state='idle';aa.moveAt=b.time
  b.update(7,p)
  assert.ok(b.events.some(e=>e.kind==='fire'&&e.target===a.id&&e.source===aa.id))
  assert.ok(damage>0)
  a.side='human'
  const hp=damage
  b.update(1,p)
  assert.equal(hp,damage)
})

test('Mantas defend against low passes, prioritise nearby ground targets and let departing jets go',()=>{
  const {b,p}=arena('alien')
  const u=b.spawnVehicle('skimmer','alien',{...at(8,0,0),heading:0})
  u.state='idle';u.moveAt=b.time
  let damage=0
  const jet={...at(-117,55,-102),side:'human' as Side,id:10002,airborne:true,radius:5,vx:70,vz:0,
    hit:(n:number)=>{damage+=n}}
  b.extra=[jet]
  for(let i=0;i<145;i++){
    jet.x+=jet.vx/60
    b.update(1/60,p)
  }
  assert.ok(damage>0)
  assert.ok(b.events.some(e=>e.kind==='fire'&&e.target===jet.id&&e.source===u.id))
  const guard=dummy(b,'human',-89)
  b.update(.5,p)
  assert.equal(u.target,guard.id)
  guard.hp=0;jet.vx=0;jet.vz=-95
  b.update(.5,p)
  assert.equal(u.target,-2)
  jet.vz=0;jet.side='alien'
  b.update(.5,p)
  assert.equal(u.target,-2)
})

test('a low-flying aircraft does not make a convoy stop and dismount in the middle of a road',()=>{
  for(const kind of ['aa','skimmer']){
    const b=make()
    const carrier=b.units.find(u=>u.kind===kind&&b.units.some(a=>a.carrier===u.id))!
    for(const u of b.units)if(u.squad!==carrier.squad){u.hp=0;u.state='dead'}
    const jet={x:carrier.x+Math.sin(carrier.heading)*72,z:carrier.z-Math.cos(carrier.heading)*72,
      y:carrier.y+55,side:carrier.side==='human'?'alien' as const:'human' as const,id:10002,
      airborne:true,radius:5,hit:()=>false}
    b.extra=[jet]
    const start=carrier.routeS
    b.update(1.5,{...carrier,hp:0})
    assert.equal(carrier.target,jet.id)
    assert.ok(carrier.routeS>start+4)
    assert.equal(b.units.filter(a=>a.carrier===carrier.id).length,3)
  }
})

test('passengers dismount on capture, the player owns a single vehicle life and health pool',()=>{
  const b=make()
  const passenger=b.units.find(u=>u.side==='alien'&&u.state==='aboard')!
  const v=b.units[passenger.carrier]
  const p:BattlePlayer={x:v.x,y:v.y,z:v.z,heading:v.heading,hp:v.hp,ride:'skimmer',side:'human'}
  b.update(0,p)
  assert.equal(b.hit(passenger.id,45,'rifle'),0)
  assert.equal(b.mount(v.id),v)
  assert.equal(b.mount(v.id),undefined)
  assert.equal(v.side,p.side)
  assert.ok(alive(passenger)&&passenger.side==='alien')
  p.x+=10;p.heading=2.2;p.aimHeading=1.1
  b.update(0,p)
  assert.equal(v.x,p.x)
  assert.equal(v.heading,2.2)
  assert.equal(v.aimHeading,1.1)
  assert.equal(b.hit(v.id,1000,'rocket',passenger.id),0)
  assert.equal(b.hit(-1,1000,'rocket',passenger.id),v.maxHp)
  b.leave(p)
  assert.equal(b.mounted,undefined)
  assert.equal(v.state,'dead')
  assert.equal(v.hp,0)
  assert.equal(b.events.filter(e=>e.kind==='kill').length,1)
})

test('abandoned armour keeps its condition but cannot fire or capture, and either team can take it',()=>{
  const {b,p,scenery}=arena()
  const q=b.points[6]
  const vehicle=b.spawnVehicle('tank','human',{...q,heading:0})
  const road=new Transport(island,net,scenery,new Car())
  const guard=new Operator(),hunter=new Operator()
  guard.deploy('human','line',{...q,heading:0})
  b.update(0,guard)
  assert.ok(road.mount(guard,b,vehicle.id))
  guard.hp-=78
  road.release(guard,b)
  assert.equal(vehicle.state,'parked')
  assert.equal(vehicle.hp,vehicle.maxHp-78)
  // An unoccupied hull on a neutral flag earns no credit for either side.
  b.update(1,p)
  assert.equal(q.capture,0)
  hunter.deploy('alien','line',{x:q.x+3,z:q.z,y:q.y,heading:-Math.PI/2})
  b.update(3,hunter)
  assert.equal(vehicle.target,-2)
  assert.ok(!b.events.some(e=>e.source===vehicle.id&&e.kind==='fire'))
  const seat=road.closest(hunter,b)!
  assert.equal(seat.id,vehicle.id)
  assert.ok(road.mount(hunter,b,seat.id))
  assert.equal(hunter.hp,vehicle.maxHp-78)
  assert.equal(vehicle.side,'alien')
})

test('repeated armour deployments recycle spare hulls, preserving squad, mounted and checkpoint identities',()=>{
  const b=make(),initial=b.units.length
  const p={...b.spawn('human'),hp:430,ride:'aa' as const,side:'human' as const}
  b.update(0,p)
  const active=b.spawnVehicle('aa','human',p)
  b.mount(active.id)
  const units=b.units.map(u=>[u.id,u.epoch,u.kind,u.state])
  const oldest=b.spawnVehicle('tank','human',p)
  const first=oldest.epoch
  for(let i=0;i<38;i++)b.spawnVehicle(i%2?'tank':'aa','human',{...p,x:p.x+10*(i%4)})
  assert.ok(oldest.epoch>first)
  assert.equal(b.units.length,initial+5)
  for(let i=0;i<90;i++)b.spawnVehicle('skimmer','alien',{...b.points[i%13],heading:0})
  assert.equal(b.units.length,initial+24)
  assert.deepEqual(b.units.slice(0,initial+1).map(u=>[u.id,u.epoch,u.kind,u.state]),units)
  const resumed=make()
  assert.ok(resumed.restore(JSON.parse(JSON.stringify(b.snapshot()))))
  assert.equal(resumed.mounted?.id,active.id)
  assert.equal(resumed.units.length,b.units.length)
})

test('a wiped convoy can rearm after its stolen hull is abandoned out of view',()=>{
  for(const mode of ['mounted','near','away']){
    const b=make(),g=b.squads.find(s=>s.mobile)!
    const u=b.units[g.transport],epoch=u.epoch
    const p:BattlePlayer={x:u.x,y:u.y,z:u.z,hp:u.hp,heading:u.heading,side:u.side,ride:'tank',invulnerable:true}
    b.update(0,p)
    assert.equal(b.mount(u.id),u)
    if(mode!=='mounted'){
      b.leave(p)
      p.ride='foot'
      p.x+=10
    }
    if(mode==='away'){
      const {x,y,z}=b.points[0]
      Object.assign(p,{x,y,z})
      assert.ok(distSq(p,u)>720**2)
    }
    // Let this squad's natural reinforcement run in isolation.
    for(const a of b.units)if(a!==u){a.hp=0;a.state='dead'}
    for(const a of b.squads)if(a!==g)a.readyAt=Number.MAX_SAFE_INTEGER
    b.update(140,p)
    assert.ok(g.alive>0)
    if(mode==='away'){
      assert.equal(u.squad,g.id)
      assert.equal(u.epoch,epoch+1)
      assert.ok(alive(u)&&u.state!=='parked')
    }else{
      assert.equal(u.epoch,epoch)
      assert.equal(u.state,mode==='near'?'parked':'mounted')
    }
    assert.ok(make().restore(JSON.parse(JSON.stringify(b.snapshot()))))
  }
})

test('a grounded player can claim a contested site on either team, flyovers cannot',()=>{
  for(const side of factions){
    const {b,p}=arena(side)
    const centre=b.points[6]
    // Keep this a player-only capture check. Live reserve patrols
    // can now arrive before a lone player completes the capture.
    for(const g of b.squads)g.readyAt=Number.MAX_SAFE_INTEGER
    p.x=centre.x;p.y=centre.y;p.z=centre.z
    p.ride=side==='human'?'jet':'fighter'
    b.update(2,p)
    assert.equal(centre.capture,0)
    p.ride='foot';p.airborne=true
    b.update(1,p)
    assert.equal(centre.capture,0)
    p.airborne=false
    b.update(8.5,p)
    assert.equal(centre.owner,'neutral')
    assert.ok(Math.abs(centre.capture)>.68)
    b.update(3.75,p)
    assert.equal(centre.owner,side)
    assert.ok(b.events.some(e=>e.kind==='capture'&&e.point===centre.id&&e.source===-1))
  }
})

test('Q directs the nearest living allies without teleporting and expires with the call',()=>{
  for(const side of factions){
    const b=make()
    const p:BattlePlayer={...b.spawn(side),side,hp:100,invulnerable:true}
    b.update(0,p)
    const nearest=b.units.filter(u=>u.side===side&&alive(u)).sort((a,c)=>distSq(a,p)-distSq(c,p))[0]
    const before=b.units.map(u=>[u.x,u.y,u.z])
    const g=b.order(6)!
    assert.equal(g.id,nearest.squad)
    assert.equal(g.side,side)
    assert.equal(b.command?.mode,'advance')
    assert.deepEqual(b.units.map(u=>[u.x,u.y,u.z]),before)
    b.order(side==='human'?0:10)
    assert.equal(b.command?.mode,'guard')
    b.update(0,{...p,side:side==='human'?'alien':'human'})
    assert.ok(!b.snapshot().command)
    b.update(0,p)
    const assist=b.order()
    assert.equal(assist?.id,g.id)
    assert.ok(g.escort)
    assert.equal(b.command?.mode,'assist')
    b.update(46,p)
    assert.equal(b.command,undefined)
    p.hp=0
    assert.equal(b.order(),undefined)
  }
})

test('a mid-game JSON save restores time, commands, shots and reinforcements without stale cues',()=>{
  const b=make(),resumed=new Battle(island,net,obstacles,77)
  const p:BattlePlayer={...b.spawn('alien'),side:'alien',hp:100,invulnerable:true}
  for(let i=0;i<100;i++){
    b.update(1,p)
    if(b.drops.length&&b.shots.some(s=>s.live))break
  }
  b.order(10);b.update(1/120,p)
  const copy=():BattleSave=>JSON.parse(JSON.stringify(b.snapshot()))
  const snapshot=copy()
  assert.ok(snapshot.drops.length&&snapshot.shots.length&&snapshot.command)
  assert.ok(JSON.stringify(snapshot).length<760000)
  assert.ok(resumed.restore(snapshot))
  assert.equal(resumed.events.length,0)
  const bad=copy()
  bad.squads[1].point=500
  assert.ok(!resumed.restore(bad))
  bad.squads[1].point=snapshot.squads[1].point
  bad.units[0].x=NaN
  assert.ok(!resumed.restore(bad))
  assert.deepEqual(JSON.parse(JSON.stringify(resumed.snapshot())),snapshot)
  resumed.update(0,p)
  for(let i=0;i<20;i++){
    b.update(1,p)
    for(let n=0;n<120;n++)resumed.update(1/120,p)
  }
  const a=resumed.snapshot(),expected=copy()
  assert.ok(Math.abs(a.fraction-expected.fraction)<1e-10)
  a.fraction=expected.fraction
  assert.deepEqual(JSON.parse(JSON.stringify(a)),expected)
})

test('a close finish resolves the first crossing and waits out exact draws',()=>{
  const {b,p}=arena()
  p.hp=0
  const s=b.score
  s.human=s.alien=s.limit-.25
  b.update(.25,p)
  assert.equal(s.winner,undefined)
  assert.ok(s.human===s.alien&&s.human<s.limit)
  b.points[6].owner='alien';b.points[6].capture=-1
  b.update(.25,p)
  assert.equal(s.winner,'alien')
  assert.equal(s.alien,s.limit)
  assert.ok(s.human<s.limit)
  assert.equal(b.events.filter(e=>e.kind==='victory').length,1)
  const close=arena()
  close.p.hp=0
  // The Guard is a quarter point away. The Choir, despite holding two
  // extra posts, needs longer to score its remaining half point.
  for(const id of [5,6]){close.b.points[id].owner='alien';close.b.points[id].capture=-1}
  const score=close.b.score
  score.human=score.limit-.25;score.alien=score.limit-.5
  close.b.update(.25,close.p)
  assert.equal(score.winner,'human')
  assert.equal(score.human,score.limit)
  assert.ok(score.alien<score.human)
})

test('unattended fronts move, exchange sectors and receive reinforcements until and after victory',()=>{
  const b=make()
  const p:BattlePlayer={...b.spawn('human'),hp:0,side:'human'}
  const sites=new Set<number>(),departures=new Set<string>()
  let last=0,kills=0,victories=0
  for(let i=0;i<1100&&!b.score.winner;i++){
    b.update(1,p)
    for(const d of b.drops)departures.add(d.from)
    for(const e of b.events)if(e.id>last){
      last=e.id
      if(e.kind==='capture')sites.add(e.point)
      if(e.kind==='kill')kills++
      if(e.kind==='victory')victories++
    }
    assert.ok(b.events.length<=384)
    assert.ok(b.units.every(u=>Number.isFinite(u.x+u.y+u.z)&&u.hp>=0&&u.hp<=u.maxHp))
  }
  assert.equal(victories,1)
  assert.ok(sites.size>=6&&kills>50)
  assert.ok(departures.has('portal')&&(departures.has('deck')||departures.has('ronne')))
  const score={...b.score}
  assert.equal(score[score.winner!],score.limit)
  b.update(30,p)
  assert.deepEqual(b.score,score)
  assert.ok(b.events.some(e=>e.id>last&&e.kind==='fire'))
})
