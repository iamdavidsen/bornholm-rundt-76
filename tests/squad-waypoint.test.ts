import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {distSq} from '../src/math'
import {island,net,obstacles} from './defence-terrain'

function advance(c:Campaign){
  const a=still()
  for(let i=0;i<90;i++)c.tick(a)
}

for(const side of ['human','alien'] as const){
  const far=side==='human'?12:0
  const first=side==='human'?7:5
  const start={side,kit:'line',ride:'foot'} as const
  const send=()=>{
    const c=new Campaign(island,net,obstacles)
    c.deploy({...start,point:6})
    assert.ok(c.command(far))
    advance(c)
    assert.equal(c.order?.id,first)
    assert.equal(c.war.command?.goal,far)
    assert.ok(distSq(c.p,c.war.points[far])>1000**2)
    return c
  }

  test(side+' regroup and timeout release a push, a squad loss alone keeps the campaign objective',()=>{
    for(const outcome of ['regroup','timeout','loss']){
      const c=send(),order=c.war.command!
      if(outcome==='regroup'){
        assert.ok(c.command())
        assert.equal(c.war.command?.mode,'assist')
        assert.equal(c.order?.id,6)
      }else if(outcome==='timeout')order.until=c.war.directive!.until=c.time+.1
      else for(const i of c.war.squads[order.squad].members){
        const u=c.war.units[i]
        u.hp=0;u.state='dead'
      }
      advance(c)
      assert.equal(c.order?.id,outcome==='loss'?first:6,outcome)
      if(outcome!=='regroup')assert.equal(c.war.command,undefined)
    }
  })

  test(side+' explicit front deployment gives the player a local marker while the squad keeps its orders',()=>{
    const c=send()
    const command=c.war.command
    const nearby=side==='human'?5:7
    assert.ok(c.war.canSpawn(side,nearby))
    c.deploy({...start,point:nearby})
    advance(c)
    assert.equal(c.order?.id,nearby)
    assert.equal(c.war.command,command)
    assert.equal(c.war.command?.point,first)
    assert.ok(c.command(far))
    advance(c)
    assert.equal(c.order?.id,first)
  })

  test(side+' automatic deployment keeps an active map order after a checkpoint',()=>{
    const c=send()
    const resumed=new Campaign(island,net,obstacles)
    assert.ok(resumed.restore(JSON.parse(JSON.stringify(c.checkpoint()))))
    resumed.deploy(start)
    advance(resumed)
    assert.equal(resumed.order?.id,first)
    assert.equal(resumed.war.command?.point,first)
    assert.equal(resumed.war.directive?.goal,far)
  })
}
