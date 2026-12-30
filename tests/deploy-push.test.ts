import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Campaign,planPush,type Deployment} from '../src/front/gameplay'
import {type Side} from '../src/front/battleTypes'
import {fronts} from '../src/front/sides'
import {district,openTo} from '../src/front/lines'
import {strategy,type View} from '../src/front/panels'
import {startSky} from '../src/front/journal'
import {island,net,obstacles} from './defence-terrain'

const make=()=>new Campaign(island,net,obstacles)
const approach=(c:Campaign,side:Side,goal:number)=>{
  const path=planPush(c.war,side,c.war.points[goal])
  assert.ok(path)
  const plan:Deployment={side,kit:'line',ride:'foot',point:path.site.id,entry:'front'}
  return {path,plan,confirm:{goal,stamp:path.stamp}}
}
function panel(c:Campaign,plan:Deployment,focus:number,pendingPush?:View['pendingPush']){
  const html=strategy({phase:'deploy',c,plan,focus,pendingPush,sky:startSky(),
    g:{career:{options:{muted:false}}}} as View)
  const action=html.match(/class="iw-action iw-main [^"]*" data-iw="([^"]+)"><span>([^<]+)<\/span>/)
  assert.ok(action)
  return {id:action[1],label:action[2],html}
}

for(const [side,first,goal] of [['human',7,12],['alien',6,2]] as const){
  test(side+' can plan at an enemy marker, but the launch and the full order require confirmation',()=>{
    const c=make(),w=c.war
    const before=w.snapshot()
    const {plan,confirm,path}=approach(c,side,goal)
    const preview=panel(c,plan,goal)
    assert.equal(preview.id,'plan-push')
    assert.ok(preview.label.includes(w.points[first].label))
    const ready=panel(c,plan,goal,confirm)
    assert.equal(ready.id,'start-push')
    assert.ok(ready.label.includes(w.points[goal].label))
    assert.ok(ready.html.includes(w.points[first].name))
    assert.ok(ready.html.includes(path.route.map(i=>w.points[i].label).join(' → ')))
    assert.equal(before.directive,undefined)
    assert.deepEqual(w.snapshot(),before)
    assert.equal(c.started,false)
    assert.equal(c.deploy(plan,confirm),true)
    assert.equal(c.orderFocus,goal)
    assert.equal(c.waypoint,w.points[first])
    assert.equal(w.priority(side),w.points[first])
    assert.equal(w.command?.point,first)
    assert.equal(w.directive?.goal,goal)
    assert.equal(c.plan.point,first)
    assert.equal(district(w.points,c.p),w.points[first])
    assert.equal(w.canSpawn(side,goal),false)
    assert.ok(w.reliefFlight)
  })

  test(side+' uses the same legal starting sector for every loadout, including airdrop and aircraft',()=>{
    for(const mode of [...fronts[side],'drop'] as const){
      const c=make(),{plan,confirm}=approach(c,side,goal)
      if(mode==='drop')plan.airdrop=true
      else plan.ride=mode
      assert.equal(c.deploy(plan,confirm),true)
      assert.equal(c.plan.point,first)
      assert.equal(c.p.ride,plan.ride)
      assert.ok(openTo(district(c.war.points,c.p),side))
      assert.equal(c.orderFocus,goal)
      assert.equal(c.war.priority(side)?.id,first)
    }
  })

  test(side+' rejoins the same push without replacing its squad or restarting the flight',()=>{
    const old=make(),start=approach(old,side,goal)
    assert.ok(old.deploy(start.plan,start.confirm))
    const save=old.checkpoint()
    const c=make(),w=c.war
    assert.ok(c.restore(save))
    const {plan,path,confirm}=approach(c,side,goal)
    assert.ok(path.resume)
    assert.match(panel(c,plan,goal,confirm).label,/Rejoin/)
    const {directive,command,reliefFlight}=w
    assert.ok(directive&&command&&reliefFlight)
    const n=w.drops.length
    assert.ok(c.deploy(plan,confirm))
    assert.equal(w.directive,directive)
    assert.equal(w.command,command)
    assert.equal(w.reliefFlight,reliefFlight)
    assert.equal(w.drops.length,n)
    assert.equal(c.orderFocus,goal)
    assert.equal(c.waypoint?.id,first)
  })
}

test('a stranded team sees the distance from its last base and how to reach the next objective',()=>{
  const c=make(),w=c.war
  for(const u of w.units){u.hp=0;u.state='dead'}
  w.points[2].owner='alien';w.points[2].capture=-1
  w.lines.refresh();w.bridges.refresh(0)
  const {plan,confirm,path}=approach(c,'human',0)
  assert.equal(path.site.id,3)
  assert.equal(path.next.id,2)
  const foot=panel(c,plan,0,confirm)
  assert.match(foot.html,/Rønne is [\d.]+ km away\. Board the parked car/)
  assert.match(foot.html,/Take a vehicle/)
  assert.match(panel(c,{...plan,airdrop:true},0,confirm).html,/Choose a vehicle for the drive/)
  const tank=panel(c,{...plan,ride:'tank'},0,confirm)
  assert.doesNotMatch(tank.html,/Take a vehicle|parked car/)
  assert.match(tank.html,/Take Rønne first/)
})

test('a stale start, another team or an air base cannot consume a life or issue a push',()=>{
  const c=make(),w=c.war
  c.deploy({side:'human',ride:'foot',kit:'line',point:5})
  const {plan,confirm}=approach(c,'human',12)
  const before=w.snapshot(),health=c.p.hp
  for(const change of [{side:'alien'},{point:12},{entry:'deck'},{entry:'ronne',ride:'jet'},{point:3}] as const)
    assert.equal(c.deploy({...plan,...change},confirm),false)
  for(const goal of [3,10,5,999])assert.equal(c.deploy(plan,{...confirm,goal}),false)
  assert.deepEqual(w.snapshot(),before)
  assert.equal(c.p.hp,health)

  w.points[7].owner='alien';w.points[7].capture=-1;w.lines.refresh()
  assert.equal(c.deploy(plan,confirm),false)
  assert.equal(c.p.hp,health)
  assert.equal(c.plan.point,5)
  assert.equal(w.directive,undefined)
  assert.equal(panel(c,plan,12,confirm).id,'plan-push')
})

test('choosing a new target previews replacement but keeps the active order until launch',()=>{
  const c=make(),w=c.war
  const a=approach(c,'human',12)
  assert.ok(c.deploy(a.plan,a.confirm))
  const b=approach(c,'human',8)
  const {directive,reliefFlight}=w
  assert.ok(b.path.replace)
  assert.match(panel(c,b.plan,8,b.confirm).html,/Replaces current orders/)
  assert.equal(w.directive,directive)
  assert.equal(w.reliefFlight,reliefFlight)
  assert.equal(c.orderFocus,12)
  assert.ok(c.deploy(b.plan,b.confirm))
  assert.equal(c.orderFocus,8)
  assert.equal(w.priority('human')?.id,b.path.next.id)
})
