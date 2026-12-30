import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {PerspectiveCamera,Texture,Vector3} from 'three/webgpu'
import type {BattleUnit,FootKind} from '../src/front/battleTypes'
import {FootRig,POSE_WIDTH} from '../src/front/footRig'
import {Infantry,readFootModels} from '../src/front/infantry'
import {fallRoot,fallTurn} from '../src/front/fall'
import type {Campaign} from '../src/front/gameplay'
import {Operator} from '../src/front/operator'
import {Obstacles} from '../src/world/obstacles'
import {carrier,deckHeight} from '../src/world/flotilla'

const data=Uint8Array.from(gunzipSync(readFileSync(new URL('../public/front/infantry.bin.gz',import.meta.url)))).buffer
const flat={height:()=>0}
const kinds:FootKind[]=['rifle','heavy','hunter','brute','drone']
function actor(kind:FootKind,id=0):BattleUnit{
  return {x:0,y:0,z:0,heading:0,kind,id,epoch:1,side:kind==='rifle'||kind==='heavy'?'human':'alien',
    squad:0,vehicle:false,state:'aiming',hp:100,maxHp:100,pitch:0,roll:0,vx:0,vy:0,vz:0,
    aimHeading:0,aimPitch:0,crouch:0,gait:0,born:0,died:-1,hitAt:-1,lastShot:-1,
    reloadAt:-1,reloadEnd:-1,target:-2,carrier:-2}
}
test('Foot models have finite streams, complete skinning and decreasing LOD counts',()=>{
  const models=readFootModels(data)
  assert.deepEqual(new Set(models.map(e=>e.shape.name)),new Set(kinds))
  for(const {shape,parts}of models){
    assert.equal(parts.length,3,shape.name)
    let previous=Infinity
    for(const g of parts){
      const size=g.getAttribute('position').count
      assert(g.index&&g.index.count<previous&&g.index.count>0)
      assert(g.index.array.every(v=>v>=0&&v<size))
      previous=g.index.count
      for(const attr of Object.values(g.attributes)){
        assert.equal(attr.count,size)
        assert(attr.array.every(Number.isFinite))
      }
      const joints=g.getAttribute('joint')
      for(let j=0;j<size;j++){
        assert(Number.isInteger(joints.getX(j)))
        assert(joints.getX(j)>=0&&joints.getX(j)<20)
        assert(joints.getY(j)>=0&&joints.getY(j)<=1)
      }
    }
  }
})
test('Crouch, knee, reload and muzzle use the simulation frame in metres',()=>{
  const models=readFootModels(data)
  const rows=new Float32Array(POSE_WIDTH*4)
  const solver=new FootRig(flat),muzzle=new Vector3()
  for(const {shape:s}of models){
    const u=actor(s.name)
    for(const h of [0,1.3,Math.PI,4.24]){
      u.heading=u.aimHeading=h
      u.x=7333
      u.z=2491
      solver.pose(rows,0,u,s,5,muzzle)
      const nominal=new Vector3(u.x+Math.sin(h)*s.forward+Math.cos(h)*s.right,s.up,u.z-Math.cos(h)*s.forward+Math.sin(h)*s.right)
      assert(muzzle.distanceTo(nominal)<.102,s.name+' muzzle')
      assert(rows.every(Number.isFinite))
      if(u.kind!=='drone')for(const leg of [11,14])assert(Math.abs(rows[leg*12+7]-s.ankle)<.008,s.name+' boot')
    }
    const standing=muzzle.y
    u.crouch=1
    solver.pose(rows,0,u,s,5,muzzle)
    assert(Math.abs(standing-s.dip-muzzle.y)<.064,s.name+' crouch')
    u.reloadAt=7;u.reloadEnd=8.5
    u.lastShot=6.9;u.hitAt=7.1
    for(let i=0;i<120;i++){
      u.vx=2.3;u.vz=-1.56;u.gait+=.075;u.aimPitch=.71*Math.cos(i*.081)
      solver.pose(rows,0,u,s,6.7+i/60,muzzle)
      assert(rows.every(Number.isFinite))
    }
  }
})
test('Culling, boarding, death and respawn cannot leave a previous muzzle active',()=>{
  const troupe=new Infantry(flat,readFootModels(data),new Texture())
  const camera=new PerspectiveCamera(65,1.81,.06,1100)
  camera.position.set(0,1.6,4)
  const units=kinds.map((kind,i)=>actor(kind,i))
  const pose={time:2,units},tip=new Vector3()
  troupe.update(pose,camera,4)
  for(const u of units)assert(troupe.muzzle(u.id,tip))
  units[0].state='aboard'
  units[1].state='dead';units[1].hp=0;units[1].died=2
  units[2].z=28
  units[3].z=-502
  units[4].state='mounted'
  troupe.update(pose,camera,4)
  for(const u of units)assert(!troupe.muzzle(u.id,tip),u.kind)
  units[1]={...actor('heavy',1),epoch:2,born:2.1}
  pose.time=2.12
  troupe.update(pose,camera,4)
  assert(troupe.muzzle(1,tip))
  troupe.clear()
  assert(!troupe.muzzle(1,tip))
  assert(!troupe.group.children.some(q=>q.visible))
  troupe.dispose()
  assert.equal(troupe.group.children.length,0)
})


test('A patrol can reverse its order without snapping a planted boot or stretching its arms',()=>{
  const models=readFootModels(data)
  const rows=new Float32Array(POSE_WIDTH*4)
  const solver=new FootRig(flat),muzzle=new Vector3()
  const origin=(joint:number)=>new Vector3(rows[joint*12+3],rows[joint*12+7],rows[joint*12+11])
  for(const {shape}of models){
    if(shape.name==='drone')continue
    const u=actor(shape.name)
    u.state='moving';u.vz=-1.42;u.gait=.011
    solver.pose(rows,0,u,shape,3,muzzle)
    const foot=origin(11)
    u.vz=1.42;u.gait+=1.42/60;u.z+=1.42/60
    solver.pose(rows,0,u,shape,3+1/60,muzzle)
    assert(foot.distanceTo(origin(11))<.085,shape.name)
    for(let i=2;i<70;i++){
      u.gait+=u.vz/60;u.z+=u.vz/60
      u.crouch=(1-Math.cos(i*.087))*.5
      u.state=i<30?'aiming':'moving'
      solver.pose(rows,0,u,shape,3+i/60,muzzle)
      for(const j of [3,4,6,7]){
        const base=j*12
        assert(Math.abs(1-Math.hypot(rows[base+1],rows[base+5],rows[base+9]))<.001,shape.name)
      }
    }
    // A respawn reuses the same object and id in another part of the map.
    u.epoch++;u.x+=3700
    solver.pose(rows,0,u,shape,3+70/60,muzzle)
    assert(Math.abs(origin(11).x-u.x)<1,shape.name)
  }
})

test('a late arriving close squad stays visible when two fronts fill the scope',()=>{
  const troupe=new Infantry(flat,readFootModels(data),new Texture())
  const camera=new PerspectiveCamera(65,1.81,.06,1100),tip=new Vector3()
  camera.position.set(0,1.6,4)
  const units=Array.from({length:148},(_,i)=>({...actor(kinds[i%5],i),z:-315+i}))
  const near=actor('heavy',148)
  units.push(near)
  const pose={time:2,units}
  troupe.update(pose,camera,4)
  assert(troupe.muzzle(near.id,tip))
  assert(!troupe.muzzle(0,tip))
  assert.equal(units.filter(u=>troupe.muzzle(u.id,tip)).length,128)
  units.reverse()
  troupe.update(pose,camera,4)
  assert(troupe.muzzle(near.id,tip))
  assert(!troupe.muzzle(0,tip))
  units.length=1
  near.z=-527
  troupe.update(pose,camera,4)
  assert(!troupe.muzzle(near.id,tip))
  camera.fov=30
  camera.updateProjectionMatrix()
  troupe.update(pose,camera,4)
  assert(troupe.muzzle(near.id,tip))
  assert(tip.toArray().every(Number.isFinite))
  troupe.dispose()
})

function downed(grade=0){
  const island={height:(_x:number,z:number)=>grade*z,waterline:()=>-20}
  const p=new Operator(),walls=new Obstacles()
  const state={p,walls,island,died:1,time:1,cut:2,onFoot:true,weapons:{weapon:'rifle'}}
  const c=state as unknown as Campaign
  const camera=new PerspectiveCamera(65,1.81,.06,1100)
  camera.position.set(0,1.6,4)
  const troupe=new Infantry(island,readFootModels(data),new Texture())
  const tip=new Vector3()
  const bone=(i:number)=>{
    const rows=troupe['rows']
    return new Vector3(rows[i*12+3],rows[i*12+7],rows[i*12+11])
  }
  const draw=(age:number,units:BattleUnit[]=[])=>{
    state.time=state.died+age
    troupe.update({time:state.time,units},camera,4,c)
  }
  return {island,p,walls,state,c,troupe,tip,bone,draw}
}

test('A fallen operator borrows a pose row through the full shot, then frees it without a stale muzzle',t=>{
  const {p,state,troupe,tip,bone,draw}=downed()
  t.after(()=>troupe.dispose())
  const units=Array.from({length:148},(_,i)=>actor('rifle',i))
  p.side='alien';p.kit='breach'
  draw(0,units)
  assert.ok(bone(2).y>2)
  assert.equal(units.filter(u=>troupe.muzzle(u.id,tip)).length,127)
  assert.equal(troupe.muzzle(-1,tip),false)
  const body=troupe.group.getObjectByName('brute • 0')!
  assert.ok(body.visible)
  draw(.39,units)
  const dropping=bone(2)
  assert.ok(dropping.y>.5&&dropping.y<2)
  draw(1,units)
  const atRest=bone(2)
  assert.ok(atRest.y<.46)
  draw(3.099,units)
  assert.deepEqual(bone(2),atRest)
  assert.ok(body.visible)
  p.hp=105;state.died=-10
  draw(14,units)
  assert.equal(body.visible,false)
  assert.equal(units.filter(u=>troupe.muzzle(u.id,tip)).length,128)
  assert.equal(units.length,148)
})

test('All four field kits settle onto a steep verge with their gun and helmet above the slope',t=>{
  const {p,state,island,troupe,bone,draw}=downed(.32)
  t.after(()=>troupe.dispose())
  for(const [side,kit,name] of [['human','line','rifle'],['human','breach','heavy'],
    ['alien','line','hunter'],['alien','breach','brute']] as const){
    p.side=side;p.kit=kit;state.cut++
    draw(1.19)
    assert.ok(troupe.group.getObjectByName(name+' • 0')!.visible)
    for(const id of [0,2,5,8,11,14,15]){
      const {x,y,z}=bone(id)
      const clearance=y-island.height(x,z)
      assert.ok(clearance>.02&&clearance<.43,name+' joint '+id+' clearance '+clearance)
    }
  }
  p.ride='jet';state.onFoot=false
  draw(2)
  assert.ok(!troupe.group.children.some(o=>o.visible))
})

test('The same falling root drives the camera and body over jumps, the deck and water',t=>{
  const {c,p,state,island,walls,troupe,bone,draw}=downed()
  t.after(()=>troupe.dispose())
  p.airborne=p.glide=true;p.y=17;p.vx=7;p.vy=-4
  draw(.85)
  const at=fallRoot(c,new Vector3())
  assert.ok(at.x>4&&at.y>6&&at.y<10)
  // The airborne pose spins around the shared root. The hip keeps its
  // radius even when the fall has turned the torso onto its side.
  assert.ok(Math.abs(at.distanceTo(bone(0))-.249)<.001)
  assert.ok(Math.abs(at.x-bone(0).x)>.05)
  assert.equal(troupe.group.getObjectByName('Landing shadows')!.visible,false)
  draw(2)
  assert.equal(fallRoot(c,new Vector3()).y,0)
  assert.equal(p.y,17)
  assert.equal(p.x,0)
  state.time=1.85
  assert.ok(fallRoot(c,new Vector3()).distanceTo(at)<1e-6)
  p.x=carrier.x;p.z=carrier.z;p.y=deckHeight+1;p.vx=0
  draw(1)
  assert.equal(fallRoot(c,new Vector3()).y,deckHeight)
  assert.ok(troupe.group.getObjectByName('Landing shadows')!.visible)
  p.x=p.z=0
  island.waterline=()=>2
  draw(3)
  assert.ok(Math.abs(fallRoot(c,new Vector3()).y-1.82)<.001)
  assert.equal(troupe.group.getObjectByName('Landing shadows')!.visible,false)
  p.airborne=p.glide=false;p.y=0
  walls.add('wall',0,0,.92,4,.2,0,3)
  assert.notEqual(fallTurn(c),0)
})

test('A drop ends on a roof without revolving in place or balancing on a treetop',t=>{
  const {c,p,walls,troupe,bone,draw}=downed()
  t.after(()=>troupe.dispose())
  p.airborne=p.glide=true;p.y=17;p.vy=-4
  // The roof is crossed by less than 6 cm on the first frame below it.
  const roof=walls.add('building',0,0,0,12,10,0,5.58)
  draw(1.5)
  assert.equal(fallRoot(c,new Vector3()).y,roof.top)
  const resting=bone(2)
  assert.ok(resting.y>roof.top&&resting.y<roof.top+.46)
  assert.ok(troupe.group.getObjectByName('Landing shadows')!.visible)
  draw(2.5)
  assert.deepEqual(bone(2),resting)
  p.x=20
  walls.add('tree',20,0,0,.62,0,0,9)
  draw(2.5)
  assert.equal(fallRoot(c,new Vector3()).y,0)
})

test('Temporal skinning follows the same operative when rows reorder and rejects interrupted lives',()=>{
  const rig=new Infantry(flat,readFootModels(data),new Texture(),true)
  const camera=new PerspectiveCamera(65,1.81,.06,1100)
  camera.position.set(0,1.6,4)
  const a=actor('rifle',40),b=actor('rifle',41)
  const pose={time:1,units:[a,b]}
  const draw=()=>{
    pose.time+=1/60
    rig.update(pose,camera,4)
    const active=rig['rigs'].get('rifle')!.batches.filter(v=>v.geo.instanceCount)
    const indices:number[]=[]
    for(const batch of active)for(let i=0;i<batch.geo.instanceCount;i++){
      const index=batch.actors.getX(i)
      indices[index]=batch.prior!.getX(i)
    }
    return indices
  }
  assert.deepEqual(draw(),[0,1])
  const prior=rig['rows'].slice(0,2*POSE_WIDTH*4)
  a.x+=.12;b.z-=.12
  pose.units.reverse()
  assert.deepEqual(draw(),[129,128])
  assert.deepEqual(rig['rows'].slice(128*POSE_WIDTH*4,130*POSE_WIDTH*4),prior)
  b.epoch++
  assert.deepEqual(draw(),[0,129])
  a.x+=2.1
  assert.deepEqual(draw(),[128,1])
  a.z=-12
  draw()
  camera.position.z=12
  assert.deepEqual(draw(),[128,1])
  a.state='aboard'
  draw()
  a.state='moving'
  assert.deepEqual(draw(),[128,1])
  pose.time-=.4
  assert.deepEqual(draw(),[0,1])
  rig.clear()
  assert.deepEqual(draw(),[0,1])
  rig.dispose()
})

test('Compatibility rendering only uploads current joints',()=>{
  const rig=new Infantry(flat,readFootModels(data),new Texture(),false)
  const camera=new PerspectiveCamera(65,1.81,.06,1100)
  camera.position.set(0,1.6,4)
  rig.update({time:1,units:[actor('hunter')]},camera,4)
  assert.equal(rig['rows'].length,128*POSE_WIDTH*4)
  for(const entry of rig['rigs'].values())for(const batch of entry.batches){
    assert.equal(batch.geo.getAttribute('priorPose'),undefined)
  }
  rig.dispose()
})

test('A transfer in the same life plants boots at the new location without a transition stride',()=>{
  const rig=new FootRig(flat),fresh=new FootRig(flat)
  const shape=readFootModels(data).find(v=>v.shape.name==='rifle')!.shape
  const rows=new Float32Array(POSE_WIDTH*4),expected=new Float32Array(POSE_WIDTH*4)
  const tip=new Vector3(),u=actor('rifle')
  u.vx=5;u.state='moving'
  rig.pose(rows,0,u,shape,3,tip)
  u.x=23;u.z=16;u.vx=0;u.state='aiming'
  rig.pose(rows,0,u,shape,3+1/60,tip)
  fresh.pose(expected,0,u,shape,3+1/60,tip)
  assert.deepEqual(rows,expected)
})
