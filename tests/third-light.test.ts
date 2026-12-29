import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {exportCareer,readCareer} from '../src/careerFile'
import {distance} from '../src/math'
import {Career} from '../src/profile'
import {VEHICLES} from '../src/render/vehicles'
import {Airspace,flightLead} from '../src/race/airspace'
import {makeEvents,thirdLight,type Event} from '../src/race/events'
import {sample} from '../src/race/line'
import {entryList} from '../src/race/session'
import {SkyReplay} from '../src/race/skyReplay'
import {lightPlan} from '../src/race/thirdLight'
import {PerspectiveCamera,Vector3} from 'three/webgpu'
import {SkyDirector} from '../src/render/skyDirector'
import {world} from './world'

const {network,island,events}=world()
const race:Event={...makeEvents(network,[thirdLight])[0],special:{kind:'eclipse'}}
const plan=lightPlan(race.line,island)
function driver(s:number,v:number){
  const pos=sample(race.line,s,1.75)
  return {...pos,y:island.height(pos.x,pos.z),vx:v*Math.sin(pos.heading),vz:-v*Math.cos(pos.heading)}
}

test('A separate exhibition over the Vang ridge keeps both film leads on the grid',()=>{
  assert.equal(events.length,19)
  assert.ok(!events.some(e=>e.id===thirdLight.id))
  assert.ok(Math.abs(race.length-4708)<1)
  assert.equal(race.gates.length,21)
  assert.ok(race.line.every(p=>p.surface==='asphalt'))
  assert.deepEqual(entryList(race,0),[1,4,0])
  assert.deepEqual(entryList(race,1),[0,6,1])
  for(const car of VEHICLES){
    const ids=entryList(race,car.id)
    assert.equal(new Set(ids).size,race.field)
    assert.equal(ids[2],car.id)
    assert.ok(ids.includes(0)&&ids.includes(1))
  }
})

test('Third Light awards one first win per chassis, independently of Runway 29 and the calendar',()=>{
  const store=new Map<string,string>()
  const c=new Career({getItem:key=>store.get(key)??null,setItem:(key,v)=>store.set(key,v)})
  const drive={events,places:[]},before=JSON.parse(exportCareer(c.data))
  delete before.career.eclipse
  assert.deepEqual(readCareer(JSON.stringify(before),drive).eclipse,{})
  const cash=c.data.cash
  assert.equal(c.record(race,3,155).bonus,0)
  assert.equal(c.record(race,2,149).bonus,0)
  assert.equal(c.prize(race).total,8200)
  assert.equal(c.record(race,1,141).total,8200)
  c.data.current=4
  c.options.difficulty=2
  assert.equal(c.record(race,1,127).bonus,0)
  assert.throws(()=>c.record(race,4,125))
  c.data.visited.push('eclipse')
  const file=exportCareer(c.data),loaded=readCareer(file,drive)
  assert.equal(loaded.cash,cash+loaded.total)
  assert.deepEqual(loaded.eclipse,{gt:{best:127,medal:3}})
  assert.deepEqual(loaded.records,{})
  assert.deepEqual(loaded.mako,{})
  for(const value of [false,null,[],{gt:{best:1,medal:5}},{rs:{best:120,medal:1}}]){
    before.career.eclipse=value
    assert.throws(()=>readCareer(JSON.stringify(before),drive))
  }
})

const signatures=['awaken','cross','collapse']
for(const [v,hz] of [[27,20],[45,60],[64,30]]){
  test(`Three encounters and two runway arrivals at ${v} m/s, ${hz} Hz, including recorded flight`,()=>{
    const a=new Airspace(island),tape=new SkyReplay(island),cues:string[]=[],seen:string[]=[]
    const closest=[Infinity,Infinity],jets=[false,false]
    let ship=0,flash=0
    const step=1/hz
    for(let i=0;i<240*hz;i++){
      const t=i/hz-3.19
      const s=3+Math.max(0,t)*v
      const car=driver(s,t<0?0:v)
      a.cues.length=0
      a.advance(step,flightLead(car,race.line,s),2,plan,s)
      tape.record(t,a)
      for(const q of a.cues)if(signatures.includes(q.kind)){
        cues.push(q.kind)
        if(q.kind==='cross'){
          ship=t
          assert.ok(distance(q,sample(race.line,2010))<4)
          assert.ok(q.y-island.height(q.x,q.z)>100)
          assert.ok(s>1870&&s<2070)
        }
        if(q.kind==='collapse'){
          flash=t+1.55
          assert.ok(Math.abs(race.length-s-132)<4)
        }
      }
      for(let j=0;j<2;j++){
        const f=a.aircraft[6+j]
        if(f.phase==='launch')jets[j]=true
        if(a.gate.finale&&f.active)closest[j]=Math.min(closest[j],distance(f,plan.final[j].mark))
      }
      if(s>race.length)break
    }
    assert.deepEqual(cues,signatures)
    assert.deepEqual(jets,[true,true])
    assert.ok(Math.max(...closest)<24,JSON.stringify(closest))
    assert.ok(a.stats.rockets>0&&a.stats.killed>0&&a.stats.breaches>1)
    assert.ok(tape.start< -3)
    for(let t=tape.start;t<tape.end;t+=.08){
      const f=tape.sample(t,false)!
      for(const q of f.cues)if(signatures.includes(q.kind))seen.push(q.kind)
    }
    assert.deepEqual(seen,signatures)
    const ring=tape.sample(flash,true)!
    assert.ok(ring.gate.finale&&ring.gate.closing&&ring.gate.radius<.02)
    assert.ok(Math.abs(ring.gate.age-1.55)<.12&&Math.abs(ring.gate.showcase-.536)<.001)
    assert.equal(ring.cues.length,0)
    const anvil=tape.sample(ship,true)!.aircraft[14]
    assert.ok(anvil.active&&anvil.size>.99&&distance(anvil,sample(race.line,2010))<10)
    const lens=new PerspectiveCamera(45,16/9,.2,3300)
    const director=new SkyDirector(lens,island)
    for(const [t,name] of [[-1.6,'The Eclipse'],[ship-1.6,'Anvil'],[flash,'The Eclipse']] as const){
      const scene=tape.sample(t,true)!
      assert.ok(director.shoot(scene,0,true,'director'))
      assert.equal(director.label,name)
      const focus=name==='Anvil'?scene.aircraft[14]:scene.gate
      const center=new Vector3(focus.x,focus.y,focus.z).project(lens)
      assert.ok(Math.abs(center.x)<.55&&Math.abs(center.y)<.55&&center.z<1)
    }
    a.advance(step,driver(race.length,0),2)
    assert.equal(a.gate.showcase,0)
    assert.ok(!a.gate.finale)
  })
}

test('Reduced air settings stay free of combat. Stopping on the grid cannot pull the sky forward.',()=>{
  const a=new Airspace(island),car=driver(3,0)
  for(const mode of [0,1] as const){
    a.advance(.05,car,mode,plan,3)
    assert.equal(a.gate.showcase,0)
    assert.ok(a.cues.length===0&&!a.aircraft.some(f=>f.active&&f.alien))
  }
  for(let i=0;i<900;i++)a.advance(1/30,car,2,plan,3)
  assert.equal(a.aircraft[14].active,false)
  assert.ok(!a.gate.finale&&!a.cues.some(q=>q.kind==='cross'||q.kind==='collapse'))
})

test('Joining late and parking after the finale both return the fleet to combat',()=>{
  const a=new Airspace(island)
  const speed=56
  let s=1910
  a.advance(.05,driver(s,speed),1,plan,s)
  for(let i=0;i<300;i++){
    s+=speed/20
    a.advance(.05,driver(s,speed),2,plan,s)
  }
  assert.ok(a.aircraft[14].epoch>0)
  assert.ok(!a.cues.some(q=>q.kind==='cross'))
  s=race.length-88
  const p=driver(s,0)
  a.advance(.05,p,2,plan,s)
  assert.ok(a.gate.radius<.01&&!a.gate.closing)
  for(let i=0;i<90;i++)a.advance(.05,p,2,plan,s)
  assert.ok(a.gate.closing&&a.gate.finale)
  const serial=a.gate.serial,spawn=a.aircraft[14].epoch
  assert.ok(a.cues.some(q=>q.kind==='collapse'))
  // A queued alien cannot use a collapsing ring.
  a.aircraft[14].phase='hangar';a.aircraft[14].respawn=a.time
  let endings=0
  for(let i=0;i<650;i++){
    endings+=a.cues.filter(q=>q.kind==='collapse').length
    a.cues.length=0
    a.advance(.05,p,2,plan,s)
  }
  assert.ok(a.gate.serial>serial&&!a.gate.finale&&!a.gate.showcase)
  assert.ok(a.aircraft[14].epoch>spawn)
  assert.equal(endings,1)
})
