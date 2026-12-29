import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
const root='artifacts/'+(process.env.OUT||'championship')
mkdirSync(root,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:17000})
  const snap=async label=>{
    await page.waitForTimeout(330)
    await page.screenshot({path:root+'/'+label+'.png'})
    console.log(label,await page.evaluate(()=>{
      const ui=document.querySelector('.cup-shell,.dialog,.home')
      return [window.game.screen,ui&&[ui.offsetWidth,ui.offsetHeight,ui.scrollWidth,ui.scrollHeight],
      [...document.querySelectorAll('#menu button')].filter(b=>b.scrollWidth>b.clientWidth+3).map(b=>b.dataset.action)]
    }))
  }
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await snap('home')
  await press('y')
  await until('season')
  await snap('hub')
  for(const [w,h] of [[1280,720],[375,812],[844,390],[1920,1080]]){
    await page.setViewportSize({width:w,height:h})
    await press('ArrowRight')
    await snap('hub-'+w)
  }
  await press('Enter')
  await until('play')
  await page.waitForTimeout(650)
  await snap('start')
  await press('Escape')
  await until('pause')
  await snap('pause')
  await click('leave')
  await until('play')
  await press('y')
  await snap('reentry')
  await press('Enter')
  await until('play')
  const rows=[]
  for(let i=0;i<3;i++){
    const data=await page.evaluate(async()=>{
      const g=game,d=g.drive,s=d.session
      const {Driver}=await import('/src/race/ai.ts')
      const pace=new Driver(s.event.line,4,1,g.island.ground)
      // Only the engine runs during the countdown. Advancing the test
      // driver here triggers a stalled-car reverse on a last-row start.
      const launch={throttle:1,brake:0,steer:0,handbrake:false}
      g.inputOverride=()=>s.grid?launch:pace.update(d.car,s.player.s,s.cars,s.player.s)
      while(!s.result&&s.elapsed<420)g.simulation(.15,{})
      g.inputOverride=null
      if(!s.result)throw Error('Driver stalled in '+s.event.id+' at '+s.player.s.toFixed(1)+' m')
      return {id:s.event.id,roster:s.ids,place:s.position,time:s.elapsed,result:s.result,cash:g.career.data.cash,save:g.career.data.season}
    })
    await until('results')
    console.log('SCORE',data)
    rows.push(data)
    await snap('closed'+i)
    if(i===1){
      await page.reload()
      await until('home')
      await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
      await press('y')
    }else await press('Enter')
    await until('season')
    await snap('go'+i)
    await click('cupTable')
    await snap('board'+i)
    if(i<2){
       await press('Enter')
       await until('play')
    }
  }
  assert.equal(new Set(rows.flatMap(r=>r.roster)).size,6)
  assert.equal(rows.at(-1).save.coast.finishes,1)
  await press('Escape')
  await until('play')
  await press('Escape')
  await snap('paused')
  assert.deepEqual(errors,[])
}finally{await browser.close()}
