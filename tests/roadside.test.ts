import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as T from 'three/webgpu'
import {sample} from '../src/race/line'
import {createRoadside} from '../src/render/roadside'
import {preparePlayground} from '../src/world/playground'
import {shapeShore} from '../src/world/shore'
import {world} from './world'
import {makeTowns,urban} from '../src/world/towns'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {makeHarbours} from '../src/world/harbours'
import {makeUplands} from '../src/world/uplands'
import {makeNorth} from '../src/world/north'
import {makeFarmsteads} from '../src/world/farmsteads'
import {shapeBeaches} from '../src/world/beach'
import {prepareAirfield} from '../src/world/airfield'
import {fieldClearings} from '../src/world/clearings'
import {Obstacles} from '../src/world/obstacles'

const {network:net,island,events}=world(),solid=new Obstacles()
const towns=makeTowns(island,net,solid),geology=makeGeology(island,net,solid),flora=makeFlora(island,net,solid)
makeHarbours(island,net,towns,solid,flora,geology)
makeUplands(island,net,solid,flora,geology)
makeNorth(island,net,towns,solid,flora,geology)
makeFarmsteads(island,net,towns,solid,flora,geology)
shapeBeaches(island,net)
shapeShore(island,net,solid,flora,geology)
prepareAirfield(island,solid,flora)
preparePlayground(island,net,solid,flora)
const fieldReserved=fieldClearings(net)


test('open-road furniture stays clear of the race and streams as a single mesh per cell',async t=>{
  // Exercise the real atlas layout and actual geometry generation offline.
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.DataTexture(new Uint8Array(4),1,1))
  const atlas=readFileSync(new URL('../public/roadside/atlas.json',import.meta.url),'utf8')
  t.mock.method(globalThis,'fetch',async()=>new Response(atlas))
  const road=createRoadside(island,net,solid)
  const {group,survey,update,dispose}=await road
  t.after(dispose)
  const {posts,boards,strips}=survey
  const junctions=[...net.graph.keys()].filter(k=>net.graph.get(k)!.length>=3).map(k=>net.data.nodes[k])
  await t.test('reflector pairs stay off the tarmac, junctions and grid markers',()=>{
    for(const p of posts){
      assert(!urban(p.x,p.z)&&!fieldReserved(p.x,p.z))
      assert(island.shoulder(p.x,p.z)>1)
      assert(!solid.at(p.x,p.z,1.42))
      assert.equal(p.y,island.height(p.x,p.z))
      assert(net.roads[p.road].kind!=='street')
      for(const [x,z] of junctions)assert((p.x-x)**2+(p.z-z)**2>=24**2)
      for(const e of events)assert((p.x-e.marker.x)**2+(p.z-e.marker.z)**2>=17**2)
      for(const b of boards)assert((p.x-b.x)**2+(p.z-b.z)**2>=6**2)
    }
    for(const strip of strips)if(strip.kind==='fence'){
      for(const p of strip.nodes)assert(island.shoulder(p.x,p.z)>=2.7&&!fieldReserved(p.x,p.z))
    }
  })

  await t.test('fast asphalt straights have close-passing pairs without crowding field entrances',()=>{
    // Søndre Landevej, Kystvejen and Vestermarie. Count the passing
    // stations, not the two individual posts in one opposing pair.
    for(const [id,s] of [[70,455],[35,815],[126,865]]){
      const sites=posts.filter(p=>p.road===id&&p.s>=s&&p.s<=s+320)
      const pairs=[...new Set(sites.map(p=>p.s))].sort((a,b)=>a-b)
      assert(pairs.length>=9&&pairs.length<=17)
      assert(sites.length>=1.8*pairs.length)
      for(let i=1;i<pairs.length;i++)assert(pairs[i]-pairs[i-1]>=20)
    }
    for(const r of net.roads)if(r.kind==='gravel'){
      const sites=[...new Set(posts.filter(p=>p.road===r.id).map(p=>p.s))].sort((a,b)=>a-b)
      for(let i=1;i<sites.length;i++)assert(sites[i]-sites[i-1]>=78.9)
    }
  })

  await t.test('near and far geometry stay within the roadside budget and share materials',()=>{
    const camera=new T.PerspectiveCamera(63,16/9,.088,3000)
    const frustum=new T.Frustum(),matrix=new T.Matrix4(),materials=new Set()
    let count=0,draws=0,triangles=0
    for(const id of [3,4,5,6,9,10,11,12,15,16,17,18,19,103,104,105,66,67,68,69,70,126,35,74,158,156,33]){
      const r=net.roads[id]
      for(let i=0;i<r.length;i+=9.1){
        const p=sample(r.line,i)
        camera.position.set(p.x,island.height(p.x,p.z)+2.4,p.z)
        camera.rotation.set(-.128,-p.heading,0,'YXZ')
        camera.updateMatrixWorld()
        update(camera,0,1)
        frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
        const cells=new Set<string>()
        for(const m of group.children as T.Mesh[]){
          const key=m.name.split(' ·')[0]
          assert(!cells.has(key))
          cells.add(key)
          if(!frustum.intersectsObject(m))continue
          materials.add(m.material)
          triangles+=m.geometry.index!.count/3
          draws++
        }
        count++
      }
    }
    assert.equal(materials.size,1)
    assert(count>1000&&draws/count>1&&draws/count<8)
    assert(triangles/count>1000&&triangles/count<5600)
  })
})
