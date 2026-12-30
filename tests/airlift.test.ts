import {mock,test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three/webgpu'
import type {Campaign} from '../src/front/gameplay'
import type {BattleExtra,Side} from '../src/front/battleTypes'
import {Airbridge,transportId} from '../src/front/airbridge'
import type {Delivery} from '../src/front/delivery'
import type {Transfer} from '../src/front/records'
import {Airlift} from '../src/front/airlift'

// Only the plume atlas uses a browser image. Keep the actual instancing,
// transforms, material nodes, culling and draw ranges in these checks.
const atlas=mock.method(T.TextureLoader.prototype,'load',()=>new T.DataTexture(new Uint8Array(4),1,1))
const lift=new Airlift(new T.MeshStandardNodeMaterial())
atlas.mock.restore()
const meshes=lift.group.children.filter((m):m is T.InstancedMesh=>m instanceof T.InstancedMesh)
const mat=(mesh:T.InstancedMesh,i=0)=>{
  const m=new T.Matrix4()
  mesh.getMatrixAt(i,m)
  return m
}
const at=(mesh:T.InstancedMesh,i=0)=>new T.Vector3().setFromMatrixPosition(mat(mesh,i))
const show=(label:string)=>meshes.find(m=>m.visible&&m.name.includes(label))!
const vehicle=(kind:Delivery['kind']='tank',side:Side='human'):Delivery=>({
  id:7,side,kind,born:0,eta:6,x:0,y:0,z:0,heading:0,landed:false,resolved:false
})
function transfer(id=7,side:Side='human'):Transfer{
  return {id,squad:0,side,born:0,eta:9,heading:-2.11,x:15,y:94,z:-75,
    destination:{x:0,y:0,z:0},origin:{x:42,y:17,z:-240},from:'deck',point:2,remaining:80}
}
function scene(){
  const camera=new T.PerspectiveCamera(61,1.63,.068,2800)
  camera.position.set(0,1.6,18)
  camera.lookAt(0,7,0)
  const road={x:1.55,y:0,z:0,heading:.698}
  const land={
    path:()=>[{s:260}],
    lane:(_route:unknown,s:number,kind:string)=>{
      assert.equal(s,180);assert.equal(kind,'tank')
      return road
    }
  }
  const war={drops:[] as Transfer[],squads:[{from:1,transport:0}],units:[{kind:'tank'}],land}
  const island={height:(_x:number,_z:number)=>0}
  const c={war,island,time:0,dispatch:undefined as Delivery|undefined}
  const step=(time:number)=>{
    c.time=time
    lift.update(c as unknown as Campaign,camera,0)
  }
  return {camera,c,step,road}
}

test('airlift meshes have finite indexed geometry and lower-cost distance silhouettes',()=>{
  const counts=new Map<string,number[]>()
  for(const m of meshes){
    const g=m.geometry,size=g.getAttribute('position').count
    assert.ok(g.index&&g.index.count>0&&g.index.count%3===0,m.name)
    assert.ok(g.index.array.every(i=>i>=0&&i<size),m.name)
    for(const key of ['position','normal','dye','finish','uv']){
      const a=g.getAttribute(key)
      assert.equal(a.count,size)
      assert.ok(a.array.every(Number.isFinite),m.name+' '+key)
    }
    const row=counts.get(m.name)??[]
    row.push(g.index.count)
    counts.set(m.name,row)
  }
  for(const [name,row] of counts)if(row.length===2)assert.ok(row[1]<row[0]*.2,name)
})

test('personal delivery lowers level to the local camber, splits only on release and hoists clear',()=>{
  for(const [side,kind] of [['human','tank'],['human','aa'],['human','car'],['alien','skimmer'],['alien','car']] as const){
    const {c,step}=scene()
    const d=c.dispatch=vehicle(kind,side)
    const door=()=>show(side==='human'?'cargo shutters':'shell')
    c.island.height=(x,z)=>.054*x-.039*z
    d.heading=.73
    step(4.5)
    assert.equal(door().count,2)
    const high=at(door()).y
    step(5.99)
    const low=at(door()).y
    assert.ok(low<high-2,kind)
    const n=new T.Vector3(0,1,0).transformDirection(mat(door()))
    assert.ok(n.distanceTo(new T.Vector3(-.054,1,.039).normalize())<.001,kind)
    assert.ok(at(door()).distanceTo(at(door(),1))<.001,kind)
    const pose=mat(door()).clone()
    step(5.99)
    assert.deepEqual(mat(door()).elements,pose.elements,'pause')
    d.landed=d.resolved=true
    step(6.43)
    assert.ok(at(door()).distanceTo(at(door(),1))>4.9,kind)
    step(7.5)
    assert.ok(at(door()).y>high+4,kind)
    assert.ok(at(door()).distanceTo(at(door(),1))<.001,kind)
    assert.equal(lift.audible[0].id,-d.id)
    c.dispatch=undefined
    step(16)
    assert.equal(lift.audible.length,0)
    assert.ok(lift.group.children.every(m=>!m.visible))
  }
})

test('the closed Vagt pod covers the muzzle, radio whips and rear track in world metres',()=>{
  const {c,step}=scene()
  c.dispatch=vehicle()
  step(6)
  const m=show('cargo shutters')
  m.geometry.computeBoundingBox()
  const envelope=new T.Box3()
  for(let i=0;i<2;i++)envelope.union(m.geometry.boundingBox!.clone().applyMatrix4(mat(m,i)))
  assert.ok(envelope.min.z< -7.42&&envelope.max.z>4.53)
  assert.ok(envelope.max.y>5.28&&Math.abs(envelope.min.y)<.06)
  assert.ok(envelope.min.x< -1.93&&envelope.max.x>1.93)
  c.dispatch.resolved=true
  step(6.47)
  assert.ok(at(m).distanceTo(at(m,1))<.001,'blocked zone keeps cargo closed')
  step(7.1)
  assert.ok(at(m).y>9&&at(m).distanceTo(at(m,1))<.001,'return the sealed load')
})

test('an AI transfer tracks its map position, aligns to its lane and flies out once after removal',()=>{
  const {c,step,camera,road}=scene()
  const drop=transfer()
  c.war.drops.push(drop)
  camera.position.set(0,37,106)
  camera.lookAt(0,41,0)
  step(3)
  const ship=()=>show('Guard transport')
  assert.ok(Math.abs(at(ship()).x-drop.x)<.001&&Math.abs(at(ship()).z-drop.z)<.001)
  step(8.99)
  const hover=at(ship())
  assert.ok(Math.abs(hover.x-road.x)<.001&&Math.abs(hover.z-road.z)<.001)
  const forward=new T.Vector3(0,0,-1).transformDirection(mat(ship()))
  assert.ok(Math.abs(Math.cos(road.heading)*forward.z-Math.sin(road.heading)*forward.x)>.999)
  c.war.drops.length=0
  step(9.01)
  assert.equal(ship().count,1)
  assert.ok(at(ship()).distanceTo(hover)<.02)
  step(10.21)
  assert.ok(at(ship()).y>hover.y+5)
  step(10.21)
  assert.equal(lift.audible.length,1)
  assert.equal(lift.audible[0].id,drop.id)
  step(7)
  assert.ok(!ship(),'rewinding does not leave a phantom carrier')
  assert.equal(lift.audible.length,0)
})

test('camera culling preserves directional sound and bounds simultaneous reinforcements',()=>{
  const {c,step,camera}=scene()
  c.dispatch=vehicle('car','alien')
  for(let i=0;i<30;i++){
    const d=transfer(i+1,i%2?'human':'alien')
    d.eta=6;c.war.drops.push(d)
  }
  camera.position.set(0,10,88)
  camera.lookAt(0,10,176)
  step(5.79)
  assert.ok(lift.group.children.every(m=>!m.visible))
  assert.equal(lift.audible.length,31)
  assert.equal(new Set(lift.audible.map(s=>s.id)).size,31)
  for(const o of lift.audible)assert.ok(o.thrust>0&&o.thrust<=1.3&&o.distance>0)
  camera.lookAt(0,10,0)
  step(5.79)
  const hulls=meshes.filter(m=>m.name.endsWith('transport'))
  assert.equal(hulls.reduce((n,m)=>n+m.count,0),31)
  assert.equal(hulls.filter(m=>m.castShadow).reduce((n,m)=>n+m.count,0),4)
  assert.ok(lift.group.children.filter(m=>m.visible).length<=14)
  for(const m of meshes){
    assert.ok(m.count<=m.instanceMatrix.count,m.name)
    assert.ok(m.instanceMatrix.array.every(Number.isFinite))
  }
  camera.position.set(0,0,1800)
  camera.lookAt(0,0,0)
  step(5.83)
  assert.equal(lift.audible.length,0)
  assert.ok(lift.group.children.every(m=>!m.visible))
  lift.clear()
  assert.ok(meshes.every(m=>!m.visible&&m.count===0))
})

test('attackable lifts share the visible hull through approach, flare and touchdown',()=>{
  for(const side of ['human','alien'] as const){
    const {c,step,camera}=scene()
    const drop=transfer(54,side),air=new Airbridge(),extra:BattleExtra[]=[]
    const {war}=c
    const front={get time(){return c.time},island:c.island,p:camera.position,war:Object.assign(war,{extra,
      intercept:()=>{war.drops.length=0;return true}})} as unknown as Campaign
    war.drops.push(drop)
    camera.position.set(0,37,106)
    camera.lookAt(0,41,0)
    for(const t of [3.25,5.69,6.17,7.15,8.94]){
      step(t)
      extra.length=0
      air.populate(front)
      const [unit]=extra
      assert.equal(unit.id,transportId+drop.squad)
      assert.equal(unit.epoch,drop.id)
      const mesh=show('transport')
      assert.ok(at(mesh).distanceTo(new T.Vector3(unit.x,unit.y,unit.z))<.001)
      const box=unit.box!
      const rotation=new T.Quaternion().setFromEuler(new T.Euler(box.pitch,-box.heading,box.roll,'YXZ'))
      const actual=new T.Quaternion().setFromRotationMatrix(mat(mesh))
      assert.ok(rotation.angleTo(actual)<.001)
      if(t===6.17)assert.equal(unit.hit(156),false)
    }
    const [craft]=extra
    assert.equal(craft.defence!.hull,.5)
    assert.equal(craft.hit(156),true)
    assert.equal(craft.hit(156),false)
    assert.equal(craft.radius,0)
    step(8.95)
    assert.equal(lift.audible.length,0)
    assert.ok(lift.group.children.every(m=>!m.visible))
    step(9.55)
    assert.ok(lift.group.children.every(m=>!m.visible))
  }
})
