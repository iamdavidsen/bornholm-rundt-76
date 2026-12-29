import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three/webgpu'
import {carrier,catapult,deckHeight,destroyer,frigate,launchCells,parked,shipMark} from '../src/world/flotilla'
import {Flotilla,readHulls} from '../src/render/flotilla'
import {Island} from '../src/world/terrain'
import {distSq} from '../src/math'

test('Launch lane and all occupied deck spots agree with the rendered deck',async()=>{
  const raw=readFileSync(new URL('../public/flotilla/hulls.bin',import.meta.url))
  const hulls=await readHulls(Uint8Array.from(raw).buffer)
  let triangles=0
  for(const hull of hulls){
    let previous=Infinity
    for(const level of hull){
      const points=level.getAttribute('position'),index=level.index!
      assert.equal(points,hull[0].getAttribute('position'))
      assert.ok(index.count>0&&index.count<previous)
      assert.equal(index.count%3,0)
      assert.ok(index.array.every(i=>i<points.count))
      assert.ok(Number.isFinite(level.boundingSphere!.radius))
      previous=index.count
    }
    triangles+=hull[0].index!.count/3
  }
  assert.ok(triangles<180000)
  const material=new T.MeshBasicMaterial({side:T.DoubleSide})
  const mesh=new T.Mesh(hulls[0][0],material)
  mesh.position.set(carrier.x,carrier.y,carrier.z)
  mesh.rotation.y=-carrier.heading
  mesh.updateMatrixWorld()
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.4)
  const {start,end,run,edge}=catapult
  assert.ok(Math.abs(Math.sqrt(distSq(start,end))-run)<1e-8)
  assert.ok(Math.abs(Math.sqrt(distSq(end,edge))-21)<1e-8)
  assert.equal(parked.length,13)
  for(const p of [start,end,...parked]){
    assert.equal(p.y,deckHeight)
    ray.ray.origin.set(p.x,p.y+.2,p.z)
    assert.ok(ray.intersectObject(mesh).some(hit=>Math.abs(hit.point.y-p.y)<.006))
  }
  for(const hull of hulls)for(const level of hull)level.dispose()
  material.dispose()
  await assert.rejects(readHulls(new ArrayBuffer(16)),/Incorrect flotilla/)
  await assert.rejects(readHulls(Uint8Array.from(raw.subarray(0,20)).buffer),/Invalid flotilla/)
})

test('The formation clears the headland and the two escorts have separate display marks',()=>{
  const raw=gunzipSync(readFileSync(new URL('../public/world/terrain.bin.gz',import.meta.url)))
  const island=new Island(raw.buffer as ArrayBuffer)
  for(const [root,halfLength,halfWidth] of [[carrier,169,48],[destroyer,78,10],[frigate,70,10]] as const){
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const p=shipMark(root,i*halfWidth,j*halfLength,0)
      assert.ok(island.height(p.x,p.z)<-1)
    }
  }
  assert.equal(launchCells.length,12)
  assert.equal(new Set(launchCells.map(p=>[p.x,p.z].join())).size,12)
  launchCells.forEach((p,i)=>{
    const root=i<6?destroyer:frigate
    assert.ok(distSq(p,root)<50**2&&distSq(p,root)>28**2)
    assert.equal(p.heading,root.heading)
  })
})

test('A drive on the opposite coast does not need any ship assets',async()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  camera.position.set(7118,20,5971)
  const ships=new Flotilla(scene)
  const sky={time:0,night:0,mist:0,rain:0,wind:.25}
  assert.equal(ships.update(camera,sky),false)
  assert.equal(scene.children.length,0)
  ships.hide()
  ships.dispose()
  await ships.load()
  assert.equal(ships.ready,false)
  assert.equal(ships.update(camera,sky),false)
})
