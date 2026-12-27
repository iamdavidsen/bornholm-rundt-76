import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Car,wetGrip} from '../src/drive/physics'
import {sprayOnGlass,surfaceMix} from '../src/audio/driving'
import {fresh,restore} from '../src/profile'
import {pacePlan} from '../src/race/pace'
import type {RouteSample} from '../src/race/line'

test('after-rain can be selected independently of the light, older saves stay dry',()=>{
  const data=fresh()
  assert.equal(data.options.wet,false)
  assert.equal(restore('{"options":{"light":1}}').options.wet,false)
  data.options.light=2
  data.options.wet=true
  assert.deepEqual(restore(JSON.stringify(data)),data)
  assert.equal(restore('{"options":{"wet":"false"}}').options.wet,false)
})

test('spray hiss follows wheel contacts, opposing traffic and clear air leave the glass dry',()=>{
  const player=new Car(),lead=new Car()
  assert.equal(surfaceMix(lead).water,0)
  lead.wheels[0].wet=true
  assert.equal(surfaceMix(lead).water,.25)
  assert.ok(surfaceMix(lead).waterPan<-.53)
  for(const w of lead.wheels)w.wet=true
  assert.equal(surfaceMix(lead).waterPan,0)
  lead.z=-5;lead.speed=30;lead.vz=-30
  const road=[player,lead]
  const close=sprayOnGlass(player,road)
  assert.ok(close>.9)
  lead.z=-15
  const distant=sprayOnGlass(player,road)
  assert.ok(distant>0&&distant<close)
  lead.x=5
  assert.equal(sprayOnGlass(player,road),0)
  lead.x=0;lead.vz=30
  assert.equal(sprayOnGlass(player,road),0)
  lead.vz=-30;lead.grounded=false
  assert.equal(sprayOnGlass(player,road),0)
  lead.grounded=true
  for(const w of lead.wheels)w.grounded=false
  assert.equal(sprayOnGlass(player,road),0)
  assert.equal(surfaceMix(lead).water,0)
})

test('the colour chevrons, GPS and bend targets share a surface-specific weather profile',()=>{
  const road:RouteSample[]=Array.from({length:201},(_,i)=>{
    const theta=Math.max(0,i-120)/36
    return {x:36*(1-Math.cos(theta)),z:-Math.min(120,i)-36*Math.sin(theta),
      width:8,s:i,surface:'asphalt'}
  })
  const dry=pacePlan(road),wet=pacePlan(road,true)
  assert.equal(pacePlan(road),dry)
  assert.equal(pacePlan(road,true),wet)
  assert.notEqual(wet,dry)
  assert.ok(wet.limit(45)<dry.limit(45))
  assert.ok(Math.abs((wet.limit(140)/dry.limit(140))**2-wetGrip.asphalt)<1e-4)
  const beach=road.map(p=>({...p,offRoad:'sand' as const}))
  assert.equal(pacePlan(beach,true).limit(140),pacePlan(beach).limit(140))
})
