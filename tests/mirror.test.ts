import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {RearMirror} from '../src/render/mirror'
import type {VehicleVisual} from '../src/render/vehicles'
import type {ArchitecturePlacement} from '../src/render/architecture'

function setup(architecture=new T.Group(),places:ArchitecturePlacement[]=[]){
  const scene=new T.Scene(),terrain=new T.Group()
  let reflection:T.Scene|undefined
  const original=new T.RenderTarget(4,4)
  const mrt={}
  let target=original,attachments:object|null=mrt,face=2,mip=1
  let draws=0,live=0,released=0,fail=false
  const gl={
    coordinateSystem:T.WebGPUCoordinateSystem,
    getRenderTarget:()=>target,
    getMRT:()=>attachments,
    getActiveCubeFace:()=>face,
    getActiveMipmapLevel:()=>mip,
    setRenderTarget:(out:T.RenderTarget,f=0,m=0)=>{target=out;face=f;mip=m},
    setMRT:(next:object|null)=>{attachments=next},
    render:(local:T.Scene,c:T.PerspectiveCamera)=>{
      assert.notEqual(local,scene)
      reflection=local
      assert.notEqual(target,original)
      assert.equal(attachments,null)
      assert.equal(c.aspect,3.75)
      draws++
      if(fail)throw Error('interrupted mirror draw')
    }
  }
  function car(z:number){
    const root=new T.Group(),body=new T.Group()
    let inside=true
    scene.add(root)
    root.add(body)
    root.position.set(105,0,z)
    return {
      root,body,get cockpit(){return inside},setCockpit:(flag:boolean)=>inside=flag,spec:{length:4.48,height:1.28},
      rearModel:()=>{
        const model=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial())
        const m=model.material
        m.addEventListener('dispose',()=>released++)
        return model
      },
      setMirror:(map:T.Texture|null)=>live=map?1:0
    } as unknown as VehicleVisual
  }
  const hero=car(100),behind=car(108),ahead=car(84)
  const mirror=new RearMirror({
    renderer:gl as unknown as T.WebGPURenderer,scene,terrain,
    architecture,places,flora:new Map(),trees:new T.Group(),
    canopy:new T.Texture(),weather:new T.Texture(),shadows:new T.Mesh()
  })
  function draw(time:number,tier:number,play=true,stamp=0){
    mirror.watch(hero,[{rig:hero},{rig:behind},{rig:ahead}],time,tier,play,stamp)
    mirror.render()
    return draws
  }
  function restored(){
    assert.equal(target,original)
    assert.equal(attachments,mrt)
    assert.deepEqual([face,mip],[2,1])
    assert.equal(scene.children.length,3)
    for(const rig of [hero,behind,ahead])assert.ok(rig.root.visible)
  }
  return {mirror,hero,behind,terrain,reflection:()=>reflection!,draw,restored,fail:()=>fail=true,
    live:()=>live,disposed:()=>released}
}

test('the rear camera tracks a genuine follower and never draws the driver or cars ahead',()=>{
  const {draw,restored,mirror,behind,live,disposed}=setup()
  for(let i=0;i<60;i++)draw(i/60,4)
  assert.equal(mirror.frames,30)
  assert.equal(mirror.cars,1)
  assert.equal(live(),1)
  assert.equal(draw(1,4,false),30)
  for(let i=0;i<60;i++)draw(1+i/60,3)
  assert.equal(mirror.frames,50)
  behind.root.position.z=96
  assert.equal(draw(1.99,3,true,1),51,'A spawn change bypasses the update timer')
  assert.equal(mirror.cars,0)
  assert.equal(draw(2,2),51)
  assert.equal(live(),0)
  assert.equal(disposed(),1)
  restored()
  mirror.dispose()
})

test('a parked mirror releases its proxy on terrain eviction without freeing shared geometry',()=>{
  const {hero,draw,mirror,terrain,reflection}=setup()
  const tile=new T.Mesh(new T.PlaneGeometry(64,64))
  tile.geometry.boundingSphere=new T.Sphere(new T.Vector3(105,0,124),48)
  terrain.add(tile)
  draw(0,4)
  const proxy=reflection().getObjectByProperty('geometry',tile.geometry)!
  assert.ok(proxy&&proxy!==tile)
  let freed=0,buffers=0
  proxy.addEventListener('dispose',()=>freed++)
  tile.geometry.addEventListener('dispose',()=>buffers++)
  hero.setCockpit(false)
  draw(.03,4)
  assert.equal(freed,0)
  tile.removeFromParent()
  tile.dispose()
  assert.equal(freed,1)
  assert.equal(proxy.parent,null)
  mirror.dispose()
  assert.equal(freed,1)
  assert.equal(buffers,0)
  tile.geometry.dispose()
  assert.equal(buffers,1)
})

test('camera and quality transitions release the lens and restore the caller’s render state',()=>{
  const {draw,restored,mirror,hero,live,disposed,fail}=setup()
  draw(0,4)
  hero.setCockpit(false)
  draw(.03,4)
  assert.equal(live(),0)
  hero.setCockpit(true)
  draw(.04,4)
  assert.equal(disposed(),1)
  fail()
  assert.throws(()=>draw(.1,4),/interrupted mirror draw/)
  restored()
  mirror.dispose()
  mirror.dispose()
  assert.equal(live(),0)
  assert.equal(disposed(),2)
  assert.equal(mirror.active,false)
})

test('with the live feed disabled the static film lenses incur no rear draw',()=>{
  const {hero}=setup()
  const mirror=new RearMirror()
  mirror.watch(hero,[{rig:hero}],0,4,true,0)
  mirror.render()
  assert.equal(mirror.frames,0)
  assert.equal(mirror.active,false)
})

test('the opening screen prepares an inactive feed once, then leaves other views alone',()=>{
  const {draw,restored,mirror,hero,live}=setup()
  hero.setCockpit(false)
  // Game.run renders 'wait' as a live frame under the loading screen.
  assert.equal(draw(0,4,true),1)
  for(let i=1;i<60;i++)draw(i/60,4,false)
  assert.equal(draw(1,4),1)
  assert.equal(mirror.frames,0)
  assert.equal(live(),0)
  restored()
  hero.setCockpit(true)
  assert.equal(draw(2,4),2)
  assert.equal(mirror.frames,1)
  assert.equal(live(),1)
  mirror.dispose()
})

test('the moving cutter follows scene time across bins, pauses and replay cuts',()=>{
  const architecture=new T.Group()
  const vessel=new T.InstancedMesh(new T.BoxGeometry(3,3,7),new T.MeshLambertMaterial(),4)
  vessel.name='cutter2 • far'
  architecture.add(vessel)
  const {draw,reflection,mirror}=setup(architecture,[
    {name:'cutter2',x:0,y:0,z:1000,passage:{period:60,radius:1000,speed:1,
      sample:t=>({x:t>10?800:105,z:143+t,yaw:.61})}}
  ])
  draw(0,4)
  const boat=reflection().getObjectByName(vessel.name) as T.InstancedMesh
  const pose=new T.Matrix4()
  assert.equal(boat.count,1)
  boat.getMatrixAt(0,pose)
  assert.equal(pose.elements[14],143)
  draw(4,4)
  boat.getMatrixAt(0,pose)
  assert.equal(pose.elements[14],147)
  draw(19,4,false)
  assert.equal(boat.count,1)
  draw(19,4,true)
  assert.equal(boat.count,0)
  draw(2,4,true,2)
  assert.equal(boat.count,1)
  boat.getMatrixAt(0,pose)
  assert.equal(pose.elements[14],145)
  mirror.dispose()
})
