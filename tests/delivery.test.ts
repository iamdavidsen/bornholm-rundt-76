import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Campaign} from '../src/front/gameplay'
import {inventory,occupied,approachSeconds,turnaround} from '../src/front/delivery'
import {Car,FIXED_DT} from '../src/drive/physics'
import {distSq} from '../src/math'
import {still} from '../src/front/sides'
import type {Side} from '../src/front/battleTypes'
import {net,island,obstacles} from './defence-terrain'

function base(side:Side){
  const c=new Campaign(island,net,obstacles,new Car('rs'))
  c.deploy({side,point:side==='human'?3:10,ride:'foot',kit:'line'})
  return c
}
function run(c:Campaign,duration:number){
  const a=still()
  for(let i=0;i<Math.round(duration/FIXED_DT);i++)c.tick(a)
}

test('vehicle drops give parked aircraft wing clearance even outside the central fuselage',()=>{
  const c=base('human')
  const aircraft=c.war.extra.find(q=>q.wing&&q.radius>0)!
  const pose={x:aircraft.x+aircraft.wing!.halfSpan+4,z:aircraft.z,y:aircraft.y,heading:0}
  assert.equal(occupied(pose,'tank',c.road,c.war,c.p),true)
  aircraft.radius=0
  assert.equal(occupied(pose,'tank',c.road,c.war,c.p),false)
})

for(const side of ['human','alien'] as const)for(const kind of inventory[side]){
  test(side+' can summon '+kind+' on foot, board it and retain the supply timer across a save',()=>{
    const c=base(side)
    if(kind==='car'){
      assert.ok(c.road.hasCar)
      assert.match(c.deliver(kind),/nearby/)
      c.road.parked.hit(50000)
    }
    assert.equal(c.deliver(kind),'')
    const q=c.dispatch!
    assert.equal(q.landed,false)
    assert.ok(distSq(c.p,q)>10**2&&distSq(c.p,q)<27**2)
    assert.equal(occupied(q,kind,c.road,c.war,c.p),false)
    assert.match(c.deliver(kind),/inbound/)
    run(c,approachSeconds-.06)
    assert.ok(!q.resolved)
    run(c,.12)
    assert.ok(q.landed)
    assert.ok(occupied(q,kind,c.road,c.war,c.p))
    assert.ok(c.deliveryWait>turnaround[kind]-.14)
    const snapshot=c.checkpoint()
    const restored=new Campaign(island,net,obstacles,new Car('rs'))
    assert.ok(restored.restore(snapshot))
    assert.equal(restored.deliveryWait,c.deliveryWait)
    assert.equal(restored.dispatch,undefined)
    const rightX=Math.cos(q.heading),rightZ=Math.sin(q.heading)
    c.p.x=q.x+rightX*3.47;c.p.z=q.z+rightZ*3.47
    c.p.y=island.height(c.p.x,c.p.z)
    c.p.aimHeading=c.p.heading=q.heading-Math.PI/2
    assert.equal(c.road.closest(c.p,c.war)?.kind,kind)
    c.tick({...still(),use:true})
    assert.equal(c.p.ride,kind)
    run(c,4.2)
    assert.equal(c.dispatch,undefined)
    assert.match(c.deliver(kind),/standing/)
  })
}

test('a late obstruction aborts a vehicle delivery without a new hull or a full cooldown',()=>{
  const c=base('human')
  assert.match(c.deliver('skimmer'),/faction/)
  assert.equal(c.deliver('tank'),'')
  const q=c.dispatch!
  run(c,approachSeconds-.1)
  const count=c.war.units.length
  c.p.x=q.x;c.p.z=q.z;c.p.y=q.y
  run(c,.22)
  assert.ok(q.resolved&&!q.landed)
  assert.equal(c.war.units.length,count)
  assert.match(c.caption,/blocked/)
  run(c,4)
  assert.equal(c.deliveryWait,0)
})

test('the drop is for the current life and cannot be ordered from the air',()=>{
  const c=base('alien')
  assert.equal(c.deliver('skimmer'),'')
  c.deploy({side:'human',ride:'foot',kit:'recon',point:3,airdrop:true})
  assert.equal(c.dispatch,undefined)
  assert.match(c.deliver('tank'),/standing/)
  assert.equal(c.deliveryWait,0)
})
