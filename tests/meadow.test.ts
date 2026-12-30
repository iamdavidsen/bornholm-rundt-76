import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {bankLimit,makeMeadow,meadowTile} from '../src/render/meadow'
import {Obstacles} from '../src/world/obstacles'
import {cropFringe} from '../src/render/sward'
import {type Island,PITCH,STRIDE} from '../src/world/terrain'
import {world} from './world'

const obstacles=new Obstacles()
const field=(cover:number,slope=0,shoulder=7)=>({
  cover:[cover],road:[127],dirt:[127],height:(x:number)=>60+x*slope,cell:()=>0,shoulder:()=>shoulder
}) as unknown as Island

test('flat vegetation keeps its original seeded distribution and never draws bank grass',()=>{
  const crops=meadowTile(field(9),obstacles,96,23)
  assert.deepEqual(crops.groups.map(g=>g.length/16),[0,0,0,0,204,196,0])
  const meadow=meadowTile(field(1),obstacles,96,23)
  assert.deepEqual(meadow.groups.map(g=>g.length/16),[127,98,44,56,0,0,0])
  assert.equal(meadow.bank.length+crops.bank.length,0)
})

test('grain softens only within one cell of a rock boundary',()=>{
  const cover=new Uint8Array(STRIDE*5).fill(9)
  const k=2*STRIDE+6,x=PITCH*6,z=PITCH*2
  assert.equal(cropFringe(cover,k,x+.95,z),1)
  cover[k+1]=5
  const outer=cropFringe(cover,k,x+.95,z)
  const mid=cropFringe(cover,k,x,z)
  assert.ok(outer<.25&&mid>outer&&mid<1)
  assert.equal(cropFringe(cover,k-1,x-PITCH,z),1)
  cover[k+1]=9
  cover[k-STRIDE]=5
  assert.ok(cropFringe(cover,k,x,z-.95)<.25)
  assert.equal(cropFringe(cover,k+STRIDE,x,z+PITCH),1)
})

test('no bank grass on beaches, roads or water and no full-width crosses on steep slopes',()=>{
  for(const ground of [field(4,.64),field(0,.68),field(1,.54,0),field(9,.32,-1),field(8,.73)]){
    const t=meadowTile(ground,obstacles,36,22)
    assert.equal(t.bank.length,0)
    assert.ok(t.groups.every(g=>!g.length))
  }
  for(const cover of [1,2,5,7,9]){
    const ground=field(cover,.66)
    const t=meadowTile(ground,obstacles,36,22)
    assert.deepEqual(t,meadowTile(ground,obstacles,36,22))
    assert.ok(t.groups.every(g=>!g.length))
    assert.ok(t.bank.length/16>150)
  }
})

test('Østermarie gully roots conform to both banks and stay within the batch budget',async t=>{
  const {island}=world()
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.DataTexture(new Uint8Array(4),1,1))
  const meadow=await makeMeadow(island,obstacles)
  const {bank}=meadow
  const camera=new T.PerspectiveCamera(45,16/9)
  const p=bank.geometry.getAttribute('position')
  assert.ok(bank.geometry.index!.count/3*bankLimit<105000)
  let roots=0
  for(const [x,z] of [[5486,4194],[5488,5074],[5502,5462],[5503,4331]]){
    camera.position.set(x,island.height(x,z)+3.6,z+(x<5495?6:-6))
    camera.rotation.set(-.46,x<5495?0:Math.PI,0,'YXZ')
    meadow.update(camera,0,1.15)
    assert.ok(bank.visible&&bank.count>120&&bank.count<=bankLimit)
    const m=meadowTile(island,obstacles,x>>4,z>>4).bank
    for(let k=0;k<m.length;k+=16)for(let i=0;i<p.count;i++){
      if(p.getY(i)!==0)continue
      const u=p.getX(i),v=p.getZ(i)
      const y=m[k+13]+u*m[k+1]+v*m[k+9]
      const h=island.height(m[k+12]+u*m[k]+v*m[k+8],m[k+14]+u*m[k+2]+v*m[k+10])
      assert.ok(y<=h&&y>h-.055)
      roots++
    }
  }
  assert.ok(roots>40000)
})

test('Aerial cuts skip grass outside the frustum or fade and restore it on zoom, pitch or descent',async t=>{
  const island=Object.assign(field(1),{elevation:new Int16Array(STRIDE*220).fill(12000)})
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.DataTexture(new Uint8Array(4),1,1))
  const meadow=await makeMeadow(island,obstacles)
  const camera=new T.PerspectiveCamera(38,16/9)
  const cards=()=>meadow.batches.some(m=>m.visible&&m.count)
  const view=(y:number,pitch=0,fov=38)=>{
    camera.position.set(182,y,172)
    camera.rotation.set(pitch,0,0,'YXZ')
    camera.fov=fov
    camera.updateProjectionMatrix()
    meadow.update(camera,0,1.15)
    return cards()
  }
  assert.ok(view(62))
  const before=meadow.batches.map(m=>m.count)
  assert.equal(view(195),false)
  assert.ok(meadow.near.group.children.some(m=>m.visible&&m.castShadow))
  // A wide or downward view can see the field but the 3D distance
  // would already hide every blade. Move within range and retest.
  assert.equal(view(195,0,112),false)
  assert.equal(view(195,-1.4),false)
  assert.ok(view(144,0,112))
  assert.equal(view(144),false)
  assert.ok(view(144,-1.4))
  assert.equal(view(195),false)
  // A single high terrain vertex in the footprint prevents rejection.
  island.elevation[62*STRIDE+91]=32000
  assert.ok(view(195))
  island.elevation[62*STRIDE+91]=12000
  assert.equal(view(240),false)
  assert.ok(view(62))
  assert.deepEqual(meadow.batches.map(m=>m.count),before)
})
