/** A rendered integration lap. The test driver only supplies the four pedals/steer
 * values through the normal 120 Hz control input. It cannot change the car pose. */
import {openBrowser,gpuInfo} from './browser.mjs'
import {writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
const uri='http://127.0.0.1:5173/?test&'+(process.env.FILM||'')
const prefix=process.env.PREFIX||'career'
const shot=async label=>{await page.screenshot({path:'artifacts/'+prefix+'-'+label+'.png'})}
const state=()=>page.evaluate(()=>{
  const g=window.game,d=g.drive,s=d.session,c=d.career.data
  return {screen:g.screen,cash:c.cash,body:d.car.body,current:c.current,visits:c.visited,spots:c.spots,owned:c.owned,career:Object.keys(c.records),
    rpm:d.car.rpm,speed:d.car.speed,grid:s?.grid,guide:d.guide?.target.name,position:s?.position,gate:s?.player.next,
    s:s?.player.s,elapsed:s?.elapsed,near:d.nearby?.id,rows:s?.entrants.length,result:s?.result}
})
const press=key=>page.keyboard.press(key)
const wait=async screen=>page.waitForFunction(s=>window.game?.screen===s,screen,{timeout:17000})
const act=async key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:5000})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto(uri)
  console.log(await gpuInfo(page))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  const init=await state()
  console.log('Initial',init)
  assert.equal(init.near,'fyr')
  assert.equal(init.cash,3500)
  await act('play')
  await wait('play')
  await press('e')
  await wait('brief')
  await act('start')
  await page.waitForFunction(()=>window.game?.screen==='play'&&window.game?.drive.session)
  await page.evaluate(async()=>{
    const g=window.game, race=g.drive.session
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(race.event.line,3,.75,g.island.ground)
    let resets=0
    g.inputOverride=()=>{
      if(race.player.resets!==resets){pace.reset(race.player.s);resets=race.player.resets}
      return pace.update(race.player.car,race.player.s,race.cars,race.player.s)
    }
    const graph=window.metric=[],quality=g.quality,original=quality.check.bind(quality)
    quality.check=(dt,live)=>{
      if(live)graph.push([race.elapsed,dt,g.quality.tier,g.quality.scale,race.player.s,race.player.car.speed,
        race.player.next,race.position,race.impact,race.player.resets])
      original(dt,live)
    }
  })
  for(const s of [41,123,740,1435,2500,3360,3753,3935]){
    await page.waitForFunction(s=>window.game.drive.session?.player.s>=s||window.game.screen==='results',s,{timeout:75000})
    const row=await state()
    await shot('metre'+s)
    console.log(Math.round(row.s)+'m',row.elapsed.toFixed(2)+'s',row.gate+' gates',Math.round(row.speed*3.6)+'km/h')
  }
  await wait('results')
  await page.waitForTimeout(475)
  await shot('results')
  const after=await state()
  console.log(after)
  assert.equal(after.body,'gt')
  assert.equal(after.cash,init.cash+after.result.total)
  assert.equal(after.career[0],'fyr')
  assert.ok(after.cash>=5900)
  const metrics=await page.evaluate(()=>{window.game.inputOverride=null;return window.metric})
  const times=metrics.filter(x=>x[0]>0).map(x=>x[1]).sort((a,b)=>a-b)
  const hz=times.length/times.reduce((a,b)=>a+b)
  const changes=metrics.filter((x,i)=>i===0||metrics[i-1][2]!==x[2]||metrics[i-1][3]!==x[3]).map(x=>x.slice(0,4))
  const report={hz,median:times[times.length>>1],p95:times[Math.floor(times.length*.95)],max:times.at(-1),changes}
  console.log('Performance',report)
  writeFileSync('artifacts/'+prefix+'-drive.json',JSON.stringify({width,height,init,after,report,metrics}))
  assert.equal(after.rows,6)
  await act('garage')
  await wait('garage')
  await act('model-rally')
  await act('colour-5')
  await page.waitForTimeout(540)
  await shot('choose')
  await act('selectCar')
  assert.equal((await state()).cash,after.cash)
  await act('selectCar')
  await wait('play')
  await page.waitForTimeout(290)
  const got=await state()
  assert.equal(got.body,'rally')
  assert.equal(got.current,5)
  assert.equal(got.cash,after.cash-5900+(got.spots.length-after.spots.length)*450)
  assert.ok(got.spots.includes('gudhjem_town'))
  await shot('purchased')
  await press('m')
  await wait('map')
  await act('next')
  const allowed=await page.locator('[data-action=travel]').count()
  if(!allowed)console.log('Fast travel locked for an unvisited event')
  await act('route')
  await wait('play')
  assert.ok((await state()).guide)
  await page.waitForTimeout(390)
  await shot('route')
  await page.reload()
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  const saved=await state()
  console.log('Saved',saved)
  assert.equal(saved.cash,got.cash)
  assert.deepEqual(saved.owned,['gt','rally'])
  assert.equal(saved.current,got.current)
  assert.deepEqual(saved.career,['fyr'])
  await press('Enter')
  await press('m')
  await page.evaluate(()=>{window.game.atlas.select(0);window.game.selectEvent()})
  await act('travel')
  await wait('play')
  assert.equal((await state()).near,'fyr')
  await press('v')
  const download=page.waitForEvent('download',{timeout:14000})
  await press('Enter')
  const file=await download
  await file.saveAs('artifacts/'+prefix+'-photo.png')
  await press('Escape')
  await press('e')
  await act('difficulty-1')
  await press('Enter')
  await page.waitForFunction(()=>window.game?.screen==='play'&&window.game?.drive.session)
  await press('Escape')
  await act('replay')
  await page.waitForFunction(()=>window.game?.screen==='play'&&window.game?.drive.session?.grid)
  await press('Escape')
  await act('leave')
  assert.equal((await state()).cash,got.cash)
  assert.deepEqual(errors,[])
  console.log('CAREER FLOW PASSED')
}catch(e){
  await shot('error').catch(()=>{})
  console.error(e)
  process.exitCode=1
}finally{await browser.close()}
