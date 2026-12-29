/** Real IndexedDB, legacy upgrade, two cars, two live readers and a
 * .br76 round trip. Run against Vite with PORT and OUT as needed. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,readFileSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'ghost-bests')
const origin='http://127.0.0.1:'+(env.PORT||5173)
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1600,height:900})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=screen=>page.waitForFunction(s=>window.game?.screen===s,screen,{timeout:85000})
  const press=key=>page.keyboard.press(key)
  const click=key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:15000})
  const ready=async()=>{
    await until('trials')
    await page.evaluate(()=>game.trials.ready)
  }
  const load=async()=>{
    await page.goto(origin+'/?test&'+(env.FILM||''))
    await until('home')
    await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
    await page.evaluate(()=>{
      game.pacer.draw=()=>false
      if(!game.career.data.owned.includes('arrow'))game.career.data.cash=60000
    })
    await press('u')
    await ready()
    // Leaving the first trial can save the car near the Harbour Mile.
    // Time trials initially select whichever course is closest on reload.
    const index=await page.evaluate(()=>game.drive.events.indexOf(game.trials.event))
    for(let i=0;i<index;i++)await press('ArrowLeft')
    await ready()
    console.log('Selected',index,await page.evaluate(()=>[game.trials.event.id,game.trials.opponent?.time]))
  }
  const issues=[]
  const capture=async(tag,width,height)=>{
    await page.setViewportSize({width,height})
    await page.evaluate(async()=>{
      await document.fonts.ready
      await new Promise(requestAnimationFrame)
      for(let i=0;i<3;i++){
        game.render(0);game.frameCounter++
        await new Promise(requestAnimationFrame)
      }
    })
    await page.waitForTimeout(140)
    const clipped=await page.evaluate(()=>{
      const ui=document.querySelector('#menu .trial-sheet')
      const faults=[]
      const bounds=ui.getBoundingClientRect()
      const list=ui.querySelector('.plate-list')
      if(list&&list.scrollHeight>list.clientHeight+3)faults.push('hidden timing or save note '+(list.scrollHeight-list.clientHeight))
      const buttons=[...ui.querySelectorAll('button')].filter(n=>n.clientWidth>0)
      for(const [i,n] of buttons.entries()){
        const a=n.getBoundingClientRect()
        if(a.top<bounds.top-2||a.bottom>bounds.bottom+2)faults.push(n.dataset.action+' outside the panel '+Math.ceil(a.bottom-bounds.bottom))
        if(a.left< -2||a.right>innerWidth+2||n.scrollWidth>n.clientWidth+3)faults.push(n.dataset.action+' clipped')
        for(const m of buttons.slice(0,i)){
          const b=m.getBoundingClientRect()
          if(a.left+1<b.right&&a.right>b.left+1&&a.top+1<b.bottom&&a.bottom>b.top+1)faults.push(n.dataset.action+' overlaps '+m.dataset.action)
        }
      }
      if(ui.scrollWidth>ui.clientWidth+3)faults.push('horizontal overflow')
      return faults
    })
    await page.screenshot({path:out+'/'+tag+'-'+width+'.png'})
    console.log(tag,width,height,clipped)
    if(clipped.length)issues.push([tag,width,height,clipped])
  }
  const run=async pace=>{
    await click('startTrial')
    await until('play')
    const result=await page.evaluate(async pace=>{
      const g=game,d=g.drive,s=d.session
      const {Driver}=await import('/src/race/ai.ts')
      const pilot=new Driver(s.event.line,0,pace,g.island.ground,s.player.id,true)
      pilot.reset(s.player.s)
      const input=()=>pilot.update(d.car,s.player.s,s.cars,s.player.s)
      const reference=d.watch.opponent?.time,guest=d.watch.guest
      const cars=s.cars.length
      g.inputOverride=input
      while(!s.result&&s.elapsed<230)g.simulation(.15,{})
      g.inputOverride=null
      await g.trials.ready
      return {id:s.event.id,time:s.result?.time,model:d.car.body,driver:s.player.id,cars,guest,reference,
        resets:s.resets,reward:s.result?.total,cash:g.career.data.cash}
    },pace)
    await until('results')
    assert.ok(result.time&&result.time>45)
    assert.equal(result.cars,1)
    assert.equal(result.reward,0)
    console.log('Finish',JSON.stringify(result))
    return result
  }
  const setup=async()=>{await click('trialSetup');await ready()}
  const download=async(key,name)=>{
    const wait=page.waitForEvent('download')
    await click(key)
    const file=await wait
    assert.match(file.suggestedFilename(),/\.br76$/)
    const path=out+'/'+name+'.br76'
    await file.saveAs(path)
    return path
  }
  const change=async(body,buy=false)=>{
    await click('garage')
    await until('garage')
    await click('model-'+body)
    await page.waitForFunction(()=>game.fleet.hero.spec.id===game.shopping&&!game.inProgress)
    await click('selectCar')
    if(buy){
      await page.waitForFunction(()=>game.buying)
      await click('selectCar')
    }
    await ready()
    assert.equal(await page.evaluate(()=>game.drive.car.body),body)
  }
  await load()
  const first=await run(.78)
  assert.equal(first.model,'gt')
  const baseline=await download('sendRun','original')
  await setup()
  // Recreate a pre-upgrade database with the original outright key only.
  const course=await page.evaluate(async()=>{
    const e=game.trials.event
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open('bornholm.rundt.76.times',1)
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction('records','readwrite')
        tx.objectStore('records').delete(e.id+':gt')
        tx.oncomplete=()=>{db.close();resolve()}
        tx.onabort=()=>reject(tx.error)
      }
      req.onerror=()=>reject(req.error)
    })
    return {id:e.id,marker:e.marker,length:e.length,gates:e.gates}
  })
  await load()
  assert.equal(await page.evaluate(()=>game.trials.opponent?.time),first.time)
  assert.equal(await page.locator('[data-action=sendCar]').count(),0)
  await change('arrow',true)
  const arrow=await run(.97)
  assert.equal(arrow.reference,first.time)
  assert.ok(arrow.time<first.time)
  const fast=await download('sendRun','arrow')
  await load()
  assert.equal(await page.evaluate(()=>game.trials.opponent?.time),arrow.time)
  await change('gt')
  assert.equal(await page.evaluate(()=>game.trials.opponent?.time),first.time)
  assert.equal(await page.locator('[data-action=opp-3].on').count(),1)
  assert.ok(readFileSync(baseline).equals(readFileSync(await download('sendCar','car'))))
  assert.ok(readFileSync(fast).equals(readFileSync(await download('sendBest','overall'))))

  await page.context().route('**/second-reader',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Second reader</title>'}))
  const opened=page.waitForEvent('popup')
  await page.evaluate(()=>{window.open('/second-reader','_blank')})
  const peer=await opened
  await peer.waitForLoadState('domcontentloaded')
  const times=()=>peer.evaluate(async e=>{
    const {GhostStore}=await import('/src/race/ghostStore.ts')
    const store=window.reader??=new GhostStore()
    const {overall,current}=await store.board(e,'gt')
    return [overall?.time,current?.time,store.persistent]
  },course)
  assert.deepEqual(await times(),[arrow.time,first.time,true])
  await page.bringToFront()
  const picker=page.waitForEvent('filechooser')
  await click('guest')
  await (await picker).setFiles(fast)
  await page.waitForSelector('[data-action=opp-2].on')
  await ready()
  for(const [w,h] of [[320,640],[360,740],[390,844],[640,360],[844,390],[1366,768],[1600,900]])await capture('duo',w,h)
  const improved=await run(.9)
  assert.ok(improved.guest&&improved.time<first.time&&improved.time>arrow.time)
  assert.equal(improved.reference,arrow.time)
  assert.equal(improved.cash,arrow.cash)
  assert.deepEqual(await times(),[arrow.time,improved.time,true])
  await peer.close()
  for(const [w,h] of [[320,640],[390,844],[640,360],[844,390],[1600,900]])await capture('record',w,h)
  const latest=await download('sendRun','improved')
  await load()
  assert.equal(await page.evaluate(()=>game.trials.opponent?.time),improved.time)
  assert.ok(readFileSync(latest).equals(readFileSync(await download('sendCar','persisted'))))
  assert.equal(await page.evaluate(()=>game.trials.guestActive),false)
  assert.deepEqual(issues,[])
  assert.deepEqual(errors,[])
  console.log('Trial records survive both garage swaps, concurrent reading and a full reload.')
}finally{await browser.close()}
