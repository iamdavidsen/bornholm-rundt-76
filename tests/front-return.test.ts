import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distSq} from '../src/math'
import {alive,enemy} from '../src/front/armature'
import type {Battle,Side} from '../src/front/battle'
import {operation} from '../src/front/chart'
import {mobilise} from '../src/front/fieldworks'
import {Campaign} from '../src/front/gameplay'
import {district} from '../src/front/lines'
import {still} from '../src/front/sides'
import {island,net,obstacles} from './defence-terrain'

// Two roads lead into G from the east and two more lead into H from
// the west. Control which road has troops, independent of AI timings.
function prepare(side:Side){
  const c=new Campaign(island,net,obstacles),w=c.war
  for(const id of [5,6,7]){
    w.points[id].owner=id===7?'alien':'human'
    w.points[id].capture=id===7?-1:1
  }
  w.lines.refresh()
  w.bridges.refresh(w.time)
  for(const a of w.units){a.hp=0;a.state='dead'}
  const plan={side,kit:'line',ride:'foot'} as const
  c.deploy({...plan,point:side==='human'?3:10})
  return {c,w,plan}
}

function pair(w:Battle,side:Side,at:{x:number;y:number;z:number}){
  const units=w.units.filter(a=>a.side===side&&a.squad>=0&&!a.vehicle&&!alive(a)).slice(0,2)
  units.forEach((a,i)=>Object.assign(a,{x:at.x+i*3,y:at.y,z:at.z,hp:a.maxHp,state:'idle'}))
  return units
}

test('a remote push can rejoin a live relay on a second supplied approach',()=>{
  const {c,w,plan}=prepare('alien')
  const relay=w.bridges.between(9,6)!
  assert.ok(c.command(6))
  assert.deepEqual(w.lines.route('alien',6),[7,6])
  assert.equal(w.front('alien').goal.id,7)
  const team=pair(w,'alien',relay.stage.alien)
  assert.equal(w.front('alien').goal,relay)
  assert.deepEqual(operation(c,'alien',relay,false,true),[9,6])
  c.deploy(plan)
  assert.equal(district(w.points,c.p).id,9)
  assert.ok(distSq(c.p,relay)<125**2)
  assert.equal(c.waypoint,relay)
  assert.equal(c.order,w.points[6])
  relay.owner='human'
  assert.equal(w.front('alien').goal.id,7,'lost transmitter')
  relay.owner='neutral'
  team[0].hp=0
  assert.equal(w.front('alien').goal.id,7,'lone scout')
})

test('a named relay without a foothold keeps the preview, launch site and HUD on its road',()=>{
  for(const side of ['human','alien'] as const){
    const {c,w,plan}=prepare(side)
    const relay=w.bridges.between(3,7)!
    assert.ok(c.command(relay.id))
    const {goal}=w.front(side)
    assert.equal(goal.id,relay.source[side])
    assert.deepEqual(operation(c,side,goal,false,true),[goal.id,relay.source[enemy(side)]])
    c.deploy(plan)
    assert.equal(district(w.points,c.p),goal)
    assert.equal(c.waypoint,relay)
  }
})

test('an active launch replaces a quiet junction only on a short, supplied detour',()=>{
  const {c,w}=prepare('alien')
  assert.ok(c.command(5))
  assert.equal(w.front('alien').goal.id,8)
  pair(w,'alien',w.points[9])
  assert.equal(w.front('alien').goal.id,8)
  pair(w,'human',{...w.points[9],x:w.points[9].x+90})
  const {goal}=w.front('alien')
  assert.equal(goal.id,9)
  assert.deepEqual(operation(c,'alien',goal,false,true),[9,5])
  assert.equal(w.front('alien',8).goal.id,8,'explicit choice wins')
  w.points[9].owner='neutral'
  assert.equal(w.front('alien').goal.id,8)
})

test('automatic return can rescue an evacuated supplied town on either side',()=>{
  for(const side of ['human','alien'] as const){
    const {c,w,plan}=prepare(side)
    const home=w.points[side==='human'?3:10]
    const town=w.points[side==='human'?5:11]
    pair(w,side,home)
    pair(w,enemy(side),{...town,x:town.x+71})
    // The enemy has reached the edge, but hasn't entered the capture
    // circle yet. No surviving garrison is available as a squad anchor.
    assert.equal(w.front(side).goal,town)
    assert.equal(w.front(side,home.id).goal,home)
    assert.deepEqual(operation(c,side,town,false,true),[town.id])
    c.deploy(plan)
    assert.ok(distSq(c.p,town)<110**2)
    assert.equal(c.waypoint,town)
    c.tick(still())
    assert.equal(c.waypoint,town)
    town.owner=enemy(side)
    assert.notEqual(w.front(side).goal,town)
  }
})

test('an idle transmitter no longer outranks a much closer approach',()=>{
  const {w}=prepare('human')
  w.time=120
  const road=w.bridges.between(9,6)!
  const town=w.points[4]
  pair(w,'human',town)
  pair(w,'human',road.stage.human)
  const foes=pair(w,'alien',{...town,x:town.x+235})
  assert.ok(w.canSpawn('human',road.id))
  assert.equal(w.front('human').goal,town)
  assert.equal(w.front('human',road.id).goal,road)
  for(const unit of foes)Object.assign(unit,{x:road.x,y:road.y,z:road.z})
  assert.equal(w.front('human').goal,road)
})

test('the first step stays clear of the rally car and a returnee can board immediately',t=>{
  t.after(mobilise(island,net,obstacles))
  for(const side of ['human','alien'] as const){
    const {c,w,plan}=prepare(side)
    assert.ok(c.command(w.bridges.between(3,7)!.id))
    c.deploy(plan)
    const {p,car}=c
    assert.ok(c.road.hasCar)
    assert.ok(c.near)
    // A skimmer can be closer. Verify the car can be used on its own.
    for(const a of w.units)if(a.state==='parked')a.hp=0
    assert.equal(c.road.closest(p,w)?.kind,'car')
    for(let d=0;d<9;d+=.5){
      const x=p.x+Math.sin(p.heading)*d-car.x,z=p.z-Math.cos(p.heading)*d-car.z
      const s=Math.sin(car.heading),k=Math.cos(car.heading)
      assert.ok(Math.abs(x*k+z*s)>car.spec.width*.5+.6||Math.abs(x*s-z*k)>car.spec.length*.5+.6)
    }
    c.tick({...still(),use:true})
    assert.equal(p.ride,'car')
    assert.equal(c.waypoint,w.bridges.between(3,7))
  }
})
