import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT as dt} from '../src/drive/physics'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {Session} from '../src/race/session'
import {world} from './world'
import {Obstacles} from '../src/world/obstacles'

test('a late starter can let the queue behind pull out without a recovery',()=>{
  const {events,island}=world()
  for(const [id,wait] of [['fyr',5],['vang',4.5],['rundt',5]] as const){
    const c=new Career({getItem:()=>null,setItem:()=>{}})
    c.options.difficulty=2
    const event=events.find(e=>e.id===id)!
    const s=new Session(event,c,island,new Obstacles())
    const tail=s.entrants.slice(s.entrants.indexOf(s.player)+1)
    const last=tail.map(e=>e.s)
    while(s.elapsed<wait+4.5){
      const go=s.elapsed>=wait
      s.tick({steer:0,brake:0,throttle:+go,handbrake:!go})
    }
    assert.ok(tail.length)
    for(const [i,t] of tail.entries()){
      assert.equal(t.resets,0,id+' • '+t.id)
      assert.ok(t.s>last[i]+5,id+' • '+t.id+' stayed on the grid')
    }
  }
})

test('an immobilised car still times out normally in isolation or behind a stationary queue',()=>{
  const lane=Array.from({length:50},(_,i)=>({x:0,z:-3*i,s:3*i,width:8,surface:'asphalt' as const}))
  const me=new Car(),ahead=new Car().reset(0,-5,0),rear=new Car().reset(0,5,0)
  for(const [duration,group] of [[5.8,[me]],[12,[me,ahead,rear]]] as const){
    const d=new Driver(lane,1)
    let t=0
    while(!d.needsReset&&t<13){
      d.update(me,0,group,0,dt)
      t+=dt
    }
    assert.ok(Math.abs(t-duration)<2*dt,'timeout '+t)
  }
})
