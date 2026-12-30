import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {distSq} from '../src/math'
import {project} from '../src/race/line'
import {Battle,type BattlePlayer,type Side} from '../src/front/battle'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {mission,opening} from '../src/front/intelligence'
import {columns} from '../src/front/columns'
import {Approach,driveLine} from '../src/front/navigator'
import {alive,enemy,sign} from '../src/front/armature'
import {district,border,headquarters,linked,openTo} from '../src/front/lines'
import {mobilise} from '../src/front/fieldworks'
import {net,island,obstacles} from './defence-terrain'

const make=()=>new Battle(island,net,obstacles)
const sides=['human','alien'] as const
const json=<T>(q:T):T=>JSON.parse(JSON.stringify(q))
function occupy(b:Battle,id:number,side:Side|'neutral'){
  const q=b.points[id]
  q.owner=side;q.capture=side==='neutral'?0:sign(side)
  b.lines.refresh()
}
function solo(b:Battle){
  for(const g of b.squads)g.readyAt=Number.MAX_SAFE_INTEGER
  for(const u of b.units){u.hp=0;u.state='dead'}
}
const boots=(at:{x:number;y:number;z:number},side:Side):BattlePlayer=>({
  x:at.x,y:at.y,z:at.z,heading:0,ride:'foot',side,hp:100,invulnerable:true
})

test('displaced garrisons reopen the roads and only the home guard stays at HQ',()=>{
  for(const side of sides){
    const b=make(),base=b.points[headquarters(side)]
    const guards=b.squads.filter(g=>g.side===side&&!g.mobile)
    const home=guards.filter(g=>g.point===base.id),field=guards.filter(g=>g.point!==base.id)
    assert.equal(home.reduce((n,g)=>n+g.alive,0),8)
    for(const q of b.points)if(!q.base)occupy(b,q.id,enemy(side))
    // No linked towns remain. Field crews must make a real sortie
    // instead of silently turning into additional permanent HQ units.
    for(const g of guards){
      g.alive=0
      for(const i of g.members){b.units[i].hp=0;b.units[i].state='dead'}
      b['send'](g)
      assert.equal(g.from,base.id)
      assert.equal(g.point===base.id,home.includes(g))
      if(field.includes(g))assert.ok(base.links.includes(g.point))
      assert.equal(b.drops.at(-1)?.squad,g.id)
    }
    const town=base.links[0]
    occupy(b,town,side)
    b.drops.length=0
    // A heavily occupied post can have a lower defence priority
    // than HQ. A reserve guard must still go to the post.
    b.points[town][side]=50
    for(const g of field){
      b['send'](g)
      assert.equal(g.point,town)
    }
  }
})

test('old saves release surplus HQ guards on the roads without moving their feet or changing their role',()=>{
  for(const side of sides){
    const b=make(),base=b.points[headquarters(side)]
    const home=b.squads.filter(g=>g.side===side&&!g.mobile&&g.point===base.id)
    const squad=b.squads.find(g=>g.side===side&&!g.mobile&&g.point!==base.id)!
    squad.from=squad.point=base.id
    b['deploy'](squad,0)
    b['assign']()
    const c=make()
    assert.ok(c.restore(json(b.snapshot())))
    const g=c.squads[squad.id]
    const positions=()=>g.members.map(i=>[c.units[i].x,c.units[i].z])
    const before=positions()
    c.time=40;g.arrived=1;g.reconsider=0
    c['assign']()
    assert.equal(g.mobile,false)
    assert.equal(g.order,'advance')
    assert.equal(g.from,base.id)
    assert.ok(base.links.includes(g.point))
    assert.deepEqual(positions(),before)
    for(const crew of home)assert.equal(c.squads[crew.id].point,base.id)
  }
})

test('both sides land on their own shoulder of D–H without opening the airfield to enemy patrols',()=>{
  const b=make()
  for(const i of [5,6])occupy(b,i,'human')
  occupy(b,7,'alien')
  b.bridges.refresh(0)
  const q=b.bridges.between(3,7)!
  assert.ok(q)
  assert.equal(district(b.points,q).base,'human')
  assert.equal(b.inRange('alien',q),false)
  assert.equal(b['airPatrol']({side:'alien',destination:q.stage.alien,approach:0,seconds:10,sweep:q}),undefined)
  for(const side of sides){
    b['contest'](q,side)
    const flight=b.drops.find(f=>f.side===side)
    assert.ok(flight?.sweep)
    assert.equal(flight.launch,q.source[side])
    assert.equal(district(b.points,flight.destination).id,q.source[side])
    assert.equal(distSq(flight.sweep,q),0)
    assert.ok(distSq(flight.destination,q)>50**2)
  }
  assert.equal(b.canSpawn('alien',3),false)
  assert.ok(!openTo(b.points[3],'alien'))
  // The town is still a valid attack, but the patrol lost its depot.
  occupy(b,7,'neutral')
  assert.ok(openTo(b.points[7],'alien'))
  b['transit']()
  assert.deepEqual(b.drops.map(d=>d.side),['human'])
})

test('an order at a border mast brings the finite relief flight from the right post on either side',()=>{
  for(const side of sides){
    const b=make()
    for(const i of [5,6])occupy(b,i,'human')
    occupy(b,7,'alien')
    b.bridges.refresh(0)
    const q=b.bridges.between(3,7)!
    const p=boots(b.points[headquarters(side)],side)
    b.update(0,p)
    assert.ok(b.order(q.id))
    const f=b.reliefFlight
    assert.ok(f?.sweep)
    assert.equal(f.launch,q.source[side])
    assert.equal(distSq(f.sweep,q),0)
    assert.equal(distSq(f.destination,q.stage[side]),0)
    assert.equal(distSq(f.origin,b.points[q.source[side]]),0)
    const c=make()
    assert.ok(c.restore(json(b.snapshot())))
    assert.equal(c.reliefFlight?.launch,q.source[side])
  }
})

test('armoured crews dismount and capture a relay on the way, then resume the same route',()=>{
  for(const side of sides){
    const b=make()
    occupy(b,5,'human')
    b.bridges.refresh(0)
    const q=b.crossings.find(v=>!v.links.some(k=>b.points[k].base))!
    const g=b.squads.find(v=>v.side===side&&v.mobile&&v.transport>=0&&v.alive)!
    solo(b)
    g.from=q.source[side];g.point=q.source[enemy(side)]
    const path=b.land.path(g.from,g.point)
    const mark=project(path,q.x,q.z,0,Infinity).s
    b['deploy'](g,path.at(-1)!.s-mark+92)
    b['assign']()
    const route=[g.from,g.point]
    assert.equal(b['station'](g),q)
    g.escort=true
    assert.equal(b['station'](g),undefined)
    g.escort=false
    b.command={squad:g.id,point:g.point,side,mode:'advance',until:80}
    assert.equal(b['station'](g),undefined)
    b.command=undefined
    const p={...boots(b.points[headquarters(side)],side),airborne:true}
    b.update(2,p)
    assert.ok(g.members.some(i=>!b.units[i].vehicle&&alive(b.units[i])),'crew dismounted')
    b.update(32,p)
    assert.equal(q.owner,side)
    assert.equal(b['station'](g),undefined)
    assert.deepEqual([g.from,g.point],route)
    assert.ok(b.units[g.transport].routeS>mark+28,'column pushed beyond the mast')
  }
})

test('drones contest a transmitter but need ground support to secure it',()=>{
  const b=make()
  occupy(b,5,'human')
  b.bridges.refresh(0)
  const q=b.crossings[0]
  const at={x:q.x,y:q.y,z:q.z}
  const actors=(kind:'drone'|'hunter'|'rifle')=>b.units.filter(u=>u.kind===kind&&alive(u)).slice(0,2).map(u=>({...u,...at}))
  const drones=actors('drone')
  assert.equal(drones.length,2)
  const guard=actors('rifle')[0],hunter=actors('hunter')[0]
  b.bridges.hold(q,12,12,drones,undefined)
  assert.equal(q.capture,0)
  assert.equal(q.alien,2)
  b.bridges.hold(q,12,24,[...drones,guard],undefined)
  assert.ok(q.contested)
  assert.equal(q.capture,0)
  b.bridges.hold(q,12,36,[...drones,hunter],undefined)
  assert.equal(q.owner,'alien')
  q.capture=0;q.owner='neutral'
  b.bridges.hold(q,12,48,drones,boots(at,'alien'))
  assert.equal(q.owner,'alien')
})

test('the first line has three shared sectors and every opening column has a real supply source',()=>{
  for(const seed of [76,77,902]){
    const b=new Battle(island,net,obstacles,seed)
    assert.deepEqual(b.points.filter(border).map(q=>q.label),['F','G','H'])
    for(const g of b.squads){
      assert.ok(linked(b.points[g.from],g.side))
      assert.ok(openTo(b.points[g.point],g.side))
      if(!g.alive)continue
      const region=district(b.points,g)
      assert.notEqual(region.owner,enemy(g.side),g.name+' in '+region.name)
    }
    for(const side of sides){
      assert.equal(b.lines.income(side),5)
      const base=b.points[headquarters(side)]
      assert.equal(base.base,side)
      assert.equal(b.lines.route(enemy(side),base.id).length,0)
      for(const q of b.points){
        if(q.owner===enemy(side)){
          assert.ok(!b.canSpawn(side,q.id))
          const at=b.spawn(side,q.id)
          assert.notEqual(district(b.points,at).owner,enemy(side))
        }
      }
    }
  }
})

test('both sides commit available reserves when a supply junction comes under attack',()=>{
  for(const side of sides){
    const b=make()
    solo(b)
    // Rønne links the north-west to Guard HQ. Choir-held Rø links
    // Hammershus and Hasle to the east. Both have a route for relief.
    const layout=side==='human'?'HHHHHAAAAAAAA':'AAHHHAAAAAAAA'
    for(const [id,m] of Array.from(layout).entries())occupy(b,id,m==='H'?'human':'alien')
    const q=b.points[side==='human'?2:5]
    assert.ok(b.lines.stakes(q,enemy(side)).cut>=2)
    b.bridges.refresh(0)
    for(const mast of b.crossings)mast.next.human=mast.next.alien=60
    const pilots=b['reserves'].filter(g=>g.side===side).slice(0,4)
    for(const g of pilots.slice(0,2))g.readyAt=0
    const p=boots(q,enemy(side))
    q.capture=sign(side)*.966
    b.update(.25,p)
    assert.ok(!b.drops.length,'keep two patrols in reserve')
    for(const g of pilots)g.readyAt=0
    q.capture=sign(side)*.966
    b.update(.25,p)
    assert.equal(b.drops.length,1)
    const flight=b.drops[0]
    assert.equal(flight.side,side)
    assert.equal(flight.point,q.id)
    assert.equal(flight.launch,b.lines.convoy(side,q.id,headquarters(side))![1])
    assert.equal(distSq(q,flight.sweep!),0)
    assert.ok(distSq(q,flight.destination)>(q.radius+15)**2)
    assert.ok(b.events.some(e=>e.kind==='rally'&&e.point===q.id&&e.weapon==='reserve'))
    q.capture=sign(side)*.966
    b.update(.25,p)
    assert.equal(b.drops.length,1,'avoid duplicates while a shuttle is inbound')
    assert.ok(b.squads[flight.squad].members.every(i=>b.units[i].hp<=0))
    p.hp=0
    b.update(7,p)
    assert.ok(b.squads[flight.squad].members.every(i=>alive(b.units[i])))
    assert.ok(b.events.some(e=>e.kind==='reinforce'&&e.point===q.id))
  }
})

test('a lone player behind the line cannot seize a capital or back-cap a disconnected sector',()=>{
  for(const side of sides){
    const b=make()
    solo(b)
    const foe=enemy(side),base=headquarters(foe),far=side==='human'?12:0
    for(const id of [base,far]){
      const q=b.points[id],p=boots(q,side)
      assert.ok(!openTo(q,side))
      b.update(27,p)
      assert.equal(q.owner,foe)
      assert.equal(q.capture,sign(foe))
      assert.equal(b.order(),undefined)
      assert.ok(!b.backup)
      assert.ok(!b.canSpawn(side,id))
      assert.ok(!b.events.some(e=>e.kind==='capture'||e.kind==='neutral'))
    }
  }
})

test('neutralising Rønne cuts three more Guard sectors and retaking it restores them in the same tick',()=>{
  const b=make()
  solo(b)
  occupy(b,6,'alien')
  const road=b.points[2]
  assert.deepEqual(b.lines.stakes(road,'alien'),{cut:3,restore:0})
  assert.equal(b.lines.outlook(road,'alien')?.action,'cut')
  assert.equal(b.lines.outlook(road,'human')?.action,'defend')
  assert.equal(b.lines.outlook(road,'alien')?.labels,'A · B · E')
  assert.deepEqual(b.lines.outlook(road,'human')?.sectors.map(q=>q.id),[0,1,4])
  road.capture=.01
  b.update(.25,boots(road,'alien'))
  assert.equal(road.owner,'neutral')
  assert.equal(road.changedAt,.25)
  assert.equal(b.score.human,.25)
  assert.equal(b.lines.income('human'),1)
  assert.equal(b.events.find(e=>e.kind==='neutral')?.cut,3)
  for(const id of [0,1,4]){
    assert.equal(b.points[id].owner,'human')
    assert.ok(!b.canSpawn('human',id))
    assert.ok(!b.inRange('human',b.points[id]))
    assert.equal(b.lines.next('human',id)?.id,2)
  }
  assert.deepEqual(b.lines.route('human',0),[3,2,1,0])
  assert.deepEqual(b.lines.stakes(road,'human'),{cut:0,restore:3})
  assert.equal(b.lines.outlook(road,'human')?.action,'restore')
  assert.equal(b.lines.outlook(road,'human')?.labels,'A · B · E')
  assert.equal(b.lines.outlook(road,'alien'),undefined)
  road.capture=.99
  b.update(.25,boots(road,'human'))
  assert.equal(b.lines.income('human'),5)
  assert.equal(b.score.human,1.5)
  assert.equal(b.events.find(e=>e.kind==='capture')?.restored,3)
  assert.ok([0,1,4].every(id=>b.canSpawn('human',id)))
  occupy(b,6,'human')
  assert.equal(b.lines.outlook(road,'human'),undefined)
  assert.equal(b.lines.outlook(road,'alien'),undefined)
})

test('holding Aakirkeby keeps enemy Dueodde cut off even if every ally has another supply road',()=>{
  const b=make()
  occupy(b,5,'human')
  occupy(b,6,'alien')
  occupy(b,7,'human')
  occupy(b,11,'neutral')
  const h=b.points[7],m=b.points[12]
  assert.deepEqual(b.lines.stakes(h,'alien'),{cut:0,restore:1})
  assert.equal(b.lines.outlook(h,'human')?.action,'isolate')
  assert.equal(b.lines.outlook(h,'alien')?.action,'restore')
  assert.deepEqual(b.lines.outlook(h,'human')?.sectors,[m])
  occupy(b,11,'alien')
  assert.equal(b.lines.outlook(h,'human'),undefined)
})

test('a second route keeps the defence connected and route planning never crosses the opposing HQ',()=>{
  const b=make()
  for(const i of [6,7])occupy(b,i,'human')
  occupy(b,2,'alien')
  assert.equal(b.lines.income('human'),6)
  assert.ok(b.canSpawn('human',0))
  const path=b.lines.convoy('human',0,3)!
  assert.deepEqual(path,[0,1,4,6,7,3])
  for(const side of sides)for(const p of b.points){
    const route=b.lines.route(side,p.id)
    if(p.base===enemy(side)){assert.equal(route.length,0);continue}
    assert.ok(linked(b.points[route[0]],side))
    assert.equal(route.at(-1),p.id)
    for(let i=1;i<route.length;i++){
      assert.ok(b.points[route[i-1]].links.includes(route[i]))
      assert.notEqual(route[i],headquarters(enemy(side)))
    }
  }
})

test('orders advance one road after a capture, return to a broken link, and persist after a save',()=>{
  for(const side of sides){
    const b=make(),goal=side==='human'?12:0
    const p=boots(b.spawn(side),side)
    b.update(0,p)
    const first=b.lines.next(side,goal)
    const squad=b.order(goal)!
    assert.equal(b.command?.goal,goal)
    assert.equal(b.command?.point,first.id)
    assert.equal(b.priority(side),first)
    occupy(b,first.id,side)
    b.update(.5,p)
    assert.equal(b.command?.point,goal)
    assert.equal(b.command?.squad,squad.id)
    assert.equal(b.priority(side)?.id,goal)
    occupy(b,first.id,'neutral')
    b.update(.5,p)
    assert.equal(b.command?.point,first.id)
    const copy=make()
    const save=json(b.snapshot())
    assert.ok(copy.restore(save))
    assert.deepEqual(copy.directive,b.directive)
    assert.equal(copy.priority(side)?.id,first.id)
    assert.ok(!copy.restore({...save,directive:{...save.directive!,goal:139}}))
    copy.update(0,{...p,side:enemy(side)})
    assert.equal(copy.directive,undefined)
    assert.equal(copy.command,undefined)
  }
})

test('the radio battle has two real approaches, a capture bonus and a column that can be stopped',t=>{
  t.after(mobilise(island,net,obstacles))
  const b=make()
  occupy(b,5,'human')
  solo(b)
  const relief=b.squads.find(g=>g.side==='human'&&g.order==='reserve'&&g.transport>=0)!
  relief.readyAt=0
  b.bridges.refresh(0)
  assert.ok(b.crossings.length>0&&b.crossings.length<=3)
  const q=b.crossings[0]
  assert.ok(b.land.open(q.x,q.z,2.4))
  assert.ok(island.shoulder(q.x,q.z)>=2.6)
  for(const side of sides){
    assert.equal(district(b.points,q.stage[side]).id,q.source[side])
    assert.equal(b.canSpawn(side,q.id),false)
  }
  const p=boots(q,'human')
  b.update(6.75,p)
  assert.equal(q.owner,'human')
  assert.equal(b.lines.income('human'),6,'temporary relays are not additional town tickets')
  assert.ok(b.events.some(e=>e.kind==='relay'&&e.source===-1&&e.weapon==='column'))
  const landing=b.drops.find(d=>d.squad===relief.id)!
  assert.ok(landing&&landing.eta>b.time)
  assert.equal(relief.from,q.source.human)
  assert.equal(relief.point,q.source.alien)
  assert.ok(distSq(landing.destination,q)>75**2)
  const save=json(b.snapshot())
  const copy=make()
  assert.ok(copy.restore(save))
  assert.deepEqual(copy.crossings,b.crossings)
  const relay=save.crossings![0]
  assert.ok(!copy.restore({...save,crossings:[relay,relay]}))
  assert.ok(!copy.restore({...save,crossings:[{...relay,key:310}]}))
  // Losing the approach before landing aborts the delivery, while
  // keeping it on the restored branch sends real armour down the road.
  const span=landing.eta-b.time+.5
  occupy(b,q.source.human,'neutral')
  p.hp=0
  b.update(span,p)
  copy.update(span,p)
  assert.ok(!b.crossings.some(v=>v.key===q.key))
  assert.equal(b.units[relief.transport].hp,0)
  assert.ok(alive(copy.units[relief.transport]))
})

test('both ground teams deploy on the supplied side of a live road battle and the save is resumable',t=>{
  t.after(mobilise(island,net,obstacles))
  for(const side of sides){
    const c=new Campaign(island,net,obstacles),b=c.war
    occupy(b,5,'human')
    const p=boots(b.points[10],'human');p.hp=0
    // A passing road column may take F–I before its opposing patrol
    // lands. Wait for a genuine opening on the player's own shoulder.
    for(let i=0;i<60&&!b.crossings.some(v=>b.canSpawn(side,v.id));i++)b.update(1,p)
    const relay=b.crossings.find(v=>b.canSpawn(side,v.id))
    assert.ok(relay)
    c.deploy({side,point:relay.id,ride:'foot',kit:'line'})
    assert.equal(district(b.points,c.p).owner,side)
    assert.ok(distSq(c.p,relay)<132**2)
    assert.ok(c.p.living)
    c.tick(still())
    const copy=new Campaign(island,net,obstacles)
    assert.ok(copy.restore(json(c.checkpoint())))
    assert.equal(copy.war.crossings.length,b.crossings.length)
  }
})

test('legacy saves restore both launch sites and cannot inject a future capture time',()=>{
  const b=make()
  const save=json(b.snapshot())
  delete save.crossings
  for(const q of save.points)delete q.changedAt
  for(const side of sides){
    const q=save.points[headquarters(side)]
    q.owner=enemy(side);q.capture=-sign(side)
  }
  assert.ok(b.restore(save))
  for(const side of sides){
    const q=b.points[headquarters(side)]
    assert.equal(q.owner,side)
    assert.equal(q.capture,sign(side))
    assert.ok(b.canSpawn(side,q.id))
  }
  save.points[4].changedAt=500
  assert.ok(!b.restore(save))
})

test('a broken supply route ends an attack before arrival or during the final hold',()=>{
  for(const secured of [false,true]){
    const b=make()
    solo(b)
    occupy(b,5,'human')
    if(secured)occupy(b,8,'human')
    const p=boots(b.points[3],'human')
    b.update(0,p)
    b.order(8)
    b.offensive={side:'human',point:8,born:0,eta:secured?.25:3,until:57,held:0}
    b.update(1,p)
    assert.equal(mission(b,'human')?.action,secured?'Secure':'Attack')
    occupy(b,5,'neutral')
    assert.ok(!mission(b,'human'))
    b.update(.25,p)
    assert.equal(b.offensive,undefined)
    assert.equal(b.priority('human')?.id,5)
    assert.equal(b.events.at(-1)?.kind,secured?'stalemate':'defence')
    assert.equal(b.events.at(-1)?.weapon,'cutoff')
  }
})

test('automatic return follows the open campaign link and explicit rear deployments stay local',()=>{
  for(const side of sides){
    const c=new Campaign(island,net,obstacles),w=c.war
    const plan={side,kit:'line',ride:'foot'} as const
    c.deploy({...plan,point:6})
    c.command(side==='human'?12:0)
    const target=w.priority(side)!
    assert.equal(w.front(side).goal.id,target.id)
    c.deploy(plan)
    assert.equal(c.waypoint?.id,target.id)
    assert.ok(distSq(c.p,target)<140**2)
    const rear=w.points[side==='human'?0:12]
    c.deploy({...plan,point:rear.id})
    c.tick(still())
    assert.equal(c.waypoint,c.frontFor({...rear,side},rear))
    assert.notEqual(c.waypoint?.id,target.id)
    assert.equal(w.priority(side),target)
  }
})

test('deployment roles match the physical vanguard on all six approaches, then give way to the live front',()=>{
  const b=make()
  const pairings=new Set<string>()
  for(let seed=76;seed<112;seed++){
    const vanguard=columns(b.land,seed).filter(g=>g.wing==='vanguard')
    const pair=sides.map(side=>{
      const sorted=vanguard.filter(g=>g.side===side).sort((a,b)=>a.distance-b.distance)
      const titles=sorted.map(g=>opening({seed,started:false},side,b.points[g.point])?.title)
      assert.deepEqual(titles,['Main push','Flank','Intercept'])
      for(const post of b.points){
        assert.equal(opening({seed,started:true},side,post),undefined)
        if(post.owner!=='neutral')assert.equal(opening({seed,started:false},side,post),undefined)
      }
      return sorted.map(g=>g.point)
    })
    assert.deepEqual(pair[0],pair[1].slice().reverse())
    pairings.add(pair[0].join(''))
  }
  assert.equal(pairings.size,6)
})

test('new battles rotate through all three active opening engagements',()=>{
  for(const side of sides){
    const opening=new Set()
    for(const seed of [76,77,78]){
      const b=new Battle(island,net,obstacles,seed)
      const spawn=b.spawn(side)
      opening.add(spawn.point)
      assert.ok(b.units.some(u=>u.side===enemy(side)&&alive(u)&&distSq(spawn,u)<165**2))
    }
    assert.deepEqual([...opening].sort(),[5,6,7])
  }
})

test('an order stays on the supplied road and a relay at a protected HQ still draws a real patrol',()=>{
  for(const relay of [false,true]){
    const b=make()
    for(const i of [5,6])occupy(b,i,'human')
    occupy(b,7,'alien')
    b.bridges.refresh(0)
    const from=relay?7:9,q=b.points[from]
    const g=b.squads.find(g=>!g.mobile&&g.side==='alien'&&g.point===from)??b.squads.find(g=>g.side==='alien')!
    for(const u of b.units)if(u.squad!==g.id){u.hp=0;u.state='dead'}
    for(const t of b.squads)if(t!==g){t.readyAt=Number.MAX_SAFE_INTEGER;t.alive=0}
    g.point=g.from=from
    b['deploy'](g,0)
    b['assign']()
    const p={...boots(q,'alien'),airborne:true}
    b.update(0,p)
    const goal=relay?b.bridges.between(7,3)!:b.points[7]
    assert.ok(goal)
    assert.equal(b.order(goal.id),g)
    assert.equal(g.point,relay?3:10)
    if(!relay)assert.deepEqual(b.lines.convoy('alien',9,7),[9,10,11,7])
    const elapsed=60
    b.update(elapsed,p)
    assert.equal(g.point,relay?3:10)
    assert.ok(distSq(g,q)>210**2)
    if(relay)assert.ok(distSq(g,goal)<distSq(q,goal))
    assert.ok(b.command!.until>elapsed)
  }
})

test('remote orders use units on that front, fly finite reserves and replace a lost squad',()=>{
  for(const side of sides){
    const c=new Campaign(island,net,obstacles),w=c.war
    const plan={side,kit:'line',ride:'foot',point:6} as const
    c.deploy(plan)
    const goal=side==='human'?12:0
    const poses=w.units.map(u=>[u.x,u.y,u.z,u.hp])
    assert.ok(c.command(goal))
    const target=w.priority(side)!
    const g=w.squads[w.command!.squad],d=w.reliefFlight
    assert.ok(distSq(g,target)<240**2)
    assert.deepEqual(w.units.map(u=>[u.x,u.y,u.z,u.hp]),poses)
    assert.ok(d&&d.launch!==undefined&&linked(w.points[d.launch],side))
    assert.ok(d.eta>w.time+4&&d.eta<w.time+34)
    assert.ok(distSq(target,d.destination)>(target.radius+14)**2)
    assert.equal(w.squads[d.squad].alive,0)
    const other=make()
    assert.ok(other.restore(json(w.snapshot())))
    assert.equal(other.reliefFlight?.id,d.id)
    other.update(0,boots(w.points[6],side))
    assert.ok(other.order(goal))
    assert.equal(other.drops.length,w.drops.length)
    for(const id of g.members){w.units[id].hp=0;w.units[id].state='dead'}
    const p={...boots(w.points[headquarters(side)],side),hp:0}
    w.update(1,p)
    assert.equal(w.command,undefined)
    assert.equal(w.priority(side),target)
    w.update(6,p)
    const fresh=w.snapshot().command
    assert.ok(fresh)
    assert.notEqual(fresh.squad,g.id)
    assert.equal(fresh.goal,goal)
    w.update(d.eta-w.time+.6,p)
    assert.ok(!w.drops.includes(d))
    assert.ok(w.squads[d.squad].alive>0)
  }
})

test('the last flag must stay supplied for twelve seconds before the order is released',()=>{
  const b=make()
  solo(b)
  const p=boots(b.points[3],'human')
  b.update(0,p)
  b.order(8)
  occupy(b,5,'human')
  occupy(b,8,'human')
  b.update(10,p)
  assert.ok(b.directive)
  occupy(b,5,'neutral')
  b.update(3,p)
  assert.ok(b.directive)
  assert.equal(b.priority('human')?.id,5)
  assert.ok(!b.events.some(e=>e.kind==='secured'))
  occupy(b,5,'human')
  b.update(11,p)
  assert.ok(b.directive)
  b.update(2,p)
  assert.equal(b.directive,undefined)
  assert.ok(b.events.some(e=>e.kind==='secured'&&e.point===8))
})

test('the driving guide recalculates on a move, a cutoff and a checkpoint without changing the order',()=>{
  const guide=new Approach()
  for(const side of sides){
    const c=new Campaign(island,net,obstacles),w=c.war
    const base=headquarters(side)
    c.deploy({side,point:base,ride:'car',kit:'line'})
    const destination=side==='human'?12:0
    assert.ok(c.command(destination))
    const first=c.waypoint!
    const route=guide.guide(c)!
    assert.ok(route.line.length>2)
    assert.equal(route.line,guide.guide(c)?.line)
    for(let i=1;i<route.line.length;i++)assert.ok(route.line[i].s>route.line[i-1].s)
    assert.ok(distSq(route.head,c.p)<180**2)
    assert.ok(distSq(route.line.at(-1)!,first)<100**2)
    occupy(w,first.id,side)
    w.update(.5,c.p)
    c['scan']()
    assert.equal(c.order?.id,destination)
    const advance=guide.guide(c)!
    assert.notEqual(advance.line,route.line)
    assert.ok(distSq(advance.line.at(-1)!,w.points[destination])<100**2)
    occupy(w,first.id,'neutral')
    w.update(.5,c.p)
    c['scan']()
    assert.equal(c.waypoint?.id,first.id)
    assert.notEqual(guide.guide(c)!.line,advance.line)
    assert.equal(w.directive?.goal,destination)
    const other=new Campaign(island,net,obstacles)
    assert.ok(other.restore(json(c.checkpoint())))
    other.deploy({side,point:base,ride:'car',kit:'line'})
    assert.notEqual(guide.guide(other)?.line,route.line)
  }
})

test('the radar avoids a cut-off shortcut between linked friendly sectors',()=>{
  const c=new Campaign(island,net,obstacles),w=c.war
  for(const i of [6,7])occupy(w,i,'human')
  occupy(w,2,'alien')
  c.deploy({side:'human',point:0,ride:'car',kit:'line'})
  const goal=w.points[3]
  const line=driveLine(c,goal)
  assert.ok(!line.some(v=>distSq(v,w.points[2])<180**2))
  assert.ok(distSq(line.at(-1)!,goal)<200**2)
})
