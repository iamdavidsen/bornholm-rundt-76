/** Exercise the real menus, flight cues, track rewind, and the full race
 * via Vite. Physics still ticks at 120 Hz. Step display time explicitly
 * between pictures. Use grid.mjs for real-time performance numbers. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const env=process.env,out='artifacts/'+(env.OUT||'third-light')
const {browser,page,errors}=await openBrowser({width:+env.WIDTH||1920,height:+env.HEIGHT||1080})
const press=key=>page.keyboard.press(key)
const wait=name=>page.waitForFunction(mode=>window.game?.screen===mode,name,{timeout:85000})
const click=key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:8000})
const paint=(dt=0,count=2)=>page.evaluate(async({dt,count})=>{
  const g=window.game
  for(let i=0;i<count;i++){
    g.render(dt);g.frameCounter++
    await new Promise(requestAnimationFrame)
  }
},{dt,count})
const shot=async label=>{
  await paint()
  await page.screenshot({path:out+'/'+label+'.jpg',quality:94})
}
mkdirSync(out,{recursive:true})
try{
  await page.routeWebSocket('**/*',()=>{})
  if(env.OFF)await page.addInitScript(()=>localStorage.setItem('bornholm.rundt.76.v1',JSON.stringify({options:{air:0}})))
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await wait('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  const backend=await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    Object.assign(g.career.options,{quality:4,resolution:1})
    g.quality.apply()
    return g.stage.backend
  })
  console.log(backend)
  await shot('home')
  await press('b');await wait('brief')
  assert.match(await page.locator('.opponents').innerText(),/Holm[\s\S]+Møller/)
  await press('ArrowRight')
  assert.match(await page.locator('.switches .on').innerText(),/Club/i)
  await press('ArrowLeft')
  await press('u');await wait('brief')
  await press('t');await wait('garage');await press('Escape');await wait('brief')
  await press('j');await wait('forecast');await press('Escape');await wait('brief')
  await shot('brief')
  if(env.OFF){
    await press('Enter');await wait('play')
    await shot('off')
    assert.equal(await page.evaluate(()=>window.game.airshow.air.mode),0)
    await press('Escape');await wait('pause')
    await click('leave');await wait('play')
    await press('Enter');await wait('brief')
    await click('invasion')
    await page.evaluate(async()=>{const a=window.game.airshow;await Promise.all([a.loading,a.patrols])})
  }
  await press('Enter');await wait('play')
  await page.evaluate(async view=>{
    const g=window.game,d=g.drive,r=d.session
    g.career.options.view=view
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(r.event.line,4,.72,g.island.ground)
    pace.reset(r.player.s)
    window.pilot=()=>pace.update(d.car,r.player.s,r.cars,r.player.s)
    window.clips=[]
    window.travel=async function(at,mark){
      let n=0
      while(!r.result&&r.elapsed<200&&(at!==null?r.elapsed<at:r.player.s<mark)){
        const dt=.1
        g.simulation(dt,g.controls.sample())
        g.render(dt);g.frameCounter++
        if(r.result)break
        const a=g.airshow.air
        for(const q of a.cues)if(['awaken','cross','collapse'].includes(q.kind))window.clips.push([q.kind,r.elapsed,r.player.s])
        if(++n%2===0)await new Promise(requestAnimationFrame)
      }
      const gate=g.airshow.air.gate
      return {elapsed:r.elapsed,s:r.player.s,resets:r.resets,screen:g.screen,tier:g.quality.tier,
        active:g.airshow.air.mode,showcase:gate.showcase,age:gate.age,phase:gate.closing,finish:r.result,cues:window.clips}
    }
  },+env.VIEW||0)
  const time=t=>page.evaluate(t=>window.travel(t),t)
  const progress=s=>page.evaluate(s=>window.travel(null,s),s)
  const grid=await time(-1.85)
  assert.equal(grid.active,2)
  assert.ok(grid.showcase>0&&grid.cues[0][0]==='awaken')
  await shot('awakening')
  await page.keyboard.down('w')
  const launch=await time(2.2)
  assert.ok(launch.s>9)
  await page.keyboard.up('w')
  await shot('launch')
  await page.evaluate(()=>{window.game.inputOverride=window.pilot})
  for(const s of [188,800,1460,1640,1720,1780,1840,1900,1960,2020,2100,2230]){
    const a=await progress(s);await shot('road-'+s)
    console.log(s,Math.round(a.elapsed*100)/100,a.resets)
  }
  const pass=await progress(2240)
  assert.deepEqual(pass.cues.map(q=>q[0]),['awaken','cross'])
  if(!env.FAST){
    await press('Backspace');await wait('retake')
    await page.locator('#tc-slider').evaluate(el=>{
      el.valueAsNumber=0
      el.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await paint(.1,10);await shot('retake')
    await press('Enter');await wait('play')
    const resume=await page.evaluate(async()=>{
      const g=window.game,r=g.drive.session
      const {Driver}=await import('/src/race/ai.ts')
      const pace=new Driver(r.event.line,4,.72,g.island.ground)
      pace.reset(r.player.s)
      g.inputOverride=()=>pace.update(g.drive.car,r.player.s,r.cars,r.player.s)
      window.clips=window.clips.filter(row=>row[1]<r.elapsed)
      return [r.elapsed,r.player.s]
    })
    assert.ok(resume[0]<pass.elapsed-7.5)
    assert.ok(resume[1]<pass.cues[1][2])
    const again=await progress(2240)
    assert.equal(again.cues.length,2)
    assert.ok(Math.abs(again.cues[1][1]-pass.cues[1][1])<.18)
    console.log('Replayed crossing',resume,again.cues)
  }
  for(const s of [2720,3430,4110,4410,4510,4560,4590,4615,4630,4650,4670]){
    const a=await progress(s);await shot('road-'+s)
    console.log(s,a.elapsed.toFixed(2),a.resets,a.showcase,a.age.toFixed(3))
  }
  const state=await time(200)
  assert.ok(state.finish&&state.cues.length===3&&state.cues[2][0]==='collapse',JSON.stringify(state))
  console.log(JSON.stringify(state))
  await wait('results');await shot('results')
  const check=()=>page.evaluate(()=>{
    const c=window.game.career.data
    return {best:c.eclipse.gt?.best,cash:c.cash,wins:c.eclipse.gt?.medal}
  })
  const award=await check()
  assert.equal(award.best,state.finish.time)
  assert.equal(award.cash,state.finish.balance)
  await press('v');await wait('replay');await paint()
  await press('x');await paint(.05,3)
  assert.equal(await page.evaluate(()=>window.game.playback.wing),true)
  for(const [name,t] of state.cues){
    await page.locator('#tc-slider').evaluate((el,time)=>{
      el.valueAsNumber=time
      el.dispatchEvent(new Event('input',{bubbles:true}))
    },name==='cross'?t-1.6:t+1.33)
    await shot('air-'+name)
  }
  await press('Escape');await wait('results')
  assert.deepEqual(await check(),award)
  await press('Enter');await wait('play');await paint(.02)
  assert.equal(await page.evaluate(()=>window.game.airshow.air.gate.showcase),0)
  await press('m');await wait('map')
  const pin=await page.evaluate(()=>{
    const g=window.game,a=g.atlas,c=document.querySelector('#island-map'),rect=c.getBoundingClientRect()
    const id=g.drive.starts.indexOf(g.drive.eclipse)
    const p=a.icons.find(el=>el.id===id)
    return p&&[rect.left+p.x,rect.top+p.y,a.hit(p.x,p.y)===id]
  })
  assert.ok(pin?.[2])
  await page.mouse.click(pin[0],pin[1])
  await page.locator('#map-panel h3').filter({hasText:'Third Light'}).waitFor({timeout:7000})
  const record=page.locator('#map-event .record')
  assert.match(await record.innerText(),/Car best/i)
  if(award.wins)assert.match(await record.innerText(),/Touring/i)
  await page.screenshot({path:out+'/map.jpg',quality:94})
  await press('Enter');await wait('play')
  assert.equal(await page.evaluate(()=>window.game.drive.guide?.target.id),'eclipse')
  assert.deepEqual(errors,[])
  console.log('Third Light grid, races, sky, replay, rewards and route OK')
}finally{await browser.close()}
