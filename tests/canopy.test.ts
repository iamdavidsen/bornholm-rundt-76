import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three/webgpu'
import {Canopy} from '../src/front/canopy'
import {Operator} from '../src/front/operator'

test('both escape wings follow the harness and leave a clear line of fire',()=>{
  const rig=new T.Group(),material=new T.MeshBasicMaterial({side:T.DoubleSide})
  const canopy=new Canopy(rig,material)
  const eye=new T.PerspectiveCamera(71,16/9,.017,2000)
  const ray=new T.Raycaster(),p=new Operator()
  for(const side of ['human','alien','human'] as const){
    p.deploy(side,'line',{x:4283,y:151,z:5394,heading:1.04})
    const packed=canopy.prepare(side)
    assert.ok(!rig.children.some(o=>o.visible),'preparation must leave the pilot view unobstructed')
    p.glide=true
    p.sailTime=2.1
    eye.position.copy(p.eye)
    for(const aspect of [9/16,4/3,16/9,21/9]){
      eye.aspect=aspect
      eye.updateProjectionMatrix()
      for(const pitch of [-1.25,-.46,0,.24,1.44]){
        eye.rotation.set(pitch,-p.heading,0,'YXZ')
        eye.updateMatrixWorld()
        canopy.update(p,eye,1)
        rig.updateMatrixWorld(true)
        const parts=rig.children.filter(o=>o.visible)
        assert.equal(parts.length,1)
        const active=parts[0] as T.Mesh
        assert.equal(active,packed,'ejection should use the mesh prepared at deployment')
        assert.match(active.name,side==='human'?/Guard/:/Choir/)
        assert.ok(active.position.distanceTo(eye.position)<1e-6)
        const geometry=active.geometry
        assert.ok(geometry.index!.count/3<50000)
        if(pitch===0){
          for(const attribute of Object.values(geometry.attributes))assert.ok(attribute.array.every(Number.isFinite))
        }
        ray.setFromCamera(new T.Vector2(),eye)
        const hits=ray.intersectObject(active)
        if(pitch>1)assert.ok(hits.length>0,side+' has a wing above the operator')
        else assert.equal(hits.length,0,side+' has a clear forward view')
      }
    }
    p.glide=false
    canopy.update(p,eye,1)
    assert.ok(!rig.children.some(o=>o.visible))
  }
  assert.equal(rig.children.length,2)
  for(const m of rig.children)(m as T.Mesh).geometry.dispose()
  material.dispose()
})
