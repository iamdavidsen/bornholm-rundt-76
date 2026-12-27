import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeStone,type Exposure} from '../src/render/cliff'
import {bankLimit,meadowTile} from '../src/render/meadow'
import {shapeShore} from '../src/world/shore'
import {PITCH,STRIDE} from '../src/world/terrain'
import {world} from './world'
import {makeTowns} from '../src/world/towns'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {dockPoint,makeHarbours} from '../src/world/harbours'
import {makeUplands} from '../src/world/uplands'
import {makeNorth} from '../src/world/north'
import {makeFarmsteads} from '../src/world/farmsteads'
import {shapeBeaches} from '../src/world/beach'
import {Obstacles} from '../src/world/obstacles'

const {network:net,island,events}=world(),solid=new Obstacles()
const towns=makeTowns(island,net,solid),geology=makeGeology(island,net,solid),flora=makeFlora(island,net,solid)
const ports=makeHarbours(island,net,towns,solid,flora,geology)
makeUplands(island,net,solid,flora,geology)
makeNorth(island,net,towns,solid,flora,geology)
makeFarmsteads(island,net,towns,solid,flora,geology)
shapeBeaches(island,net)

const reference=island.elevation.slice(),before=geology.slice()
shapeShore(island,net,solid,flora,geology)
const ledges=geology.slice(before.length)
function unchanged({x,z}:{x:number,z:number}){
  assert.equal(island.height(x,z),island.value(reference,x,z)*.005)
}

test('Svaneke granite now rolls into the Baltic without a 4 m dry/wet step or square meadow cards',()=>{
  const drop=(h:Int16Array)=>(island.value(h,7964,4876)-island.value(h,7966,4876))*.005
  assert(drop(reference)>3.7)
  assert(drop(island.elevation)<.5*drop(reference))
  assert(ledges.some(o=>(o.x-7964)**2+(o.z-4876)**2<32))
  const shelf=meadowTile(island,solid,497,304)
  assert(shelf.bank.length>0&&shelf.bank.length/16<bankLimit)
  for(const g of shelf.groups)assert.equal(g.length,0)
})

test('relaxation affects only unpaved rock and water at an exposed coast',()=>{
  let edits=0
  for(let k=0;k<reference.length;k++){
    const y=island.elevation[k]
    if(y===reference[k])continue
    ++edits
    const type=island.cover[k]
    assert(type===0||type===5)
    assert.equal(y>0,reference[k]>0)
    assert(Math.min(island.road[k],island.dirt[k])>=113)
    const x=k%STRIDE*PITCH,z=Math.floor(k/STRIDE)*PITCH
    assert(z<7090&&!(x<2500&&z>6270))
    assert.equal(island.waterline(x,z),0)
  }
  assert(edits>1000&&edits<50000)
})

test('roads, races, piers, stems and breakable boulder roots do not move',()=>{
  for(const r of net.roads)r.line.forEach(unchanged)
  for(const r of events)r.line.forEach(unchanged)
  for(const port of ports.shore){
    for(const w of port.works)for(let u=0;u<=w.length;u++)for(const v of [-.5,0,.5]){
      unchanged(dockPoint(w,u,w.width*v))
    }
    port.ashore.forEach(unchanged)
    port.moored.forEach(unchanged)
  }
  for(const cl of flora.values())cl.items.forEach(unchanged)
  for(const p of before)if(p.index>=2&&p.index<=5)unchanged(p)
})

// The scans duplicate positions at hard normals and UV seams. Weld those
// before looking for outside edges on each of the three detail levels.
function skirt({vertices:v,indices}:Exposure){
  const pos=new Map<string,number>(),ids:number[]=[]
  for(let i=0;i<v.length;i+=6){
    const key=v.subarray(i,i+3).join('/')
    if(!pos.has(key))pos.set(key,i/6)
    ids.push(pos.get(key)!)
  }
  let high=0
  for(const faces of indices){
    const boundary=new Map<number,number>()
    for(let k=0;k<faces.length;k+=3)for(let j=0;j<3;j++){
      const a=ids[faces[k+j]],b=ids[faces[k+(j+1)%3]]
      const key=Math.min(a,b)*65536+Math.max(a,b)
      if(!boundary.delete(key))boundary.set(key,Math.max(v[6*a+1],v[6*b+1]))
    }
    for(const level of boundary.values())high=Math.max(high,level)
  }
  return high
}

test('skerries stay below playable rock and their open edges stay submerged across three LODs',async()=>{
  const data=gunzipSync(readFileSync(new URL('../public/world/stone.bin.gz',import.meta.url)))
  const {scans}=await decodeStone(Uint8Array.from(data).buffer)
  const open=scans.slice(0,2).map(skirt)
  assert(ledges.length>100&&ledges.length<1500)
  assert.deepEqual(new Set(ledges.map(p=>p.index)),new Set([0,1]))
  for(const p of ledges){
    assert(island.height(p.x,p.z)<0)
    assert(p.y+open[p.index]*p.h<0)
    assert(island.shoulder(p.x,p.z)>5)
    // Raised splinters can project from the steep wall below a terrace,
    // but no phantom rocks may protrude onto the flatter driving shelf.
    const v=scans[p.index].vertices,c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    for(let k=0;k<v.length;k+=6){
      const y=p.y+v[k+1]*p.h
      if(y<.73)continue
      const x=p.x+c*v[k]*p.w+s*v[k+2]*p.d,z=p.z-s*v[k]*p.w+c*v[k+2]*p.d
      const h=island.height(x,z)
      if(h<.52||h>y-.21)continue
      const dx=island.height(x+.5,z)-island.height(x-.5,z)
      const dz=island.height(x,z+.5)-island.height(x,z-.5)
      assert(Math.hypot(dx,dz)>.58)
    }
  }
})
