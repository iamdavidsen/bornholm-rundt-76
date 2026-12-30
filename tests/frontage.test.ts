import {after,test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {BufferGeometry,Mesh,MeshBasicMaterial,Vector3} from 'three/webgpu'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {architectureSize,type ArchitectureName,type ArchitecturePlacement} from '../src/render/architecture'
import {StreetGlass} from '../src/render/glass'

const homes:ArchitectureName[]=['house1','house2','house3','house4','house5','house6',
  'bakery','inn','apotek','boghandel','radio','vaerksted','keramik','fisk','stadsgaard','vognport','altan']
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const material=new MeshBasicMaterial()
loader.register(()=>({name:'NoCanvas',loadMaterial:async()=>material}))
const cache=new Map<ArchitectureName,BufferGeometry>()
const detailed=new Map<ArchitectureName,BufferGeometry>()
async function geometry(name:ArchitectureName){
  if(cache.has(name))return
  const glb=readFileSync(new URL('../public/architecture/'+name+'.glb',import.meta.url))
  const parsed=await loader.parseAsync(Uint8Array.from(glb).buffer,'')
  const near=parsed.scenes[0].getObjectByName('near'),far=parsed.scenes[1].getObjectByName('far')
  assert.ok(near instanceof Mesh&&far instanceof Mesh)
  detailed.set(name,near.geometry)
  cache.set(name,far.geometry)
}
after(()=>{
  for(const g of cache.values())g.dispose()
  for(const g of detailed.values())g.dispose()
  material.dispose()
})

test('Compression keeps complete sash panes at both distances, including the harbour and farms',async()=>{
  const plots:ArchitectureName[]=[...homes,'smokehouse','farm','lighthouse','church',
    'baadehavn','havnekontor','ishus','sildehuset']
  await Promise.all(plots.map(geometry))
  function panes(geo:BufferGeometry,name:ArchitectureName){
    const index=geo.getIndex(),uv=geo.getAttribute('uv')
    assert.ok(index)
    const edges=new Map<number,number>()
    for(let i=0;i<index.count;i+=3){
      const a=index.getX(i)
      const u=uv.getX(a)*4096,v=uv.getY(a)*2048
      if(u<1280||u>=1696||v<880||v>=1296)continue
      for(let j=0;j<3;j++){
        const x=index.getX(i+j),y=index.getX(i+(j+1)%3)
        const key=Math.min(x,y)*uv.count+Math.max(x,y)
        edges.set(key,(edges.get(key)??0)+1)
      }
    }
    const diagonals=Array.from(edges.values()).filter(n=>n===2).length
    // Four outer edges plus one shared diagonal per isolated glass quad.
    assert.equal(edges.size,diagonals*5,name)
    return diagonals
  }
  // Whole panes can vanish without leaving a stray triangle. Compare
  // totals against the authored near and far sheets as well.
  let near=0,far=0
  for(const name of plots){
    const n=panes(detailed.get(name)!,name)
    assert.ok(n>0,name)
    if(name==='bakery')assert.equal(n,80,'including both upper gable windows')
    near+=n
    far+=panes(cache.get(name)!,name)
  }
  assert.deepEqual({near,far},{near:2580,far:418})
})

test('All shop and house elevations resolve four distinct rectangles in the existing atlas',async t=>{
  await Promise.all(homes.map(geometry))
  const placements=homes.map((name,i)=>({x:i*24,y:12,z:21,name,scale:.9,wash:0xff2200}))
  const glass=new StreetGlass(placements,architectureSize,cache)
  t.after(()=>glass.dispose())
  const data=glass['sites'].image.data
  assert.ok(data instanceof Float32Array)
  for(const [i,p] of placements.entries()){
    const k=32*(i+1)
    assert.equal(data[k],p.x,p.name)
    assert.equal(data[k+1],p.y)
    assert.equal(data[k+2],p.z)
    assert.ok(data[k+3]>2&&data[k+11]>data[k+3],p.name+' has a raised ridge')
    assert.ok(Math.abs(data[k+6]-architectureSize[p.name][0]*p.scale*.5)<1e-5)
    assert.equal(data[k+8],1)
    assert.ok(data[k+9]>0&&data[k+9]<.02)
    assert.equal(data[k+10],0)
    const faces=new Set<string>()
    for(let side=0;side<4;side++){
      const index=k+12+side*4
      const [u,v,du,dv]=data.subarray(index,index+4)
      assert.ok(u>.5&&v<1&&du>0&&dv<0&&u+du<1&&v+dv>0,p.name+' side '+side)
      faces.add(u+'|'+v)
    }
    assert.equal(faces.size,4)
  }
})

test('A reflected shop retains the rotated plot through cell recentering and repeated camera cuts',async t=>{
  await geometry('bakery')
  const row:ArchitecturePlacement[]=[{name:'house3',frontage:'bakery',x:32,y:1,z:48,yaw:Math.PI*.5},
    {name:'bakery',x:28,y:4,z:21},{name:'bakery',x:840,y:5,z:920}]
  const glass=new StreetGlass(row,architectureSize,cache)
  t.after(()=>glass.dispose())
  const tile=glass['tile'],offset=glass['offset'].value
  const pixels=tile.image.data
  assert.ok(pixels instanceof Float32Array)
  const sample=(x:number,z:number)=>pixels[x-offset.x+(z-offset.y)*tile.image.width]
  const eye=new Vector3(30,8,32)
  glass.update(eye)
  const version=tile.version
  const covered=()=>Array.from({length:38*38},(_,i)=>sample(14+i%38,17+Math.floor(i/38)))
  const expected=covered()
  assert.equal(sample(32,54),1)
  assert.equal(sample(38,48),0)
  assert.equal(sample(29,21),2)
  for(const x of [32.1,31.8,32.2,31.9])glass.update(eye.setX(x))
  assert.equal(tile.version,version)
  glass.update(eye.setX(38))
  assert.ok(tile.version>version)
  assert.deepEqual(covered(),expected)
  glass.update(eye.set(840,4,920))
  assert.equal(sample(840,920),3)
  glass.update(eye.set(30,8,32))
  assert.deepEqual(covered(),expected)
})
