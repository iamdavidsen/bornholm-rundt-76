import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Car} from '../src/drive/physics'
import type {Competitor} from '../src/race/session'
import {Spotter} from '../src/race/spotter'
import {fresh,restore} from '../src/profile'

function row(side=0,aft=0,speed=40,h=0):Competitor{
  const c=Math.cos(h),s=Math.sin(h)
  const car=new Car().reset(c*side-s*aft,s*side+c*aft,h,undefined,speed)
  return {id:0,car,s:0,next:0,finish:0,timeLost:0,resets:0,hiddenFor:0,gateTimes:[]}
}
test('quarter lights read driver left and right on any heading, including wrap-around',()=>{
  for(const a of [-12,0,.4,1.56,Math.PI,4,10]){
    const q=new Spotter(),p=row(0,0,40,a),l=row(-2.2,0,40,a),r=row(2.4,8,56,a)
    q.update(.15,p,[p,l,r],a)
    assert.ok(q.left>.9&&q.right>.4&&q.right<.6)
    q.update(.15,p,[p,l,r],a+Math.PI)
    assert.equal(q.left+q.right,0)
  }
})
test('no alert for visible, stationary relative behind, recovered, finished, opposing or vertically separated cars',()=>{
  const q=new Spotter(),p=row()
  const e=row(-2.2),f=row(2.1),b=row(-2.4),high=row(2.1)
  e.hiddenFor=.2;f.finish=1;b.car.heading=Math.PI;high.car.y+=5
  q.update(.15,p,[p,e,f,b,high,row(-2.3,-4),row(-2.3,9),row(0,4.7,66),row(8)],0)
  assert.equal(q.left+q.right,0)
  p.hiddenFor=1.2
  q.update(.1,p,[p,row(2)],0)
  assert.equal(q.right,0)
})
test('a tow needs meaningful shelter, persists over small oscillations and clears immediately on the brakes',()=>{
  const q=new Spotter(),p=row()
  for(const [tow,flag] of [[.23,false],[.4,true],[.17,true],[.14,false],[.38,true]] as const){
    p.car.tow=tow
    q.update(.016,p,[p],0)
    assert.equal(q.slipstream,flag)
  }
  p.car.brake=.15
  q.update(.016,p,[p],0)
  assert.equal(q.slipstream,false)
})
test('existing drivers get race cues and can opt out',()=>{
  assert.equal(restore('{"options":{"view":1}}').options.spotter,true)
  const career=fresh();career.options.spotter=false
  assert.equal(restore(JSON.stringify(career)).options.spotter,false)
})
