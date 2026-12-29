/** Runway 29 via the real controls, in the island world. The exhibition must
 * still be available when ambient aircraft are disabled or slow to load. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,readFileSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'mako-game'),off=!!env.AIR_OFF
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:60000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:15500})
  const advance=async (dt=0,count=2)=>page.evaluate(async({dt,count})=>{
    const g=window.game
    for(let i=0;i<count;i++){g.render(dt);g.frameCounter++;await new Promise(requestAnimationFrame)}
    const r=g.recording,s=g.drive.session,f=r?.mako?.aircraft[0]
    return {screen:g.screen,clock:s?.elapsed,jet:r?.mako?.elapsed,plan:s?.mako,age:g.makoFinish?.age,
      frame:g.stage.camera.position.toArray(),fly:g.airshow.mako?.jet.visible,paused:g.audio.paused,
      pos:f&&[f.x,f.y,f.z],gear:f?.gear,result:s?.result,money:g.career.data.cash,air:g.career.options.air,
      combat:!!(g.airshow.hangar?.group.visible||g.airshow.defence?.group.visible)}
  },{dt,count})
  const shot=async label=>{
    const data=await advance()
    await page.screenshot({path:out+'/'+label+'.png'})
    const over=await page.evaluate(()=>[...document.querySelectorAll('#menu button:enabled,#tc-slider')]
       .filter(b=>b.offsetWidth&&(b.scrollWidth>b.clientWidth+4||b.getBoundingClientRect().right>innerWidth+2||b.getBoundingClientRect().left< -2))
       .map(b=>b.dataset.action??b.id))
    assert.deepEqual(over,[],label+' layout '+over)
    console.log(label,data.screen,data.clock?.toFixed(2),data.jet?.toFixed(2),data.age?.toFixed(2))
    return data
  }
  let signal,hold,reached,tries=0
  if(off){
    await page.addInitScript(()=>localStorage.setItem('bornholm.rundt.76.v1',JSON.stringify({options:{air:0}})))
    reached=new Promise(r=>{signal=r})
    const pause=new Promise(r=>{hold=r})
    await page.route('**/flight/squadron.bin.gz',async route=>{
      tries++
      if(tries===1){
        signal()
        await pause
        await route.fulfill({status:200,body:'invalid squadron',contentType:'application/octet-stream'})
      }else await route.continue()
    })
  }
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  const renderer=await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    Object.assign(g.career.options,{quality:4,resolution:1})
    g.quality.apply()
    return g.stage.backend
  })
  console.log('renderer',renderer,'ambient',!off)
  assert.equal(tries,0)
  await shot('home')
  await press('k');await until('map')
  await click('exhibit');await until('brief')
  await press('Escape');await until('map')
  await press('Escape');await until('home')
  await press('x');await until('brief')
  await shot('brief')
  const target=()=>page.locator('.flight-clock strong').innerText()
  const initial=await target()
  await press('ArrowRight')
  assert.notEqual(await target(),initial)
  await press('ArrowLeft')
  assert.equal(await target(),initial)
  await press('t');await until('garage');await press('Escape')
  await until('brief')
  await press('j');await until('forecast');await press('Escape')
  await until('brief')
  if(off){
    await press('Enter')
    await Promise.race([reached,page.waitForTimeout(5000).then(()=>{throw Error('Missing jet request')})])
    await press('Escape');await until('home')
    await press('x');await until('brief')
    await press('Enter')
    hold()
    await page.locator('[data-flight-status]').filter({hasText:'try again'}).waitFor({timeout:8000})
    assert.equal(await page.evaluate(()=>window.game.drive.session),null)
    await shot('failure')
  }
  await press('Enter');await until('play')
  const grid=await shot('grid')
  assert.equal(grid.plan.finish,86)
  assert.equal(grid.combat,false)
  assert.equal(grid.fly,true)
  assert.equal(grid.gear,1)
  assert.ok(await page.locator('#marker').isHidden())
  assert.equal(grid.air,off?0:2)
  if(off)assert.equal(tries,2)
  const drive=async(time,skill=.5)=>page.evaluate(async({time,skill})=>{
    const g=window.game,d=g.drive,s=d.session
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,4,skill,g.island.ground)
    pace.reset(s.player.s)
    g.inputOverride=()=>pace.update(d.car,s.player.s,s.cars,s.player.s)
    let i=0
    while(!s.result&&s.elapsed<time-.004){
      const dt=Math.min(.1,time-s.elapsed)
      g.simulation(dt,{})
      if(!s.result){
        if(time<13||s.elapsed>time-5||i++%8===0){
          g.render(dt);g.frameCounter++
          await new Promise(requestAnimationFrame)
        }else g.time+=dt
      }
    }
    g.inputOverride=null
    return {pos:s.player.s,elapsed:s.elapsed,resets:s.resets,screen:g.screen}
  },{time,skill})
  await drive(4.72)
  await shot('roll')
  assert.ok(await page.locator('#marker').isHidden())
  assert.match(await page.locator('#lap').innerText(),/gate 1/i)
  await drive(6.65)
  const launch=await shot('launch')
  assert.ok(Math.abs(launch.clock-launch.jet)<.001)
  assert.equal(launch.fly,true)
  await drive(10.27)
  await shot('liftoff')
  assert.ok(await page.locator('#marker').isHidden())
  assert.match(await page.locator('#lap').innerText(),/gate 2/i)
  await drive(12.1)
  const climb=await shot('climb')
  assert.equal(climb.gear,0)
  await press('Backspace');await until('retake');await advance(.09,12)
  await press('ArrowLeft');await advance(.08,3)
  const branch=await shot('rewind')
  assert.ok(branch.jet<climb.jet-3)
  assert.match(await page.locator('#rt-place').innerText(),/jet/i)
  await press('Enter');await until('play')
  const back=await advance()
  assert.ok(Math.abs((back.jet-branch.jet))<.001)
  assert.deepEqual(back.pos,branch.pos)
  await drive(grid.plan.first-.17)
  await shot('crossing')
  const end=await drive(126)
  console.log('arrival',end)
  assert.equal(end.screen,'results')
  const first=await shot('approach')
  assert.ok(!first.paused&&first.age===0)
  assert.equal(first.result.place,1)
  assert.equal(first.result.bonus,1200)
  await advance(.05,19)
  await shot('wing')
  await advance(.05,18)
  const meet=await shot('meet')
  assert.ok(Math.abs(meet.jet-grid.plan.finish)<.001)
  assert.equal(meet.money,grid.money+meet.result.total)
  await page.setViewportSize({width:420,height:880})
  await page.waitForTimeout(130)
  await shot('meet-tall')
  await page.setViewportSize({width:1920,height:1080})
  await page.waitForTimeout(130)
  await advance(.05,15)
  await shot('pass')
  await advance(.05,10)
  const finish=await shot('finish')
  assert.ok(finish.paused&&finish.age===undefined)
  assert.ok(Math.abs(finish.jet-finish.result.time)<.001)
  assert.deepEqual(finish.result,first.result)
  await press('v');await until('replay')
  await advance()
  await press('x')
  await advance(.03,9)
  const air=await shot('air')
  assert.ok(air.fly&&!air.combat)
  assert.match(await page.locator('#tc-place').innerText(),/jet/i)
  await press('l')
  await advance(.04,8)
  await shot('replay')
  await press('Escape');await until('results')
  const ret=await advance()
  assert.ok(ret.age===undefined&&ret.paused)
  assert.equal(ret.money,first.money)
  await click('replay');await until('play')
  await advance()
  const lost=await drive(125,0)
  console.log('second arrival',lost)
  assert.equal(lost.screen,'results')
  const loss=await shot('jet-wins')
  assert.equal(loss.result.place,2)
  assert.equal(loss.money,first.money+loss.result.total)
  const dl=page.waitForEvent('download',{timeout:15000})
  await press('x')
  const cut=await advance()
  assert.equal(cut.age,undefined)
  assert.equal(cut.jet,cut.result.time)
  const photo=await dl
  assert.match(photo.suggestedFilename(),/Finish-Runway-29/)
  await photo.saveAs(out+'/photo.png')
  assert.ok(readFileSync(out+'/photo.png').length>250000)
  await press('Enter');await until('play')
  const world=await advance(.03)
  assert.equal(world.fly,false)
  assert.equal(world.combat,!off)
  assert.equal(world.air,off?0:2)
  assert.equal(world.money,loss.money)
  console.log('Mako win, rewind, flight replay, loss, capture, exit, ambient mode and rewards passed')
  assert.deepEqual(errors,[])
}finally{await browser.close()}
