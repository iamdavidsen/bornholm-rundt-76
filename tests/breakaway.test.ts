import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Car,FIXED_DT as dt} from '../src/drive/physics'
import {Obstacles} from '../src/world/obstacles'
import {breakSpeed} from '../src/world/breakaway'
import type {Plant} from '../src/world/flora'
import type {Stratum} from '../src/world/geology'
import type {Body} from '../src/drive/spec'

function crossing(body:Body,speed:number,diam=.54,side=0,isTree=true){
  const c=new Car(body).reset(32,106,0,undefined,speed)
  const o=new Obstacles()
  const x=c.x+side,z=c.z-c.spec.length*.5-diam*.5-.3
  const p:Plant={x,z,y:-.06,index:1,yaw:.77,scale:(diam-.085)*2,warmth:.77}
  const b:Stratum={x,z,y:-.142,index:3,yaw:.58,w:diam/1.28/1.93,h:.68*diam,d:.67*diam,tint:0xe9a17a}
  const solid=o.add(isTree?'tree':'rock',x,-.4,z,diam,0,0,isTree?10:1.55)
  o.linkWild({height:()=>0},isTree?new Map([[0,{x,y:0,z,items:[p]}]]):new Map(),isTree?[]:[b])
  const cmd={steer:0,brake:0,throttle:0,handbrake:0}
  let loss=0,before=speed
  for(let i=0;i<120&&!loss;i++){
    o.tick(dt)
    c.step(cmd,()=>({height:0,surface:'grass'}),dt)
    before=c.speed
    loss=o.solve(c)
  }
  return {c,o,p,b,solid,loss,before}
}

test('the first driver can fell a tree for the following driver and race reset restores the whole prop',()=>{
  const {c,o,p,solid,loss,before}=crossing('gt',28)
  assert.equal(o.breakables.active.length,1)
  assert.equal(c.impact,0)
  assert.ok(loss>.5&&loss<3&&c.speed>25)
  assert.ok(Math.abs(c.speed+loss-before)<1e-6)
  assert.equal(o.at(p.x,p.z),undefined)
  const next=new Car('rs').reset(p.x,p.z,0,undefined,23)
  assert.equal(o.solve(next),0)
  const m=o.breakables.active[0]
  assert.equal(p.motion,m)
  for(let i=0;i<600;i++){
    o.tick(dt)
    assert.ok(Math.abs(1-Math.hypot(m.qx,m.qy,m.qz,m.qw))<1e-6)
  }
  assert.equal(o.breakables.active.length,0)
  assert.equal(o.breakables.down.length,1)
  assert.ok(m.resting&&m.landed>0&&m.turn>1.3&&m.turn<1.6&&m.z<p.z-1)
  o.breakables.restore()
  assert.equal(o.at(p.x,p.z),solid)
  assert.equal(p.motion,undefined)
})
test('thick trunks withstand slow contacts and glancing blows cost less momentum',()=>{
  const slow=crossing('gt',2,.7)
  assert.equal(slow.o.breakables.active.length,0)
  assert.ok(slow.loss>1.8&&slow.c.speed<1)
  const fast=crossing('gt',26,.7),corner=crossing('gt',26,.7,1.08)
  assert.ok(corner.o.breakables.active.length&&corner.loss<fast.loss)
  assert.ok(Math.abs(corner.c.yawRate)>.02&&Math.abs(corner.c.yawRate)<.46)
  assert.ok(breakSpeed(fast.solid,1700)<breakSpeed(fast.solid,750))
})
test('a boulder rotates, bounces and settles, even if the driver leaves it behind',()=>{
  const {o,c,b}=crossing('rally',25,1.31,0,false)
  const m=o.breakables.active[0]
  assert.ok(c.speed>20&&c.speed<24.5&&m&&!m.tree)
  let highest=0,poses=0
  b.sync=()=>poses++
  for(let i=0;i<600;i++){
    o.tick(dt)
    highest=Math.max(highest,m.y)
  }
  assert.ok(m.resting&&m.landed&&highest>.5&&m.turn>3)
  assert.ok(m.z<b.z-2&&m.z>b.z-30)
  assert.ok(poses>8&&poses<590)
  o.breakables.restore()
  assert.equal(b.motion,undefined)
})
test('scree sensors never obstruct a path, cliffs and fixed obstacles still stop the car',()=>{
  const o=new Obstacles(),c=new Car('gt').reset(100,111,0,undefined,29)
  const x=100,z=109
  const chips:Stratum[]=[{x,z,y:-.03,w:.32,d:.22,h:.15,tint:0xaaaaaa,index:5,yaw:1.5}]
  const wall=o.add('rock',100,-1,88,7,3,0,12)
  o.linkWild({height:()=>0},new Map(),chips)
  assert.equal(o.at(x,z),undefined)
  assert.ok(o.solve(c)<.1&&chips[0].motion)
  assert.equal(wall.asset,undefined)
  c.reset(100,91,0,undefined,29)
  assert.ok(o.solve(c)>25&&c.speed<8)
  assert.equal(o.breakables.down.length,1)
})


function push(body:Body,diam:number,tree=true){
  const c=new Car(body).reset(32,106,0)
  const o=new Obstacles()
  const x=c.x,z=c.z-c.spec.length*.5-diam*.5-.065
  const p=o.add(tree?'tree':'rock',x,-.4,z,diam,0,0,tree?6:1.55)
  p.asset=tree?{x,z,y:-.06,index:1,yaw:.77,scale:(diam-.085)*2,warmth:.77}
    :{x,z,y:-.142,index:3,yaw:.58,w:diam/1.28/1.93,h:.68*diam,d:.67*diam,tint:0xe9a17a}
  let when=0
  for(let i=0;i<360;i++){
    o.tick(dt)
    c.step({steer:0,brake:0,throttle:1,handbrake:0,stability:.44},()=>({height:0,surface:'grass'}),dt)
    o.solve(c)
    if(!when&&p.asset.motion)when=i*dt
  }
  return {when,c,asset:p.asset}
}
test('sustained throttle clears saplings and small rocks, bigger trunks still demand speed',()=>{
  const truck=push('pickup',.5)
  const buggy=push('dune',.5)
  const gt=push('gt',.5)
  assert.ok(truck.when>.3&&truck.when<buggy.when&&buggy.when<gt.when&&gt.when<1.6)
  assert.ok(truck.c.speed>6&&buggy.c.speed>5&&gt.c.speed>2)
  assert.equal(push('pickup',.7).when,0)
  const stone=push('pickup',1.03,false)
  assert.ok(stone.when>.45&&stone.when<1.6)
  assert.ok(Math.abs(stone.asset.motion!.x-stone.asset.x)>1)
})
