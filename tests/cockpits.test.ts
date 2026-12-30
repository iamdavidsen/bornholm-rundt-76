import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three/webgpu'
import {Cockpits} from '../src/front/cockpits'
import {flightScales,needleRotation} from '../src/front/binnacle'
import type {Campaign} from '../src/front/gameplay'
import {aircraftId} from '../src/front/flights'

test('Instrument scale units agree with the physical dial endpoints',()=>{
  assert.deepEqual(flightScales(0,0,0,0,-40),[0,0,0,0,0])
  assert.deepEqual(flightScales(125,300,.5,.5,0),[.5,.5,.5,.5,.5])
  assert.deepEqual(flightScales(250,600,1,1,40),[1,1,1,1,1])
  assert.deepEqual(flightScales(320,71,2,-1,-83),[1,71/600,1,0,0])
  assert.equal(needleRotation(.5),0)
  assert.equal(needleRotation(0),Math.PI*.75)
  assert.equal(needleRotation(1),-Math.PI*.75)
})

test('Pilot view tracks the final camera, stays clear and changes safely between aircraft',()=>{
  const cabinet=new T.Group(),lens=new T.PerspectiveCamera(63,16/9,.033,3600)
  cabinet.position.set(6.7,1.4,-5.7)
  cabinet.rotation.set(0,.141,.02)
  const map=new T.Texture(),field=new T.Texture()
  let dropped=false,released=false
  field.addEventListener('dispose',()=>{dropped=true})
  map.addEventListener('dispose',()=>{released=true})
  const panels=new Cockpits(map,field)
  cabinet.add(panels.group)
  const model={
    time:1,alive:true,firstPerson:true,
    p:{x:12,y:134,z:1,heading:1.75,roll:0,ride:'jet',pitch:.06,vy:1.5,damagePulse:0},
    air:{speed:140,headingError:0,pitchError:0,charge:.75,danger:0,gear:0,altitude:134,agl:95,boost:1,
      flare:0,boosting:false,aircraft:[{id:2,x:103,y:135,z:108,epoch:2,engaged:true,alien:true}]},
    ball:{tracker:{id:aircraftId+2,epoch:2}},turret:{kick:0}
  }
  const campaign=model as unknown as Campaign
  const projected=new T.Vector3(),tracer=new T.Raycaster()
  for(const ride of ['jet','fighter']){
    model.p.ride=ride
    for(const fov of [63,69,46]){
      lens.fov=fov;lens.updateProjectionMatrix()
      model.p.roll+=.463
      lens.position.set(4120,134,2370)
      lens.rotation.set(model.p.pitch,-model.p.heading,model.p.roll,'YXZ')
      const before=lens.position.clone()
      panels.update(campaign,lens,1/60,4)
      cabinet.updateMatrixWorld(true)
      assert(before.distanceTo(lens.position)<1e-8)
      const active=panels.group.children.filter(b=>b.visible)
      assert.equal(active.length,1)
      assert.match(active[0].name,ride==='jet'?/Mako/:/Vesper/)
      let draws=0
      active[0].traverse(m=>{
        if(!(m instanceof T.Mesh))return
        draws++
        const pos=m.geometry.getAttribute('position')
        if(m instanceof T.InstancedMesh){
          assert(m.count>0&&m.count<=m.instanceMatrix.count)
          assert(m.instanceMatrix.array.every(Number.isFinite))
          if(m.name==='Echo')assert(m.count>=15)
          return
        }
        const relative=lens.matrixWorldInverse.clone().multiply(m.matrixWorld)
        for(let i=0;i<pos.count;i++){
          projected.fromBufferAttribute(pos,i).applyMatrix4(relative)
          assert(projected.z<-.033)
        }
        if(m.name==='Printed instrument cards'){
          const coords=m.geometry.getAttribute('uv')
          assert(coords.array.every((v:number)=>Number.isFinite(v)&&v>=0&&v<=1))
        }
      })
      assert(draws<10)
      for(const x of [-.045,0,.045])for(const y of [-.045,0,.045]){
        tracer.setFromCamera(new T.Vector2(x,y),lens)
        assert.equal(tracer.intersectObject(active[0],true).length,0)
      }
    }
  }
  // A contact ahead moves left when the operator turns right. A fresh
  // aircraft in the same slot must not inherit the previous target ring.
  model.p.ride='jet'
  model.p.heading=0
  model.air.aircraft[0].x=model.p.x
  model.air.aircraft[0].z=model.p.z-561
  panels.update(campaign,lens,1/60,4)
  const echo=panels.group.children.find(v=>v.visible)!.getObjectByName('Echo') as T.InstancedMesh
  const centre=new T.Vector3(),turn=new T.Vector3(),matrix=new T.Matrix4()
  assert.equal(echo.count,17)
  echo.getMatrixAt(1,matrix)
  centre.setFromMatrixPosition(matrix)
  model.p.heading=Math.PI/2
  model.air.aircraft[0].epoch++
  panels.update(campaign,lens,1/60,4)
  assert.equal(echo.count,5)
  echo.getMatrixAt(1,matrix)
  turn.setFromMatrixPosition(matrix)
  assert(turn.x<centre.x-.02&&turn.y<centre.y-.02)
  model.air.aircraft[0].alien=false
  panels.update(campaign,lens,1/60,3)
  assert.equal(echo.count,3)
  model.air.aircraft[0].z=model.p.z+1012
  panels.update(campaign,lens,1/60,3)
  assert.equal(echo.count,1)
  // Heading east. The entry box is to port, then the HUD and scope
  // hand off to a runway ahead of the cockpit.
  const nav={phase:'armed',aligning:false,heading:model.p.heading,x:model.p.x,z:model.p.z-97}
  Object.assign(model.air,{recovery:nav})
  panels.update(campaign,lens,1/60,3)
  assert.equal(echo.count,5)
  echo.getMatrixAt(1,matrix)
  const left=new T.Vector3().setFromMatrixPosition(matrix)
  nav.aligning=true;nav.x+=606;nav.z=model.p.z
  panels.update(campaign,lens,1/60,3)
  assert.equal(echo.count,4)
  echo.getMatrixAt(1,matrix)
  const ahead=new T.Vector3().setFromMatrixPosition(matrix)
  assert.ok(ahead.x>left.x&&ahead.y>left.y+.025)
  nav.phase='flight'
  panels.update(campaign,lens,1/60,3)
  assert.equal(echo.count,1)
  model.firstPerson=false
  panels.update(campaign,lens,1/60,3)
  assert(!panels.group.visible)
  model.firstPerson=true;model.p.ride='foot'
  panels.update(campaign,lens,1/60,2)
  assert(!panels.group.visible)
  panels.dispose()
  assert.equal(cabinet.children.length,0)
  assert(released&&!dropped)
})
