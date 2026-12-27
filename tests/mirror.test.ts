import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {RearMirror} from '../src/render/mirror'
import type {VehicleVisual} from '../src/render/vehicles'

function setup(){
  const scene=new T.Scene()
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
    renderer:gl as unknown as T.WebGPURenderer,scene,terrain:new T.Group(),
    architecture:new T.Group(),places:[],flora:new Map(),trees:new T.Group(),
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
  return {mirror,hero,behind,draw,restored,fail:()=>fail=true,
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

test('without a WebGPU scene the static film lenses incur no rear draw',()=>{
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
  for(let i=0;i<60;i++)draw(i/60,4,false)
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
