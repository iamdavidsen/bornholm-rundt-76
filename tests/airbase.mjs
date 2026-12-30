/** Vite integration. A cold, cancelled or failed deck load cannot spawn
 * an operator over open water. The flight then starts on foot in the game. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const e=process.env,out='artifacts/'+(e.OUT||'airbase')
const {browser,page,errors}=await openBrowser({width:+(e.W||1600),height:+(e.H||900)})
mkdirSync(out,{recursive:true})
const origin='http://127.0.0.1:'+(e.PORT||5173)+'/?test'+(e.FILM==='webgl'?'&webgl':'')+'#invasion'
const wait=ms=>page.waitForTimeout(ms)
const until=(fn,arg,timeout=14000)=>page.waitForFunction(fn,arg,{timeout})
const phase=p=>until(p=>window.game?.front?.phase===p,p,p==='brief'?65000:8300)
const press=key=>page.keyboard.press(key)
const select=id=>page.locator('[data-iw="'+id+'"]:visible').first().click({timeout:6000})
const snap=async label=>{
  const data=await page.evaluate(()=>{
    const {front:f,stage,airshow:a}=window.game,{p,air}=f.c
    return [stage.backend,f.phase,p.side,p.ride,p.hp,p.y.toFixed(2),f.c.time.toFixed(2),a.flotilla.ready,
      f.c.near?.kind??'-',air.recovery.phase,f.art.stands.group.visible]
  })
  console.log(label,...data)
  if(!e.NO_SHOTS)await page.screenshot({path:out+'/'+label+'.jpg',quality:94})
  assert.deepEqual(errors,[])
}
const reader=()=>page.evaluate(()=>{
  const g=window.game,f=g.front,p=f.c.p
  return {phase:f.phase,ride:p.ride,life:f.c.lives,ready:g.airshow.flotilla.ready,visible:g.airshow.flotilla.group.visible,
    warning:f.warning,side:p.side,near:f.c.near?.kind}
})
const onDeck=async()=>{
  await phase('play')
  await until(()=>{
    const {front:f,airshow}=window.game
    return f.c.p.ride==='foot'&&f.c.near?.kind==='jet'&&airshow.flotilla.group.visible&&f.art.stands.group.visible
  })
  const info=await reader()
  assert.equal(info.ready,true)
  assert.equal(info.life,1)
  await snap('walk')
  await press('e')
  await until(()=>window.game.front.c.p.ride==='jet'&&window.game.front.c.air.recovery.phase==='ready')
  await wait(245)
  await snap('ready')
  assert.equal(await page.evaluate(()=>window.game.front.art.stands.group.visible),false)
  await press('m');await phase('map')
  await select('post-6')
  assert.equal(await page.locator('.iw-picked b').innerText(),'Almindingen')
  await snap('orders')
  await press('m');await phase('play')
  await page.keyboard.down('w')
  await wait(1135)
  await snap('launch')
  await until(()=>window.game.front.c.air.pilot?.inAir)
  await wait(1486)
  await page.keyboard.up('w')
  await snap('flight')
  assert.equal((await reader()).ride,'jet')
}
// Turn toward a known field and run using the normal fixed-step input.
// No teleports and no adjustment of the pilot, health, units or flight.
const jog=async (id,kind,label)=>{
  await phase('play')
  await page.evaluate(id=>{
    const f=window.game.front,a=f.c.apron.stands[id]
    const normal=f.controls.sample.bind(f.controls)
    f.controls.sample=dt=>{
      const cmd=normal(dt),p=f.c.p
      if(p.ride!=='foot'||f.c.near?.kind===a.kind){f.controls.sample=normal;return cmd}
      const yaw=Math.atan2(a.x-p.x,p.z-a.z)-p.heading
      cmd.yaw=Math.min(dt*4,Math.max(-dt*4,Math.atan2(Math.sin(yaw),Math.cos(yaw))))
      cmd.sprint=true;cmd.forward=Math.cos(yaw)>.91?1:0
      return cmd
    }
  },id)
  await wait(1610);await snap(label+'Run')
  await until(k=>window.game.front.c.near?.kind===k,kind,32000)
  await wait(243);await snap(label+'Stand')
  const before=await page.evaluate(()=>window.game.front.c.air.time)
  await press('e');await until(k=>window.game.front.c.p.ride===k,kind)
  assert.ok(await page.evaluate(t=>window.game.front.c.air.time>=t,before))
  await snap(label+'Board')
  await page.keyboard.down('w')
  await until(()=>window.game.front.c.air.pilot?.inAir)
  await wait(805)
  await page.keyboard.up('w')
  await snap(label+'Flight')
  assert.equal((await reader()).ride,kind)
}
try{
  const blocked=[]
  const pending=async n=>{
    for(let i=0;i<100&&!blocked[n];i++)await wait(65)
    assert.ok(blocked[n],'expected carrier model request '+n)
    return blocked[n]
  }
  await page.routeWebSocket('**/*',()=>{})
  await page.route('**/flotilla/hulls.bin*',route=>{blocked.push(route)})
  await page.goto(origin)
  await phase('brief');await select('choose');await phase('deploy')
  await select('map-ship');await snap('board')
  await select('deploy')
  await until(()=>window.game.front.warning.startsWith('Preparing'))
  assert.equal((await reader()).life,0)
  await select('land')
  await (await pending(0)).fulfill({contentType:'application/octet-stream',body:'incomplete'})
  await until(()=>!window.game.airshow.flotilla.pending)
  await wait(175)
  assert.equal((await reader()).life,0)
  assert.equal((await reader()).warning,'')
  await select('ship')
  await select('deploy')
  await (await pending(1)).fulfill({contentType:'application/octet-stream',body:'incomplete'})
  await until(()=>window.game.front.warning.startsWith('Carrier unavailable'))
  assert.equal((await reader()).life,0)
  await snap('retry')
  await press('Enter')
  const active=await pending(2)
  await wait(346)
  assert.equal((await reader()).phase,'deploy')
  await active.continue()
  await onDeck()
  await press('p');await phase('pause');await select('exit');await phase('closed')
  if(e.WALKS)for(const [id,post,kind,label] of [[0,3,'jet','airfield'],[2,10,'fighter','choir']]){
    await page.route('**/flotilla/hulls.bin*',r=>r.continue())
    await page.evaluate(()=>localStorage.removeItem('bornholm.island-war.v1'))
    await page.reload()
    await until(()=>window.game?.screen==='home',null,60000)
    await press('i');await phase('brief')
    if(id===2)await select('side-alien')
    await select('choose');await phase('deploy')
    await select('post-'+post)
    await select('land')
    await snap(label+'Map')
    await select('deploy')
    await jog(id,kind,label)
    await press('p');await phase('pause')
    await select('exit');await phase('closed')
  }
  assert.deepEqual(errors,[])
  console.log('Airbase integration passed')
}catch(error){
  console.log(await reader().catch(()=>null))
  await page.screenshot({path:out+'/error.jpg',quality:92,timeout:5000}).catch(()=>{})
  throw error
}finally{await browser.close()}
