/** Branch a live race, compare clocks, check the selected physical sample and finish.
 * Run with a local dev server. Set FILM=webgl for the fallback. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,output='artifacts/'+(env.OUT||'retakes')
mkdirSync(output,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:17000})
  const render=async(step=0,count=3)=>page.evaluate(async({step,count})=>{
    const g=window.game
    for(let i=0;i<count;i++){g.render(step);g.frameCounter++;await new Promise(requestAnimationFrame)}
    const p=g.retake,cam=g.stage.camera
    return {screen:g.screen,t:p?.target,rate:p?.moving,angle:p?.index,eye:cam.position.toArray(),lens:cam.fov,
      tripod:g.broadcast?.mic.tripod,air:g.airshow.air?.time}
  },{step,count})
  const snap=async label=>{
    const data=await render()
    await page.screenshot({path:output+'/'+label+'.png'})
    const over=await page.evaluate(()=>[...document.querySelectorAll('#menu button:enabled,#tc-slider')]
       .filter(b=>b.offsetWidth&&(b.scrollWidth>b.clientWidth+4||b.getBoundingClientRect().right>innerWidth+2||b.getBoundingClientRect().left< -2))
       .map(b=>b.dataset.action??b.id))
    assert.deepEqual(over,[])
    console.log(label,'T',data.t?.toFixed(2),data.angle,data.tripod,'overflow',over)
    return data
  }
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    g.career.options.quality=4
    g.career.options.resolution=1
    g.quality.apply()
  })
  await press('Enter')
  if(env.CUP)await press('y')
  else if(env.SOLO)await press('u')
  else await press('e')
  await until(env.CUP?'season':env.SOLO?'trials':'brief')
  await press('Enter')
  await until('play')
  await render(1/60)
  const ledger=()=>page.evaluate(()=>{
    const g=window.game,s=g.drive.session,p=s.player,c=p.car
    return JSON.stringify([s.elapsed,s.result,p.next,p.gateTimes,p.resets,c.x,c.y,c.z,c.heading,
      g.airshow.air.time,g.airshow.air.stats,g.clock.live,g.career.data])
  })
  const drive=async seconds=>page.evaluate(async seconds=>{
    const g=window.game,d=g.drive,s=d.session
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,4,1,g.island.ground)
    pace.reset(s.player.s)
    g.inputOverride=()=>pace.update(d.car,s.player.s,s.cars,s.player.s)
    const end=s.elapsed+seconds
    let tow=0,close=0
    while(!s.result&&s.elapsed<end){
      g.simulation(1/10,{})
      g.render(.1);g.frameCounter++
      if(document.getElementById('surface').classList.contains('tow'))tow++
      if(!document.getElementById('blind').hidden)close++
      await new Promise(requestAnimationFrame)
    }
    g.inputOverride=null
    return {elapsed:s.elapsed,stats:g.airshow.air.stats,place:s.position,retakes:g.recording.states?.length,bytes:g.recording.states?.bytes,tow,close}
  },seconds)
  const data=await drive(15)
  console.log(data)
  await snap('race')
  const before=await ledger()
  await press('Backspace')
  if(env.SOLO){
    assert.equal(await page.evaluate(()=>window.game.screen),'play')
    assert.equal(before,await ledger())
    assert.equal(data.retakes,undefined)
    assert.equal(await page.locator('#hud [data-action=rewind]').isVisible(),false)
    console.log('Timed run protected')
  }else{
    await until('retake')
    assert.ok(data.retakes>=70&&data.retakes<=81)
    await render(.05,19)
    const initial=await snap('strip')
    assert.equal(initial.rate,false)
    assert.ok(initial.t<data.elapsed-2.85)
    await press('ArrowLeft')
    await render(.06,3)
    const earlier=await snap('earlier')
    assert.ok(earlier.t<initial.t-.39)
    await click('next')
    await render(.06,3)
    assert.ok(Math.abs((await render()).t-initial.t)<.03)
    for(const [width,height] of [[1280,720],[844,390],[390,844],[360,740],[1920,1080]]){
      await page.setViewportSize({width,height})
      await page.waitForTimeout(145)
      await snap('strip-'+width)
    }
    assert.equal(before,await ledger())
    await press('Escape')
    await until('play')
    await render(0,4)
    assert.equal(before,await ledger())
    await press('Escape');await until('pause')
    await snap('pause')
    await click('rewind');await until('retake')
    await press('Escape');await until('pause')
    await press('Escape');await until('play')
    await click('rewind')
    await until('retake')
    await render(.085,12)
    await page.locator('#tc-slider').evaluate(b=>{
      b.valueAsNumber=18
      b.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await render(.016,2)
    const restored=await snap('selected')
    const expected=await page.evaluate(()=>{
      const g=window.game,f=g.recording.tape.sample(g.retake.target)
      return [f.car.x,f.car.z,f.car.speed,g.retake.target,g.career.data.cash]
    })
    await press('Enter')
    await until('play')
    await render(0,3)
    const actual=await page.evaluate(()=>{
      const g=window.game,d=g.drive,r=g.recording,s=d.session
      return [d.car.x,d.car.z,d.car.speed,s.elapsed,g.career.data.cash,r.tape.end,r.air.end]
    })
    console.log('Resume at',restored.t,'expected',expected,'received',actual)
    for(let i=0;i<5;i++)assert.ok(Math.abs(expected[i]-actual[i])<(i<3?.08:.0001))
    assert.ok(actual[3]===actual[5]&&actual[5]===actual[6])
    await snap('resumed')
    await drive(4)
    await press('Backspace');await until('retake')
    await render(.075,13)
    await click('confirm');await until('play')
    await drive(1)
    await snap('again')
    const result=await page.evaluate(async()=>{
      const g=window.game,d=g.drive,s=d.session,a=g.airshow.air,r=g.recording
      const {Driver}=await import('/src/race/ai.ts')
      const lead=new Driver(s.event.line,4,1,g.island.ground)
      lead.reset(s.player.s)
      g.inputOverride=()=>lead.update(d.car,s.player.s,s.cars,s.player.s)
      while(!s.result&&s.elapsed<490){
        g.simulation(1/15,{})
        a.cues.length=0
        a.advance(1/15,d.car,2)
        r.air.record(s.result?.time??s.elapsed,a)
        g.time+=1/15
      }
      g.inputOverride=null
      return {time:s.result?.time,place:s.position,gates:s.player.next,recorded:r.tape.end,sky:r.air.end,cash:d.career.data.cash}
    })
    assert.ok(result.time&&result.time===result.recorded&&result.time===result.sky)
    console.log('Final',JSON.stringify(result))
    await until('results')
    const paid=await ledger()
    await press('Backspace')
    assert.equal(await page.evaluate(()=>window.game.screen),'results')
    await press('v');await until('replay')
    await render(.04,4)
    await press('l')
    await render(.04,3)
    await snap('finish')
    await press('Escape');await until('results')
    assert.equal(paid,await ledger())
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
