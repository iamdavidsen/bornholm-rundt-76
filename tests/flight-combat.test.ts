import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Campaign,type Deployment} from '../src/front/gameplay'
import {along,look,range,still,toward} from '../src/front/sides'
import {intercept,shells,target} from '../src/front/ballistics'
import {armProfile} from '../src/front/arsenal'
import {aircraftId} from '../src/front/flights'
import {Airspace,localPoint} from '../src/race/airspace'
import {angle,clamp,distSq} from '../src/math'
import {keepScenery} from '../src/front/shock'
import {FIXED_DT} from '../src/drive/spec'
import {island,net,obstacles} from './defence-terrain'

const talon={side:'alien',kit:'line',ride:'fighter',entry:'portal'} as const
const mako={side:'human',kit:'line',ride:'jet',entry:'front'} as const
function sortie<R>(plan:Deployment,flight:(c:Campaign)=>R){
  const restore=keepScenery(obstacles)
  try{
    const c=new Campaign(island,net,obstacles)
    c.deploy(plan)
    return flight(c)
  }finally{restore()}
}

test('battle reserves sustain a two-sided air battle while the race keeps its original slots',()=>{
  sortie({side:'human',ride:'foot',kit:'line'},c=>{
    const {p,air,war}=c
    const show=new Airspace(island)
    show.reset(p,2)
    assert.equal(show.aircraft.length,15)
    assert.ok(air.aircraft.length>show.aircraft.length)
    let active=0,least=Infinity
    for(let i=0;i<60*60;i++){
      air.stepSky(war,p,1/60)
      war.extra.length=0
      air.populate(war.extra)
      if(i%60===0){
        const close=war.extra.filter(q=>range(p,q)<550)
        active+=close.length
        for(const side of ['human','alien'])least=Math.min(least,close.filter(q=>q.side===side).length)
      }
    }
    assert.ok(active/60>=14)
    assert.ok(least>0)
    assert.ok(air.stats.bursts>670&&air.stats.killed>4&&air.stats.jetsLost>4)
    assert.ok(air.stats.breaches>1&&air.stats.deck+air.stats.ronne>2)
    assert.ok(war.events.some(e=>e.kind==='kill'&&e.source>=aircraftId&&e.target>=aircraftId))
  })
})

test('both pilots can counter successive guided attacks and still take gunfire',()=>{
  for(const plan of [mako,talon])sortie(plan,c=>{
    const {war,p,air}=c,a=still()
    let alerts=0,last=-Infinity,guns=0
    // Isolate the dogfight and keep flying the same course even after
    // lethal damage. A timely flare must be available at every warning.
    while(air.time<56){
      p.vitals(war.time,FIXED_DT)
      a.counter=air.danger>0&&air.time-last>1
      if(a.counter){
        assert.equal(air.flare,0)
        last=air.time;alerts++
      }
      air.pilotStep(war,p,a,FIXED_DT,obstacles)
      const start=war.events.at(-1)?.id??0
      air.stepSky(war,p,FIXED_DT)
      for(let j=war.events.length-1;j>=0&&war.events[j].id>start;j--){
        const e=war.events[j]
        if(e.target!==-1||e.kind!=='hit')continue
        assert.equal(e.weapon,plan===talon?'gun':'plasma')
        guns++
      }
      p.hp=p.maxHp
      war.time+=FIXED_DT
      war.extra.length=0;air.populate(war.extra)
    }
    assert.ok(alerts>=2&&guns>0)
  })
})

test('the first long-range lock can be decoyed without deleting the missile or wasting a second flare',()=>{
  sortie(talon,c=>{
    const {air,p,ball}=c,tr=ball.tracker,f=air.aircraft[1]
    f.start('combat',0)
    Object.assign(f,localPoint(p,p.heading,0,842,-71))
    f.moving(129,p.heading+Math.PI,.08)
    f.goal=localPoint(f,f.heading,0,800,29);f.turnAt=5
    const a=still();a.aim=true
    while(!tr.locked&&c.time<1)c.tick(a)
    assert.equal(tr.id,aircraftId+f.id)
    assert.ok(tr.locked)
    c.tick({...a,jump:true})
    const shot=ball.rounds[0]
    assert.equal(shot.lock?.id,tr.id)
    while(!tr.jammed&&c.time<2)c.tick(a)
    assert.ok(tr.jammed&&!tr.locked)
    assert.equal(shot.lock,undefined)
    assert.ok(ball.rounds.includes(shot)&&f.active&&f.evadeAt>air.time)
    assert.ok(air.hits.some(e=>e.kind==='flare'&&e.species===f.kind))
    const counter=air.bodies[f.id].defence!
    while(c.time<2.1)c.tick(a)
    assert.ok(!counter.decoy&&counter.hull>0)
    counter.warn(p,true)
    while(c.time<3.8){c.tick(a);assert.ok(!counter.decoy)}
    assert.equal(c.stats.air,0)
  })
})

test('one rifle magazine forces a fresh fighter to evade and a second can finish it',()=>{
  for(const side of ['human','alien'] as const){
    sortie({side,ride:'foot',kit:'line'},({air,war})=>{
      war.extra.length=0;air.populate(war.extra)
      const enemy=air.aircraft.filter(f=>f.engaged&&f.kind!=='anvil'&&f.alien!==(side==='alien'))
      const ally=air.aircraft.find(f=>f.engaged&&f.alien===(side==='alien'))
      assert.ok(ally)
      for(const weapon of [side==='human'?'rifle':'pulse','marksman'] as const){
        const f=enemy.pop()
        assert.ok(f)
        const {clip,power}=armProfile(weapon,side)
        assert.equal(war.hit(aircraftId+ally.id,power,weapon),0)
        // All rounds land before range falloff, with no tracking error.
        const fire=()=>war.hit(aircraftId+f.id,power,weapon)
        for(let i=0;i<clip;i++)fire()
        assert.ok(f.engaged&&f.health>0&&f.health<f.hpMax*.2)
        assert.ok(f.evadeAt>air.time)
        for(let i=0;i<clip&&f.engaged;i++)fire()
        assert.equal(f.engaged,false)
      }
    })
  }
})

test('a direct missile damages a fresh fighter once and the nearby wingman still takes splash',()=>{
  for(const plan of [mako,talon]){
    sortie(plan,c=>{
      const {p,war,air,ball}=c
      const [f,g]=air.aircraft.filter(q=>q.engaged&&q.alien!==(p.side==='alien'))
      const from={x:p.x,y:370,z:p.z}
      f.x=g.x=from.x;f.y=g.y=from.y;f.z=from.z-79
      g.z=f.z+10;g.x+=8
      war.extra.length=0;air.populate(war.extra)
      ball.launch(war,p.side,from,look(0,0),'missile')
      while(ball.rounds.length)ball.update(war,FIXED_DT)
      const hits=war.events.filter(e=>e.kind==='hit'&&e.target===aircraftId+f.id)
      assert.deepEqual(hits.map(e=>e.damage),[shells.missile.power])
      assert.ok(f.engaged&&f.health>0&&f.health<f.hpMax)
      assert.ok(g.engaged&&g.health>0&&g.health<g.hpMax)
    })
  }
})

test('holding aim tracks a centred crossing flight while free fire still follows the nose',()=>{
  const shoot=(aim:boolean)=>sortie(talon,c=>{
    const {p,ball,war,air}=c,tr=ball.tracker
    const a={...still(),aim:true}
    // Isolate one crossing pass so the tracker doesn't hand the lock
    // to the closer column or another jet. Both planes fly the merge.
    const f=air.aircraft[3]
    for(const g of air.aircraft)if(g!==f&&!g.alien){g.phase='hangar';g.respawn=5}
    for(const u of war.units)if(u.vehicle&&u.side!==p.side){u.hp=0;u.state='dead'}
    f.start('combat',0)
    Object.assign(f,localPoint(p,p.heading,-70,349,-29))
    f.moving(132,p.heading+Math.PI*.5)
    f.goal=localPoint(f,f.heading,0,800,0);f.turnAt=5
    while(c.time<8){
      const q=tr.locked?target(war,tr.id):undefined
      if(q?.id===aircraftId+f.id&&range(p,q)<475){
        const nose=look(p.heading,p.pitch)
        const lead=intercept(p,q,shells.vulcan.speed)
        if(along(nose,toward(p,q))>Math.cos(.067)&&along(nose,toward(p,lead))<Math.cos(.213)){
          c.tick({...still(),aim,fire:true})
          assert.equal(c.turret.shotCount,1)
          assert.equal(ball.rounds[0]?.lock,undefined)
          while(ball.rounds.length)c.tick(still())
          return war.events.some(e=>e.source===-1&&e.target===q.id&&e.kind==='hit'&&
            e.weapon==='vulcan'&&e.damage>=shells.vulcan.power)
        }
      }
      c.tick(a)
    }
    assert.fail('No crossing contact')
  })
  assert.equal(shoot(false),false)
  assert.equal(shoot(true),true)
})

test('the Mako can pick out a ground vehicle with a short turn and an aimed burst',()=>{
  sortie(mako,c=>{
    const {p,air,ball,war}=c
    let tracked=false,killed=false
    const a=still()
    for(let n=0;n<3.2/FIXED_DT;n++){
      const t=n*FIXED_DT
      a.yaw=t<.2?-.75*FIXED_DT:0
      a.pitch=t<.2?-1.05*FIXED_DT:0
      a.aim=t>=.2
      a.fire=t>.45&&t<2.35
      a.jump=n===127||n===210
      c.tick(a)
      if(ball.tracker.locked&&war.units[ball.tracker.id]?.vehicle)tracked=true
      if(c.stats.armour)killed||=war.events.some(e=>e.kind==='kill'&&e.source===-1&&war.units[e.target]?.vehicle)
    }
    assert.ok(tracked&&p.living&&air.canFire)
    assert.ok(killed)
  })
})

test('a Talon can intercept from the gateway and a lost flight can redeploy in the same battle',()=>{
  sortie(talon,c=>{
    const {war,air,p}=c,a=still(),tr=c.ball.tracker
    // Fly the pursuit. Track a crossing target through the break and
    // hold the second missile until the seeker can lock again.
    let id=-1,next=0
    while(!c.stats.air&&c.alive&&c.time<24){
      let best=-.5,goal
      for(const q of war.extra){
        if(!q.airborne||!q.defence||q.side===p.side||!q.radius||q.radius>18)continue
        const d=range(p,q)
        if(d>700||d<95)continue
        const rank=along(look(p.heading,p.pitch),toward(p,q))+.3*(1-q.defence.hull)-
          Math.abs(d-195)*.0004+(id===q.id?.24:0)
        if(rank>best){best=rank;goal=q}
      }
      a.yaw=a.pitch=0;a.jump=a.fire=false;a.aim=true;a.counter=air.danger>0
      if(goal){
        id=goal.id
        const yaw=angle(Math.atan2(goal.x-p.x,p.z-goal.z)-p.heading)
        const pitch=Math.atan2(goal.y-p.y,Math.sqrt(distSq(p,goal)))-p.pitch
        a.yaw=clamp(yaw*.153,-.05,.05)
        a.pitch=clamp(pitch*.153,-.05,.05)
        a.fire=Math.abs(yaw)<.17&&Math.abs(pitch)<.14
        a.jump=tr.locked&&tr.id===id&&c.time>=next&&c.turret.missiles>0
        if(a.jump)next=c.time+1.24
      }
      c.tick(a)
    }
    assert.ok(c.stats.air>0)
    const kills=c.stats.air
    while(c.alive&&c.time<65)c.tick(still())
    assert.ok(!c.alive&&!air.pilot&&c.respawnIn>0)
    const lost=c.time
    while(c.respawnIn>0)c.tick(still())
    assert.ok(c.time-lost<3.2)
    const clock=c.time
    c.deploy(talon)
    assert.equal(c.time,clock)
    assert.equal(c.war,war)
    assert.equal(c.stats.air,kills)
    assert.ok(c.alive&&air.canFire)
  })
})
