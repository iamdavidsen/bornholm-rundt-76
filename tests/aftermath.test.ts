import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {DataTexture,Group,InstancedMesh,Mesh,MeshStandardNodeMaterial,PerspectiveCamera} from 'three/webgpu'
import {vec3,float} from 'three/tsl'
import type {Architecture} from '../src/render/architecture'
import {Aftermath,aftermath} from '../src/front/aftermath'
import {Battlefield} from '../src/front/battlefield'
import type {Salvage} from '../src/front/salvage'
import {Campaign} from '../src/front/gameplay'
import type {BattleEvent} from '../src/front/battleTypes'
import {island,towns,obstacles,net} from './defence-terrain'
import {distSq} from '../src/math'

function session(){
  const c=new Campaign(island,net,obstacles)
  const q=c.war.points[7]
  const marks=new Map<number,number>()
  const layer=new MeshStandardNodeMaterial()
  layer.colorNode=vec3(1);layer.emissiveNode=vec3(0);layer.roughnessNode=float(.7)
  let surface=layer
  const homes:Architecture={group:new Group(),update(){},dispose(){},
    wear(id,n){
      assert.ok(n>=0&&n<=3)
      if(n)marks.set(id,n)
      else marks.delete(id)
    },
    streetLayer(coat){surface=coat?coat(layer):layer}
  }
  const art=new Aftermath(homes,towns.placements,new DataTexture())
  function record(kind:BattleEvent['kind'],data:Partial<BattleEvent>={}){
    c.war.time+=10
    c.history.record({...q,kind,id:0,source:-1,target:-2,point:q.id,time:c.time,
      size:0,damage:0,side:'human',weapon:'none',...data})
    art.update(c)
  }
  return {c,q,marks,art,record,homes,base:layer,get surface(){return surface}}
}

test('A hidden preview primes one real street only and immediately restores the clean material',()=>{
  const s=session(),{art,marks,homes,base}=s
  const street=new InstancedMesh(undefined,base,1)
  const other=new InstancedMesh(undefined,base,1)
  homes.group.add(street,other)
  street.visible=false;other.count=0
  art.prime(()=>assert.fail('no visible street'))
  street.visible=true
  let warmed:unknown
  art.prime(mesh=>{
    assert.equal(mesh,street)
    assert.notEqual(mesh.material,base)
    assert.equal(other.material,base)
    warmed=mesh.material
  })
  assert.ok(warmed)
  assert.equal(street.material,base)
  assert.equal(s.surface,base)
  assert.equal(marks.size,0)
  art.clear()
  art.prime(()=>assert.fail('already primed'))
  s.record('neutral')
  assert.equal(s.surface,warmed)
  art.clear()
  assert.equal(s.surface,base)
})

test('A failed preparation cannot leave a preview material in the next scene',()=>{
  const s=session()
  const street=new InstancedMesh(undefined,s.base,1)
  s.homes.group.add(street)
  assert.throws(()=>s.art.prime(()=>{throw Error('compile')}),/compile/)
  s.art.clear()
  assert.equal(street.material,s.base)
  assert.equal(s.surface,s.base)
  assert.equal(s.marks.size,0)
})

test('Only recorded territorial losses leave lasting damage. Repeated fighting expands rather than relocates it',()=>{
  const s=session(),{c,q,art,record,marks}=s
  q.supplied=false
  record('secured');record('control');record('broken')
  assert.equal(marks.size,0)
  assert.equal(s.surface,s.base)
  record('capture')
  const first=new Map(marks)
  assert.ok(first.size>0&&first.size<=9)
  assert.ok([...first.values()].every(n=>n===1))
  assert.notEqual(s.surface,s.base)
  record('neutral');record('capture')
  c.war.time+=2900
  art.update(c)
  assert.ok(marks.size>first.size)
  assert.equal(Math.max(...marks.values()),3)
  for(const [id,n] of first)assert.ok(marks.get(id)!>=n)
  for(const id of marks.keys()){
    const home=towns.placements[id]
    assert.ok(!home.passage&&distSq(home,q)<(q.radius*1.72)**2)
  }
  for(let i=0;i<15;i++)record('neutral')
  assert.equal(aftermath(c).losses[q.id],5)
  assert.ok(marks.size<=33)
  art.clear()
  assert.equal(marks.size,0)
  assert.equal(s.surface,s.base)
})

test('Restoring an old campaign reproduces the same damaged addresses and leaving it removes all overrides',()=>{
  const s=session(),{art,c,marks}=s
  s.record('neutral');s.record('capture')
  const full=new Map(marks)
  const block=c.history.snapshot()
  const b=session()
  b.c.war.time=c.time+492
  b.c.history.restore(block)
  b.art.update(b.c)
  assert.deepEqual(b.marks,full)
  const layer=s.surface
  for(let i=0;i<3;i++){
    art.clear()
    assert.equal(s.surface,s.base)
    assert.equal(marks.size,0)
    art.update(c)
    assert.equal(s.surface,layer)
    assert.deepEqual(marks,full)
  }
  c.war.time=0
  c.history.restore(null)
  art.update(c)
  assert.equal(marks.size,0)
  assert.equal(s.surface,s.base)
  s.q.changedAt=4
  c.war.time=8
  c.history.restore(undefined)
  art.update(c)
  assert.ok(marks.size>0&&marks.size<=15)
})

test('Only real player relay takes leave tracks and roadside wear. Keep the latest sixteen distinct sites',()=>{
  const {record,q,c,marks}=session()
  record('relay',{source:2,point:-1})
  assert.equal(marks.size,0)
  record('relay',{point:-1})
  assert.ok(marks.size>0&&marks.size<=4)
  record('relay',{point:-1,x:q.x+10})
  assert.equal(aftermath(c).roads.length,1)
  for(let i=1;i<=23;i++)record('relay',{point:-1,x:q.x+50*i})
  const result=aftermath(c)
  assert.equal(result.roads.length,16)
  assert.equal(result.roads[0].x,Math.round(q.x+50*23))
  assert.equal(result.losses[q.id],0)
})

test('A cold battlefield retains its ground print through a reload without starting a new fire',()=>{
  const {record,q,c}=session()
  const parent=new Group(),ground=new Battlefield(parent)
  const camera=new PerspectiveCamera(65,1.67,.01,8000)
  camera.position.set(q.x,q.y+8,q.z+14)
  camera.lookAt(q.x,q.y,q.z)
  camera.updateMatrixWorld()
  const site={x:q.x,y:q.y,z:q.z,sector:q.id,outer:false,start:-100,end:-100,heat:0,size:1,seed:271}
  const mesh=parent.children[0] as Mesh
  const draw=()=>{
    ground.draw(c,camera,1,1,[site],{} as Salvage)
    return mesh.geometry.drawRange.count
  }
  const clean=draw()
  record('neutral')
  c.war.time+=2130
  const stained=draw()
  assert.ok(stained>clean)
  assert.equal(ground.stains.length,0)
  ground.clear()
  c.history.restore(c.history.snapshot())
  c.war.time+=241
  assert.equal(draw(),stained)
  assert.equal(site.heat,0)
  assert.equal(site.end,-100)
  assert.equal(site.start,-100)
  camera.position.x+=550
  camera.updateMatrixWorld()
  assert.equal(draw(),0)
})

test('Every sector keeps previous street damage, including across negative-coordinate block boundaries',()=>{
  const {record,c,art,marks}=session()
  for(const q of c.war.points){
    c.history.restore(null)
    c.war.time+=2
    art.update(c)
    assert.equal(marks.size,0)
    for(let i=0;i<5;i++){
      const previous=new Map(marks)
      record('capture',{point:q.id,x:q.x,y:q.y,z:q.z})
      for(const [id,n] of previous)assert.ok(marks.get(id)!>=n,q.name)
      assert.ok(marks.size<=3+(i+1)*6)
    }
    // At remote clearings there is no street to mark. Never reach out
    // and damage an unrelated house just to fill the coverage budget.
    const village=towns.placements.some(p=>p.name.startsWith('house')&&distSq(p,q)<q.radius**2)
    assert.equal(marks.size>0,village,q.name)
  }
})
