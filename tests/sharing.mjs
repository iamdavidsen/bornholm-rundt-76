/** Draft a loop from the live atlas, copy its forecast, then compare
 * actual checkpoint times in a second run. The local clipboard shim stops
 * automation from touching anything the player may have copied. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const env=process.env,out='artifacts/'+(env.OUT||'sharing')
const url='http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||'')
const {browser,page,errors}=await openBrowser({width:1600,height:900})
const press=key=>page.keyboard.press(key)
const click=k=>page.locator('[data-action="'+k+'"]:visible').first().click({timeout:4000})
const wait=state=>page.waitForFunction(t=>document.body.dataset.screen===t,state,{timeout:35000})
const pin=async name=>{
  const [x,y]=await page.evaluate(name=>{
    const g=window.game,a=g.atlas,t=g.net.towns.find(s=>s.name===name)
    const b=document.getElementById('island-map').getBoundingClientRect()
    return [b.x+a.sx(t.x),b.y+a.sy(t.z)]
  },name)
  await page.mouse.click(x,y)
}
const summary=()=>page.evaluate(()=>{
  const g=window.game,p=g.atlas.pin,s=g.drive.session,e=p.event,b=e?.special?.benchmark
  return {id:e?.id,style:p.route?.style,field:p.field,length:e?.length,via:p.via.length,
    loop:p.loop,reason:p.routes.reason,origin:p.origin,forecast:e&&g.career.forecast(e.id),
    target:b?.gates,run:s?.player.gateTimes?.map(t=>Math.round(t*1000)/1000),
    cash:g.career.data.cash,prize:s?.result?.total,done:s?.result?.time,
    saved:g.career.data.records,sky:g.career.data.sky,history:g.career.data.skies}
})
const shot=async label=>{
  await page.evaluate(async()=>{
    const g=window.game
    for(let i=0;i<3;i++){
      if(g.screen==='map')g.drawMap()
      else {g.render(0);g.frameCounter++}
      await new Promise(requestAnimationFrame)
    }
  })
  await page.screenshot({path:out+'/'+label+'.jpg',quality:92})
}
const start=async(hash='')=>{
  // A fresh tab with the same save and URL fragment.
  if(hash)await page.goto('about:blank')
  await page.goto(url+hash,{waitUntil:'domcontentloaded',timeout:85000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:140000})
  await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
  })
}
const send=async key=>{
  await page.evaluate(()=>window.sent='')
  if(key==='c')await press(key)
  else await click(key)
  await page.waitForFunction(()=>window.sent.length>0,undefined,{timeout:3200})
  const url=new URL(await page.evaluate(()=>window.sent))
  assert.equal(url.search,'')
  assert.match(url.hash,/^#race=[A-Za-z0-9_-]+$/)
  return url.hash
}
const drive=async first=>page.evaluate(async first=>{
  const g=window.game,d=g.drive,r=d.session,rec=g.recording
  const {Driver}=await import('/src/race/ai.ts')
  const bot=new Driver(r.event.line,4,.78,g.island.ground)
  bot.reset(r.player.s)
  g.inputOverride=()=>bot.update(d.car,r.player.s,r.cars,r.player.s)
  while(!r.result&&r.elapsed<360&&(!first||!r.player.next)){
    g.simulation(1/15,{})
    g.airshow.air.cues.length=0
    g.time+=1/15
    rec.states.capture(g.time)
  }
  g.inputOverride=null
  return {count:r.player.next,t:r.elapsed,finish:r.player.finish,resets:r.resets}
},first)
mkdirSync(out,{recursive:true})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
      if(window.deny)throw Error('Clipboard disabled')
      window.sent=text
    }}})
  })
  await start()
  await wait('home')
  await press('m');await wait('map');await press('x')
  await pin('Gudhjem');await press('v')
  assert.equal((await summary()).reason,'finish')
  await shot('waiting')
  await pin('Vang');await click('pinAdd')
  await pin('Rønne');await press('v')
  await pin('Dueodde');await press('r')
  await click('pin-20')
  const a=await summary()
  console.log('Island loop',a.id,a.length,a.via,a.field)
  assert.ok(a.loop&&a.via===3&&a.length>24000&&a.field===20)
  await shot('island')
  const hash=await send('shareRace')
  await page.evaluate(()=>window.deny=true)
  await press('c')
  const box=page.locator('.race-link-box input')
  await box.waitFor({timeout:3500})
  assert.equal(new URL(await box.inputValue()).hash,hash)
  await shot('manual')
  await press('Escape')
  await box.waitFor({state:'detached',timeout:3000})
  await wait('map')
  await page.evaluate(()=>window.deny=false)
  await press('Backspace')
  assert.equal((await summary()).via,2)
  const [left,top]=await page.evaluate(()=>{
    const a=window.game.atlas,m=a.icons.find(r=>r.id===-3000)
    const b=document.getElementById('island-map').getBoundingClientRect()
    return [m.x+b.x,m.y+b.y]
  })
  await page.mouse.click(left,top)
  assert.equal((await summary()).via,1)
  await click('pinUndo')
  assert.equal((await summary()).via,0)
  await pin('Listed')
  await click('pin-6')
  await shot('small-loop')
  await press('Enter');await wait('brief')
  await press('j');await wait('forecast')
  await click('sky-damp');await click('weatherApply')
  await wait('brief');await press('Escape');await wait('map')
  const b=await summary()
  assert.equal(b.forecast.weather,'damp')
  const race=await send('c')
  console.log('Listed',b.id,b.length,b.field)
  await start(race)
  await wait('map')
  const c=await summary()
  assert.equal(c.id,b.id);assert.equal(c.field,b.field)
  assert.deepEqual(c.forecast,b.forecast)
  assert.deepEqual(c.saved,b.saved);assert.deepEqual(c.history,b.history)
  assert.equal(c.cash,b.cash)
  await press('Enter');await wait('brief')
  await press('Enter');await wait('play')
  console.log('Setting time',await drive(false))
  await wait('results')
  const q=await summary()
  assert.ok(q.prize>0&&q.cash===c.cash+q.prize)
  await shot('result')
  const timed=await send('shareTime')
  console.log('Split link',timed.length,q.run.length,q.done)
  await start(timed)
  await wait('map')
  const x=await summary()
  assert.deepEqual(x.target,q.run);assert.deepEqual(x.forecast,c.forecast)
  assert.equal(x.id,c.id);assert.equal(x.cash,q.cash)
  await shot('target')
  await press('Enter');await wait('brief')
  assert.match(await page.locator('.event-copy p').innerText(),/Beat/)
  await shot('brief')
  await press('Enter');await wait('play')
  assert.equal((await drive(true)).count,1)
  await shot('split')
  assert.match(await page.locator('#checkpoint').textContent(),/Target/)
  console.log('Chasing time',await drive(false))
  await wait('results');await shot('second')
  const z=await summary()
  assert.ok(z.prize>0&&z.cash===x.cash+z.prize)
  assert.deepEqual(z.saved,b.saved)
  assert.deepEqual(z.history,b.history)
  assert.match(await page.locator('.plate-time').textContent(),/target|matched/i)
  assert.deepEqual(errors,[])
  console.log('Independent race links, denied clipboard, challenge splits and both payouts passed')
}catch(e){
  await page.screenshot({path:out+'/error.jpg',quality:92})
  console.log('Failure',await summary().catch(()=>({})))
  throw e
}finally{await browser.close()}
