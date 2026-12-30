import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {PerspectiveCamera,Texture,Vector3} from 'three/webgpu'
import type {BattleUnit,FootKind} from '../src/front/battleTypes'
import {FootRig,POSE_WIDTH} from '../src/front/footRig'
import {Infantry,readFootModels} from '../src/front/infantry'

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
