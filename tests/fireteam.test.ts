import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distSq,type XYZ} from '../src/math'
import {Battle,type BattlePlayer,type Side,type UnitKind} from '../src/front/battle'
import {enemy,kit,mid} from '../src/front/armature'
import {member,nobody,type Actor} from '../src/front/combat'
import {contact} from '../src/front/fireteam'
import {mobilise,fieldPosts} from '../src/front/fieldworks'
import {bearing,type Group} from '../src/front/movement'
import {report,search} from '../src/front/search'
import {shelter} from '../src/front/shelter'
import {Tactics} from '../src/front/tactics'
import {airfield} from '../src/world/airfield'
import {enclosed} from '../src/world/enclosures'
import {Obstacles} from '../src/world/obstacles'
import {island,net,obstacles} from './defence-terrain'

const start=airfield.pos(220,-22)
function at(ahead:number,across=0){
  const x=start.x+across,z=start.z-ahead
  return {x,z,y:island.height(x,z)}
}

// Exercise the normal 60 Hz simulation without unrelated reinforcements,
// respawns, sector scoring or the player's first-person controls.
class Section extends Tactics{
  constructor(side:Side='human',walls=new Obstacles()){
    super(island,net,walls,79)
    Object.assign(this.points[6],at(59),{radius:30,owner:enemy(side)})
    const g:Group={...at(0),id:0,name:'Section',side,order:'advance',from:6,point:6,
      previous:-1,mobile:true,transport:nobody,alive:0,members:[],readyAt:0,boardAt:0,
      reconsider:0,arrived:0,escort:false}
    this.squads.push(g)
    this.player={...at(79),heading:Math.PI,hp:100000,ride:'foot',side:enemy(side)}
  }
  get foe(){return this.player!}
  add(kind:UnitKind,p:XYZ){
    const g=this.squads[0],u=member(this.units.length,kind,g.side,g.id)
    this.units.push(u);g.members.push(u.id);g.alive++
    this.bring(u,{...p,heading:bearing(p,this.foe)})
    if(u.vehicle)g.transport=u.id
    return u
  }
  step(n=1){
    for(let i=0;i<n;i++){
      this.time+=1/60
      this.grid.refresh(this.units);this.indexed=true
      this.stepUnits();this.advanceShots(1/60)
      this.indexed=false
    }
  }
  shoot(u:Actor){
    u.target=-1;u.nextShot=this.time
    this.fire(u,{...this.foe,y:mid(this.foe)})
  }
  sweep(){this.advanceShots(1/60)}
}

for(const side of ['alien','human'] as const){
  test(side+' section switches overwatch and advances through the capture circle',()=>{
    const b=new Section(side)
    const roster:UnitKind[]=side==='human'?['rifle','heavy','rifle','rifle','rifle']:
      ['hunter','brute','hunter','drone','hunter']
    for(const [i,kind] of roster.entries())b.add(kind,at(0,i*3-6))
    const guards=new Set<number>(),runners=new Set<number>(),inside=new Set<number>()
    let together=0
    for(let i=0;i<120;i++){
      b.step(6)
      let moving=false,watching=false
      for(const u of b.units){
        if(u.pace>kit[u.kind].pace*1.05){runners.add(u.id);moving=true}
        if(u.pace<.8&&b.time-u.lastShot<1.6){guards.add(u.id);watching=true}
        if(distSq(u,b.points[6])<30**2)inside.add(u.id)
      }
      if(moving&&watching)together++
    }
    assert.ok(together>24,'sustained fire from a supporting element')
    assert.ok([...guards].filter(id=>runners.has(id)).length>=2,'members exchange roles')
    assert.ok(inside.size>=4,'section must keep closing on the objective')
  })
}

test('a near miss suppresses a soldier without creating a sighting of the shooter',()=>{
  const b=new Section()
  const u=b.add('rifle',at(0)),ally=b.add('rifle',at(-9))
  const from={...at(20,1),y:u.y+1.23},end={...at(-6,1),y:u.y+1.23}
  b.emit('fire',from,'rifle',{...at(4,1),y:u.y+1.23})
  assert.equal(u.watch.pinned,0,'hit an intervening object')
  b.emit('fire',from,'launcher',end)
  b.emit('fire',from,'rifle',end,1,ally.id)
  assert.equal(u.watch.pinned,0,'friendly or predicted trajectory')
  b.emit('fire',from,'rifle',end)
  assert.ok(u.watch.pinned>.8&&ally.watch.pinned===0)
  assert.equal(u.hp,u.maxHp)
  assert.equal(u.target,nobody)
  assert.equal(contact(b.units,b.squads[0],u,b.time),undefined)
  u.watch.pinned=0
  const shot=b.shots[0]
  Object.assign(shot,at(1.75,1.3),{live:true,y:u.y+1.23,vz:210,expires:.5,source:33,side:'alien'})
  b.sweep()
  assert.ok(u.watch.pinned>.8&&u.hp===u.maxHp)
})

test('crossing allies block fire and make a supporting gunner change firing lane',()=>{
  const b=new Section(),gunner=b.add('heavy',at(0)),ally=b.add('rifle',at(6))
  b.shoot(gunner)
  assert.ok(gunner.watch.masked>b.time)
  assert.equal(b.events.length,0)
  assert.equal(gunner.ammo,kit.heavy.magazine)
  Object.assign(ally,at(6,5))
  b.shoot(gunner)
  assert.equal(b.events[0]?.kind,'fire')
})

test('a report stays at its last sighting, expires and cannot convey an actor through a building',()=>{
  const b=new Section(),witness=b.add('rifle',at(0,12)),waiting=b.add('rifle',at(0))
  const wall=at(10)
  b.land.obstacles.add('building',wall.x,wall.y,wall.z,9,3,0,9)
  b.step(18)
  assert.equal(waiting.target,nobody)
  assert.equal(witness.target,-1)
  const report=contact(b.units,b.squads[0],waiting,b.time)!
  assert.ok(report&&distSq(report,b.foe)<.6)
  Object.assign(b.foe,at(48,18))
  assert.ok(distSq(report,b.foe)>25**2)
  assert.equal(contact(b.units,b.squads[0],waiting,b.time+5),undefined)
  witness.hp=0
  assert.equal(contact(b.units,b.squads[0],waiting,b.time),undefined)
})

test('a defended post sends scouts on opposite flanks but retains its support gun and a last defender',()=>{
  const b=new Section(),g=b.squads[0],goal=b.points[g.point]
  goal.owner=g.side
  const one=b.add('rifle',at(24,-1)),rear=b.add('heavy',at(24)),two=b.add('rifle',at(24,1))
  const noise=report('alien',at(58),'rifle',1)
  const send=(u:Actor,when=2)=>search(b.land,b.units,u,g,noise,when,false)
  assert.ok(send(one)&&send(two)&&!send(rear))
  assert.ok((one.toX-one.x)*(two.toX-two.x)<0)
  assert.ok(!send(one,12))
  rear.hp=0;one.hp=0
  assert.ok(!send(two),'do not abandon the post')
})

test('a burst outside the flag draws one scout, leaving cover even during another engagement',()=>{
  const b=new Section(),g=b.squads[0],goal=b.points[g.point]
  goal.owner=g.side
  const far=b.add('rifle',at(53)),heavy=b.add('heavy',at(75)),near=b.add('rifle',at(70))
  const shot=at(116)
  let noise=report('alien',shot,'pulse',1)
  const send=(u:Actor,when=1.5)=>search(b.land,b.units,u,g,noise,when,false,true)
  assert.ok(!send(near))
  noise=report('alien',shot,'pulse',1.14,noise)
  assert.ok(!send(near))
  noise=report('alien',shot,'pulse',1.28,noise)
  assert.ok(!send(heavy)&&!send(far)&&send(near))
  assert.equal(near.target,nobody)
  assert.ok(near.watch.run&&distSq({x:near.toX,z:near.toZ},noise)<distSq(near,noise))
  assert.ok(!send(near,7))
  assert.ok(!report('alien',shot,'pulse',2,noise).burst)
  assert.ok(!report('alien',at(154),'pulse',1.4,noise).burst)
  assert.ok(!report('human',shot,'rifle',1.4,noise).burst)
  heavy.target=-1
  assert.ok(!send(near),'the shooter is already in sight')
  heavy.hp=0
  Object.assign(far,at(18))
  assert.ok(!send(near),'another survivor outside the circle cannot cover the flag')
})

test('a scout advances toward sustained fire without acquiring a shooter through masonry',()=>{
  const b=new Section('alien'),goal=b.points[6]
  goal.owner='alien'
  Object.assign(b.foe,at(116))
  const wall=at(105)
  b.land.obstacles.add('building',wall.x,wall.y-1,wall.z,50,3,0,9)
  const scout=b.add('hunter',at(75,-2)),rear=b.add('brute',at(72)),guard=b.add('hunter',at(55,3))
  for(let i=0;i<3;i++){b.step(8);b.emit('fire',b.foe,'rifle')}
  b.step(210)
  assert.ok(distSq(scout,goal)>goal.radius**2)
  assert.ok([rear,guard].every(u=>distSq(u,goal)<goal.radius**2))
  assert.ok(b.units.every(u=>u.target===nobody&&!u.watch.x))
  assert.ok(!b.events.some(e=>e.kind==='fire'&&e.source>=0))
})

test('a saved pair of reports can still become a burst, with bounded history',()=>{
  const b=new Battle(island,net,obstacles),copy=new Battle(island,net,obstacles)
  const p:BattlePlayer={...b.spawn('human'),hp:100,invulnerable:true,side:'human',ride:'foot'}
  for(let i=0;i<2;i++){b.update(.1,p);b.emit('fire',p,'rifle')}
  const state=b.snapshot()
  assert.equal(state.heard?.burst,2)
  assert.ok(copy.restore(state))
  copy.update(.1,p);copy.emit('fire',p,'rifle')
  assert.equal(copy.snapshot().heard?.burst,3)
  assert.ok(!copy.restore({...state,heard:{...state.heard,burst:99}}))
})

test('only the wounded soldier can spot repeated flashes through one layer of foliage',()=>{
  for(const cover of ['leaves','thicket','wall']){
    const b=new Section(),walls=b.land.obstacles
    const u=b.add('rifle',at(0)),ally=b.add('rifle',at(0,3))
    walls.flora=new Map()
    for(const n of cover==='thicket'?[60,70]:[70]){
      const p=at(n),id=(p.x>>6)+(p.z>>6)*128
      const cell=walls.flora.get(id)??{...p,items:[]}
      cell.items.push({...p,index:5,yaw:0,scale:1.2,warmth:.5})
      walls.flora.set(id,cell)
    }
    if(cover==='wall'){
      const p=at(55)
      walls.add('building',p.x,p.y-1,p.z,30,3,0,9)
    }
    for(let i=0;i<3;i++){
      b.step(8)
      b.emit('fire',b.foe,'pulse')
      b.hit(u.id,1,'pulse')
      u.readAt=ally.readAt=0
      b.step()
      assert.equal(u.target,i===2&&cover==='leaves'?-1:nobody,cover)
      assert.equal(ally.target,nobody)
    }
    b.step(42)
    assert.equal(u.target,nobody,'silence restores concealment')
  }
})

test('armour traverses toward a scout report without firing through a wall',()=>{
  const b=new Section(),tank=b.add('tank',at(0)),scout=b.add('rifle',at(8,21))
  const wall=at(16)
  b.land.obstacles.add('building',wall.x,wall.y,wall.z,12,4,0,8)
  tank.heading=tank.aimHeading=1.6
  b.step(88)
  assert.equal(tank.target,nobody)
  assert.ok(scout.lastSeen>0)
  assert.ok(Math.abs(tank.aimHeading)<.22)
  assert.ok(!b.events.some(e=>e.kind==='fire'&&e.source===tank.id))
})

test('a suppressed rifleman reaches a low wall, ducks behind it and peeks to return fire',()=>{
  const b=new Section(),u=b.add('rifle',at(0,2.4)),wall=at(2)
  b.land.obstacles.add('wall',wall.x,wall.y-.12,wall.z,3.8,.7,0,1.23)
  u.hitAt=0
  let behind=false,peeking=false
  for(let i=0;i<240;i++){
    b.step()
    const chest={...u,y:mid(u)}
    assert.ok(b.land.fits(u,u.kind,u.heading))
    if(u.crouch>.78&&!b.sight.clear({...b.foe,y:mid(b.foe)},chest))behind=true
    if(behind&&u.crouch<.28&&b.time-u.lastShot<.08)peeking=true
  }
  assert.ok(behind&&peeking)
})

test('a parked tank sealing a street makes the section take the outside of the buildings',()=>{
  const b=new Section()
  b.foe.hp=0
  const q=b.points[6]
  Object.assign(q,at(66),{radius:17})
  const team=Array.from({length:5},(_,i)=>b.add(i===1?'heavy':'rifle',at(0,i*1.6-3.2)))
  for(const sign of [-1,1]){
    const p=at(24,sign*9.2)
    b.land.obstacles.add('building',p.x,p.y-.5,p.z,9,9,0,8)
  }
  const tank=b.add('tank',at(24))
  tank.heading=Math.PI*.5;tank.state='parked';tank.squad=-1
  const arrived=new Set<number>(),around=new Set<number>()
  for(let i=0;i<35*60&&arrived.size<team.length;i++){
    b.step()
    for(const u of team){
      assert.ok(b.land.fits(u,u.kind,u.heading))
      if(Math.abs(u.x-start.x)>13.7)around.add(u.id)
      if(distSq(q,u)<q.radius**2)arrived.add(u.id)
    }
  }
  assert.equal(around.size,team.length)
  assert.equal(arrived.size,team.length)
})

test('road barricades shelter both factions and patrols stay out of sealed churchyards',()=>{
  const standDown=mobilise(island,net,obstacles)
  try{
    for(const side of ['human','alien'] as const){
      const b=new Section(side,obstacles),u=b.add(side==='human'?'rifle':'hunter',at(0))
      let hidden=0
      for(const wall of fieldPosts(obstacles)!){
        if(wall.kind!=='trench'&&wall.kind!=='barricade')continue
        const normal=(d:number)=>{
          const x=wall.x+d*Math.sin(wall.yaw),z=wall.z+d*Math.cos(wall.yaw)
          return {x,z,y:island.height(x,z)}
        }
        const from=normal(13),site=normal(-1.6)
        if(!b.land.fits(site,u.kind,0))continue
        Object.assign(u,site)
        from.y+=1.38
        if(!shelter(b.land,b.sight,b.units,b.squads[0],u,from,1))continue
        const x=u.coverX,z=u.coverZ,y=island.height(x,z)+kit[u.kind].height*.62-kit[u.kind].duck
        assert.ok(!b.sight.clear({x,y,z},from))
        assert.ok(b.land.open(x,z,kit[u.kind].radius))
        hidden++
      }
      assert.ok(hidden>60,side+' found only '+hidden+' protected positions')
      for(const yard of [{x:4189,z:6579},{x:1831,z:4653}]){
        assert.ok(enclosed(obstacles,yard.x,yard.z))
        for(let i=0;i<12;i++){
          const spot=b.land.stand(yard,3,i*.541,.48,0)
          assert.ok(!enclosed(obstacles,spot.x,spot.z))
          assert.ok(b.land.open(spot.x,spot.z,.48))
        }
      }
    }
  }finally{standDown()}
})

test('a live tactical checkpoint resumes pressure and observations and accepts older units',()=>{
  const b=new Battle(island,net,obstacles),restored=new Battle(island,net,obstacles)
  const p:BattlePlayer={...b.spawn('human'),hp:100,invulnerable:true,side:'human'}
  b.update(11,p)
  const state=b.snapshot()
  assert.ok(state.units.some(u=>u.watch.pinned>b.time))
  assert.ok(restored.restore(state))
  b.update(2,p);restored.update(2,p)
  assert.deepEqual(JSON.parse(JSON.stringify(restored.snapshot())),JSON.parse(JSON.stringify(b.snapshot())))
  const corrupt=structuredClone(state)
  corrupt.units[0].watch.pinned=1e8
  assert.ok(!restored.restore(corrupt))
  const legacy=JSON.parse(JSON.stringify(state))
  for(const u of legacy.units)delete u.watch
  restored.units[0].watch.pinned=restored.time+1
  assert.ok(restored.restore(legacy))
  assert.ok(restored.units.every(u=>!u.watch.pinned&&!u.watch.run&&!u.watch.x))
})
