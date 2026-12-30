import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {sign} from '../src/front/armature'
import {operation} from '../src/front/chart'
import {Campaign} from '../src/front/gameplay'
import {startSky} from '../src/front/journal'
import {strategy,type View} from '../src/front/panels'
import {still} from '../src/front/sides'
import {island,net,obstacles} from './defence-terrain'

// M sets the focus, then Enter, gamepad A and touch all use the primary
// button's action. Resume keeps the order and its timers intact.
function orders(c:Campaign,focus=c.orderFocus){
  const html=strategy({phase:'map',c,plan:c.plan,focus,sky:startSky(),
    g:{career:{options:{muted:false}}}} as View)
  const action=html.match(/class="iw-action iw-main [^"]*" data-iw="([^"]+)"><span>([^<]+)<\/span>/)
  assert.ok(action)
  return {id:action[1],label:action[2],html}
}

for(const side of ['human','alien'] as const){
  test(side+' keeps the full push when pinging its first flag or confirming Orders',()=>{
    const c=new Campaign(island,net,obstacles)
    const {war:w,p}=c,first=w.points[side==='human'?7:5],goal=w.points[side==='human'?12:0]
    const plan={side,ride:'foot',kit:'line'} as const
    c.deploy({...plan,point:first.id})
    p.protect(10)
    assert.ok(c.command(goal.id))
    const input=still()
    for(let i=0;i<326;i++)c.tick(input)
    const {directive,command,reliefFlight}=w
    assert.ok(directive&&command)
    p.heading=p.aimHeading=Math.atan2(first.x-p.x,p.z-first.z)
    p.aimPitch=Math.atan2(first.y+4-p.eye.y,Math.hypot(first.x-p.x,first.z-p.z))
    assert.equal(c.quickPost,first)
    assert.equal(c.nextCommand,0)
    c.tick({...input,ping:true})
    assert.equal(w.directive,directive)
    assert.equal(w.command,command)
    assert.equal(w.reliefFlight,reliefFlight)
    assert.ok(c.announcement.includes('→ '+goal.label),c.announcement)
    if(reliefFlight)assert.match(c.announcement,/Relief in \d+s/)
    assert.equal(c.waypoint,first)
    assert.equal(c.orderFocus,goal.id)
    const map=orders(c)
    assert.equal(map.id,'resume')
    assert.equal(map.label,'Continue via '+first.label)
    const route=operation(c,side,w.post(c.orderFocus),true)
    assert.deepEqual(route.slice(-2),[first.id,goal.id])
    assert.ok(map.html.includes(route.map(id=>w.points[id].label).join(' → ')))
    assert.equal(orders(c,first.id).id,'command','choosing another marker replaces the route')
    assert.equal(orders(c,-1).id,'command','regroup remains available')

    first.owner=side;first.capture=sign(side);w.lines.refresh()
    for(let i=0;i<20;i++)c.tick(input)
    assert.equal(c.waypoint,goal)
    assert.equal(c.orderFocus,goal.id)
    assert.equal(orders(c).label,'Continue push')
    goal.owner=side;goal.capture=sign(side);w.lines.refresh()
    for(let i=0;i<90;i++)c.tick(input)
    assert.ok(directive.heldSince)
    assert.equal(orders(c).label,'Continue defence')
    assert.equal(orders(c).id,'resume')
    first.owner='neutral';first.capture=0;w.lines.refresh()
    for(let i=0;i<90;i++)c.tick(input)
    assert.equal(directive.heldSince,undefined)
    assert.equal(c.waypoint,first)
    assert.equal(c.orderFocus,goal.id)
    assert.equal(orders(c).label,'Continue via '+first.label)

    c.deploy({...plan,point:6})
    assert.equal(w.directive,directive)
    assert.equal(c.orderFocus,6,'deliberately redeploying elsewhere selects the local fight')
    assert.equal(orders(c).id,'command')
  })

  test(side+' reopens an ordered transmitter until its road mission ends',()=>{
    const c=new Campaign(island,net,obstacles),w=c.war
    const h=w.points[7]
    h.owner='alien';h.capture=-1;w.lines.refresh();w.bridges.refresh(0)
    const relay=w.bridges.between(3,7)!
    c.deploy({side,point:relay.source[side],ride:'foot',kit:'line'})
    assert.ok(c.command(relay.id))
    const {directive}=w
    assert.equal(c.orderFocus,relay.id)
    assert.equal(orders(c).id,'resume')
    assert.equal(orders(c).label,'Continue relay order')
    relay.owner=side;relay.capture=sign(side)
    w.update(.5,c.p)
    assert.equal(w.directive,directive)
    // At a hostile permanent HQ the transmitter itself remains the goal.
    assert.equal(c.orderFocus,side==='human'?h.id:relay.id)
    assert.equal(orders(c).id,'resume')
    if(side==='alien'){
      const q=w.command!
      const g=w.squads[q.squad]
      const anchor=g.transport>=0?w.units[g.transport]:g
      anchor.x=relay.x;anchor.z=relay.z
      w['direct'](g,q)
      assert.equal(q.mode,'guard')
      assert.equal(w.directive!.until,q.until)
      assert.ok(q.until<=w.time+75)
      w.command=undefined
      assert.ok(orders(c).html.includes('Holding '+relay.name))
      relay.contested=true
      assert.ok(orders(c).html.includes('Reforming at ◆'))
      relay.contested=false
      w.time=q.until
      assert.equal(w['currentOrder'](),undefined)
    }
  })
}
