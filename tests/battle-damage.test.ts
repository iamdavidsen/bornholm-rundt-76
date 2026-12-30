import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {FIXED_DT} from '../src/drive/physics'
import {Sight} from '../src/front/sight'
import {keepScenery,shock} from '../src/front/shock'
import {Obstacles} from '../src/world/obstacles'
import type {Island} from '../src/world/terrain'
import type {Plant} from '../src/world/flora'

const island={height:()=>0,waterline:()=>-1} as unknown as Island
const epicentre={x:32,z:32,y:.18}
function scene(){
  const o=new Obstacles(),s=new Sight(island,o)
  const tree=(x:number,z:number,diam=.49)=>{
    const p:Plant={x,z,y:-.04,index:1,yaw:.14,scale:(diam-.085)*2,warmth:.78}
    const trunk=o.add('tree',x,-.4,z,diam,0,0,10)
    trunk.asset=p
    return p
  }
  return {o,s,tree}
}
test('a tree spanning four survey bins falls just once and reveals a line through the wood',()=>{
  const {o,s,tree}=scene(),p=tree(33,32)
  const a={x:32,y:1,z:32},b={x:36,y:1,z:32}
  assert.equal(s.clear(a,b),false)
  shock(s,epicentre,1.8)
  assert.equal(o.breakables.down.length,0)
  shock(s,epicentre,7);shock(s,epicentre,7)
  const m=o.breakables.active[0]
  assert.equal(m.source,p)
  assert.equal(m.driver,null)
  assert.equal(o.breakables.down.length,1)
  assert.equal(s.clear(a,b),true)
  for(let n=0;n<480;n++)o.tick(FIXED_DT)
  assert.ok(m.resting&&m.x>p.x&&m.turn>1)
})
test('masonry, large trunks, height and distance shelter landscape and street props',()=>{
  const {o,s,tree}=scene()
  const exposed=tree(31,32),masked=tree(35,32),hidden=tree(29,32)
  const far=tree(32,42),oak=tree(32,36.8,.85)
  o.add('building',33,0,32,.5,6,0,5)
  const lamp=o.furniture.add('lamp',35,0,33,0,()=>{})
  const bench=o.furniture.add('bench',31,0,33,0,()=>{})
  shock(s,{...epicentre,y:23},8)
  assert.equal(o.breakables.down.length,0)
  assert.equal(o.furniture.awake,0)
  shock(s,epicentre,7)
  assert.equal(bench.awake,true)
  assert.equal(lamp.awake,false)
  assert.ok(exposed.motion)
  for(const p of [masked,hidden,far,oak])assert.equal(p.motion,undefined)
  shock(s,epicentre,7)
  assert.ok(hidden.motion,'the second explosion reaches beyond the first fallen trunk')
})
test('a loose stone and a light street post respond and the road career recovers its existing motion',()=>{
  const {o,s,tree}=scene()
  const pine=tree(29,29)
  const rock={x:33,z:33,y:-.04,index:3,yaw:.2,w:.13,h:.34,d:.23,tint:0xf0f0f0}
  o.linkWild(island,new Map(),[rock])
  const pole=o.furniture.add('bollard',32.25,0,31.42,0,()=>{})
  const mast=o.furniture.add('mast',20,0,25,0,()=>{})
  const position=pole.position.clone()
  shock(s,{x:26,y:.2,z:29},6.6)
  shock(s,{x:19,y:.12,z:25},6.5)
  o.tick(FIXED_DT)
  assert.ok(mast.awake)
  assert.ok(pine.motion)
  const direction=mast.velocity.clone(),elapsed=pine.motion.age
  const restore=keepScenery(o)
  shock(s,epicentre,7)
  assert.ok(pole.velocity.z<0&&pole.omega.length()>0)
  assert.ok(o.breakables.active.find(q=>q.source===rock&&q.dx>0&&q.dz>0))
  for(let i=0;i<180;i++)o.tick(FIXED_DT)
  assert.ok(pole.position.distanceTo(position)>1)
  restore()
  assert.deepEqual(o.breakables.down,[pine])
  assert.equal(pine.motion.age,elapsed)
  assert.deepEqual(mast.velocity,direction)
  assert.deepEqual(pole.position,position)
  assert.equal(pole.awake,false)
  assert.equal(pole.loose,false)
  assert.equal(o.furniture.awake,1)
  assert.ok(o.furniture.nearby(32,31,.7).includes(pole))
})
