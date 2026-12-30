import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {FIXED_DT} from '../src/drive/spec'
import {Arsenal} from '../src/front/arsenal'
import {mid} from '../src/front/armature'
import {Ballistics} from '../src/front/ballistics'
import {Battle,type Side} from '../src/front/battle'
import {member} from '../src/front/combat'
import {Operator} from '../src/front/operator'
import {still} from '../src/front/sides'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {island,net} from './defence-terrain'

/** An open section of Rønne runway. Keep the target stationary and let
 * the seeded spread sequence advance across successive trigger pulls. */
function range(side:Side){
  const scenery=new Obstacles(),war=new Battle(island,net,scenery)
  const p=new Operator(),w=new Arsenal(),ball=new Ballistics()
  const start=airfield.pos(135,airfield.center)
  p.deploy(side,'breach',{...start,y:island.height(start.x,start.z),heading:airfield.strip.heading})
  war.update(0,p)
  const u=side==='human'?member(0,'hunter','alien',-1):member(0,'rifle','human',-1)
  war.units.length=0
  war.units.push(u)
  const a=still()
  function volley(distance:number,ads:number){
    const to=airfield.pos(135+distance,airfield.center)
    Object.assign(u,to,{y:island.height(to.x,to.z),state:'idle',hp:u.maxHp})
    p.aimPitch=Math.atan2(mid(u)-p.eye.y,distance)
    p.ads=ads
    w.reset(side,'breach')
    a.aim=ads>0
    a.fire=false
    for(let i=0;i<32;i++)w.update(war,p,ball,a,FIXED_DT)
    a.fire=true
    w.update(war,p,ball,a,FIXED_DT)
    assert.equal(w.mag.loaded,w.mag.profile.clip-1)
    return u.maxHp-u.hp
  }
  function average(distance:number,ads:number){
    let sum=0
    for(let i=0;i<40;i++)sum+=volley(distance,ads)
    return sum/40
  }
  return {average,volley,scenery,p,w,war,ball}
}

for(const side of ['human','alien'] as const){
  test(side+' breach kit keeps its close hip fan and rewards shouldering across a street',()=>{
    const {average,w}=range(side)
    assert.ok(average(9,0)>90)
    const hip=w.spread
    assert.ok(average(55,0)<18)
    assert.ok(average(25,1)>93)
    const street=average(55,1)
    assert.ok(street>48&&street<100)
    assert.ok(w.spread<hip*.4)
    assert.ok(average(75,1)<street*.53)
    assert.equal(average(105,1),0)
  })

  test(side+' breach pellets stop independently at cover and produce one fire cue',()=>{
    const {volley,scenery,p,war,ball}=range(side)
    const cover=airfield.pos(154,airfield.center)
    scenery.add('wall',cover.x,p.y-.5,cover.z,10,1,-p.heading,5)
    assert.equal(volley(45,1),0)
    assert.equal(war.events.filter(e=>e.kind==='fire').length,1)
    assert.equal(war.events.filter(e=>e.kind==='impact'&&e.material==='wall').length,11)
    assert.equal(ball.streaks.length,3)
  })
}

test('changing factions restores the correct magazine, cadence and recoil',()=>{
  const w=new Arsenal()
  w.reset('human','breach')
  const pump=w.mag.profile
  w.reset('alien','breach')
  const shards=w.mag.profile
  assert.ok(shards.cycle<pump.cycle&&shards.recoil<pump.recoil&&shards.power<pump.power)
  assert.ok(w.mag.loaded>pump.clip)
  assert.equal(w.mag.reserve,shards.stock)
  w.mag.loaded=0
  w.mag.load()
  assert.equal(w.mag.loaded,shards.clip)
  assert.equal(w.mag.reserve,shards.stock-shards.clip)
  w.reset('human','breach')
  assert.equal(w.mag.profile,pump)
  assert.equal(w.mag.loaded,pump.clip)
})
