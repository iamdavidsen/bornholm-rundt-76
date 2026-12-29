/** Two real time trials and a local file transfer in a fresh Playwright profile. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,statSync} from 'node:fs'

const dir='artifacts/'+(process.env.OUT||'season/time')
mkdirSync(dir,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1600,height:900})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:17000})
  const snap=async label=>{
    await page.waitForTimeout(330)
    await page.screenshot({path:dir+'/'+label+'.png'})
    const over=await page.evaluate(()=>[...document.querySelectorAll('#menu button')].filter(b=>b.scrollWidth>b.clientWidth+3).map(b=>b.dataset.action))
    console.log(label,'oversize buttons',over)
  }
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  const home=async()=>{
    await until('home')
    await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  }
  await home()
  const run=async()=>{
    await until('play')
    return page.evaluate(async()=>{
      const g=window.game,d=g.drive,s=d.session
      const {Driver}=await import('/src/race/ai.ts')
      const pace=new Driver(s.event.line,4,1,g.island.ground)
      g.inputOverride=()=>pace.update(d.car,s.player.s,s.cars,s.player.s)
      while(!s.result&&s.elapsed<420)g.simulation(.15,{})
      g.inputOverride=null
      return {id:s.event.id,roster:s.ids,time:s.elapsed,result:s.result,cash:g.career.data.cash,
        reference:d.watch.opponent?.time,frames:d.watch.completed?.frames.length}
    })
  }
  await press('Enter')
  await press('e')
  await until('brief')
  await snap('brief')
  await press('u')
  await until('trials')
  await snap('setup')
  await press('ArrowLeft')
  await snap('island')
  await press('ArrowRight')
  await press('Enter')
  const first=await run()
  console.log(first)
  await until('results')
  await snap('first')
  assert.equal(first.cash,3500)
  assert.deepEqual(first.roster,[0])
  assert.ok(first.frames>1100)
  const file=page.waitForEvent('download')
  await click('sendRun')
  const copy=await file,path=dir+'/test.br76'
  await copy.saveAs(path)
  console.log(copy.suggestedFilename(),statSync(path).size)
  await page.reload()
  await home()
  await press('u')
  await until('trials')
  await page.waitForSelector('[data-action=sendBest]',{timeout:8000})
  await snap('best')
  const choose=async f=>{
    const ask=page.waitForEvent('filechooser')
    await click('guest')
    await (await ask).setFiles(f)
  }
  await choose({name:'invalid.br76',mimeType:'application/octet-stream',buffer:Buffer.from('bad data')})
  await page.waitForFunction(()=>document.querySelector('.trial-sheet p')?.textContent.includes('Choose'))
  await press('ArrowRight')
  await choose(path)
  await page.waitForSelector('[data-action=opp-2].on')
  await snap('guest')
  await press('Enter')
  await until('play')
  await page.waitForFunction(()=>game.drive.session?.elapsed>1.45||document.querySelector('#bootissue')?.hidden===false,null,{timeout:15000})
  assert.deepEqual(errors,[])
  assert.equal(await page.evaluate(()=>!!game.ghost.rig?.livery?.image?.width),true)
  await snap('trace')
  const isolated=await page.evaluate(()=>({cars:game.fleet.cars.length,entrants:game.drive.session.entrants.length,ghost:game.ghost.rig.root.visible}))
  console.log('isolation',isolated)
  assert.deepEqual(isolated,{cars:1,entrants:1,ghost:true})
  const second=await run()
  console.log(second)
  await until('results')
  await snap('second')
  assert.equal(second.cash,3500)
  assert.equal(second.reference,first.result.time)
  await click('trialSetup')
  await until('trials')
  await press('Enter')
  await until('play')
  await press('Escape')
  await until('pause')
  await click('leave')
  await until('play')
  assert.ok(await page.evaluate(()=>!game.drive.watch&&!game.ghost.rig&&!game.drive.session))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
