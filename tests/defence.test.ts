import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {createPatrols,patrolDistance,poseOn,suspension} from '../src/world/defence'
import {angle,distSq} from '../src/math'
import {events,island,net,obstacles} from './defence-terrain'
import {fieldClearings} from '../src/world/clearings'

const before=obstacles.count
const patrols=createPatrols({island,net,events,obstacles})

test('Svaneke opens on three distinctive vehicles with active field formations across Bornholm',()=>{
  const entry=events[0].marker
  const nearby=patrols.filter(p=>distSq(entry,p)<90**2)
  assert.deepEqual(new Set(nearby.flatMap(p=>p.units)),new Set(['tank','aaa','sam']))
  assert.ok(patrols.length>=36)
  const town=net.towns.find(t=>t.name==='Østermarie')!
  assert.ok(patrols.some(p=>distSq(p,town)<520**2))
  assert.equal(obstacles.count,before)
})

test('full patrol paths avoid road surfaces, race routes, buildings, trees and water',()=>{
  const reserved=fieldClearings(net)
  let roughest=0
  for(const row of patrols){
    const steps=Math.ceil(row.span)
    let previous=poseOn(row.path,0)
    for(let i=1;i<=steps;i++){
      const p=poseOn(row.path,i*row.span/steps)
      const {x,z,heading:h}=p
      assert.equal(obstacles.at(x,z,2.1),undefined)
      assert.ok(island.shoulder(x,z)>3.6)
      assert.ok(island.height(x,z)>island.waterline(x,z)+.9&&!reserved(x,z))
      assert.ok(distSq(previous,p)<1.001)
      if(row.path[4])assert.ok(Math.abs(angle(h-previous.heading))<.08)
      const fit=suspension(island,p,'tank')
      const a=Math.sin(h),b=Math.cos(h)
      for(const side of [-1.52,1.52])for(const d of [-2.95,0,2.95]){
        const y=island.height(x+b*side+a*d,z+a*side-b*d)
        const error=Math.abs(fit.y+Math.tan(fit.pitch)*d+Math.tan(fit.roll)*side-y)
        roughest=Math.max(roughest,error)
      }
      previous=p
    }
  }
  assert.ok(roughest<.34,'largest suspension displacement '+roughest)
})

test('tracked columns stay separated through bends, gentle stops and reversals',()=>{
  for(const row of patrols)for(let tick=0;tick<600;tick++){
    const t=tick*.27
    const points=row.units.map((_,j)=>poseOn(row.path,patrolDistance(row,j,t)))
    for(let j=1;j<points.length;j++)for(let k=0;k<j;k++){
      assert.ok(distSq(points[j],points[k])>12**2)
    }
  }
})

test('both film-derived LODs and all articulated parts have complete compressed data',()=>{
  const bytes=readFileSync(new URL('../public/defence/patrol.bin.gz',import.meta.url))
  assert.ok(bytes.byteLength<2.5*1024*1024)
  const data=gunzipSync(bytes),length=data.readUInt32LE(0)
  const {parts,quant}=JSON.parse(data.toString('utf8',4,length+4))
  assert.equal(quant,5000)
  for(const key of ['cab','tyre','sam','hull','az','el','array','heavy','bore']){
    assert.ok(parts[key][1]>parts[key+'Lo'][1])
  }
  for(const key of ['hub','shoe',...Object.keys(parts)]){
    const [byte,n,count]=parts[key]
    assert.ok(n>0&&count%3===0)
    const start=4+length+byte+12*n,step=n<65536?2:4
    for(let i=0;i<count;i++){
      const v=data.readUIntLE(start+i*step,step)
      assert.ok(v<n)
    }
  }
})
