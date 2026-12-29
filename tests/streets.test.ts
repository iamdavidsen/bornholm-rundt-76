import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {world} from './world'
import {architectureSize} from '../src/render/architecture'
import {promenade} from '../src/render/promenade'
import {commerce} from '../src/world/frontages'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {distance} from '../src/math'

const {island,network}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)

test('individual trades do not repeat across a street or around its next corner',()=>{
  const shops=towns.plots.filter(p=>commerce.has(p.frontage??p.name))
  assert(shops.length>180)
  assert.deepEqual(new Set(shops.map(p=>p.frontage??p.name)),commerce)
  for(const p of shops)for(const q of shops){
    if(q===p||(p.frontage??p.name)!==(q.frontage??q.name))continue
    assert(distance(p,q)>=116)
  }
})

test('four market streets open onto paved forecourts clear of the race lanes',()=>{
  const recessed=towns.plots.filter(p=>p.setback)
  for(const [x,z] of [[789,5711],[7788,4850],[4991,2708],[7582,6782]]){
    assert(recessed.some(p=>distance(p,{x,z})<30))
  }
  for(const p of recessed){
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    const o=solid.at(p.x,p.z)
    assert(o&&o.x===p.x&&o.z===p.z)
    assert(Math.abs(o.top-o.y-architectureSize[p.frontage??p.name][2]*p.scale)<.001)
    for(const u of [-.5,0,.5])for(const v of [-.5,.5]){
      const x=p.x+u*c*p.width+v*s*p.depth,z=p.z-u*s*p.width+v*c*p.depth
      assert(island.shoulder(x,z)>1.9)
    }
    const v=p.depth*.5+p.setback!*.5
    assert.equal(island.land(p.x+s*v,p.z+c*v),'town')
  }
})

test('market fixtures are moveable, off the course and separate from masonry',()=>{
  const street=solid.furniture
  const previous=street.add
  let loose=0
  street.add=function(...args){
    const [kind,x,,z]=args
    if(kind==='bench'&&towns.plots.some(p=>p.setback&&distance(p,{x,z})<22)){
      assert(island.shoulder(x,z)>1.2)
      assert(!solid.at(x,z,.1))
      loose++
    }
    return previous.apply(this,args)
  }
  try{
    const count=solid.count
    promenade(island,network,towns,solid)
    assert.equal(solid.count,count)
    assert(loose>10)
  }finally{street.add=previous}
})
