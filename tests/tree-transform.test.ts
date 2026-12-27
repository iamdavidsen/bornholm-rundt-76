import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as T from 'three/webgpu'
import {makeGrove,tiltedTree} from '../src/render/grove'
import {Timber} from '../src/render/mirror'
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
