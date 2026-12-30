import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {DataTexture,MeshStandardNodeMaterial,PerspectiveCamera,Scene,type Mesh,type Material} from 'three/webgpu'
import type {Architecture} from '../src/render/architecture'
import {Scatter} from '../src/render/scatter'
import {stringLights,coverFestoons,wires} from '../src/render/festoons'
import {Blackout} from '../src/front/blackout'
import {island,towns,obstacles,net} from './defence-terrain'
import {Campaign} from '../src/front/gameplay'
import type {Survey} from '../src/render/roadside'
import {recognitionSites} from '../src/front/recognition'
import {Cradle} from '../src/front/cradle'
import {PlumeBatch} from '../src/render/skyfire'

test('Residents respond street by street to sustained contact and reopen after it passes',()=>{
  const {war}=new Campaign(island,net,obstacles)
  const q=war.points[2]
  const shut=new Set<number>()
  const lights={shutter(index:number,on:boolean){
    assert.notEqual(shut.has(index),on)
    if(on)shut.add(index)
    else shut.delete(index)
  }} as Architecture
  const drill=new Blackout(lights,towns.placements)
  Object.assign(q,{supplied:false,contested:false,human:4,alien:0})
  const at=(time:number)=>drill.update(war.points,time)
  at(0);at(30)
  assert.equal(shut.size,0)
  Object.assign(q,{contested:true,alien:3})
  at(31);at(32)
  assert.equal(shut.size,0)
  at(36)
  const partial=shut.size
  assert.ok(partial>0)
  at(45)
  const count=shut.size
  assert.ok(count>partial)
  for(const address of shut){
    const p=towns.placements[address]
    assert.ok(!p.passage&&Math.hypot(p.x-q.x,p.z-q.z)<458)
  }
  Object.assign(q,{contested:false,alien:0})
  at(50)
  assert.equal(shut.size,count)
  at(66)
  assert.ok(shut.size<count&&shut.size>0)
  at(80)
  assert.equal(shut.size,0)
  Object.assign(q,{contested:true,alien:3})
  at(95)
  assert.equal(shut.size,count)
  drill.clear()
  assert.equal(shut.size,0)
  at(10);at(30)
  assert.equal(shut.size,count)
  at(1)
  assert.equal(shut.size,0)
})

test('The race-week lights return on every theatre exit even when scatter culls and repopulates a row',()=>{
  const scene=new Scene(),scatter=new Scatter('Street furniture')
  stringLights(scatter)
  scene.add(scatter.group)
  const camera=new PerspectiveCamera()
  const mesh=scatter.group.children[0] as Mesh
  const material=mesh.material as Material
  const first=wires[0]
  camera.position.set(first[0],first[1],first[2]+10)
  camera.lookAt(first[0],first[1],first[2])
  scatter.update(camera,1)
  assert.ok(mesh.visible&&material.visible)
  for(let i=0;i<2;i++){
    const uncover=coverFestoons(scene)!
    camera.position.z+=880;scatter.update(camera,1)
    camera.position.z-=880;scatter.update(camera,1)
    assert.ok(mesh.visible&&!material.visible)
    uncover()
    assert.ok(mesh.visible&&material.visible)
  }
  material.visible=false
  coverFestoons(scene)!()
  assert.equal(material.visible,false)
  scatter.dispose()
})
test('Approach signs share the steel supports and face an entering driver',()=>{
  const {war}=new Campaign(island,net,obstacles)
  const boards:Survey['boards']=[1,-1].map(side=>({x:3824,z:2621,y:58.3,
    h:2.6,side,w:2.48,road:0,s:33,kind:'town',name:'Rø',local:false,height:.79,arrow:0}))
  const art=recognitionSites(war.points,{boards,posts:[],strips:[]},island)
  const entry=art.signs.filter(p=>p.stamp==='entry')
  assert.equal(entry.length,boards.length)
  for(const [i,p] of entry.entries()){
    const b=boards[i],m=p.matrix.elements
    assert.ok(Math.abs(m[8]+Math.sin(b.h)*b.side)<1e-4)
    assert.ok(Math.abs(m[10]-Math.cos(b.h)*b.side)<1e-4)
    assert.ok(p.y+m[5]*.5<b.y+1.24&&p.y-m[5]*.5>b.y+.4)
    assert.equal(p.sector,5)
  }
  assert.equal(art.lines.length,wires.length)
  for(const p of art.signs)if(p.stamp==='cloth'||p.stamp==='tag')
    assert.ok(p.y-p.matrix.elements[5]*.5>island.height(p.x,p.z)+4.24)
})

test('Stand signals follow the active airframe and retract after boarding or leaving the theatre',()=>{
  const c=new Campaign(island,net,obstacles),[guard,,talon]=c.apron.stands
  const light=new PlumeBatch(new Scene(),new DataTexture(new Uint8Array(4),1,1),true)
  const cradle=new Cradle(new MeshStandardNodeMaterial())
  const camera=new PerspectiveCamera()
  const draw=(time:number)=>{
    c.war.time=time
    light.clear()
    camera.updateMatrixWorld()
    cradle.update(c,camera,light)
  }
  camera.position.set(talon.x-12,talon.y,talon.z)
  talon.active=true
  draw(1)
  assert.ok(cradle.mesh.visible&&light.count>0)
  const m=cradle.mesh.instanceMatrix.array
  const full=m[5]
  for(let i=0;i<4;i++){
    const [x,y,z]=m.slice(i*16+12,i*16+15)
    assert.ok(Math.abs(y-island.height(x,z))<.003)
    assert.ok(Math.abs(x-talon.x)<4&&Math.abs(z-talon.z)<6)
  }
  talon.active=false
  draw(1.3)
  assert.ok(m[5]>0&&m[5]<full)
  draw(2)
  assert.ok(!cradle.mesh.visible&&light.count===0)
  camera.position.set(guard.x,guard.y,guard.z)
  guard.active=true
  draw(3)
  assert.ok(!cradle.mesh.visible&&light.count>0)
  guard.active=false
  cradle.clear()
  draw(3)
  assert.equal(light.count,0)
})
