import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Vector3} from 'three/webgpu'
import {axleSample,rollingWheel} from '../src/render/rolling'
import {Texture,MeshPhysicalNodeMaterial} from 'three/webgpu'
import {VEHICLES} from '../src/render/vehicles'

test('Axle motion removes the circular component on both sides, preserving steering and translation',()=>{
  const right=new Vector3(1,0,0),up=new Vector3(0,1,0)
  const hub=new Vector3(1.11,4.102,3.8)
  const steer=.37
  for(const side of [1,-1]){
    const yaw=side===1?0:Math.PI
    for(const delta of [-4.3,-1.23,0,.33,1.87,8.65]){
      const previous=-138.41,point=new Vector3(.123,.14,-.27)
      const world=(local:Vector3,angle:number)=>local.applyAxisAngle(up,yaw)
        .applyAxisAngle(right,angle).applyAxisAngle(up,steer).add(hub)
      const current=world(point.clone(),previous+delta)
      const s=axleSample(new Vector3(),side,delta,delta*60)
      assert.equal(s.x,Math.abs(delta*60))
      const compensated=new Vector3(point.x,point.y*s.y-point.z*s.z,point.y*s.z+point.z*s.y)
      assert(world(compensated,previous).distanceTo(current)<1e-12)
    }
  }
})

test('Each family has a separate rotating surface without modifying stationary trim',()=>{
  const body=new MeshPhysicalNodeMaterial()
  body.name='Untouched metal'
  body.side=2
  const t=new Texture()
  for(const kind of new Set(VEHICLES.map(car=>car.body))){
    const hero=rollingWheel(kind,['wheelpaint','bronze'],t,body)
    const rival=rollingWheel(kind,['wheelpaint','bronze'],t)
    assert.notEqual(hero,body)
    assert.equal(hero.side,body.side)
    assert.equal(body.positionNode,null)
    assert.equal(body.colorNode,null)
    assert.equal(body.name,'Untouched metal')
    assert(hero.positionNode&&hero.roughnessNode&&hero.normalNode&&hero.colorNode)
    assert(rival.positionNode&&rival.roughnessNode&&rival.normalNode&&rival.colorNode)
    hero.dispose()
    rival.dispose()
  }
  body.dispose()
  t.dispose()
})

test('Grid wheels reuse one graph per profile while preserving each family and paint palette',()=>{
  const atlas=new Texture(),other=new Texture()
  const a=rollingWheel('gt',['wheelpaint','bronze'],atlas)
  const b=rollingWheel('rally',['bronze','wheelpaint'],atlas)
  const c=rollingWheel('gt',['wheelpaint','bronze'],other)
  assert.notEqual(a,b)
  assert.equal(a.positionNode,b.positionNode)
  assert.equal(a.colorNode,b.colorNode)
  assert.notEqual(a.colorNode,c.colorNode)
  assert.notDeepEqual(a.userData.cell,b.userData.cell)
  assert.notDeepEqual(a.userData.bronze,b.userData.bronze)
  assert.deepEqual(a.userData.bronze,b.userData.wheelpaint)
  a.dispose()
  assert.equal(b.roughnessNode,a.roughnessNode)
  for(const item of [b,c,atlas,other])item.dispose()
})

test('Garage swaps share the detailed wheel program without sharing the paint palette or grid shader',()=>{
  const atlas=new Texture(),trim=new MeshPhysicalNodeMaterial()
  const a=rollingWheel('gt',['bronze','wheelpaint'],atlas,trim)
  const other=trim.clone()
  const b=rollingWheel('pickup',['wheelpaint','bronze'],atlas,other)
  const rival=rollingWheel('gt',['bronze','wheelpaint'],atlas)
  assert.notEqual(a,b)
  assert.equal(a.colorNode,b.colorNode)
  assert.equal(a.positionNode,b.positionNode)
  assert.ok(a instanceof MeshPhysicalNodeMaterial&&b instanceof MeshPhysicalNodeMaterial)
  assert.ok(a.clearcoatNormalNode)
  assert.equal(a.clearcoatNode,b.clearcoatNode)
  assert.equal(a.clearcoatNormalNode,b.clearcoatNormalNode)
  assert.equal(a.clearcoatRoughnessNode,b.clearcoatRoughnessNode)
  assert.notEqual(a.colorNode,rival.colorNode)
  assert.notDeepEqual(a.userData.cell,b.userData.cell)
  assert.notDeepEqual(a.userData.bronze,b.userData.bronze)
  a.dispose()
  assert.equal(a.normalNode,b.normalNode)
  for(const item of [b,rival,atlas,trim,other])item.dispose()
})
