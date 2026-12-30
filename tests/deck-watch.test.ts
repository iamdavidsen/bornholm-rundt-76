import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {gunzipSync as unzip} from 'node:zlib'
import * as T from 'three/webgpu'
import {readFootModels} from '../src/front/infantry'
import {POSE_WIDTH} from '../src/front/footRig'
import {clearDeck,onDeck,separateDeck} from '../src/front/deck'
import {catapult,deckHeight,parked} from '../src/world/flotilla'
import {deckTeam} from '../src/world/launchCrew'
import {SignalRig,workingDeck} from '../src/render/watch'
import {Flotilla,readHulls} from '../src/render/flotilla'
import {MakoWheels,ReserveWheels} from '../src/render/undercarriage'

const bin=read(new URL('../public/flotilla/watch.bin.gz',import.meta.url))
const ships=read(new URL('../public/flotilla/hulls.bin',import.meta.url))
const actors=()=>readFootModels(Uint8Array.from(unzip(bin)).buffer)[0]

test('the eleven far silhouettes are replaced exactly, preserving the original carrier buffers',async()=>{
  const models=await readHulls(Uint8Array.from(ships).buffer)
  const base=models[0][0],count=base.index!.count
  const working=workingDeck(base)
  assert.equal(deckTeam.length,11)
  assert.equal(working.attributes.position,base.attributes.position)
  assert.equal(base.index!.count,count)
  assert.equal(count-working.index!.count,3*1732*deckTeam.length)
  assert.ok(working.index!.array.every(v=>v<base.attributes.position.count))
  working.dispose()
  for(const hull of models)for(const level of hull)level.dispose()
})

test('the close crew only replace the distant mesh after loading, then restore it on departure',async t=>{
  let requests=0
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    const watch=url.includes('/watch.bin.gz')
    if(watch)requests++
    return new Response(watch?bin:ships)
  })
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture())
  const scene=new T.Scene(),fleet=new Flotilla(scene),camera=new T.PerspectiveCamera()
  const sky={time:1,night:0,mist:0,rain:0,wind:.25}
  const a=deckTeam[0].at
  await fleet.load()
  camera.position.set(a.x,a.y+1.6,a.z+594)
  fleet.update(camera,sky)
  assert.equal(requests,0)
  const hull=scene.getObjectByName('Baltic • 87') as T.Mesh
  camera.position.set(a.x,a.y+1.6,a.z+3)
  camera.lookAt(a.x,a.y+1,a.z)
  camera.updateMatrixWorld()
  fleet.update(camera,sky)
  const original=hull.geometry
  await Promise.all([fleet.prepareDeck(),fleet.prepareDeck()])
  fleet.update(camera,sky)
  const group=scene.getObjectByName('87 • launch team')!
  assert.equal(requests,1)
  assert.equal(group.children.length,3)
  assert.ok(group.visible)
  assert.notEqual(hull.geometry,original)
  const batch=group.children[0] as T.Mesh<T.InstancedBufferGeometry>
  assert.ok(batch.geometry.instanceCount>0)
  assert.ok(Object.keys(batch.geometry.attributes).length<=8)
  const finish=batch.geometry.attributes.finish
  assert.ok(finish.array.some((v,i)=>i%3===2&&v===1))
  assert.ok(batch.castShadow&&batch.receiveShadow)
  camera.position.z+=310
  fleet.update(camera,sky)
  assert.equal(group.visible,false)
  assert.equal(hull.geometry,original)
  fleet.dispose()
  assert.equal(scene.children.length,0)
})

test('gloves meet their sleeves, boots remain planted and the director sweeps a launch signal',()=>{
  const {shape,parts}=actors()
  assert.ok(bin.byteLength<360000)
  let budget=34000
  for(const g of parts){
    const count=g.index!.count/3
    assert.ok(count<budget&&count>0)
    budget=count*.45
    assert.ok(g.index!.array.every(i=>i<g.attributes.position.count))
    for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite))
  }
  const {position,joint}=parts[0].attributes
  const soles:number[]=[]
  for(let i=0;i<position.count;i++)if(joint.getX(i)===11||joint.getX(i)===14)soles.push(i)
  assert.ok(soles.length>200)
  const rows=new Float32Array(deckTeam.length*POSE_WIDTH*4)
  const solver=new SignalRig(rows,shape)
  let high=-Infinity,low=Infinity
  for(const [i,actor]of deckTeam.entries()){
    const origin=i*POSE_WIDTH*4
    for(let n=0;n<38;n++){
      solver.pose(i,n*.231,n===5?1:0)
      for(const hand of [5,8]){
        const end=origin+hand*12,elbow=end-12
        for(let k=0;k<12;k+=4){
          const bind=rows[elbow+k+3]-rows[elbow+k+1]*(shape.upper+shape.lower)
          assert.ok(Math.abs(bind-rows[end+k+3])<.0002)
        }
        if(actor.duty==='launch'&&hand===8){
          high=Math.max(high,rows[end+7]);low=Math.min(low,rows[end+7])
        }
      }
      const foot=[Infinity,Infinity]
      for(const v of soles){
        const id=joint.getX(v),k=origin+id*12+4
        const worldY=rows[k]*position.getX(v)+rows[k+1]*position.getY(v)+rows[k+2]*position.getZ(v)+rows[k+3]
        const index=id===11?0:1
        foot[index]=Math.min(foot[index],worldY)
      }
      for(const y of foot)assert.ok(Math.abs(y-deckHeight)<.004)
    }
  }
  assert.ok(rows.every(Number.isFinite))
  assert.ok(high-low>.38)
  // A launch order moves the director. It must not synchronise every
  // other deckhand's head turn to the same event.
  for(let i=0;i<deckTeam.length;i++)solver.pose(i,1.8,0)
  const idle=rows.slice()
  for(let i=0;i<deckTeam.length;i++)solver.pose(i,1.8,1)
  assert.notDeepEqual(rows.subarray(0,POSE_WIDTH*4),idle.subarray(0,POSE_WIDTH*4))
  assert.deepEqual(rows.subarray(POSE_WIDTH*4),idle.subarray(POSE_WIDTH*4))
  for(const g of parts)g.dispose()
})

test('a pilot can glance past a deckhand or back away from a direct approach, even beside a tractor',()=>{
  for(const {at}of deckTeam){
    assert.ok(!clearDeck(at))
    let runs=0
    for(let i=0;i<32;i++){
      const a=i*Math.PI/16,u=Math.sin(a),v=Math.cos(a)
      const p={x:at.x+u*.91,y:at.y,z:at.z+v*.91}
      if(!clearDeck(p))continue
      runs++
      for(let j=0;j<28;j++){
        const {x,z}=p,step=j<14?-.067:.067
        p.x+=u*step;p.z+=v*step
        separateDeck(p,x,z)
        assert.ok(Math.hypot(p.x-at.x,p.z-at.z)>.584)
        assert.ok(onDeck(p.x,p.z))
      }
      assert.ok(Math.hypot(p.x-at.x,p.z-at.z)>.8)
    }
    assert.ok(runs>2)
  }
})

test('the reserve wheel batch clears at range and fits Mako and Lark axle heights',()=>{
  const paint=new T.MeshStandardNodeMaterial()
  const wheels=new ReserveWheels(paint),mat=new T.Matrix4(),v=new T.Vector3()
  const geo=wheels.geometry,points=geo.attributes.position
  assert.ok(!wheels.visible&&geo.index!.count<15000)
  for(const a of Object.values(geo.attributes))assert.ok(a.array.every(Number.isFinite))
  for(const mark of [parked[0],parked[1],parked[12]]){
    wheels.update(mark)
    assert.ok(wheels.visible&&wheels.count>=3)
    for(let i=0;i<wheels.count;i++){
      let bottom=Infinity
      wheels.getMatrixAt(i,mat)
      for(let j=0;j<points.count;j++)bottom=Math.min(bottom,v.fromBufferAttribute(points,j).applyMatrix4(mat).y)
      assert.ok(Math.abs(bottom-deckHeight)<.002)
    }
  }
  wheels.update({x:0,y:0,z:0})
  assert.equal(wheels.count,0)
  assert.ok(!wheels.visible)
  paint.dispose()
  geo.dispose()
  wheels.dispose()
})

test('one detailed gear assembly follows the pilot through boarding, retraction and parking',()=>{
  const paint=new T.MeshStandardNodeMaterial()
  const wheels=new MakoWheels(paint),camera=new T.PerspectiveCamera()
  const stand=new T.Mesh(undefined,paint).add(new T.Group())
  const pilot=stand.clone(),gear=pilot.children[0]
  stand.position.set(13,deckHeight+catapult.stand,41)
  pilot.position.copy(stand.position)
  camera.position.copy(stand.position).addScalar(3)
  wheels.update(camera,stand)
  assert.ok(wheels.visible)
  assert.equal(wheels.parent,stand.children[0])
  wheels.update(camera,pilot)
  assert.equal(wheels.parent,gear)
  assert.equal(stand.children[0].children.length,0)
  assert.equal(wheels.count,4)
  pilot.updateMatrixWorld()
  const point=new T.Vector3(),m=new T.Matrix4(),p=wheels.geometry.attributes.position
  for(let i=0;i<4;i++){
    wheels.getMatrixAt(i,m)
    m.premultiply(wheels.matrixWorld)
    let min=Infinity
    for(let j=0;j<p.count;j++)min=Math.min(min,point.fromBufferAttribute(p,j).applyMatrix4(m).y)
    assert.ok(Math.abs(min-deckHeight)<.002)
  }
  gear.visible=false
  wheels.update(camera,pilot)
  assert.ok(!wheels.visible)
  gear.visible=true
  wheels.update(camera,pilot)
  assert.ok(wheels.visible)
  camera.position.z+=30
  wheels.update(camera,pilot)
  assert.ok(!wheels.visible)
  camera.position.z-=30
  wheels.update(camera,stand)
  assert.equal(wheels.parent,stand.children[0])
  wheels.update(camera)
  assert.ok(!wheels.visible)
  stand.geometry.dispose();wheels.geometry.dispose()
  wheels.dispose();paint.dispose()
})
