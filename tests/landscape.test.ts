import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {Landscape} from '../src/render/landscape'
import {Visibility} from '../src/render/visibility'
import {marineGrid} from '../src/render/baltic'
import {coverGrowth,cornHeight,dryness,grainGrowth} from '../src/render/botany'
import {meadowTile} from '../src/render/meadow'
import {shapeBeaches} from '../src/world/beach'
import {fieldClearings} from '../src/world/clearings'
import {Obstacles} from '../src/world/obstacles'
import {type Island,STRIDE} from '../src/world/terrain'
import {world} from './world'

test('Dueodde marram occupies elevated drifts clear of the race, roads and wet sand',()=>{
  const {network,island}=world()
  shapeBeaches(island,network)
  const growth=coverGrowth(network),reserved=fieldClearings(network)
  const empty=new Obstacles()
  const x=6569,z=8788
  let plants=0
  for(let i=(x>>4)-2;i<=(x>>4)+2;i++)for(let j=(z>>4)-2;j<=(z>>4)+2;j++){
    const patch=meadowTile(island,empty,i,j,growth)
    const grass=patch.groups[7]
    assert.equal(patch.tints[7].length*16,grass.length*3)
    for(let k=0;k<grass.length;k+=16){
      const u=grass[k+12],v=grass[k+14]
      assert.equal(island.land(u,v),'sand')
      assert.equal(reserved(u,v),false)
      assert(island.height(u,v)>1.87)
      assert(island.shoulder(u,v)>.67)
      assert(grass[k+5]>.08&&grass[k+5]<1.04)
      plants++
    }
  }
  assert(plants>700&&plants<4000)
  assert.equal(growth(6689,6,8778,4,5),0)
  assert.equal(growth(775,6,3541,4,5),0)
  assert.equal(growth(x,1.36,z,4,7),0)
})

test('Habitat-specific plants keep the old sowing sequence and stable tint through tile recycling',()=>{
  const {network,island}=world()
  const growth=coverGrowth(network),empty=new Obstacles()
  for(const [x,z,batch] of [[1761,812,8],[3698,4389,9]]){
    const i=x>>4,j=z>>4
    let extra=0
    for(let v=j-1;v<=j+1;v++){
      const before=meadowTile(island,empty,i,v),after=meadowTile(island,empty,i,v,growth)
      const repeated=meadowTile(island,empty,i,v,growth)
      assert.deepEqual(after.groups.slice(0,7),before.groups)
      assert.deepEqual(after.bank,before.bank)
      assert.deepEqual(repeated,after)
      extra+=after.groups[batch].length/16
      after.tints.forEach((colors,k)=>{
        assert.equal(colors.length,after.groups[k].length/16*3)
        assert(colors.every(x=>x>0&&x<2))
      })
    }
    assert(extra>10)
  }
  for(let x=0;x<1600;x+=.71){
    assert(dryness(x,200,3,.51)<=dryness(x,200,7,.2))
    const h=cornHeight(x,200,2)
    assert(h>.26&&h<1.13)
  }
})

test('Grain near wooded fringes and isolated survey cells stays short',()=>{
  const cover=new Uint8Array(STRIDE*3).fill(2),shade=new Uint8Array(cover.length)
  const patch={cover,shade} as Island,k=STRIDE+12
  const h=()=>grainGrowth(patch,24,2,k)
  const open=h()
  assert.equal(open,cornHeight(24,2,2))
  cover.fill(3,0,STRIDE)
  const fringe=h()
  assert(fringe<open)
  cover.fill(3)
  cover[k]=2
  const island=h()
  assert(island<fringe*.5)
  shade[k]=255
  assert(h()>0&&h()<island*.4)
})

test('The sea grid is continuous, camera-centred and front facing across both detail levels',()=>{
  for(const high of [true,false]){
    const grid=marineGrid(high),p=grid.getAttribute('position'),index=grid.index!.array
    assert(index.length/3<(high?42000:18000))
    assert.equal(p.getX(0)**2+p.getZ(0)**2,0)
    const edges=new Map<number,number>()
    function record(i:number,j:number){
      const key=Math.min(i,j)*p.count+Math.max(i,j)
      edges.set(key,(edges.get(key)??0)+1)
    }
    for(let i=0;i<index.length;i+=3){
      const a=index[i],b=index[i+1],c=index[i+2]
      const area=(p.getZ(b)-p.getZ(a))*(p.getX(c)-p.getX(a))-
        (p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a))
      assert(area>0)
      record(a,b);record(b,c);record(c,a)
    }
    for(const [k,n] of edges){
      assert(n===2||n===1)
      if(n===1)for(const v of [Math.floor(k/p.count),k%p.count])
        assert(Math.hypot(p.getX(v),p.getZ(v))>3500)
    }
    grid.dispose()
  }
})

test('Tiles survive a brief detour and release the mesh before the geometry on final eviction',()=>{
  const {network,island}=world()
  const material=new T.MeshBasicMaterial()
  const land=Reflect.construct(Landscape,[island,network,material]) as Landscape
  const visit=()=>land.update(3698,4389,.5)
  visit()
  const first=land.group.children[0] as T.Mesh
  const order:string[]=[]
  first.addEventListener('dispose',()=>order.push('mesh'))
  first.geometry.addEventListener('dispose',()=>order.push('geometry'))
  material.addEventListener('dispose',()=>order.push('material'))
  land.update(1284,6756,.5)
  assert.equal(first.visible,false)
  visit()
  assert.ok(first.visible)
  assert.equal(order.length,0)
  for(let n=0;n<20;n++)land.update(1284+30*n,6756,.5)
  assert.equal(first.parent,null)
  assert.deepEqual(order,['mesh','geometry'])
  visit()
  const replacement=land.group.getObjectByName(first.name)!
  assert.ok(replacement&&replacement!==first)
  replacement.addEventListener('dispose',()=>order.push('replacement'))
  land.dispose()
  assert.deepEqual(order,['mesh','geometry','replacement','material'])
  assert.equal(land.group.children.length,0)
})

test('Terrain streaming preserves the drive view and the wide mirror through cuts and stationary pans',()=>{
  const {network,island}=world()
  // Supply a CPU-only material in place of the texture-loading factory.
  const build=()=>Reflect.construct(Landscape,[island,network,new T.MeshBasicMaterial()]) as Landscape
  const full=build(),stream=build()
  const view=new Visibility(island,[]),sun=new T.DirectionalLight()
  const camera=new T.PerspectiveCamera(54,16/9,.085,3500)
  const mirror=new T.PerspectiveCamera(22.8,3.75,.14,242)
  const rear=new T.Frustum(),vp=new T.Matrix4()
  const active=(land:Landscape)=>land.group.children.filter((m):m is T.Mesh=>m instanceof T.Mesh&&m.visible)
  let deferred=0
  for(const [x,z,scale] of [[3698,4389,1.28],[1284,6756,.54],[1761,812,1.28]]){
    camera.position.set(x,island.height(x,z)+2.5,z)
    mirror.position.copy(camera.position)
    mirror.rotation.y=Math.PI
    mirror.updateMatrixWorld()
    rear.setFromProjectionMatrix(vp.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse))
    view.enabled=false
    full.update(x,z,scale)
    full.cull(view)
    const all=active(full)
    for(const m of all){
      const geo=m.geometry,old=geo.boundingBox!.clone()
      geo.computeBoundingBox()
      assert.ok(old.equals(geo.boundingBox!))
    }
    view.enabled=true
    for(const yaw of [0,Math.PI,0,1.57,-1.57,.913]){
      camera.rotation.set(-.12,yaw,0,'YXZ')
      view.begin(camera,sun,scale)
      stream.update(x,z,scale)
      stream.cull(view)
      const current=new Map(active(stream).map(m=>[m.name,m]))
      deferred=Math.max(deferred,all.length-current.size)
      for(const src of all){
        const visible=view.seesBox(src.geometry.boundingBox!)
        if(!visible&&!rear.intersectsSphere(src.geometry.boundingSphere!))continue
        const mesh=current.get(src.name)
        assert.ok(mesh,src.name+' missing on cut to '+yaw)
        assert.equal(mesh.layers.mask,visible?1:0)
      }
    }
    view.enabled=false
    stream.cull(view)
    assert.equal(active(stream).length,all.length)
  }
  assert.ok(deferred>100)
  full.dispose()
  stream.dispose()
})
