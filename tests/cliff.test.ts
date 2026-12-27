import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {world} from './world'
import {decodeStone} from '../src/render/cliff'
import {makeGeology} from '../src/world/geology'
import {makeTowns} from '../src/world/towns'
import {Obstacles} from '../src/world/obstacles'
import {sample} from '../src/race/line'

const {network,island}=world()
const solid=new Obstacles()
makeTowns(island,network,solid)
const heights=network.roads.map(road=>road.line.map(p=>island.height(p.x,p.z)))
const stones=makeGeology(island,network,solid)
const packed=readFileSync(new URL('../public/world/stone.bin.gz',import.meta.url))
const {scans,faces,roots}=await decodeStone(Uint8Array.from(gunzipSync(packed)).buffer)

test('granite leaves every road clear and its longitudinal profile unchanged',()=>{
  // Query rocks in isolation so a rail or building encountered first
  // cannot mask an overlapping stone in the broad phase.
  const rocks=new Obstacles()
  for(const [key,items] of solid.bins){
    const subset=items.filter(o=>o.kind==='rock')
    if(subset.length)rocks.bins.set(key,subset)
  }
  assert.ok(rocks.bins.size>0)
  for(const [j,road] of network.roads.entries()){
    for(const [i,p] of road.line.entries())assert.equal(island.height(p.x,p.z),heights[j][i])
    for(let s=0;s<road.length;s++){
      const p=sample(road.line,s)
      if(rocks.at(p.x,p.z,p.width/2))assert.fail('Rock on '+road.name+' at '+s+' m')
    }
  }
  let clearance=Infinity
  for(const {vertices:v} of faces){
    for(let i=0;i<v.length;i+=6){
      const x=v[i],y=v[i+1],z=v[i+2]
      if(y>island.height(x,z))clearance=Math.min(clearance,island.shoulder(x,z))
    }
  }
  assert.ok(clearance>2.9,'an exposed face encroaches on a verge')
})

test('shore scans, fieldstones and chipped stone sit in the earth or sea at all levels',()=>{
  const used=scans.map(s=>s.indices.map(i=>[...new Set(i)]))
  for(const stone of stones){
    const {index,x,y,z,yaw,w,h,d}=stone
    const v=scans[index].vertices,c=Math.cos(yaw),s=Math.sin(yaw)
    for(const ids of used[index]){
      let seated=false
      for(const i of ids){
        const dx=v[6*i]*w,dz=v[6*i+2]*d
        const a=x+c*dx+s*dz,b=z-s*dx+c*dz
        if(y+h*v[6*i+1]<=Math.max(0,island.height(a,b)))seated=true
        else if(island.shoulder(a,b)<1)assert.fail('Exposed stone on the roadway')
      }
      assert.ok(seated,'Unsupported stone at '+x+', '+z)
    }
  }
})

/** Every visible boundary must have a matching neighbour at every detail
 * level, including when the two sections on either side switch separately. */
test('the shell has no unpaired exposed borders or cracks between levels',()=>{
  const joins=new Map<string,number[]>()
  function label(v:Float32Array,i:number){return v[i]+'/'+v[i+1]+'/'+v[i+2]}
  for(const [id,{vertices:v,indices}] of faces.entries()){
    for(const [level,ix] of indices.entries()){
      const boundary=new Set<number>()
      function edge(a:number,b:number){
        const key=Math.min(a,b)*65536+Math.max(a,b)
        if(!boundary.delete(key))boundary.add(key)
      }
      for(let i=0;i<ix.length;i+=3){
        edge(ix[i],ix[i+1]);edge(ix[i+1],ix[i+2]);edge(ix[i+2],ix[i])
      }
      for(const key of boundary){
        const a=(key>>>16)*6,b=(key&65535)*6
        let exposed=false
        for(let t=0;t<=1;t+=.25){
          const x=v[a]*(1-t)+v[b]*t,y=v[a+1]*(1-t)+v[b+1]*t,z=v[a+2]*(1-t)+v[b+2]*t
          if(y>Math.max(0,island.height(x,z))+.05)exposed=true
        }
        if(!exposed)continue
        const k=[label(v,a),label(v,b)].sort().join(',')
        const owners=joins.get(k)??[]
        // Two pairs of indices in this section can encode the same edge
        // after quantization. Weld those on the shared lattice first.
        if(owners.at(-1)===id*3+level)owners.pop()
        else owners.push(id*3+level)
        joins.set(k,owners)
      }
    }
  }
  assert.ok(joins.size>0)
  for(const [edge,owners] of joins){
    if(!owners.length)continue
    assert.equal(owners.length,6,'Unmatched ledge '+edge)
    assert.equal(new Set(owners).size,6,'Duplicate boundary '+edge)
    assert.equal(new Set(owners.map(n=>Math.floor(n/3))).size,2,'Section mismatch '+edge)
  }
})

test('grass and scrub roots stay on the same vertex after simplification',()=>{
  const key=(a:Float32Array,i:number)=>Math.round(a[i]*512)+'/'+Math.round(a[i+1]*512)+'/'+Math.round(a[i+2]*512)
  assert.ok(roots.length>0)
  for(let level=0;level<3;level++){
    const missing=new Set<string>()
    for(let i=0;i<roots.length;i+=4)missing.add(key(roots,i))
    for(const {vertices:v,indices} of faces){
      for(const i of new Set(indices[level]))missing.delete(key(v,i*6))
    }
    assert.equal(missing.size,0,'Detached roots at level '+level)
  }
})
