import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three/webgpu'
import {onDeck,sections,separateDeck} from '../src/front/deck'
import {carrier,deckHeight,shipMark} from '../src/world/flotilla'
import {Flotilla,readHulls} from '../src/render/flotilla'

test('walking, radar and lamp outline follows the baked non-skid mesh on both sides',async()=>{
  const raw=readFileSync(new URL('../public/flotilla/hulls.bin',import.meta.url))
  const hulls=await readHulls(Uint8Array.from(raw).buffer)
  const {position,shipFinish}=hulls[0][0].attributes
  const edges=new Map<number,[number,number]>()
  for(let i=0;i<position.count;i++){
    if(shipFinish.getW(i)<.95||Math.abs(position.getY(i)-deckHeight)>.01)continue
    const x=position.getX(i),f=-position.getZ(i),[left,right]=edges.get(f)??[0,0]
    edges.set(f,[Math.max(left,-x),Math.max(right,x)])
  }
  assert.equal(edges.size,sections.length)
  for(const [f,left,right] of sections){
    const edge=edges.get(f)!
    // Positions are packed in increments of 1/176 metre.
    assert.ok(Math.abs(edge[0]-left)<.003&&Math.abs(edge[1]-right)<.003,`station ${f}`)
  }
  for(const hull of hulls)for(const level of hull)level.dispose()
})

test('glancing along parked aircraft cannot push a walking pilot over the starboard edge',()=>{
  // The aft stands leave only a narrow passage between wing and edge.
  // Exercise both ends of each pinch point, including diagonal approaches.
  for(const [x,f,strafe,along] of [
    [33.199,-102.934,0,1],[33.199,-98.939,0,-1],
    [34.198,-54.43,0,1],[34.198,-54.43,-.5,.866],[34.198,-52.55,0,-1],
    [34.198,-40.048,0,1],[34.198,-40.048,-.5,.866],[34.198,-37.463,0,-1]
  ]){
    const p=shipMark(carrier,x,f,deckHeight)
    const v=shipMark(carrier,strafe*.07,along*.07,0)
    assert.ok(onDeck(p.x,p.z,.3))
    for(let i=0;i<32;i++){
      const {x,z}=p
      p.x+=v.x-carrier.x
      p.z+=v.z-carrier.z
      separateDeck(p,x,z)
      assert.ok(onDeck(p.x,p.z,.3),`lost the edge at station ${f} on step ${i+1}`)
    }
  }
  const from=shipMark(carrier,34,26,deckHeight)
  const jump=shipMark(carrier,35,26,deckHeight+.45)
  separateDeck(jump,from.x,from.z)
  assert.ok(!onDeck(jump.x,jump.z))
})

test('the flight deck and shared linear grip patch fit a 4K device and a 30 MiB mip budget',()=>{
  let bytes=0,pixels=0
  for(const [name,width,height] of [['deck',1248,4080],['grit',768,768]] as const){
    const b=readFileSync(new URL(`../public/flotilla/${name}.webp`,import.meta.url))
    assert.equal(b.toString('ascii',8,16),'WEBPVP8 ')
    assert.equal(b.readUInt16LE(26)&16383,width)
    assert.equal(b.readUInt16LE(28)&16383,height)
    bytes+=b.length
    pixels+=width*height
  }
  assert.ok(bytes<1250*1024)
  assert.ok(pixels*4*4/3<30*1024*1024)
})

test('lift and deck share one shadowed surface, retain their edge lights and release both maps',async t=>{
  const scene=new T.Scene(),fleet=new Flotilla(scene)
  let releases=0
  t.mock.method(globalThis,'fetch',async()=>new Response(readFileSync(new URL('../public/flotilla/hulls.bin',import.meta.url))))
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async(url:string)=>{
    const tex=new T.Texture()
    if(url.includes('flotilla/'))tex.addEventListener('dispose',()=>releases++)
    return tex
  })
  await Promise.all([fleet.load(),fleet.load()])
  const deck=scene.getObjectByName('Baltic • 87') as T.Mesh
  const lift=scene.getObjectByName('87 • aircraft elevator') as T.Mesh
  assert.ok(deck.receiveShadow&&lift.receiveShadow)
  assert.equal(deck.material,lift.material)
  const lights=scene.getObjectByName('87 • deck perimeter and escort lights') as T.Mesh
  const points=lights.geometry.attributes.position
  let count=0
  for(let i=0;i<points.count;i+=4){
    if(Math.abs(points.getY(i)-deckHeight)>.2)continue
    assert.ok(onDeck(points.getX(i),points.getZ(i),.1))
    count++
  }
  assert.ok(count>60)
  fleet.dispose()
  assert.equal(releases,2)
  assert.equal(scene.children.length,0)
})

test('a failed optional grain request leaves the flight deck visible',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(readFileSync(new URL('../public/flotilla/hulls.bin',import.meta.url))))
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async(url:string)=>{
    if(url.endsWith('/grit.webp'))throw Error('offline')
    return new T.Texture()
  })
  const scene=new T.Scene(),fleet=new Flotilla(scene),camera=new T.PerspectiveCamera()
  await fleet.load()
  camera.position.set(carrier.x,deckHeight+2,carrier.z)
  assert.ok(fleet.update(camera,{time:1,night:0,mist:0,rain:0,wind:.25}))
  assert.ok(scene.getObjectByName('Baltic • 87')?.visible)
  fleet.dispose()
})
