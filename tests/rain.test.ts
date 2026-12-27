import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as T from 'three/webgpu'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {Blades,ScreenShape,WiperClock} from '../src/render/wipers'
import {Rain} from '../src/render/rain'
import {patterns} from '../src/world/conditions'
import {Car} from '../src/drive/physics'
import type {VehicleBody,VehicleVisual} from '../src/render/vehicles'
import type {Island} from '../src/world/terrain'

const fleet:VehicleBody[]=['gt','rs','rally','wedge']
const sample=new T.Vector3()

test('intermittent blades wait longer in drizzle, hold in pause and park on clearing',()=>{
  function strokes(rain:number,speed:number){
    const c=new WiperClock()
    let count=0
    for(let i=0;i<60*14;i++){
      const before=c.phase
      c.update(1/60,rain,speed)
      if(!before&&c.phase)count++
    }
    const before=c.angle
    c.update(0,0,0)
    assert.equal(c.angle,before)
    for(let i=0;i<120;i++)c.update(1/60,0,0)
    assert.equal(c.angle,0)
    return count
  }
  assert.equal(strokes(0,20),0)
  assert.ok(strokes(.14,0)<strokes(.53,0))
  assert.ok(strokes(.53,0)<strokes(1,27))
})

test('the authored rubber reaches each cleared part of all four curved screens',()=>{
  for(const kind of fleet){
    const shape=new ScreenShape(kind),c=new WiperClock()
    for(let i=0;i<65;i++){
      c.update(1/60,.89,18)
      for(const arm of [0,1]){
        for(const radius of [.075,.26,.45,.69]){
          const x=radius*Math.cos(c.angle),y=radius*Math.sin(c.angle)
          const q=(arm?.299:-.635)-.189+x-y*shape.incline/shape.ratio
          const p=shape.foot+y*shape.ratio+x*shape.incline
          const [phase,inside]=shape.wipe(q,p,arm)
          assert.ok(Math.abs(phase-Math.min(c.phase,2-c.phase))<1e-6)
          assert.ok(inside>=-1e-6&&q>=-1&&q<=1&&p>0&&p<.854)
        }
      }
    }
  }
})

async function body(kind:VehicleBody){
  await MeshoptDecoder.ready
  const buffer=readFileSync(new URL('../public/cars/'+kind+'.glb',import.meta.url))
  const end=20+buffer.readUInt32LE(12),file=JSON.parse(buffer.toString('utf8',20,end))
  const index=file.extras.lods[0].body
  const vertex=file.meshes[index].primitives[0].attributes.POSITION
  const ext=file.bufferViews[file.accessors[vertex].bufferView].extensions.EXT_meshopt_compression
  const from=end+8+ext.byteOffset
  const stream=Buffer.alloc(ext.count*ext.byteStride)
  MeshoptDecoder.decodeGltfBuffer(stream,ext.count,ext.byteStride,buffer.subarray(from,from+ext.byteLength),ext.mode,ext.filter)
  const p=new Float32Array(ext.count*3),normals=new Float32Array(ext.count*3)
  for(let i=0;i<ext.count;i++)for(let j=0;j<3;j++){
    p[3*i+j]=stream.readInt16LE(i*ext.byteStride+j*2)/file.extras.quantize
    normals[3*i+j]=stream.readInt16LE(i*ext.byteStride+8+j*2)/32752
  }
  const geometry=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(p,3))
  geometry.setAttribute('normal',new T.BufferAttribute(normals,3))
  return new T.Mesh(geometry)
}

test('animating original wiper bows never mutates the shared team mesh and restores its exact rest pose',async()=>{
  for(const kind of fleet){
    const trim=await body(kind),source=trim.geometry,before=source.getAttribute('position').array.slice()
    const blades=new Blades(trim,new ScreenShape(kind))
    assert.notEqual(trim.geometry,source)
    blades.pose(1.48)
    const p=trim.geometry.getAttribute('position').array
    const n=trim.geometry.getAttribute('normal').array
    let moving=0
    for(let i=0;i<p.length;i+=3){
      const delta=Math.hypot(p[i]-before[i],p[i+1]-before[i+1],p[i+2]-before[i+2])
      assert.ok(Number.isFinite(delta)&&delta<.94)
      if(delta>.001){
        moving++
        assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<.001)
      }
    }
    assert.ok(moving>300&&moving<4080)
    assert.deepEqual(source.getAttribute('position').array,before)
    blades.pose(0)
    for(let i=0;i<p.length;i++)assert.ok(Math.abs(p[i]-before[i])<.000003)
    blades.dispose()
    assert.equal(trim.geometry,source)
  }
})


test('rain obeys pause, falls in world space, hides windscreen in chase and is absent on clearing',async t=>{
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.DataTexture(new Uint8Array(4),1,1))
  const island={height:()=>1,surface:()=>'asphalt'} as unknown as Island
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,16/9)
  camera.position.set(0,2.1,0)
  const trim=await body('gt'),original=trim.geometry
  const rig={body:new T.Group(),windshieldTrim:trim,spec:{body:'gt'},cockpit:true} as unknown as VehicleVisual
  const hero={rig,car:new Car()}
  const rain=new Rain(scene,island)
  const storm={...patterns.squall,time:6.23,hour:14,night:0}
  const batch=scene.children[0] as T.Mesh
  rain.update(1/60,storm,camera,hero,1,true)
  const wet=rig.body.children[0] as T.Mesh
  assert.ok(wet.visible)
  assert.ok(batch.visible&&batch.geometry.drawRange.count>250)
  const positions=()=>Array.from({length:batch.geometry.drawRange.count*2/3},(_,i)=>
    sample.fromBufferAttribute(batch.geometry.getAttribute('position'),i).toArray())
  const p=positions()
  rain.update(0,storm,camera,hero,1,true)
  assert.deepEqual(positions(),p)
  const night={...storm,night:1,hour:0}
  const colors=batch.geometry.getAttribute('color')
  const red=()=>Array.from({length:batch.geometry.drawRange.count/6},(_,i)=>colors.getX(i*4))
  rain.update(0,night,camera,hero,1,true)
  const dark=red()
  Object.assign(rig,{lampsOn:true})
  rain.update(0,night,camera,hero,1,true)
  const lit=red()
  assert.ok(lit.some((v,i)=>v>dark[i])&&lit.some((v,i)=>v===dark[i]))
  Object.assign(rig,{lampsOn:false})
  rain.update(0,night,camera,hero,1,true)
  assert.deepEqual(red(),dark)
  const moving={...storm,time:storm.time+1/60}
  hero.car.vz=-36
  rain.update(1/60,moving,camera,hero,1,false)
  assert.notDeepEqual(positions(),p)
  assert.equal(wet.visible,false)
  assert.ok(batch.geometry.index!.count>=batch.geometry.drawRange.count)
  for(let i=0;i<60;i++)rain.update(1/60,{...moving,rain:0},camera,hero,1,true)
  assert.equal(rig.body.children.length,0)
  assert.equal(trim.geometry,original)
  assert.ok(!batch.visible&&!rain.active)
  rain.dispose()
  assert.equal(scene.children.length,0)
})

