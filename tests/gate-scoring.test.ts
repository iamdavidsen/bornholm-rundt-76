import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {FIXED_DT} from '../src/drive/physics'
import {Career} from '../src/profile'
import {soloEvent} from '../src/race/ghost'
import {Session} from '../src/race/session'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,island}=world()
const route=soloEvent(events.find(e=>e.id==='fyr')!)
const coast={steer:0,throttle:0,brake:0,handbrake:false}

// Place a live car at a signed distance along the gate normal. The lateral
// offset is relative to the right flag. Let the tyre and contact solvers
// determine the actual crossing point and time within the next fixed tick.
function approach(finish:boolean,normal:number,edge:number,yaw:number,speed:number){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  const s=new Session(route,career,island,new Obstacles())
  s.elapsed=100
  const p=s.player
  p.next=finish?route.gates.length-1:0
  p.gateTimes=Array.from({length:p.next},(_,i)=>i+1)
  const g=s.gate,cos=Math.cos(g.heading),sin=Math.sin(g.heading)
  p.s=Math.min(g.s+normal,g.s)
  p.car.reset(g.x+normal*sin+(g.radius+edge)*cos,g.z-normal*cos+(g.radius+edge)*sin,
    g.heading+yaw,island.ground,speed)
  const along=()=>(p.car.x-g.x)*sin-(p.car.z-g.z)*cos
  const side=()=>(p.car.x-g.x)*cos+(p.car.z-g.z)*sin-g.radius
  return {s,p,g,along,side}
}

for(const finish of [false,true]){
  const label=finish?'finish':'checkpoint'
  test(label+' cannot be collected sideways beyond the flags',()=>{
    const {s,p,along,side}=approach(finish,1,.08,-Math.PI/2,19)
    const before=p.next
    s.tick(coast)
    assert.ok(along()>.9&&side()<0)
    assert.equal(p.next,before)
    assert.equal(p.gateTimes.length,before)
    assert.equal(s.result,null)
  })

  for(const inside of [true,false]){
    test(label+(inside?' counts a tight pass before sliding wide':' rejects a wide pass before sliding inside'),()=>{
      const direction=inside?1:-1
      const {s,p,along,side}=approach(finish,-.05,-direction*.14,direction*Math.PI/4,40)
      const before=p.next,n=along(),edge=side(),t=s.elapsed
      s.tick(coast)
      assert.ok(n<0&&along()>0)
      const fraction=-n/(along()-n)
      assert.equal(edge+(side()-edge)*fraction<0,inside)
      assert.equal(side()>0,inside)
      assert.equal(p.next,before+Number(inside))
      assert.equal(Boolean(s.result),finish&&inside)
      if(finish&&inside)assert.ok(Math.abs(p.finish-(t+FIXED_DT*fraction))<1e-7)
    })
  }
}

test('a driver can reverse through a missed finish and score only on the next forward crossing',()=>{
  const {s,p,along}=approach(true,5.03,-route.gates.at(-1)!.radius,0,-7)
  for(let i=0;i<2/FIXED_DT&&along()>-1&&!s.result;i++)s.tick({...coast,brake:1})
  assert.equal(s.result,null)
  assert.ok(along()<=-1)
  for(let i=0;i<5/FIXED_DT&&!s.result;i++)s.tick({...coast,throttle:1})
  assert.ok(p.finish>0&&along()>=0)
  assert.equal(s.resets,0)
})

test('driving outside the final flag triggers recovery even when route progress is capped',()=>{
  const {s,p,g,along}=approach(true,9,.3,0,0)
  assert.equal(g.s,route.length)
  s.tick(coast)
  assert.equal(s.missed,true)
  for(let i=0;i<2/FIXED_DT&&!s.resets;i++)s.tick(coast)
  assert.equal(s.resets,1)
  assert.equal(s.missed,false)
  assert.equal(s.result,null)
  assert.equal(p.next,route.gates.length-1)
  assert.ok(along()<0)
})
