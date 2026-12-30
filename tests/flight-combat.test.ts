import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Campaign,type Deployment} from '../src/front/gameplay'
import {along,look,range,still,toward} from '../src/front/sides'
import {intercept,shells,target} from '../src/front/ballistics'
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

test('holding aim tracks a centred crossing flight while free fire still follows the nose',()=>{
  const shoot=(aim:boolean)=>sortie(talon,c=>{
    const {p,ball,war}=c,tr=ball.tracker
    const a={...still(),aim:true}
    // Fly straight and wait for a real close pass. The lock box is
    // centred while the lead cue is more than twelve degrees ahead.
    while(c.time<8){
      const q=tr.locked?target(war,tr.id):undefined
      if(q?.airborne&&range(p,q)<475){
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
    let tracked=false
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
    }
    assert.ok(tracked&&p.living&&air.canFire)
    assert.ok(war.events.some(e=>e.kind==='kill'&&e.source===-1&&war.units[e.target]?.vehicle))
  })
})

test('a Talon can intercept from the gateway and a lost flight can redeploy in the same battle',()=>{
  sortie(talon,c=>{
    const {war,air}=c,a=still()
    for(let n=0;n<4/FIXED_DT;n++){
      a.jump=n===89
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
