import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {PerspectiveCamera,Vector3} from 'three/webgpu'
import {Campaign} from '../src/front/gameplay'
import {BattleLens} from '../src/front/lens'
import {still} from '../src/front/sides'
import {net,island,obstacles} from './defence-terrain'
import {airfield} from '../src/world/airfield'

const plan={side:'human',ride:'foot',point:3,kit:'line'} as const
const at=(s:number,v=airfield.center)=>{
  const {x,z}=airfield.pos(s,v)
  return {x,z,y:island.height(x,z)}
}
function scenario(){
  const c=new Campaign(island,net,obstacles)
  c.deploy(plan)
  const {p,war}=c
  const [shooter,other]=war.units.filter(u=>u.kind==='hunter'&&u.hp>0)
  for(const u of war.units)if(u!==shooter&&u!==other)u.hp=0
  Object.assign(p,at(40))
  Object.assign(shooter,at(94))
  Object.assign(other,at(38,20))
  p.protect(0)
  const injury=war.hit(-1,20,'pulse',other.id)
  war.hit(-1,34,'pulse',shooter.id)
  war.hit(-1,200,'hunter',shooter.id)
  assert.ok(!p.living)
  // Process the same damage and elimination events as on the game clock.
  c.tick(still())
  c.died=c.time
  const lens=new BattleLens(new PerspectiveCamera(65,16/9,.06,2000))
  const frame=(dt:number,motion=1)=>{
    war.time=c.died+dt
    lens.update(c,undefined,1/60,motion)
    assert.ok(lens.camera.matrixWorld.elements.every(Number.isFinite))
  }
  return {c,shooter,other,injury,frame,lens}
}
test('a lethal crossfire reports the actual shooter, separate hits, range and damage',()=>{
  const {c,injury,shooter}=scenario(),s=c.lastShot
  assert.equal(c.damageCause,'Hunter • Resonance')
  assert.equal(s.hitsTaken,2)
  assert.equal(s.attackers,2)
  assert.equal(s.damage,Math.round(100-injury))
  assert.equal(s.range,54)
  const out=new Vector3()
  assert.ok(s.locate(c.war,out))
  assert.equal(out.x,shooter.x)
  assert.equal(out.z,shooter.z)
  shooter.epoch++
  assert.ok(!s.locate(c.war,out))
  c.deploy(plan)
  assert.equal(s.range,0)
  assert.equal(s.attackers,0)
  assert.ok(!s.locate(c.war,out))
})
test('the last shot is framed when visible and tracking stops at a solid obstruction',()=>{
  const {frame,lens,other,shooter}=scenario()
  frame(0)
  assert.equal(lens.threatVisible,false)
  frame(1.3)
  assert.ok(lens.threatVisible)
  const target=lens.threat.clone().project(lens.camera)
  assert.ok(Math.abs(target.x)<.12&&Math.abs(target.y)<.45)
  Object.assign(other,at(75),{kind:'tank',vehicle:true})
  frame(1.4)
  assert.equal(lens.threatVisible,false)
  other.hp=0
  Object.assign(shooter,at(98))
  frame(2.7)
  assert.equal(lens.threatVisible,false)
})
test('steady camera does not follow a running attacker or show a new occupant of that slot',()=>{
  const {frame,lens,shooter}=scenario()
  frame(0,0)
  const eye=lens.camera.matrixWorld.clone()
  Object.assign(shooter,at(94,airfield.center+4))
  frame(1.1,0)
  assert.deepEqual(lens.camera.matrixWorld.elements,eye.elements)
  shooter.epoch++
  frame(1.3,0)
  assert.equal(lens.threatVisible,false)
})
