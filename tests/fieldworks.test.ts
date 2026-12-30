import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {DataTexture,Group,InstancedMesh,MeshStandardNodeMaterial,PerspectiveCamera} from 'three/webgpu'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {PlumeBatch} from '../src/render/skyfire'
import {Campaign} from '../src/front/gameplay'
import {Sight} from '../src/front/sight'
import {fieldPosts,footprints,mobilise} from '../src/front/fieldworks'
import {construct,staff,searchlight,yoke} from '../src/front/outposts'
import {pennant} from '../src/front/standards'
import {transmitter,ForwardRelays} from '../src/front/forward'
import {island,net,obstacles} from './defence-terrain'

function positions(seed=76){
  const c=new Campaign(island,net,obstacles,undefined,seed),{war}=c
  const deployment=[]
  for(const q of war.points){
    for(const side of ['human','alien'] as const){
      if(!war.canSpawn(side,q.id))continue
      const spawn=war.spawn(side,q.id)
      const rides=side==='human'?['tank','car','aa'] as const:['skimmer','car'] as const
      deployment.push({spawn,bays:rides.map(kind=>c.road.bay(war,spawn,kind,side))})
    }
  }
  const fleet=war.units.filter(u=>u.hp>0&&u.vehicle).map(({x,y,z,heading})=>({x,y,z,heading}))
  return {points:war.points,deployment,fleet}
}

test('Cover respects real traffic lanes, spawn positions, vehicle bays and supply posts',()=>{
  const existing=positions(),first=obstacles.count
  // Both opening formations and alternative garrison offsets.
  const other=[0,43,77].map(seed=>({seed,expected:positions(seed)}))
  assert.ok(existing.deployment.length>=13&&existing.fleet.length>10)
  const undo=mobilise(island,net,obstacles)
  try{
    const posts=fieldPosts(obstacles)!
    assert.equal(obstacles.count,first+posts.length)
    assert.equal(new Set(posts.map(p=>p.sector)).size,existing.points.length)
    assert.equal(new Set(posts.map(p=>p.kind)).size,Object.keys(footprints).length)
    assert.ok(posts.filter(p=>p.watch!==undefined).length>20)
    const sight=new Sight(island,obstacles)
    for(const p of posts){
      const o=obstacles.at(p.x,p.z)!
      assert.equal(o.kind,'wall')
      assert.ok(o.id>=first)
      const [w,d,h]=footprints[p.kind]
      const at=(u:number,v:number,h:number)=>({
        x:p.x+u*o.cos+v*o.sin,y:p.y+h,z:p.z-u*o.sin+v*o.cos
      })
      for(const i of [-.5,0,.5])for(const j of [-.5,0,.5]){
        const {x,z}=at(i*w,j*d,0)
        assert.ok(!airfield.contains(x,z)&&island.shoulder(x,z)>=1.56)
        assert.ok(Math.abs(island.height(x,z)-p.y)<.15)
      }
      assert.equal(sight.clear(at(0,d*.5+.14,h-.13),at(0,-d*.5-.14,h-.13)),false)
      assert.equal(sight.clear(at(0,d*.5+.14,h+.13),at(0,-d*.5-.14,h+.13)),true)
    }
    assert.deepEqual(positions(),existing)
    for(const {seed,expected} of other)assert.deepEqual(positions(seed),expected)
  }finally{undo()}
  assert.equal(obstacles.count,first)
  assert.equal(fieldPosts(obstacles),undefined)
  assert.deepEqual(positions(),existing)
})

test('Repeated mobilisation restores every occupied bin and preserves later scenery',()=>{
  const walls=new Obstacles()
  const marker=walls.add('rock',1000,0,4900,2,2,0,4)
  const before=Array.from(walls.bins.entries())
  const dismiss=mobilise(island,net,walls)
  const posts=fieldPosts(walls)!
  mobilise(island,net,walls)()
  assert.equal(fieldPosts(walls),posts)
  dismiss()
  assert.equal(walls.count,1)
  assert.equal(walls.bins.size,before.length)
  for(const [key,list] of before){
    assert.equal(walls.bins.get(key),list)
    assert.deepEqual(list,[marker])
  }
  const again=mobilise(island,net,walls)
  assert.deepEqual(fieldPosts(walls),posts)
  dismiss()
  assert.ok(fieldPosts(walls))
  const {x,y,z}=posts[0]
  const last=walls.add('rock',x,y,z,.83,0,.4,1.3)
  again();again()
  assert.equal(walls.at(x,z),last)
  assert.ok(walls.count>last.id)
  for(const list of walls.bins.values())assert.ok(list.every(v=>v===last||v===marker))
})

test('All rigid emplacements carry finite shaded geometry in one bounded indexed mesh apiece',()=>{
  for(const build of [...Object.values(construct),staff,yoke,searchlight,transmitter]){
    const geometry=build()
    assert.ok(geometry.index!.count>80&&geometry.index!.count<32000)
    const n=geometry.getAttribute('position').count
    for(const key of ['position','normal','dye','finish','uv']){
      const data=geometry.getAttribute(key)
      assert.equal(data.count,n)
      assert.ok(Array.from(data.array).every(Number.isFinite))
    }
    assert.ok(Array.from(geometry.index!.array).every(i=>i<n))
  }
  const antenna=transmitter().getAttribute('position')
  for(let i=0;i<antenna.count;i++)assert.ok(Math.hypot(antenna.getX(i),antenna.getZ(i))<1)
})

test('Signals change hands and are lowered for isolation or a lost post',()=>{
  const c=new Campaign(island,net,obstacles),q=c.war.points[5]
  q.owner='human';q.supplied=true;q.changedAt=12
  const raised=pennant(q,20)
  assert.equal(raised,1)
  assert.ok(pennant(q,12)<pennant(q,13)&&pennant(q,13)<raised)
  q.supplied=false
  const cut=pennant(q,20)
  q.owner='neutral'
  assert.ok(pennant(q,20)<cut&&cut<raised)
})

test('A road crossing registers its approach, local control and near-only contour, then packs away',()=>{
  const c=new Campaign(island,net,obstacles),{war}=c
  const art=new ForwardRelays(new MeshStandardNodeMaterial())
  const camera=new PerspectiveCamera()
  const lights=new PlumeBatch(new Group(),new DataTexture(new Uint8Array(4),1,1),true)
  const draw=()=>{
    camera.updateMatrixWorld()
    lights.clear()
    art.update(c,camera,0,lights)
    lights.draw()
  }
  for(const id of [5,6,7])Object.assign(war.points[id],{capture:1,owner:'human'})
  war.lines.refresh();war.bridges.refresh(war.time)
  const q=war.crossings[0]
  assert.ok(q)
  camera.position.set(q.x,q.y+2,q.z+9)
  draw()
  const [body,lens]=art.group.children as InstancedMesh[]
  assert.ok(art.group.visible&&body.count===1&&lens.count===1)
  assert.ok(lights.count>95)
  assert.ok(Math.abs(body.instanceMatrix.array[12]-q.x)<.001)
  assert.ok(Math.abs(body.instanceMatrix.array[8]+Math.sin(q.heading))<.001)
  const colour=lens.instanceColor!
  q.owner='alien';q.capture=-1
  draw()
  assert.ok(colour.getZ(0)>colour.getY(0))
  q.owner='human';q.capture=1
  draw()
  assert.ok(colour.getZ(0)<colour.getY(0))
  camera.position.z=q.z+107
  draw()
  assert.equal(lights.count,1)
  for(const id of [5,6,7])Object.assign(war.points[id],{capture:0,owner:'neutral'})
  war.lines.refresh();war.bridges.refresh(war.time)
  draw()
  assert.ok(!art.group.visible&&!lights.quads.mesh.visible)
})
