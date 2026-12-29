import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three/webgpu'
import type {Island} from '../src/world/terrain'
import {footway,kerbstone} from '../src/render/footway'
import {hollyhocks} from '../src/render/hollyhocks'
import {fixtureContacts} from '../src/render/fixtureContact'
import {Scatter} from '../src/render/scatter'

function street(height:(x:number,z:number)=>number,shoulder=3){
  const scene=new Scatter('Street')
  const paving=footway(scene,{height,shoulder:()=>shoulder} as unknown as Island)
  const blocks=scene.group.getObjectByName('Stone pavement') as T.InstancedMesh
  const camera=new T.PerspectiveCamera(73,1,.1,80)
  camera.position.set(1,6,6)
  camera.lookAt(1,0,0)
  return {blocks,paint:(x:number,z:number,len=2)=>{
    const a={x,z:0},b={x:x+len,z:0},c={x,z},d={x:x+len,z}
    paving(a,b,c,d,Math.sign(z),2)
    scene.update(camera,1)
  }}
}

test('flags follow all four measured corners on either side of a climbing bend',()=>{
  const height=(x:number,z:number)=>.063*x+.207*z+.058*z*x
  const {paint,blocks}=street(height)
  for(const z of [-1.15,1.15]){
    paint(0,z)
    paint(2,z)
  }
  assert.ok(blocks.count>=8)
  const g=blocks.geometry,normal=g.getAttribute('normal'),vertices=g.getAttribute('position')
  const top=new T.Vector3(),m=new T.Matrix4(),edges:number[]=[]
  for(let i=0;i<blocks.count;i++){
    blocks.getMatrixAt(i,m)
    assert.ok(m.determinant()>.04)
    const n=new T.Vector3().setFromMatrixColumn(m,1)
    assert.ok(n.y>.79)
    for(let j=0;j<3;j++){
      assert.equal(normal.getY(j),1)
      top.fromBufferAttribute(vertices,j).applyMatrix4(m)
      assert.ok(Math.abs(height(top.x,top.z)+.069-top.y)<1e-5)
      if(Math.abs(top.x-2)<1e-4)edges.push(Math.round(top.z*1000))
    }
  }
  for(const z of [-1150,-105,105,1150])assert.ok(edges.filter(e=>e===z).length>=2)
})

test('higher crowns get narrower courses while an open junction stays clear',()=>{
  const {paint,blocks}=street(x=>.11-.11*Math.abs(1-x))
  paint(0,1.15)
  assert.equal(blocks.count,4)
  const junction=street(()=>0,.1)
  junction.paint(0,1.15)
  assert.equal(junction.blocks.count,0)
})

test('stone edging has lit bevels, recessed seams and mirrored grain across the two triangles',()=>{
  const k=kerbstone()
  const n=k.geometry.getAttribute('normal')
  const facets=Array.from({length:n.count},(_,i)=>n.getY(i))
  assert.ok(facets.some(y=>y>.3&&y<.94))
  assert.equal(Math.max(...facets),1)
  const {blocks}=street(()=>0)
  for(const material of [blocks.material,k.material]){
    const {map,normalMap}=material as T.MeshStandardNodeMaterial
    assert.ok(map instanceof T.DataTexture&&normalMap instanceof T.DataTexture)
    const data=map.image.data as Uint8Array
    assert.equal(data.length,normalMap.image.data?.length)
    for(let i=0;i<data.length;i+=108){
      const j=data.length-4-i
      assert.equal(data[i],data[j])
      assert.equal(data[i+3],data[j+3])
    }
    assert.ok(material instanceof T.MeshStandardNodeMaterial&&material.roughnessNode)
    let released=0
    map.addEventListener('dispose',()=>released++)
    normalMap.addEventListener('dispose',()=>released++)
    material.dispose()
    assert.equal(released,2)
  }
})

test('street contact follows a displaced prop across cells and contracts in the air',()=>{
  const scene=new Scatter('Square')
  const height=(x:number,z:number)=>x*.04+z*.09
  const shade=fixtureContacts(scene,{height} as Island)
  const move=shade(61,1,.4,1.2,.5)
  const patches=scene.group.getObjectByName('Street contact') as T.InstancedMesh
  const camera=new T.PerspectiveCamera(73,1,.1,80)
  camera.position.set(65,13,16)
  camera.lookAt(65,0,0)
  const matrix=new T.Matrix4(),v=new T.Vector3()
  function pose(x:number,z:number){
    scene.update(camera,1)
    assert.equal(patches.count,1)
    patches.getMatrixAt(0,matrix)
    assert.ok(Math.abs(matrix.elements[12]-x)<.0001)
    assert.ok(Math.abs(matrix.elements[14]-z)<.0001)
    for(const dx of [-1,0,1])for(const dz of [-1,0,1]){
      v.set(dx,0,dz).applyMatrix4(matrix)
      assert.ok(Math.abs(height(v.x,v.z)+.014-v.y)<.0001)
    }
    return matrix.determinant()
  }
  const grounded=pose(61,1)
  const at=new T.Vector3(69,12,4),spin=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),1.6)
  move(at,spin)
  assert.ok(pose(69,4)<grounded*.01)
  at.y=height(at.x,at.z)
  move(at,spin)
  assert.ok(Math.abs(pose(69,4)-grounded)<.0001)
})

test('flowers keep their normals and stay inside their kerb placement allowance',()=>{
  const geometry=hollyhocks()
  geometry.computeBoundingBox()
  const b=geometry.boundingBox!,n=geometry.getAttribute('normal')
  assert.ok(b.min.x>-.95&&b.max.x<.95&&b.min.z>-.45&&b.max.z<.45)
  assert.ok(b.min.y<0&&b.min.y>-.1&&b.max.y>1.3&&b.max.y<1.8)
  for(let i=0;i<n.count;i++){
    const length=Math.hypot(n.getX(i),n.getY(i),n.getZ(i))
    assert.ok(Math.abs(length-1)<.01)
  }
  assert.ok(geometry.index&&geometry.index.count/3<=4200)
  geometry.dispose()
})
