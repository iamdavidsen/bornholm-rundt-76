import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distSq} from '../src/math'
import {project} from '../src/race/line'
import {Battle,type BattlePlayer} from '../src/front/battle'
import {alive,enemy,sign} from '../src/front/armature'
import {district} from '../src/front/lines'
import {island,net,obstacles} from './defence-terrain'

const make=()=>new Battle(island,net,obstacles)
const json=<T>(q:T):T=>JSON.parse(JSON.stringify(q))

function splitFront(){
  const b=make()
  for(const i of [5,6,7]){
    const owner=i===7?'alien':'human'
    b.points[i].owner=owner;b.points[i].capture=sign(owner)
  }
  b.lines.refresh();b.bridges.refresh(0)
  return b
}

test('a secured mast keeps its deployment on the supplied shoulder as guards patrol across the boundary',()=>{
  for(const side of ['alien','human'] as const){
    const b=splitFront()
    const relay=side==='alien'?b.bridges.between(3,7)!:b.bridges.between(6,9)!
    const source=relay.source[side]
    assert.equal(district(b.points,relay).owner,enemy(side))
    const [guard,partner]=b.units.filter(u=>u.side===side&&alive(u)&&!u.vehicle&&u.kind!=='drone')
    for(const u of b.units)if(u!==guard&&u!==partner)u.hp=0
    Object.assign(guard,relay.stage[side])
    Object.assign(partner,{x:relay.x,y:relay.y,z:relay.z})
    assert.equal(b.canSpawn(side,relay.id),false,'a neutral mast still needs the shoulder')
    relay.owner=side;relay.capture=sign(side)
    assert.ok(b.canSpawn(side,relay.id))
    const drop=b.spawn(side,relay.id)
    assert.equal(drop.crossing,relay.id)
    assert.equal(district(b.points,drop).id,source)
    assert.ok(distSq(drop,relay)>relay.radius**2)
    partner.y+=20
    assert.equal(b.canSpawn(side,relay.id),false,'one defender is insufficient')
    partner.y=relay.y
    relay.owner=enemy(side)
    assert.equal(b.canSpawn(side,relay.id),false)
    relay.owner=side
    b.points[source].owner='neutral'
    assert.equal(b.canSpawn(side,relay.id),false,'the source must remain supplied')
  }
})

test('ordered relief patrols continue down the road from a captured relay on both fronts',()=>{
  for(const side of ['human','alien'] as const){
    const b=splitFront()
    const relay=side==='human'?b.bridges.between(3,7)!:b.bridges.between(6,9)!
    const source=relay.source[side],end=relay.source[enemy(side)]
    const line=b.land.path(source,end)
    const mast=project(line,relay.x,relay.z,0,Infinity).s
    // Let the reserve patrol take over the order without other units
    // capturing the relay or the next town ahead of it.
    for(const u of b.units){u.hp=0;u.state='dead'}
    for(const g of b.squads){
      g.alive=0
      if(g.side!==side||!b['reserves'].includes(g))g.readyAt=Number.MAX_SAFE_INTEGER
    }
    for(const q of b.crossings)q.next={human:Number.MAX_SAFE_INTEGER,alien:Number.MAX_SAFE_INTEGER}
    const p:BattlePlayer={...b.points[source],side,heading:0,ride:'foot',hp:100,invulnerable:true}
    b.update(0,p)
    b.order(relay.id)
    const flight=b.reliefFlight
    assert.ok(flight)
    const team=b.squads[flight.squad]
    p.hp=0
    b.update(flight.eta+.25,p)
    // An order to a patrol already at the transmitter initially covers
    // the local fight. The following leg can take several minutes.
    p.hp=100
    assert.equal(b.order(relay.id)?.id,team.id)
    assert.ok(b.command!.until<=b.time+91)
    p.hp=0
    while(b.time<35&&(relay.owner!==side||b.command?.road!==undefined))b.update(.5,p)
    assert.equal(relay.owner,side)
    assert.equal(b.command?.squad,team.id)
    assert.equal(team.point,end)
    assert.equal(b.command!.until,b.directive!.until)
    assert.ok(b.command!.until>=b.time+(line.at(-1)!.s-mast)/3.85)
    for(const id of team.members)assert.ok(Math.abs(b.units[id].routeS-mast)<55)
    b.update(16,p)
    assert.ok(project(line,team.x,team.z,0,Infinity).s>mast+35)
  }
})

test('a checkpoint preserves the ordered squad’s contested relay report between decisions',()=>{
  const b=make()
  b.points[5].owner='human'
  b.points[5].capture=1
  b.lines.refresh()
  b.bridges.refresh(0)
  const relay=b.crossings[0]
  for(const side of ['human','alien'] as const){
    const squad=b.squads.find(g=>g.side===side&&g.alive&&!g.mobile&&g.transport<0)!
    squad.members.forEach((id,i)=>{
      const x=relay.x+(side==='human'?-10:10),z=relay.z+3*i
      Object.assign(b.units[id],{x,y:island.height(x,z),z,toX:x,toZ:z})
    })
  }
  const p:BattlePlayer={...relay.stage.alien,side:'alien',ride:'foot',hp:100,invulnerable:true}
  b.update(.5,p)
  assert.ok(relay.contested)
  const team=b.order(relay.id)
  assert.ok(team)
  const save=json(b.snapshot())
  const rally=save.rallies?.find(a=>a.squad===team.id)
  assert.ok(rally?.contested)
  const copy=make()
  assert.ok(copy.restore(save))
  assert.deepEqual(copy.snapshot().rallies,save.rallies)
  b.update(.35,p)
  copy.update(.35,{...p})
  const members=(w:Battle)=>json(team.members.map(id=>w.units[id]))
  assert.deepEqual(members(copy),members(b))

  assert.equal(copy.restore({...save,rallies:[{...rally,contested:1}]}),false)
  delete rally.contested
  assert.ok(copy.restore(save))
  assert.deepEqual(copy.snapshot().rallies,save.rallies)
})
