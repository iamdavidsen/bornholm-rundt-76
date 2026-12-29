/** Exercise the real physics, result, race recording, sound and render path.
 * Run with a local dev server. Set FILM=webgl for the fallback. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,readFileSync} from 'node:fs'

const env=process.env,output='artifacts/'+(env.OUT||'replay')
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
    const p=g.playback,cam=g.stage.camera
    return {screen:g.screen,t:p?.time,rate:p?.rate,angle:p?.mode,eye:cam.position.toArray(),lens:cam.fov,
      tripod:g.broadcast?.mic.tripod,air:g.airshow.air?.time,wing:g.airborne,flight:g.skyCam.label,trim:g.audio.flightTrim}
  },{step,count})
  const snap=async label=>{
    const data=await render()
    await page.screenshot({path:output+'/'+label+'.png'})
    const over=await page.evaluate(()=>[...document.querySelectorAll('#menu button:enabled,#tc-slider')]
       .filter(b=>b.offsetWidth&&(b.scrollWidth>b.clientWidth+4||b.getBoundingClientRect().right>innerWidth+2||b.getBoundingClientRect().left< -2))
       .map(b=>b.dataset.action??b.id))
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
  const race=await page.evaluate(async()=>{
    const g=window.game,d=g.drive,s=d.session,a=g.airshow.air,r=g.recording
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,4,1,g.island.ground)
    g.inputOverride=()=>pace.update(d.car,s.player.s,s.cars,s.player.s)
    while(!s.result&&s.elapsed<420){
      g.simulation(1/15,{})
      a.cues.length=0
      a.advance(1/15,d.car,2)
      r.air.record(s.result?.time??s.elapsed,a)
      g.time+=1/15
    }
    g.inputOverride=null
    return {backend:g.stage.backend,id:s.event.id,place:s.position,time:s.elapsed,result:s.result,
      cars:s.entrants.length,recorded:r.tape.duration,sky:r.air.end-r.air.start,bytes:r.air.bytes+r.tape.bytes,stats:a.stats}
  })
  console.log(race)
  assert.ok(race.result&&race.recorded>18&&race.sky>17&&race.stats.killed>0)
  await until('results')
  const still=await snap('result')
  const before=await ledger()
  if(env.PHOTO){
    assert.equal(await page.locator('[data-action=capture]').count(),1)
    const photo=page.waitForEvent('download')
    await press('x');await render(0,2)
    const download=await photo
    assert.match(download.suggestedFilename(),/^Bornholm-76-Finish-.*\.png$/)
    await download.saveAs(output+'/crossing.png')
    const bytes=readFileSync(output+'/crossing.png')
    assert.ok(bytes.length>95000&&bytes.readUInt32BE(16)===1920&&bytes.readUInt32BE(20)===1080)
    const issues=[]
    for(const [width,height] of [[3440,1440],[2560,1080],[1366,768],[1024,768],[864,620],[844,390],[640,320],[790,810],[390,844],[375,667],[320,568]]){
      await page.setViewportSize({width,height})
      await render(0,2)
      const problems=await page.evaluate(()=>{
        const panel=document.querySelector('.plate')
        const rows=document.querySelector('.plate-list')
        const issues=[]
        if(panel.scrollHeight>panel.clientHeight+3||rows.clientHeight<32)issues.push(['rows',rows.clientHeight,panel.clientHeight,panel.scrollHeight])
        if(rows.scrollWidth>rows.clientWidth+3)issues.push(['horizontal',rows.scrollWidth,rows.clientWidth])
        for(const b of document.querySelectorAll('#menu button:enabled,.plate h2,.plate .kicker,.plate-time,.plate-stamp')){
          const r=b.getBoundingClientRect()
          if(r.width&&(b.scrollWidth>b.clientWidth+4||r.top< -2||r.bottom>innerHeight+2||r.left< -2||r.right>innerWidth+2))
            issues.push([b.dataset.action??b.className,b.scrollWidth,b.clientWidth])
        }
        return issues
      })
      if(problems.length)issues.push([width,problems])
      await page.screenshot({path:output+'/results-'+width+'.png'})
    }
    await page.setViewportSize({width:1920,height:1080})
    const after=await render(.01,2)
    assert.deepEqual(after.eye,still.eye)
    assert.equal(after.lens,still.lens)
    assert.equal(await ledger(),before)
    console.log('PHOTO',JSON.stringify(issues))
    assert.deepEqual(issues,[])
  }
  await press('v')
  await until('replay')
  await snap('title')
  const first=await render(.125,4)
  assert.equal(first.rate,1)
  await press('Space')
  const paused=await render(.125,6)
  assert.equal(paused.t,first.t);assert.equal(paused.rate,0)
  await press('ArrowRight')
  assert.ok(Math.abs((await render()).t-first.t-5)<1e-4)
  await press('ArrowUp')
  await press('Space')
  assert.equal((await render(.125,4)).rate,1.5)
  await click('confirm')
  await click('reset')
  assert.ok((await render()).t<0)
  await press('Space')
  const seek=async t=>{
    await page.locator('#tc-slider').evaluate((b,t)=>{
      b.valueAsNumber=t
      b.dispatchEvent(new Event('input',{bubbles:true}))
    },t)
    return render()
  }
  for(const [i,t] of [1.8,4.2,6.12,8.5,12,16,24,41,61,race.result.time-1.42].entries()){
    const data=await seek(t)
    assert.ok(data.eye.every(Number.isFinite)&&Number.isFinite(data.lens))
    await snap('director-'+String(i).padStart(2,'0'))
  }
  await seek(6.75)
  for(const [i,name] of ['trackside','chase','aerial','cockpit','director'].entries()){
    await press('c')
    const shot=await snap(name)
    assert.equal(shot.angle,(i+1)%5)
  }
  await press('x')
  const wing=await snap('flyby')
  assert.ok(wing.wing&&wing.flight)
  await press('ArrowRight')
  const preview=await render(.125)
  assert.ok(preview.wing&&Math.abs(preview.t-wing.t-5)<1e-4)
  await press('Space')
  const roll=await render(.05,112)
  assert.ok(roll.wing&&roll.rate===1.5&&roll.flight!==preview.flight)
  assert.equal(roll.trim,.82)
  await press('Space')
  await snap('wing')
  await press('v')
  assert.ok(await page.locator('.telecast').isHidden())
  await snap('clean')
  await page.mouse.click(100,100)
  assert.ok(await page.locator('.telecast').isVisible())
  for(const [width,height] of [[1280,720],[375,812],[844,390],[320,640],[3840,2160],[2560,1440],[1920,1080]]){
    await page.setViewportSize({width,height})
    await snap('size-'+width)
  }
  await click('wing')
  assert.equal((await render()).wing,false)
  await page.evaluate(()=>window.game.action('garage',true))
  assert.equal((await render()).wing,true)
  await press('c')
  assert.equal((await render()).wing,false)
  await click('line')
  assert.ok(Math.abs((await render()).t-(race.result.time-8))<.001)
  await seek(race.result.time-.15)
  await render(.1,4)
  assert.equal((await snap('line')).rate,0)
  await press('Escape')
  await until('results')
  await render()
  assert.equal(await ledger(),before,'playback mutated the race, battle or save')
  await click('watch')
  await until('replay')
  await render(.1,5)
  await click('back')
  assert.equal(await ledger(),before)
  await click('finish')
  await until('play')
  await render(.1,5)
  assert.ok(await page.evaluate(()=>!game.drive.session&&!game.recording&&!game.playback))
  assert.deepEqual(errors,[])
  console.log('Replay passed')
}finally{await browser.close()}
