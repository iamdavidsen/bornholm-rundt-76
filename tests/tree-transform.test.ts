import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as T from 'three/webgpu'
import {makeGrove,tiltedTree} from '../src/render/grove'
import {Timber} from '../src/render/mirror'
import {Visibility} from '../src/render/visibility'
import {DEPTH,PITCH,STRIDE} from '../src/world/terrain'
import type {Plant,Flora} from '../src/world/flora'

const up=new T.Vector3(0,1,0)
const x=416,z=416
const tree=():Plant=>({x,y:2,z,index:0,yaw:1.75,scale:1.16,warmth:.33})
const pose=(q:T.Quaternion)=>({
  x:x+.4,y:3.75,z:z-1.11,qx:q.x,qy:q.y,qz:q.z,qw:q.w,age:.31,hidden:false
})
function expected(p:Plant,q=new T.Quaternion()){
  const w=p.scale*(.92+.19*p.warmth)
  const scale=new T.Vector3(w,p.scale*(1.09-.15*p.warmth),w)
  const yaw=new T.Quaternion().setFromAxisAngle(up,p.yaw)
  const root=new T.Vector3().copy(p.motion??p)
  return new T.Matrix4().compose(root,q.clone().multiply(yaw),scale)
}
function same(a:T.Matrix4,b:T.Matrix4){
  for(let i=0;i<16;i++)assert.ok(Math.abs(a.elements[i]-b.elements[i])<.00004,
    'matrix component '+i+', got '+a.elements[i]+', expected '+b.elements[i])
}

test('world-space knockdown preserves the original tree yaw, proportions and root position',()=>{
  const p=tree(),m=new T.Matrix4()
  for(let i=0;i<73;i++){
    const q=new T.Quaternion().setFromAxisAngle(new T.Vector3(Math.cos(i),.3,Math.sin(i)).normalize(),i*.024)
    p.motion=pose(q)
    tiltedTree(m,p)
    same(m,expected(p,q))
    const eye=new T.Vector3(x+12,5,z+40)
    const slice=tiltedTree(m,p,eye)
    assert.ok(slice>=0&&slice<8)
    const axis=new T.Vector3().setFromMatrixColumn(m,1).normalize()
    assert.ok(axis.distanceTo(up.clone().applyQuaternion(q))<1e-6)
    const right=new T.Vector3().setFromMatrixColumn(m,0)
    assert.ok(Math.abs(right.dot(eye.sub(new T.Vector3().copy(p.motion))))<1e-6)
  }
})

test('bark, leaves, distant crowns and mirror share knockdown. Reused slots are upright',async t=>{
  // Exercise the real packed tree geometry without a GPU or a DOM.
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture())
  t.mock.method(globalThis,'fetch',async (path:string)=>{
    const data=readFileSync(new URL('../public/'+path,import.meta.url))
    return new Response(data)
  })
  const p=tree(),neighbor=tree()
  neighbor.x+=3
  const cells:Flora=new Map([[6+6*128,{x,y:4,z,items:[p,neighbor]}]])
  const grove=await makeGrove(cells)
  const camera=new T.PerspectiveCamera(54,16/9,.088,1500)
  const mirror=new Timber(grove.group,new T.Texture())
  const mesh=(part:string)=>grove.group.getObjectByName('beech0 · '+part) as T.InstancedMesh
  const trunk=mesh('bark'),leaf=mesh('shoots'),far=mesh('crown')
  const m=new T.Matrix4()
  function update(distance:number){
    camera.position.set(x,5,z+distance)
    grove.update(camera,1)
    const vp=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    const frustum=new T.Frustum().setFromProjectionMatrix(vp)
    mirror.update(cells,frustum,camera.position,new T.Sphere())
  }
  const tilt=new T.Quaternion().setFromAxisAngle(new T.Vector3(.6,0,-.8),Math.PI/2)
  p.motion=pose(tilt)
  const fallen=expected(p,tilt)
  update(23)
  assert.equal(trunk.count,2)
  assert.equal(leaf.count,2)
  assert.equal(far.count,0)
  for(const g of [trunk,leaf]){
    g.getMatrixAt(0,m)
    same(m,fallen)
    assert.ok(g.geometry.getAttribute('forest').getY(0)<.00001)
  }
  const coords=mirror.mesh.geometry.getAttribute('position')
  const mirrorAxis=()=>new T.Vector3().fromBufferAttribute(coords,2).sub(new T.Vector3().fromBufferAttribute(coords,1)).normalize()
  const axis=up.clone().applyQuaternion(tilt)
  assert.ok(mirrorAxis().distanceTo(axis)<.00001)
  update(110)
  assert.equal(trunk.count,1)
  trunk.getMatrixAt(0,m)
  same(m,fallen)
  update(145)
  const nearBlend=trunk.geometry.getAttribute('forest').getX(0)
  const farBlend=far.geometry.getAttribute('forest').getX(0)
  assert.ok(nearBlend>0&&nearBlend<1&&nearBlend===farBlend)
  update(215)
  assert.equal(trunk.count,0)
  assert.equal(far.count,2)
  far.getMatrixAt(0,m)
  assert.ok(new T.Vector3().setFromMatrixColumn(m,1).normalize().distanceTo(axis)<.00001)
  assert.ok(mirrorAxis().distanceTo(axis)<.00001)
  p.motion.hidden=true
  update(215)
  assert.equal(far.count,1)
  far.getMatrixAt(0,m)
  assert.ok(new T.Vector3().setFromMatrixColumn(m,1).normalize().distanceTo(up)<.00001)
  update(23)
  assert.equal(trunk.count,1)
  trunk.getMatrixAt(0,m)
  same(m,expected(neighbor))
  assert.equal(trunk.geometry.getAttribute('forest').getY(0),1)
  assert.equal(mirror.mesh.geometry.drawRange.count,6)
  assert.ok(mirrorAxis().distanceTo(up)<.00001)
  cells.clear()
  update(23)
  assert.equal(mirror.mesh.visible,false)
  assert.equal(trunk.visible,false)
})

test('enclosed distant crowns match individual draws, including fades, impacts and partial visibility',async t=>{
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture())
  t.mock.method(globalThis,'fetch',async(path:string)=>new Response(readFileSync(new URL('../public/'+path,import.meta.url))))
  const west={...tree(),x:x-28},east={...tree(),x:x+28,warmth:.95}
  const items=[west,{...tree(),index:7},east]
  const grove=await makeGrove(new Map([[6+6*128,{x,y:4,z,items}]]))
  const mesh=(part:string)=>grove.group.getObjectByName('beech0 · '+part) as T.InstancedMesh
  const far=mesh('crown'),near=mesh('bark'),shadow=mesh('trunk shadow')
  const camera=new T.PerspectiveCamera(54,16/9,.08,1800),individual=camera.clone()
  const sun=new T.DirectionalLight()
  const view=new Visibility({height:()=>0,elevation:new Int16Array(STRIDE*(1+DEPTH/PITCH))},[])
  view.occlusion=false
  const rows=()=>({
    matrices:far.instanceMatrix.array.slice(0,far.count*16),
    tint:far.instanceColor?.array.slice(0,far.count*3),
    fade:far.geometry.getAttribute('forest').array.slice(0,far.count*2),
    bark:near.instanceMatrix.array.slice(0,near.count*16),shadow:shadow.visible
  })
  function draw(){
    view.begin(camera,sun,1)
    grove.update(camera,1)
  }
  function compare(d:number){
    // The second camera has no active visibility pass. Both crowns fit
    // in the view, so its ordinary per-plant rows must be identical.
    camera.position.set(x,5,z+d)
    individual.position.copy(camera.position)
    grove.update(individual,1)
    const expected=rows()
    draw()
    assert.deepEqual(rows(),expected)
  }
  compare(1090)
  assert.equal(far.count,2)
  assert.ok(rows().fade[0]>0&&rows().fade[0]<1)
  compare(1170)
  assert.equal(far.count,1)
  assert.equal(rows().matrices[12],east.x)
  west.motion={...pose(new T.Quaternion()),z:z+480}
  compare(500)
  assert.equal(near.count,1)
  assert.ok(shadow.visible)
  west.motion.hidden=true
  compare(500)
  assert.ok(!near.visible&&!shadow.visible)
  west.motion=undefined
  compare(500)
  assert.equal(far.count,2)

  // The left plane crosses the cell, leaving only its eastern crown.
  camera.position.x+=500*camera.aspect*Math.tan(camera.fov*Math.PI/360)
  draw()
  assert.equal(far.count,1)
  assert.equal(rows().matrices[12],east.x)
  camera.position.x=x
  view.occlusion=true
  t.mock.method(view.horizon,'enclosure',()=>0)
  t.mock.method(view.horizon,'hidden',(px:number)=>px>x)
  draw()
  assert.equal(far.count,1)
  assert.equal(rows().matrices[12],west.x)
})

test('fine foliage splits coverage from lighting only on large targets',async t=>{
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture())
  t.mock.method(globalThis,'fetch',async(path:string)=>new Response(readFileSync(new URL('../public/'+path,import.meta.url))))
  const p=tree(),cells:Flora=new Map([[6+6*128,{x,y:4,z,items:[p]}]])
  const grove=await makeGrove(cells)
  const camera=new T.PerspectiveCamera(54,16/9,.088,1500)
  const part=(name:string)=>grove.group.getObjectByName('beech0 · '+name) as T.InstancedMesh<T.BufferGeometry,T.NodeMaterial>
  const leaf=part('shoots'),cover=part('leaf depth'),shade=part('canopy shadow')
  camera.position.set(x,5,z+24)
  grove.update(camera,1,1,1920*1080)
  const normal=leaf.material
  assert.ok(leaf.visible&&!cover.visible)
  assert.equal(leaf.count,1)
  assert.equal(normal.depthWrite,true)
  grove.sightline(camera,undefined,true)
  grove.update(camera,1,2,3840*2160)
  assert.ok(cover.visible&&cover.renderOrder<leaf.renderOrder)
  assert.equal(cover.count,leaf.count)
  assert.equal(cover.geometry,leaf.geometry)
  assert.equal(cover.instanceMatrix,leaf.instanceMatrix)
  assert.equal(cover.geometry.getAttribute('forest'),leaf.geometry.getAttribute('forest'))
  assert.equal(cover.material.positionNode,leaf.material.positionNode)
  assert.equal(cover.material.maskNode,leaf.material.maskNode)
  assert.equal(cover.material.colorNode,leaf.material.colorNode)
  assert.equal(cover.material.alphaTest,leaf.material.alphaTest)
  assert.equal(cover.material.colorWrite,false)
  assert.equal(cover.material.depthWrite,true)
  assert.equal(leaf.material.depthWrite,false)
  assert.equal(leaf.material.depthFunc,T.EqualDepth)
  assert.equal(shade.material,normal)
  assert.equal(cover.castShadow,false)
  const layered=leaf.material
  for(let i=0;i<8;i++){
    const large=!!(i%2)
    grove.update(camera,1,3+i,large?3840*2160:2560*1440)
    assert.equal(cover.visible,large)
    assert.equal(leaf.material,large?layered:normal)
    assert.equal(leaf.material.positionNode,normal.positionNode)
    assert.equal(leaf.material.maskNode,normal.maskNode)
  }
  cells.clear()
  grove.update(camera,1,12,3840*2160)
  assert.ok(!cover.visible&&!leaf.visible)
})
