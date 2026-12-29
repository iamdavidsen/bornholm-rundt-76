/** Win an event, enter it again in a new car, and keep the original
 * trophy and the itinerary that was active on the way to the start. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const env=process.env,out='artifacts/'+(env.OUT||'regrid')
const {browser,page,errors}=await openBrowser({width:1600,height:900})
const key=k=>page.keyboard.press(k)
const click=k=>page.locator('[data-action="'+k+'"]:visible').first().click({timeout:4000})
const wait=s=>page.waitForFunction(t=>window.game?.screen===t&&!window.game.inProgress,s,{timeout:35000})
const state=()=>page.evaluate(()=>{
  const g=window.game,d=g.drive,c=g.career,s=d.session
  return {race:s?.event.id,near:d.nearby?.id,car:d.car.body,cash:c.data.cash,
    record:c.data.records.fyr,trip:c.data.activeTrip,guide:d.guide?.target.trip,
    tier:s?.result?.newTier,difficulty:c.options.difficulty,prize:s?.result?.total,
    time:s?.elapsed,body:s?.player.car.body,tape:!!g.recording}
})
const shot=async label=>{
  await page.evaluate(async()=>{
    const g=window.game
    for(let i=0;i<3;i++){
      await new Promise(requestAnimationFrame)
      if(g.screen==='map')g.drawMap()
      else {g.render(0);g.frameCounter++}
    }
  })
  await page.screenshot({path:out+'/'+label+'.jpg',quality:92})
}
const drive=async()=>{
  await wait('play')
  await page.evaluate(async()=>{
    const g=window.game,d=g.drive,s=d.session,p=s.player
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,1,.95,g.island.ground,p.id,true)
    pace.reset(p.s)
    g.inputOverride=()=>pace.update(p.car,p.s,s.cars,p.s,1/120)
    while(!s.result&&s.elapsed<240){
      g.simulation(1/15,{})
      g.airshow.air.cues.length=0
      if(pace.needsReset){s.recover();pace.reset(p.s)}
    }
    g.inputOverride=null
  })
  await wait('results')
  return state()
}
mkdirSync(out,{recursive:true})
try{
  await page.routeWebSocket('**/*',()=>{})
  const url='http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||'')
  await page.goto(url)
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await wait('home')
  await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
  })
  await key('Enter');await wait('play')
  assert.ok(await page.evaluate(()=>window.game.drive.startTrip(window.game.drive.trips[2])))
  const free=await state()
  await key('e');await wait('brief')
  await key('Enter')
  const first=await drive()
  assert.equal(first.tier,1)
  assert.equal(first.record.winTier,1)
  assert.equal(first.cash,free.cash+first.prize)
  await shot('trophy')
  await key('t');await wait('brief')
  const next=await state()
  assert.equal(next.trip,free.trip);assert.equal(next.guide,free.trip)
  assert.equal(next.near,'fyr');assert.equal(next.tape,false)
  assert.equal(next.cash,first.cash)
  assert.equal(await page.locator('.switches [data-trophy]').innerText(),'Touring')
  await key('ArrowRight')
  assert.equal((await state()).difficulty,1)
  await shot('brief')
  await key('g');await wait('garage')
  await shot('garage')
  assert.equal(await page.locator('[data-action=model-rally] .affordable').count(),1)
  assert.equal(await page.locator('[data-action=model-arrow] .affordable').count(),0)
  await key('ArrowRight')
  await key('Enter');await key('Enter');await wait('brief')
  const second=await state()
  assert.equal(second.car,'rally');assert.equal(second.cash,first.cash-5900)
  await shot('rival')
  await key('Enter')
  const result=await drive()
  assert.equal(result.race,first.race);assert.equal(result.body,'rally')
  assert.equal(result.record.runs,2);assert.equal(result.cash,second.cash+result.prize)
  assert.equal(result.record.winTier,result.tier||1)
  await shot('second')
  await key('r');await wait('play')
  const repeat=await state()
  assert.equal(repeat.race,'fyr');assert.equal(repeat.record.runs,2)
  assert.equal(repeat.body,'rally');assert.equal(repeat.cash,result.cash)
  await key('Escape');await wait('pause');await click('leave');await wait('play')
  assert.equal((await state()).trip,free.trip)
  await page.evaluate(()=>window.game.drive.pauseTrip())
  await key('m');await wait('map')
  await shot('record')
  assert.equal((await state()).cash,result.cash)
  await key('Escape');await wait('play')
  await key('y');await wait('season')
  await key('Enter')
  await drive()
  await key('Enter');await wait('season')
  await key('Escape');await wait('play')
  await key('Escape');await wait('pause');await click('home');await wait('home')
  await shot('round')
  const caption=await page.locator('.home [data-action=season]').textContent()
  assert.match(caption,/Baltic Cup · Round 2\/3/i)
  await key('y');await wait('season')
  assert.equal(await page.evaluate(()=>window.game.cupIndex),0)
  assert.deepEqual(errors,[])
  console.log('Same race, new car, difficulty, trophy, instant retry, trip and next round passed')
}catch(e){
  await shot('failed').catch(()=>{})
  console.log('Last',await state().catch(()=>({})))
  throw e
}finally{await browser.close()}
