/** Catch a cruising rival with the real free-roam car, accept with keyboard/pad,
 * check the entry identities, then drive it through the finish and replay. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'duel')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:4000})
  const draw=async()=>page.evaluate(async()=>{
    const g=window.game
    for(let i=0;i<3;i++){g.render(0);g.frameCounter++;await new Promise(requestAnimationFrame)}
  })
  const shot=async label=>{
    await draw()
    await page.screenshot({path:out+'/'+label+'.png'})
    const over=await page.evaluate(()=>[...document.querySelectorAll('#menu button:enabled,#invitation')]
       .filter(b=>b.offsetWidth&&(b.scrollWidth>b.clientWidth+4||b.getBoundingClientRect().right>innerWidth+2||b.getBoundingClientRect().left< -2))
       .map(b=>b.dataset.action??b.id))
    console.log(label,over)
    assert.deepEqual(over,[])
  }
  const state=()=>page.evaluate(()=>{
    const g=window.game,d=g.drive,r=d.session,e=r?.event??g.event
    return {screen:g.screen,cash:g.career.data.cash,ids:r?.ids,rival:g.hud.rival,current:g.career.data.current,
      race:e?.id,vs:e?.rival,field:e?.field,grid:r?.grid,time:r?.elapsed,won:r?.result?.total,
      scores:g.career.data.records,sky:g.career.data.skies,weather:g.clock.live.weather}
  })
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
  })
  await press('Enter');await until('play')
  await draw()
  assert.equal((await state()).rival,undefined)
  await press('e');await until('brief')
  assert.equal((await state()).race,'fyr')
  await press('Escape');await until('play')
  const road=await page.evaluate(async()=>{
    const g=window.game,d=g.drive
    const {Driver}=await import('/src/race/ai.ts')
    const {project}=await import('/src/race/line.ts')
    const {duelRival}=await import('/src/race/duel.ts')
    const {VEHICLES}=await import('/src/render/vehicles.ts')
    const line=d.events[0].line,driver=new Driver(line,0,.81,g.island.ground)
    let s=0
    const cars=[d.car,...g.cruise.entrants.map(e=>e.car)]
    g.inputOverride=()=>{
      s=project(line,d.car.x,d.car.z,s,125).s
      return driver.update(d.car,s,cars,s)
    }
    let id
    for(let i=0;i<1300;i++){
      g.simulation(1/15,{})
      g.airshow.air.cues.length=0
      g.airshow.air.advance(1/15,d.car,g.career.options.air)
      g.time+=1/15
      id=duelRival(d,g.cruise,id)
      if(id!==undefined&&d.challenges.phase==='idle'){
        const enemy=g.cruise.entrants.find(e=>e.id===id).car
        if(Math.hypot(d.car.x-enemy.x,d.car.z-enemy.z)<53)break
      }
    }
    g.inputOverride=null
    return {id,s,seconds:g.time,name:VEHICLES[id]?.driver,number:VEHICLES[id]?.number}
  })
  console.log('Encounter',road)
  assert.ok(road.id!==undefined)
  await shot('invite')
  const original=await state()
  const rival=original.rival
  assert.equal(rival,road.id)
  assert.ok((await page.locator('#invitation').innerText()).toLowerCase().includes(road.name.toLowerCase()))
  await press('e');await until('brief')
  const offer=await state()
  assert.equal(offer.field,2);assert.equal(offer.vs,rival)
  assert.match(offer.race,/^pin-duel-/)
  await press('g');await press('u')
  assert.deepEqual(await state(),offer)
  await shot('brief')
  await press('Escape')
  await until('play')
  await draw()
  await page.evaluate(()=>{window.game.career.options.manual=true})
  await press('e')
  assert.equal((await state()).screen,'play')
  await page.evaluate(()=>window.game.action('confirm',true))
  await until('brief')
  assert.equal((await state()).vs,rival)
  await press('Escape');await until('play')
  await page.evaluate(()=>{window.game.career.options.manual=false})
  for(const [width,height] of [[1280,720],[844,390],[390,844],[320,640],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(100)
    await shot('invite-'+width)
    await click('race')
    await shot('brief-'+width)
    await press('Escape');await until('play')
  }
  await draw()
  await press('Enter');await until('brief')
  await press('j');await click('sky-damp')
  await click('weatherApply');await until('brief')
  await press('Enter');await until('play')
  const start=await state()
  assert.deepEqual(start.ids,[rival,original.current])
  assert.equal(start.weather,'damp')
  await shot('grid')
  await page.evaluate(async()=>{
    const g=window.game,d=g.drive,s=d.session,a=g.airshow.air,r=g.recording
    const {Driver}=await import('/src/race/ai.ts')
    const driver=new Driver(s.event.line,1,1,g.island.ground)
    g.inputOverride=()=>driver.update(d.car,s.player.s,s.cars,s.player.s)
    while(!s.result&&s.elapsed<240){
      g.simulation(1/15,{})
      a.cues.length=0
      a.advance(1/15,d.car,2)
      r.air.record(s.result?.time??s.elapsed,a)
      r.states.capture(g.time)
      g.time+=1/15
    }
    g.inputOverride=null
  })
  const result=await state()
  console.log(result)
  assert.equal(result.screen,'results')
  assert.ok(result.won>0&&result.cash===original.cash+result.won)
  await shot('result')
  await press('v');await until('replay');await draw()
  await press('l');await shot('line')
  await press('Escape');await until('results')
  await press('Enter');await until('play')
  const back=await state()
  assert.equal(back.cash,result.cash)
  assert.deepEqual(back.scores,original.scores)
  assert.deepEqual(back.sky,original.sky)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
