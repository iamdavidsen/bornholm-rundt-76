// Local Node verification with real GLB parsing, no browser or network.
// node --import tsx verify.mjs
import assert from 'node:assert/strict'
import { readFileSync as read } from 'node:fs'
import { basename } from 'node:path'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { architectureSize,loadArchitecture } from '../../src/render/architecture.ts'

const names=Object.keys(architectureSize)
const dir=process.env.ARCHITECTURE_CHECK ? '.work/rebuilt/' : '../../public/architecture/'
const sets=new Set()
const maps=new Set()
const fileName=url=>basename(new URL(url,'https://test.invalid/').pathname)
let fileBytes=0,expanded=0
function bytes(url) {
  const b=read(new URL(dir+fileName(url),import.meta.url))
  fileBytes+=b.byteLength
  return b
}
// Only replace transport and image decoding. The game loader, GLTFLoader
// and its meshopt extension still create the actual geometry and batches.
T.TextureLoader.prototype.loadAsync=async function(url) {
  const b=bytes(url)
  assert.equal(b.toString('ascii',8,12),'WEBP')
  maps.add(fileName(url))
  return new T.Texture()
}
GLTFLoader.prototype.loadAsync=async function(url) {
  const b=bytes(url)
  assert.equal(b.readUInt32LE(8),b.byteLength)
  const gltf=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)))
  expanded+=gltf.buffers[1].byteLength
  for(const image of gltf.images)assert(maps.has(image.uri))
  for(const mesh of gltf.meshes)assert.equal(mesh.primitives.length,1)
  const loaded=await this.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
  assert.equal(loaded.scenes.length,2)
  sets.add(basename(fileName(url),'.glb'))
  return loaded
}
const placements=names.map((name,i)=>({name,x:i*2200,y:0,z:0}))
const world=await loadArchitecture(placements)
assert.equal(sets.size,names.length)
assert.deepEqual(maps,new Set(['Baltic.webp','Courses.webp','Enamel.webp','Panes.webp','Dusk.webp']))
const meshByName=new Map()
for(const item of world.group.children) {
  assert(item.isInstancedMesh)
  assert(!item.material.transparent)
  meshByName.set(item.name,item)
  const geom=item.geometry
  const p=geom.getAttribute('position')
  assert(p.count>3)
  for(const attr of ['normal','uv','color']){
    const a=geom.getAttribute(attr)
    assert.equal(a.count,p.count)
    assert(a.normalized)
  }
  assert.equal(geom.index.count%3,0)
  for(const i of geom.index.array)assert(i<p.count,item.name+' vertex out of range')
  geom.computeBoundingBox()
  const b=geom.boundingBox
  assert(b.min.toArray().every(Number.isFinite)&&b.max.toArray().every(Number.isFinite))
  // Probe horizontal slices through the actual triangle indices on
  // both detail levels. A total bounding box can hide missing supports.
  function supports(lo,hi,centre,radius,z=0){
    for(let y=lo;y<=hi;y+=.072){
      const ids=geom.index.array
      let hit=false
      for(let j=0;j<ids.length&&!hit;j+=3){
        const a=ids[j],b=ids[j+1],c=ids[j+2]
        if(Math.min(p.getY(a),p.getY(b),p.getY(c))<=y&&Math.max(p.getY(a),p.getY(b),p.getY(c))>=y&&
          Math.abs(p.getX(a)-centre)<radius&&Math.abs(p.getZ(a)-z)<radius)hit=true
      }
      assert(hit,item.name+' lost structure at '+y.toFixed(2)+' m')
    }
  }
  if(item.name==='farm • near'){
    for(const x of [-12.285,3.445])supports(8.58,8.87,x,.6,-6.96)
  }
  if(item.name.startsWith('gudhjem ')){
    supports(9.4,11.86,9.21,.85)
    supports(12.81,21.8,-8.865,2.1)
  }
  if(item.name.startsWith('nicolai '))supports(19.8,35.61,-17.041,4.76)
  if(item.name.endsWith('Sails')){
    assert(b.min.x< -9&&b.min.y< -9&&b.max.x>9&&b.max.y>9,item.name+' incomplete sail span')
  }
}
const camera=new T.PerspectiveCamera(54,16/9,.06,3100)
const visible=()=>world.group.children.filter(o=>o.visible)
function check(x,z,name,distanceScale=1,seconds=0) {
  camera.position.set(x,5,z)
  camera.lookAt(x,4,0)
  world.update(camera,seconds,distanceScale)
  if(!name)return assert.equal(visible().length,0)
  const item=meshByName.get(name)
  assert(item?.visible,name+' absent')
  assert.equal(item.count,1)
  assert.equal(visible().length,name.startsWith('aarsdale ')||name.startsWith('mill ')?2:1)
}
for(const {name,x} of placements) {
  const a=meshByName.get(name+' • near')
  const b=meshByName.get(name+' • far')
  if(/^house\d/.test(name)){
    assert(a.geometry.index.count<24000,name+' exceeds the street budget')
    assert(b.geometry.index.count<1200,name+' exceeds the distant budget')
  }
  check(x,28,name+' • near')
  check(x,340,name+' • far')
  check(x,340,null,.15)
  check(x,1350,null)
  if(['aarsdale','mill','cutter','sailboat'].includes(name)){
    const object=meshByName.get(name+' • near'+(['aarsdale','mill'].includes(name)?'Sails':''))
    check(x,28,name+' • near',1,1)
    const earlier=object.instanceMatrix.array.slice()
    check(x,28,name+' • near',1,2)
    assert.notDeepEqual(object.instanceMatrix.array,earlier,name+' animation')
  }
}
world.dispose()
world.dispose()
assert.equal(world.group.children.length,0)
console.log(names.length+' GLBs, '+meshByName.size+' meshes, '+maps.size+' shared maps')
console.log((fileBytes/1048576).toFixed(2)+' MiB on disk, '+(expanded/1048576).toFixed(2)+' MiB decoded geometry')
console.log('LOD switching, visibility, moving parts and cleanup passed.')


// Exercise the moving neighbourhood separately from the isolated asset test.
// Repeat a busy approach where only the visible subset should enter the batches.
const district=[]
for(let j=0;j<90;j++)for(let i=0;i<80;i++){
  const id=i+80*j
  district.push({name:'house'+(1+id%6),x:16*i,z:18*j,y:0,tint:id%2?0xaaccee:0xffffff})
}
const town=await loadArchitecture(district)
assert.equal(town.group.children.length,12)
let high=0,low=Infinity
const seen=new Set()
const frames=300
const before=performance.now()
for(let i=0;i<frames;i++){
  const x=500+100*Math.sin(.1*i),z=18*i*.21+90
  camera.position.set(x,2,z)
  camera.lookAt(x+38*Math.cos(.047*i),0,z+137)
  town.update(camera,i/60,.72)
  seen.clear()
  for(const item of town.group.children){
    assert.equal(item.visible,item.count>0)
    for(let k=0;k<item.count;k++){
      const m=item.instanceMatrix.array
      const id=m[16*k+12]/16+m[16*k+14]/18*80
      assert.equal(item.name.split(' ')[0],district[id].name)
      assert(!seen.has(id),'same instance visible in two LODs')
      seen.add(id)
    }
  }
  high=Math.max(high,seen.size)
  low=Math.min(low,seen.size)
}
const timed=performance.now()-before
assert(low>0&&high<500,'unexpected visible counts '+low+'–'+high)
const versions=()=>town.group.children.map(o=>[o.instanceMatrix.version,o.instanceColor.version])
const was=versions()
town.update(camera,10,.72)
assert.deepEqual(versions(),was,'unchanged static buffers dirtied')
town.dispose()
console.log('Mixed town test with '+district.length+' placements in '+frames+' frames, '+low+'–'+high+' visible, '+(timed/frames).toFixed(3)+'ms/frame including assertions')

