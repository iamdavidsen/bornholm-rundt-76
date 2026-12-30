import {test} from 'node:test'
import assert from 'node:assert/strict'
import {angle,distSq,TAU} from '../src/math'
import {Campaign} from '../src/front/gameplay'
import type {BattlePose} from '../src/front/battleTypes'
import {district,openTo} from '../src/front/lines'
import {enemy,still} from '../src/front/sides'
import {localPoint} from '../src/race/airspace'
import {net,island,obstacles} from './defence-terrain'

function line(){
  const c=new Campaign(island,net,obstacles)
  // Seed 76 reaches this control line near the first F–I relay fight.
  for(const p of c.war.points){
    p.owner=p.id<=5?'human':'alien'
    p.capture=p.id<=5?1:-1
  }
  c.war.lines.refresh()
  c.war.bridges.refresh(c.war.time)
  return c
}

function check(c:Campaign,anchor:BattlePose,mode:'front'|'portal'|'chute'){
  const {war,p,air}=c
  const reach=mode==='chute'?119:mode==='portal'?642:410
  assert.ok(p.airborne)
  assert.ok(Math.abs(Math.sqrt(distSq(anchor,p))-reach)<1e-6)
  assert.ok(Math.abs(angle(p.heading-Math.atan2(anchor.x-p.x,p.z-anchor.z)))<1e-7)
  assert.ok(Math.abs(angle(p.heading-Math.atan2(p.vx,-p.vz)))<1e-7)
  assert.equal(p.aimHeading,p.heading)
  const floor=Math.max(anchor.y,island.height(p.x,p.z),island.waterline(p.x,p.z))
  assert.ok(p.y>=floor+(mode==='chute'?136:mode==='portal'?138:137)-1e-6)
  for(let i=0;i<=12;i++){
    const t=i/12
    const d=district(war.points,{x:p.x+(anchor.x-p.x)*t,z:p.z+(anchor.z-p.z)*t})
    assert.notEqual(d.owner,enemy(p.side))
    assert.ok(openTo(d,p.side))
  }
  if(mode==='portal'){
    const g=air.gate
    assert.equal(distSq(g,p),0)
    assert.equal(g.y,p.y)
    assert.ok(Math.abs(angle(p.heading-g.heading+Math.PI))<1e-7)
    for(let i=0;i<8;i++){
      const a=i*TAU/8,x=g.x+Math.sin(a)*87,z=g.z+Math.cos(a)*87
      assert.ok(g.y>=Math.max(island.height(x,z),island.waterline(x,z))+132-1e-6)
      const d=district(war.points,{x,z})
      assert.notEqual(d.owner,enemy(p.side))
      assert.ok(openTo(d,p.side))
    }
  }
}

test('A Mako approaching F–I cannot begin in occupied Østerlars',()=>{
  const c=line(),{p,war,air}=c
  // The actual approach and sightline at 40.0167 s. Looking backwards
  // across a bend at Rø reaches a third district beyond the road.
  const x=4357.8237579766055,z=2998.9701103506586
  const at={x,z,y:island.height(x,z),heading:.42978252904778097}
  assert.equal(district(war.points,at).label,'F')
  assert.equal(district(war.points,localPoint(at,at.heading,0,-410,0)).label,'J')
  p.deploy('human','line',at)
  air.deploy(p,at,'front',war)
  assert.equal(district(war.points,p).label,'F')
  assert.ok(Math.abs(angle(p.heading-at.heading))<.15)
  check(c,at,'front')
})

test('All approach bearings preserve the foothold, flight height and portal clearance',()=>{
  const c=line(),{p,war,air}=c
  assert.ok(war.crossings.length>=2)
  let chute=0,portal=0
  for(const q of war.crossings)for(const side of ['human','alien'] as const){
    for(let i=0;i<16;i++){
      const at={...q.stage[side],heading:i*TAU/16}
      p.deploy(side,'line',at)
      p.drop(island,at.heading,war)
      check(c,at,'chute')
      if(Math.abs(angle(p.heading-at.heading))>.001)chute++
      p.deploy(side,'line',at)
      air.deploy(p,at,'front',war)
      check(c,at,'front')
      if(side==='alien'){
        p.deploy(side,'line',at)
        air.deploy(p,at,'portal')
        const baseline=p.heading
        p.deploy(side,'line',at)
        air.deploy(p,at,'portal',war)
        check(c,at,'portal')
        if(Math.abs(angle(p.heading-baseline))>.001)portal++
      }
    }
  }
  assert.ok(chute>0&&portal>0)
})

test('Territory constrains insertion only. Pilots can cross the front after launch',()=>{
  const c=line(),{war,p,air}=c
  const site=war.crossings.find(q=>q.source.human===5&&q.source.alien===8)!
  const {human,alien}=site.stage
  const at={...human,heading:Math.atan2(alien.x-human.x,human.z-alien.z)}
  p.deploy('human','line',at)
  air.deploy(p,at,'front',war)
  check(c,at,'front')
  const yaw=p.heading,a=still()
  for(let i=0;i<780;i++)air.pilotStep(war,p,a,1/120,obstacles)
  assert.equal(district(war.points,p).owner,'alien')
  assert.ok(p.living&&p.airborne&&Math.abs(angle(p.heading-yaw))<.001)
})

test('Campaign deployment uses the live crossing on both sides of the road',()=>{
  const c=line(),{war}=c
  const site=war.crossings.find(q=>q.source.human===5&&q.source.alien===8)!
  for(const side of ['human','alien'] as const){
    const squad=war.units.filter(u=>u.hp>0&&u.side===side&&u.squad>=0&&!u.vehicle&&u.state!=='aboard').slice(0,2)
    for(const u of squad)Object.assign(u,site.stage[side])
    assert.ok(war.canSpawn(side,site.id))
  }
  for(const side of ['human','alien'] as const)for(const mode of ['front','chute','portal'] as const){
    if(mode==='portal'&&side==='human')continue
    c.retire()
    const anchor=war.spawn(side,site.id)
    assert.equal(anchor.crossing,site.id)
    c.deploy({side,point:site.id,kit:'line',ride:mode==='chute'?'foot':side==='human'?'jet':'fighter',
      entry:mode==='portal'?'portal':'front',airdrop:mode==='chute'})
    check(c,anchor,mode)
    if(mode==='chute')assert.equal(c.waypoint?.id,site.id)
  }
})
