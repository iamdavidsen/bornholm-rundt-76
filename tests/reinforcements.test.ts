import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {distSq} from '../src/math'
import {sample} from '../src/race/line'
import {alive} from '../src/front/armature'
import {Campaign} from '../src/front/gameplay'
import {keepScenery} from '../src/front/shock'
import {transportId} from '../src/front/airbridge'
import {still,toward} from '../src/front/sides'
import {airfield} from '../src/world/airfield'
import {Battle,type BattlePlayer,type BattleSave,type Side} from '../src/front/battle'
import {columns,founders,originalUnits} from '../src/front/columns'
import {Journal} from '../src/front/journal'
import {level,opposition} from '../src/front/opposition'
import {activity,bulletin,mission} from '../src/front/intelligence'
import {approachSector,response} from '../src/front/reaction'
import {district,openTo} from '../src/front/lines'
import {island,net,obstacles,events} from './defence-terrain'

const make=(seed=76)=>new Battle(island,net,obstacles,seed)
const json=<T>(a:T):T=>JSON.parse(JSON.stringify(a))
const sides=['human','alien'] as const

test('skill persists independently of the campaign and defaults safely for old preferences',()=>{
  const data=new Map<string,string>()
  const db:Storage={
    get length(){return data.size},
    clear(){data.clear()},key(i){return Array.from(data.keys())[i]??null},
    getItem(k){return data.get(k)??null},setItem(k,v){data.set(k,v)},removeItem(k){data.delete(k)}
  }
  const c=new Campaign(island,net,obstacles)
  const start=json(c.checkpoint())
  for(const raw of [null,5,-1,'0','',NaN,1.3,Infinity,undefined])assert.equal(level(raw),1)
  data.set('bornholm.island-war.v1.prefs','{"radio":2,"hints":false}')
  const j=new Journal(db)
  assert.equal(j.prefs.enemy,1)
  for(const i of [2,0,1]){
    j.prefs.enemy=i;j.preferences()
    const saved=new Journal(db).prefs
    assert.deepEqual(saved,j.prefs)
    assert.equal(saved.radio,2)
    assert.equal(saved.hints,false)
    c.difficulty(saved.enemy)
    assert.equal(c.war.opposition,opposition[i])
    assert.equal(c.air.opposition,opposition[i])
    assert.deepEqual(json(c.checkpoint()),start)
  }
  data.set('bornholm.island-war.v1.prefs','{"enemy":-1}')
  assert.equal(new Journal(db).prefs.enemy,1)
})

test('the compass prioritises nearby threats and landings over distant firefights',()=>{
  const b=make()
  const p:BattlePlayer={x:0,y:0,z:0,heading:0,ride:'foot',side:'human',hp:100}
  const [a,v]=b.units.filter(a=>a.side==='alien'&&alive(a))
  for(const u of b.units)if(u!==a&&u!==v)u.hp=0
  Object.assign(a,{x:715,z:0,lastShot:b.time})
  Object.assign(v,{x:380,z:0,lastShot:b.time-8})
  assert.deepEqual(bulletin(b,p),{kind:'fire',x:720,z:0,eta:0})
  v.x=90
  assert.equal(bulletin(b,p),undefined)
  v.lastShot=b.time
  assert.equal(bulletin(b,p)?.x,80)
  v.x=44
  v.lastShot=b.time-8
  assert.deepEqual(bulletin(b,p),{kind:'contact',x:48,z:0,eta:0})
  v.x=53
  assert.equal(bulletin(b,p),undefined)
  v.x=12
  assert.equal(bulletin(b,p),undefined)
  b.drops.push({...a,squad:1,from:'portal',id:10,born:0,eta:3,point:0,remaining:0,
    origin:a,destination:{x:110,y:10,z:90}})
  assert.equal(bulletin(b,p)?.kind,'landing')
})

test('sprinting past a side street can draw a patrol ahead while active pursuit takes priority',()=>{
  const b=make()
  const p:BattlePlayer={...b.points[6],heading:0,ride:'foot',side:'human',vx:0,vz:-8,hp:100}
  const group=b.units.filter(a=>a.side==='alien'&&alive(a)&&!a.vehicle).slice(0,3)
  for(const [i,a] of group.entries())Object.assign(a,{x:p.x+72+i,z:p.z-3,target:-2,lastShot:-100})
  const dispatch=(apron=false)=>response(b.land,net,p,group,[],3,()=>.6,apron)?.find(d=>d.side!==p.side)
  const wave=dispatch()
  assert.ok(wave)
  assert.ok(wave.seconds>5&&distSq(p,wave.destination)>40**2)
  assert.equal(dispatch(true),undefined)
  p.vz=-2
  assert.equal(dispatch(),undefined)
  p.vz=-8
  b.points[6].contested=true
  assert.equal(dispatch(),undefined,'friendly reinforcements already see the entire garrison at the flag')
  b.points[6].contested=false
  for(const a of group)a.target=-1
  assert.equal(dispatch(),undefined)
})

test('both armies cover the three approaches and rotate which gets support first',()=>{
  const {land}=make()
  const pairs=new Set<string>()
  const roster=columns(land,0).map(g=>g.roster)
  for(let seed=0;seed<36;seed++){
    const groups=columns(land,seed)
    assert.deepEqual(groups.map(g=>g.roster),roster,'checkpoint crew identities')
    const pair=sides.map(side=>{
      const team=groups.filter(g=>g.side===side)
      const patrols=team.filter(g=>g.wing==='road')
      const armour=patrols.filter(g=>g.roster[0]===(side==='human'?'tank':'skimmer'))
      const rear=armour.filter(g=>land.points[g.point].owner===side)
      assert.equal(rear.length,2)
      const front=armour.filter(g=>land.points[g.point].owner==='neutral')
      assert.equal(front.length,4)
      assert.deepEqual([...new Set(front.map(g=>g.point))].sort(),[5,6,7])
      for(const q of land.points)if(q.owner===side)for(const id of q.links){
        if(id<=q.id||land.points[id].owner!==side)continue
        const local=patrols.filter(g=>g.from===q.id&&g.point===id||g.from===id&&g.point===q.id)
        assert.equal(local.length,1,q.name+' to '+land.points[id].name)
      }
      const lead=team.filter(g=>g.wing==='vanguard').sort((a,b)=>a.distance-b.distance)
      assert.equal(new Set(lead.map(g=>g.distance)).size,3)
      return lead[0].point
    })
    assert.notEqual(pair[0],pair[1])
    pairs.add(pair.join('-'))
  }
  assert.equal(pairs.size,6)
})

test('the opening concentrates both armies at three fronts and keeps the rear districts secure',()=>{
  for(const seed of [76,77,78]){
    const b=make(seed)
    assert.equal(b.squads.length,134)
    assert.equal(b.units.length,644)
    const reserve=b.squads.filter(g=>g.order==='reserve')
    assert.equal(reserve.length,32)
    for(const g of reserve)assert.ok(g.members.every(i=>b.units[i].hp===0&&b.units[i].died<0))
    for(const q of b.points){
      const pop=activity(b,q)
      if(q.owner==='neutral'){
        assert.ok(pop.human>=10&&pop.alien>=10,q.name)
        assert.equal(q.human+q.alien,0)
      }else{
        assert.ok(pop[q.owner]>=8)
        assert.equal(pop[q.owner==='human'?'alien':'human'],0,q.name)
      }
    }
    for(const a of b.units){
      if(!alive(a))continue
      assert.ok(b.land.fits(a,a.kind,a.heading),seed+' / '+a.id)
      assert.ok(!b.units.some(v=>a.id<v.id&&alive(v)&&distSq(a,v)<.75**2))
    }
    for(const side of sides){
      const p=b.spawn(side)
      const nearby=activity(b,p,222)
      assert.ok(Math.min(nearby.human,nearby.alien)>=5)
    }
  }
})

test('old thirty-squad games keep the same seats, targets, clock and sectors after expansion',()=>{
  const b=make(),n=b.units.length
  const p={...b.spawn('human'),hp:100,side:'human' as const}
  const own=b.spawnVehicle('tank','human',p)
  b.spawnVehicle('skimmer','alien',p)
  b.mount(own.id)
  const old=json(b.snapshot())
  old.units.splice(originalUnits,n-originalUnits)
  old.squads.length=founders
  delete old.rallies
  delete old.nextResponse
  delete old.nextAttack
  delete old.lastPoint
  old.units[originalUnits].id=old.mounted=originalUnits
  old.units[originalUnits+1].id=originalUnits+1
  old.units[0].target=originalUnits+1
  old.units[0].attacker=10003
  old.shots.push({slot:2,round:{...b.shots[2],live:true,source:originalUnits,target:originalUnits+1}})
  old.score.human=127
  const fresh=make(77)
  assert.ok(fresh.restore(json(old)))
  assert.equal(fresh.units.length,n+2)
  assert.equal(fresh.mounted?.id,n)
  assert.equal(fresh.mounted?.kind,'tank')
  assert.equal(fresh.units[n+1].kind,'skimmer')
  assert.equal(fresh.units[0].target,n+1)
  assert.equal(fresh.units[0].attacker,10003)
  assert.equal(fresh.shots[2].source,n)
  assert.equal(fresh.shots[2].target,n+1)
  assert.deepEqual(fresh.snapshot().points,old.points)
  assert.equal(fresh.score.human,127)
  assert.ok(make().restore(json(fresh.snapshot())))
  old.units[8].moveAt=NaN
  assert.ok(!fresh.restore(old))
})

test('field checkpoints retain deployed patrols when the standby roster grows',()=>{
  const b=make(),slots=b.units.length
  const plan=b.spawn('alien')
  const car=b.spawnVehicle('skimmer','alien',plan)
  b.mount(car.id)
  const old=json(b.snapshot())
  const prior=594,patrol=old.rallies?.[0]
  old.squads.length=124
  old.units.splice(prior,slots-prior)
  old.units[prior].id=old.mounted=prior
  old.nextResponse=17.42
  const loaded=make()
  assert.ok(loaded.restore(json(old)))
  const now=loaded.snapshot()
  assert.deepEqual(now.rallies?.[0],patrol)
  assert.equal(now.nextResponse,17.42)
  assert.equal(loaded.mounted?.id,slots)
  assert.equal(loaded.mounted?.kind,'skimmer')
  assert.ok(now.squads.slice(124).every(s=>!s.alive&&s.order==='reserve'))
  assert.ok(make().restore(json(now)))
})

function route(id:string,side:Side,speed:number,seed:number){
  const b=make(seed)
  // Drive inland from a newly won northern sector, and along a beach
  // where the Guard has taken Aakirkeby. The road is within reach of both
  // forces. An unopposed drive in the rear is covered separately below.
  const forward=b.points[id==='inland'?5:7]
  forward.owner=id==='inland'?'alien':'human'
  forward.capture=id==='inland'?-1:1
  const line=id==='inland'?net.navigate(b.points[4],b.points[5]):events.find(e=>e.id===id)!.line
  const p:BattlePlayer={x:0,z:0,y:0,heading:0,side,ride:'car',hp:280}
  let inRange=0,combat=0,total=0
  let dry=0,maxDry=0,arrivals=0
  const landings=new Map<number,number>()
  for(let i=0;i<60*66;i++){
    const pose=sample(line,i*speed/60,1)
    p.x=pose.x;p.z=pose.z;p.y=island.height(p.x,p.z);p.heading=pose.heading
    p.vx=Math.sin(p.heading)*speed;p.vz=-Math.cos(p.heading)*speed
    // Record opportunities on the whole route, regardless of damage.
    p.hp=280
    b.update(1/60,p)
    if(i%30!==0)continue
    for(const d of b.drops){
      if(distSq(p,d.destination)>400**2)continue
      if(!landings.has(d.id)&&d.eta-b.time>3){
        landings.set(d.id,d.eta)
        assert.ok(b.squads[d.squad].members.every(id=>b.units[id].hp<=0||b.units[id].squad!==d.squad))
      }
    }
    for(const [id,eta] of landings)if(eta<=b.time){
      assert.ok(!b.drops.some(d=>d.id===id))
      landings.delete(id);arrivals++
    }
    const pop=activity(b,p,300)
    const foes=side==='human'?pop.alien:pop.human
    if(foes)inRange++
    if(pop.firing>=2)combat++
    dry=foes?0:dry+.5;maxDry=Math.max(maxDry,dry)
    total++
  }
  assert.ok(arrivals>=2,'visible shuttles')
  assert.ok(inRange/total>.62,'contacts on '+id)
  assert.ok(combat/total>.42,'crossfire on '+id)
  assert.ok(maxDry<25,'longest gap '+maxDry)
}

test('a pursuit can meet a car entering the front but cannot raid its secure starting sector',()=>{
  const b=make()
  const lane=net.navigate(b.points[4],b.points[5])
  const at=sample(lane,32*28,1)
  const p:BattlePlayer={...at,y:island.height(at.x,at.z),side:'human',ride:'car',hp:280,
    vx:28*Math.sin(at.heading),vz:-28*Math.cos(at.heading)}
  assert.equal(district(b.points,p),b.points[4])
  assert.ok(!openTo(b.points[4],'alien'))
  assert.equal(approachSector(b.land,net,p),b.points[5])
  const contact=response(b.land,net,p,[],[],0,()=>.5,false)?.find(a=>a.side==='alien')
  assert.ok(contact)
  assert.equal(district(b.points,contact.destination),b.points[5])
  assert.equal(approachSector(b.land,net,{...p,vx:-p.vx!,vz:-p.vz!}),undefined)
  assert.equal(approachSector(b.land,net,{...p,vx:0,vz:0}),undefined)
  b.points[5].owner='human'
  b.lines.refresh()
  b.points[8].owner=b.points[9].owner='human'
  b.lines.refresh()
  assert.equal(approachSector(b.land,net,p),undefined)
})

test('road and beach drives meet live opposition and see shuttles arrive',()=>{
  route('inland','human',28,76)
  route('tide','human',19,77)
})

test('a live counterattack, its inbound transports and orders survive a checkpoint together',()=>{
  const b=make(),resume=make(77)
  const p:BattlePlayer={...b.spawn('human'),hp:100,side:'human',ride:'foot',invulnerable:true}
  b.update(20.5,p)
  const a=b.offensive
  assert.ok(a)
  const waves=b.drops.filter(d=>d.point===a.point&&d.born===a.born&&d.side===a.side)
  assert.equal(waves.length,2)
  assert.ok(waves[0].eta<waves[1].eta)
  assert.ok(waves.some(d=>b.squads[d.squad].transport>=0))
  assert.ok(waves.some(d=>b.squads[d.squad].transport<0))
  const brief=mission(b,a.side)
  assert.equal(brief?.action,'Attack')
  assert.ok(brief?.inbound)
  b.order(a.point)
  const save=json(b.snapshot())
  assert.ok(resume.restore(save))
  assert.ok(!resume.restore({...save,offensive:{...a,point:9000}}))
  assert.ok(!resume.restore({...save,rallies:[{squad:1,site:{x:1,y:0,z:1}}]}))
  const check=(w:Battle):BattleSave=>json(w.snapshot())
  assert.deepEqual(check(resume),check(b))
  const wait=Math.ceil(Math.max(...waves.map(d=>d.eta))-b.time)+2
  b.update(wait,p)
  for(let n=0;n<wait*30;n++)resume.update(1/30,p)
  assert.deepEqual(check(resume),check(b))
  assert.ok(waves.every(d=>b.squads[d.squad].members.some(id=>b.units[id].born>=d.eta)))
})

test('intercepting a troop carrier stops its delivery, counts once and survives a save',t=>{
  t.after(keepScenery(obstacles))
  for(const side of sides){
    const c=new Campaign(island,net,obstacles),{p,war}=c
    c.deploy({side,point:5,ride:'foot',kit:'line'})
    const g=war.squads.find(g=>g.side!==side&&g.order==='reserve'&&g.transport<0)!
    const position=airfield.pos(220,-23)
    const at={...position,y:island.height(position.x,position.z)}
    p.stop({...at,heading:0})
    const dest={...at,z:at.z-25}
    const id=transportId+g.id
    g.readyAt=Number.MAX_SAFE_INTEGER
    war.drops.push({...dest,side:g.side,id:17,squad:g.id,born:0,eta:2,point:g.point,
      heading:0,from:'deck',remaining:0,origin:dest,destination:dest})
    const input=still()
    const fly=()=>{for(let i=0;i<32;i++)c.tick(input)}
    const fire=()=>{
      const q=war.extra.find(a=>a.id===id)!
      assert.ok(q?.airborne&&q.radius>0)
      const ray=war.trace(p.eye,q)!
      assert.equal(ray.target,id)
      c.ball.launch(war,side,p.eye,toward(p.eye,q),'missile')
      fly()
      return ray
    }
    fly()
    const first=fire()
    const half=json(war.snapshot())
    const hull=half.drops.find(d=>d.id===17)?.integrity
    assert.ok(hull&&hull<.55&&hull>.45)
    const resume=make()
    assert.ok(resume.restore(half))
    assert.equal(resume.drops.find(d=>d.id===17)!.integrity,hull)
    fire()
    assert.ok(!war.drops.some(d=>d.id===17))
    assert.equal(c.stats.air,1)
    assert.equal(c.stats.kills,1)
    assert.ok(c.awards.some(a=>a.text==='Airlift intercepted'))
    assert.ok(war.events.some(e=>e.kind==='explosion'&&e.target===id&&e.weapon==='transport'))
    assert.equal(war.impact(first,300,'launcher'),0)
    while(c.time<2.1)fly()
    assert.ok(g.members.every(i=>war.units[i].hp===0))
    assert.ok(g.readyAt>c.time&&g.readyAt<20)
    const after=make()
    assert.ok(after.restore(json(war.snapshot())))
    assert.ok(!after.drops.some(d=>d.id===17))
  }
})

test('an isolated regroup calls one actual lift and keeps its assigned squad through landing',()=>{
  for(const side of sides){
    const b=make(76)
    const loop=events.find(e=>e.id==='rundt')!.line
    const site=loop.find(q=>b.inRange(side,q)&&!b.units.some(u=>alive(u)&&distSq(q,u)<333**2))!
    const p:BattlePlayer={x:site.x,y:island.height(site.x,site.z),z:site.z,heading:sample(loop,site.s).heading,side,
      invulnerable:true,hp:100,ride:'foot'}
    b.update(0,p)
    const group=b.order()!
    const flight=b.squadLift!
    assert.equal(flight.squad,group.id)
    assert.equal(flight.side,side)
    assert.ok(openTo(district(b.points,flight.destination),side))
    assert.equal(group.alive,0)
    assert.ok(distSq(p,flight.destination)<60**2)
    assert.ok(group.members.every(i=>b.units[i].hp===0))
    assert.equal(b.order()?.id,group.id)
    assert.equal(b.drops.length,1)
    b.update(2,p)
    const save=json(b.snapshot()),copy=make()
    assert.equal(copy.restore({...save,drops:[...save.drops,...save.drops]}),false)
    assert.ok(copy.restore(save))
    assert.equal(copy.squadLift?.id,flight.id)
    for(const w of [b,copy]){
      w.update(flight.eta+.64-w.time,p)
      const g=w.squads[group.id]
      assert.equal(w.squadLift,undefined)
      assert.equal(w.command?.squad,g.id)
      assert.ok(g.alive&&g.escort)
      assert.ok(g.members.some(i=>alive(w.units[i])&&distSq(p,w.units[i])<60**2))
    }
    assert.deepEqual(json(b.snapshot()),json(copy.snapshot()))
    const lost=make()
    assert.ok(lost.restore(save))
    const d=lost.squadLift!
    d.integrity=0
    assert.ok(lost.intercept(d,{...d,id:transportId+d.squad}))
    assert.equal(lost.command,undefined)
    lost.update(0,p)
    lost.order()
    assert.equal(lost.squadLift,undefined,'the destroyed lift has a cooldown')
  }
})

test('overtime completes the last four-second hold and a neutral timeout never announces a defence',()=>{
  const b=make()
  const p:BattlePlayer={...b.points[3],heading:0,ride:'foot',side:'human',hp:100,invulnerable:true}
  b.update(0,p)
  b.offensive={point:0,side:'human',born:0,eta:.25,held:0,until:1.75}
  b.update(2,p)
  assert.ok(mission(b,'human')?.overtime)
  assert.ok(!b.events.some(e=>e.kind==='defence'))
  b.update(2,p)
  const result=b.events.find(e=>e.kind==='breakthrough')
  assert.equal(result?.point,0)
  assert.equal(result?.source,-2)
  assert.equal(b.offensive,undefined)
  const c=make()
  c.offensive={point:6,side:'alien',born:0,eta:.25,held:0,until:.5}
  c.update(.5,p)
  assert.equal(c.points[6].owner,'neutral')
  assert.equal(c.offensive,undefined)
  assert.ok(c.events.some(e=>e.kind==='stalemate'))
  assert.ok(!c.events.some(e=>e.kind==='defence'))
})

test('relief credit is earned inside the flag or by fighting, never for being parked nearby',()=>{
  for(const how of ['outside','zone','hit','switched']){
    const b=make()
    const q=b.points[0]
    const p:BattlePlayer={x:q.x+(how==='zone'?0:q.radius+18),y:q.y,z:q.z,heading:0,
      ride:'foot',side:'human',hp:100,invulnerable:true}
    p.y=island.height(p.x,p.z)
    b.points[5].owner='alien';b.points[5].capture=-1
    b.offensive={point:q.id,side:'alien',born:0,eta:.25,held:0,until:2.5}
    b.update(0,p)
    if(how==='hit'||how==='switched'){
      const u=b.units.find(a=>!a.vehicle&&a.side==='alien'&&alive(a))!
      u.x=q.x+115;u.z=q.z;u.y=island.height(u.x,u.z)
      b.hit(u.id,53,'rifle',-1)
      if(how==='switched'){
        b.update(0,{...p,side:'alien'})
        b.update(0,p)
      }
    }
    b.update(2.5,p)
    const result=b.events.find(e=>e.kind==='defence')
    assert.ok(result)
    assert.equal(result.source,how==='zone'||how==='hit'?-1:-2,how)
  }
})

test('a siege sends an actual second wave and resumes with the same lanes and reserves',()=>{
  const b=make()
  const p:BattlePlayer={...b.spawn('human'),hp:100,side:'human',ride:'foot',invulnerable:true}
  // Exercise an actual siege with space for relief. Larger assaults
  // deliberately skip this wave when over 36 soldiers are already engaged.
  const q=b.points[5]
  q.owner='human';q.capture=1
  for(const g of b.squads)if(g.alive){
    g.readyAt=Number.MAX_SAFE_INTEGER
    for(const id of g.members){b.units[id].hp=0;b.units[id].state='dead'}
  }
  for(const side of sides){
    const u=b.units.find(a=>!a.vehicle&&a.side===side&&b.squads[a.squad].order!=='reserve')!
    Object.assign(u,{x:q.x+(side==='human'?32:-32),y:q.y,z:q.z,carrier:-2,hp:u.maxHp,state:'moving',nextShot:10})
  }
  const a=b.offensive={side:'alien',point:q.id,born:0,eta:.35,held:0,until:55,plan:'siege',supportAt:.85}
  assert.equal(a.plan,'siege')
  assert.ok(a.supportAt)
  b.update(a.supportAt-b.time+.5,p)
  assert.equal(b.offensive?.waves,1)
  assert.ok(b.events.some(e=>e.kind==='rally'))
  const flights=b.drops.filter(d=>d.sweep&&d.point===a.point&&distSq(d.sweep,q)<90**2)
  assert.equal(flights.length,2)
  assert.notEqual(flights[0].side,flights[1].side)
  assert.ok(distSq(flights[0].destination,flights[1].destination)>32**2)
  const state=json(b.snapshot()),resume=make()
  assert.ok(resume.restore(state))
  assert.ok(!resume.restore({...state,offensive:{...a,plan:'unknown'}}))
  const span=15
  b.update(span,p)
  resume.update(span,p)
  assert.deepEqual(json(b.snapshot()),json(resume.snapshot()))
  for(const d of flights){
    assert.ok(b.squads[d.squad].members.some(id=>b.units[id].born>=d.eta))
  }
})

test('a hostile patrol leaves the drop and investigates a noisy player in the woods',()=>{
  const b=make()
  const p:BattlePlayer={x:5180,y:island.height(5180,6366),z:6366,
    heading:0,hp:100,side:'alien',ride:'foot'}
  assert.equal(island.land(p.x,p.z),'forest')
  b.update(0,p)
  let closest=Infinity,sighted=false
  for(let n=0;n<36*10;n++){
    if(n%55===0)b.emit('fire',p,'rifle')
    if(n===128){
      const copy=make()
      const s=json(b.snapshot())
      assert.ok(copy.restore(s))
      assert.deepEqual(copy.snapshot().heard,s.heard)
      assert.ok(!copy.restore({...s,heard:{...s.heard,reach:10000}}))
    }
    p.hp=100
    b.update(.1,p)
    for(const a of b.units){
      if(a.side===p.side||!alive(a))continue
      closest=Math.min(closest,distSq(a,p))
      sighted ||= a.target===-1
    }
  }
  assert.ok(sighted)
  assert.ok(closest<44**2)
})

test('front-line armour starts with a clear firing lane ahead of the optics',()=>{
  for(const ride of ['skimmer','tank','aa'] as const){
    const c=new Campaign(island,net,obstacles),side=ride==='skimmer'?'alien':'human'
    c.deploy({side,ride,kit:'line'})
    const {p,war}=c
    assert.equal(p.ride,ride)
    const x=Math.sin(p.aimHeading),z=-Math.cos(p.aimHeading)
    for(const u of war.units){
      if(u.side!==p.side||!alive(u)||u.state==='parked')continue
      const lead=(u.x-p.x)*x+(u.z-p.z)*z,across=(u.z-p.z)*x-(u.x-p.x)*z
      if(lead>0&&lead<11)assert.ok(Math.abs(across)>1.17+lead*.065,ride+' / '+u.id)
    }
  }
})
