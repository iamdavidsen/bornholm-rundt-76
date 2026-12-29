import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {PerspectiveCamera,Vector3} from 'three/webgpu'
import {exportCareer,readCareer} from '../src/careerFile'
import {Car} from '../src/drive/physics'
import {Career,restore,showroom} from '../src/profile'
import {makoEvent} from '../src/race/mako'
import {MakoFlight,makoPlan} from '../src/race/makoFlight'
import {MakoFinish} from '../src/render/makoFinish'
import {MakoFrame} from '../src/render/makoFrame'
import {VEHICLES} from '../src/render/vehicles'
import {world} from './world'

const {network,island,events}=world(),route=makoEvent(network)
function career(){
  const data=new Map<string,string>()
  const store={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v)}
  return {c:new Career(store),store}
}

test('Jet rewards distinguish one car from another, never the paint, and protect the best win',()=>{
  const {c,store}=career()
  const cash=c.data.cash
  const lose=c.record(route,2,86.4)
  assert.deepEqual(c.data.mako.gt,{best:86.4,medal:0})
  assert.equal(lose.base,1400)
  assert.equal(lose.bonus,0)
  assert.equal(c.prize(route).total,6400)
  const win=c.record(route,1,84)
  assert.ok(!win.firstRun&&win.personalBest)
  assert.equal(win.total,6400)
  assert.equal(c.prize(route).total,5200)
  c.data.current=VEHICLES.find(v=>v.body==='gt'&&v.id!==0)!.id
  c.options.difficulty=2
  const pro=c.record(route,1,77.4)
  assert.equal(pro.bonus,0)
  assert.equal(pro.base,7550)
  c.options.difficulty=0
  const again=c.record(route,1,80)
  assert.ok(!again.personalBest)
  assert.deepEqual(c.data.mako.gt,{best:77.4,medal:3})
  c.data.owned.push('rally')
  c.data.current=VEHICLES.find(v=>v.body==='rally')!.id
  assert.equal(c.prize(route).total,6400)
  const second=c.record(route,1,82)
  assert.equal(second.bonus,1200)
  assert.throws(()=>c.record(route,3,87))
  const total=[lose,win,pro,again,second].reduce((n,r)=>n+r.total,0)
  const loaded=new Career(store)
  assert.equal(loaded.data.cash,cash+total)
  assert.equal(loaded.data.total,total)
  assert.deepEqual(loaded.data.mako,{gt:{best:77.4,medal:3},rally:{best:82,medal:1}})
  assert.deepEqual(loaded.data.records,{})
})

test('Exports keep every jet result. Earlier saves load with none. Reject invalid or unowned entries.',()=>{
  const {c}=career()
  const drive={events,places:[]}
  const before=JSON.parse(exportCareer(c.data))
  delete before.career.mako
  assert.deepEqual(readCareer(JSON.stringify(before),drive).mako,{})
  for(const entry of [false,null,[],{gt:null},{gt:{best:1,medal:4}},{gt:{best:-1,medal:1}},
      {gt:{best:70,medal:1.9}},{rally:{best:71,medal:1}},{alien:{best:70,medal:1}}]){
    before.career.mako=entry
    assert.throws(()=>readCareer(JSON.stringify(before),drive))
    assert.deepEqual(restore(JSON.stringify(before.career)).mako,{})
  }
  c.data.owned=showroom.slice()
  for(const [i,body] of showroom.entries()){
    c.data.current=VEHICLES.find(v=>v.body===body)!.id
    c.options.difficulty=i%3
    c.record(route,i%4?1:2,79+i)
  }
  c.data.skies.mako={...c.forecast('mako'),hour:23}
  const loaded=readCareer(exportCareer(c.data),drive)
  assert.deepEqual(loaded.mako,c.data.mako)
  assert.deepEqual(loaded.skies,c.data.skies)
})

test('A quick car clears the gate on the independent finish camera without changing the saved pose',()=>{
  const shot=new MakoFinish(route,78,island,network),gate=route.gates.at(-1)!
  const c=new Car('gt')
  c.reset(gate.x,gate.z,gate.heading,island.ground)
  c.forwardSpeed=c.speed=51
  assert.equal(shot.car(c,VEHICLES[0],77),c)
  for(const dt of [0,.5,1.3,1.8,6]){
    const v=shot.car(c,VEHICLES[0],shot.elapsed-dt)
    const gap=Math.hypot(v.x-gate.x,v.z-gate.z)
    assert.ok(dt?gap>Math.min(38*dt,125):gap<.01)
    assert.equal(c.x,gate.x)
    assert.equal(c.z,gate.z)
  }
  assert.ok(Math.abs(Math.hypot(shot.mic.x-gate.x,shot.mic.z-gate.z)-14)<1e-7)
  assert.equal(shot.mic.vx,0)
  for(let i=0;i<179;i++)assert.equal(shot.advance(1/60),true)
  shot.advance(1/60)
  assert.equal(shot.advance(.01),false)
})

test('Wings, nose and tail stay in the picture beside the results on phone, desktop and ultrawide',()=>{
  const c=new PerspectiveCamera(38,1,.05,4800),p=new Vector3()
  for(const body of ['arrow','gt','muscle'] as const){
    const flight=new MakoFlight(route.line,island,makoPlan(body,'factory',body==='arrow'?2:0,1,0))
    const frame=new MakoFrame(flight,island)
    const shot=new MakoFinish(route,flight.finish,island,network)
    for(let i=0;i<=60;i++){
      shot.age=i/20
      const f=frame.sample(shot.elapsed).aircraft[0]
      for(const ratio of [.45,.56,.75,1,1.089,1.09,1.25,1.6,16/9,2.4,32/9]){
        shot.shoot(c,f,ratio*1000,1000)
        const tall=ratio<1.09
        for(const [x,z,y] of [[0,7.53,0],[0,-6.9,2.66],[-5.6,-4.21,-.18],[5.6,-4.21,-.18]]){
          f.mark(x,z,y,p)
          p.project(c)
          const u=(p.x+1)*.5,v=(1-p.y)*.5
          assert.ok(u>(tall?.015:.45)&&u<.986&&v>.035&&v<(tall?.437:.88),JSON.stringify({body,i,ratio,x,z,u,v}))
        }
      }
    }
  }
})
