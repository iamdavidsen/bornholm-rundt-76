import {test} from 'node:test'
import assert from 'node:assert/strict'
import {distSq} from '../src/math'
import {dispatchBank} from '../src/audio/dispatchBank'
import {Dispatch} from '../src/front/dispatch'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {island,net,obstacles} from './defence-terrain'

const plan={side:'alien',kit:'line',ride:'foot'} as const
function setup(){
  const c=new Campaign(island,net,obstacles,undefined,3497)
  c.deploy({...plan,point:6})
  c.p.protect(10)
  return c
}

test('the next flag survives an immediate refill and the promotion plays afterwards',()=>{
  const c=setup(),{war,p}=c,g=war.points[6]
  for(const u of war.units)if(u.side==='human'&&distSq(u,g)<225**2){u.hp=0;u.state='dead'}
  Object.assign(p,war.land.stand(g,12,.53,.65,0))
  g.capture=-.993
  c.stats.points=100
  c.weapons.mag.reserve--
  assert.ok(c.command(2))
  const input=still()
  while(c.time<.6)c.tick(input)
  assert.equal(g.owner,p.side)
  assert.equal(c.order?.id,2)
  assert.equal(c.weapons.mag.reserve,c.weapons.mag.profile.stock)
  c.say('Counterattack','report')
  assert.match(c.announcement,/Almindingen secured.*Push C Rønne/)
  assert.equal(c.promoted,false)
  while(c.time<3)c.tick(input)
  assert.equal(c.promoted,true)
  c.say('Counterattack','report')
  assert.equal(c.promoted,false)
  assert.equal(c.announcement,'Counterattack')
})

test('a capture without orders calls the next reachable junction and names the actual exposed posts',()=>{
  const c=setup(),{war,p}=c,g=war.points[6]
  for(const u of war.units){u.hp=0;u.state='dead'}
  for(const q of [war.points[5],war.points[7]]){q.capture=-1;q.owner='alien'}
  war.lines.refresh()
  Object.assign(p,war.land.stand(g,12,.53,.65,0))
  g.capture=-.993
  const input=still()
  while(c.time<.6)c.tick(input)
  assert.equal(g.owner,p.side)
  assert.equal(c.waypoint?.id,2)
  assert.match(c.announcement,/G secured .*Take C to cut off A · B · E/)
  assert.equal(war.directive,undefined)
  assert.equal(war.command,undefined)
})

test('a remote junction loss reroutes the player even with no isolated allies or timed assault',()=>{
  const c=setup(),{war,p}=c,g=war.points[6]
  Object.assign(p,war.land.stand(war.points[2],16,.53,.65,0))
  for(const u of war.units)if(u.side==='alien'&&distSq(u,g)<225**2){u.hp=0;u.state='dead'}
  const guard=war.units.find(u=>u.hp>0&&u.side==='human'&&!u.vehicle&&u.state!=='aboard')!
  Object.assign(guard,{x:g.x,y:g.y,z:g.z})
  g.owner='alien';g.capture=-.006;war.lines.refresh()
  assert.ok(c.command(2))
  assert.equal(c.order?.id,2)
  const radio=new Dispatch({preloadSquad(){},stopSquad(){},squadCall(){return true}})
  radio.start(c);radio.clear()
  const input=still()
  while(c.time<.6){c.tick(input);radio.update(c,0)}
  const loss=war.events.find(e=>e.kind==='neutral'&&e.point===g.id)
  assert.ok(loss&&!loss.cut&&!war.offensive)
  assert.equal(c.waypoint,g)
  assert.match(c.announcement,/Supply lost.*Retake G Almindingen/)
  assert.equal(radio.text,dispatchBank.alien.lost[0][2])
})

test('only an ordered relay can replace an explicit push, including a hold outside hostile HQ',()=>{
  const c=setup(),{war,p}=c
  for(const i of [6,7]){
    const q=war.points[i]
    q.capture=-1;q.owner='alien'
  }
  war.lines.refresh();war.bridges.refresh(c.time)
  const road=war.bridges.between(7,3)!
  assert.ok(road)
  Object.assign(p,road.stage.alien)
  assert.ok(c.command(0))
  assert.equal(c.waypoint,war.priority('alien'))
  assert.notEqual(c.waypoint,road)
  assert.ok(c.command(road.id))
  assert.match(c.announcement,/Push D–H relay/)
  assert.equal(c.waypoint,road)
  road.owner='alien';road.capture=-1
  assert.ok(c.command(road.id))
  assert.match(c.announcement,/Defend D–H relay/)
  c.retire();c.deploy(plan)
  assert.equal(c.waypoint,road)
  c.retire();c.deploy({...plan,ride:'fighter',entry:'portal'})
  assert.equal(c.waypoint,road)
})
