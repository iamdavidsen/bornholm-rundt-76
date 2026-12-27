import {world} from '../../tests/world'
import {angle,distance} from '../../src/math'
import {sample} from '../../src/race/line'
import {makeTowns,urban} from '../../src/world/towns'
import {makeGeology} from '../../src/world/geology'
import {Car} from '../../src/drive/physics'
import {makeFlora} from '../../src/world/flora'
import {Obstacles} from '../../src/world/obstacles'
import {surveyRoadside} from '../../src/render/roadside'
import assert from 'node:assert/strict'
const {network:net,island,events}=world()
const obs=new Obstacles()
makeTowns(island,net,obs)
makeGeology(island,net,obs)
makeFlora(island,net,obs)
const report=process.argv.includes('--report')
const before=obs.count
console.time('Road survey')
const plan=surveyRoadside(island,net,obs)
console.timeEnd('Road survey')
const junctions=[...net.graph].filter(([,links])=>links.length>=3).map(([k])=>({x:net.data.nodes[k][0],z:net.data.nodes[k][1]}))
const car=new Car()
let swept=0,total=0,maxGrade=0,minGap=Infinity,minJunction=Infinity,minEvent=Infinity
for(const strip of plan.strips)if(strip.kind==='rail'){
  const ns=strip.nodes
  assert(ns[0].dip===1&&ns.at(-1)!.dip===1)
  for(const [i,p] of ns.entries()){
    if(!i)continue
    const a=ns[i-1]
    total++
    const d=distance(p,a)
    maxGrade=Math.max(maxGrade,Math.abs(a.y-p.y)/d)
    const collider=obs.at((p.x+a.x)/2,(p.z+a.z)/2)
    assert.equal(collider?.kind,'rail')
    assert(island.height(a.x,a.z)===a.y&&island.height(p.x,p.z)===p.y)
    if(!a.dip&&!p.dip){
      const h=Math.atan2(p.x-a.x,a.z-p.z),dx=p.side*Math.cos(h),dz=p.side*Math.sin(h)
      const px=(p.x+a.x)/2,pz=(p.z+a.z)/2
      // Drive each full-height span once just clear of the rail and once
      // sliding into it at 3 m/s laterally. All impacts must push roadwards.
      car.reset(px-1.42*dx,pz-1.42*dz,h,island.ground,26)
      assert.equal(obs.solve(car),0)
      const x=px-.87*dx,z=pz-.87*dz
      car.reset(x,z,h,island.ground,26)
      car.vx+=3*dx;car.vz+=3*dz
      assert(obs.solve(car)>0)
      assert((car.x-x)*dx+(car.z-z)*dz<0)
      swept++
      const land=island.land(p.x+p.side*Math.cos(p.h)*7,p.z+p.side*Math.sin(p.h)*7)
      assert(!['wheat','grain','pasture'].includes(land))
    }
    for(let k=0;k<=8;k++){
      const x=a.x+(p.x-a.x)*k/8,z=a.z+(p.z-a.z)*k/8
      assert.equal(urban(x,z),0)
      assert(island.shoulder(x,z)>1.01)
      assert.equal(obs.at(x,z)?.kind,'rail')
      minGap=Math.min(minGap,island.shoulder(x,z))
      for(const q of junctions)minJunction=Math.min(minJunction,distance({x,z},q))
      for(const e of events)minEvent=Math.min(minEvent,distance({x,z},e.marker))
    }
  }
}
assert.equal(obs.count-before,total)
assert(minJunction>26)
assert(minEvent>16)
for(const s of plan.boards)assert(island.shoulder(s.x,s.z)>s.w/2+.92)
console.log({total,swept,minGap,minJunction,minEvent,maxGrade})
let bad=0
for(const sign of plan.boards)if(sign.kind==='turn'){
  const r=net.roads[sign.road],start=sample(r.line,sign.s)
  const target=net.towns.find(t=>t.name===sign.name)!
  const path=net.navigate(start,target),s=sign.side>0?r.length-sign.s:sign.s
  const p=sample(path,s-11),q=sample(path,s+11)
  const turn=angle(q.heading-p.heading)
  if(sign.arrow!==Math.sign(turn)||Math.abs(turn)<.4){
    console.log('GPS mismatch',r.id,sign.name,turn.toFixed(2),sign.arrow)
    bad++
  }
}
assert.equal(bad,0)
console.log('GPS mismatches',bad)
for(const kind of ['rail','wire','fence']){
  const rows=plan.strips.filter(s=>s.kind===kind)
  console.log(kind,rows.length,'length',rows.reduce((t,s)=>t+s.nodes.at(-1)!.s-s.nodes[0].s,0).toFixed())
  if(!report)continue
  const best=rows.toSorted((a,b)=>b.nodes.length-a.nodes.length).slice(0,6)
  console.log(best.map(s=>[s.nodes[0].road,s.nodes[0].side,s.nodes[0].s.toFixed(),s.nodes.at(-1)!.s.toFixed()]))
}
console.log('posts',plan.posts.length)
for(const kind of ['town','turn','bend']){
  const signs=plan.boards.filter(s=>s.kind===kind)
  console.log(kind,signs.length,report?signs.map(s=>s.road+':'+s.s.toFixed()+(s.side>0?'+':'-')+s.name+(s.arrow>0?'→':s.arrow<0?'←':'')).join(' '):'')
}

if(report){
  const slopeRefs:Record<string,{length:number,flat:number,localField:number,example:string}>={}
  for(const strip of plan.strips)if(strip.kind==='rail'){
    for(const p of strip.nodes.slice(1)){
      const sample=(d:number)=>({x:p.x+d*Math.cos(p.h)*p.side,z:p.z+d*Math.sin(p.h)*p.side})
      const land=(d:number)=>{const a=sample(d);return island.land(a.x,a.z)}
      const rise=(d:number)=>{const a=sample(d);return p.y-island.height(a.x,a.z)}
      const block=[land(6),land(15),land(26)].join('/')
      const r=slopeRefs[block]??={length:0,flat:0,localField:0,example:''}
      if(rise(16)<2.2&&rise(26)<4.0)r.flat+=4
      if(['wheat','grain','pasture'].includes(land(7)))r.localField+=4
      r.length+=4
      if(!r.example)r.example=p.road+' '+p.s
    }
  }
  console.table(Object.fromEntries(Object.entries(slopeRefs).sort((a,b)=>b[1].length-a[1].length).slice(0,25)))
}
