/** Exercise both lanes, rewind, prize, replay and the playable approaches at
 * the airfield. The display is stepped. Measure frame rate with grid.mjs. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const env=process.env,out='artifacts/'+(env.OUT||'crossring')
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

  const high=env.HIGH==='1'
  await press('k');await wait('map');await shot('airfield')
  assert.match(await page.locator('#map-event').innerText(),/Dirt Circuit/i)
  await press('e');await wait('brief')
  await shot('brief')
  assert.match(await page.locator('.dirt-circuit').innerText(),/Gravel setup/i)
  await press('ArrowRight')
  assert.match(await page.locator('.switches .on').innerText(),/Club/i)
  await press('ArrowLeft')
  await press('u');await wait('brief')
  await press('t');await wait('garage')
  await press('Enter');await wait('brief')
  assert.equal(await page.evaluate(()=>window.game.career.tune()),'gravel')
  await press('j');await wait('forecast');await press('Escape');await wait('brief')
  await shot('fitted')
  await press('Escape');await wait('map')
  await click('jumps');await wait('play')
  await shot('approach')
  assert.match(await page.locator('#invitation').innerText(),/Dirt Circuit/i)
  await press('Enter');await wait('brief')
  await press('Enter');await wait('play')
  await press('Escape');await wait('pause')
  await click('leave');await wait('play');await shot('outside')
  assert.equal(await page.evaluate(()=>window.game.drive.atCrossring),true)
  await press('k');await wait('map')
  await click('circuit');await wait('brief')
  await press('Enter');await wait('play')
  await page.evaluate(async({high,view})=>{
    const g=window.game,d=g.drive,r=d.session
    g.career.options.view=view
    const {Driver}=await import('/src/race/ai.ts')
    window.pilot=()=>{
      const pace=new Driver(high?r.outside:r.event.line,4,.9,g.island.ground,0,true)
      pace.reset(r.player.s)
      g.inputOverride=()=>pace.update(d.car,r.player.s,r.cars,r.player.s)
    }
    const ramps=new Set()
    window.toMark=async(at,s)=>{
      let step=0
      while(!r.result&&r.elapsed<140&&(at!==null?r.elapsed<at:r.player.s<s)){
        const dt=.1
        g.simulation(dt,g.controls.sample())
        g.render(dt);g.frameCounter++
        if(!d.car.wheels.some(w=>w.grounded)&&Math.abs(r.player.s%r.event.lapLength-412)<14)
          ramps.add(r.lap+':'+(r.guidance===r.outside?'high':'low'))
        if(!r.result&&++step%2===0)await new Promise(requestAnimationFrame)
      }
      return {elapsed:r.elapsed,s:r.player.s,gate:r.player.next,resets:r.resets,
        air:[...ramps],finish:r.result,count:r.entrants.length,seat:r.entrants.indexOf(r.player)}
    }
  },{high,view:+env.VIEW||0})
  const time=t=>page.evaluate(t=>window.toMark(t),t)
  const progress=s=>page.evaluate(s=>window.toMark(null,s),s)
  const initial=await time(-1.85)
  assert.equal(initial.count,6);assert.equal(initial.seat,3)
  await shot('grid')
  await page.keyboard.down('w')
  const launch=await time(1.53)
  assert.ok(launch.s>13)
  await page.keyboard.up('w')
  await page.evaluate(()=>window.pilot())
  for(const s of [52,171,210,269,309,327,398,413,456]){
    const a=await progress(s);await shot('race-'+s)
    console.log(s,a.elapsed.toFixed(2),a.resets)
  }
  if(!env.FAST){
    const past=await progress(471)
    await press('Backspace');await wait('retake')
    await page.locator('#tc-slider').evaluate(el=>{
      el.valueAsNumber=0
      el.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await paint(.1,10);await shot('retake')
    await press('Enter');await wait('play')
    const resumed=await page.evaluate(()=>{
      window.pilot()
      return window.game.drive.session.elapsed
    })
    assert.ok(resumed<past.elapsed-7.5)
  }
  for(const s of [512,544,607,844,976,1080]){
    const a=await progress(s);await shot('race-'+s)
    console.log(s,a.elapsed.toFixed(2),a.resets)
  }
  const done=await time(140)
  console.log('Result',JSON.stringify(done))
  assert.ok(done.finish)
  assert.equal(done.gate,14)
  assert.equal(done.resets,0)
  assert.deepEqual(done.air,high?['1:high','2:high']:['1:low','2:low'])
  await wait('results');await shot('results')
  const stats=()=>page.evaluate(()=>{
    const c=window.game.career.data
    return {score:c.crossring.gt,cash:c.cash,jumps:c.jumps,record:c.records.crossring,visits:c.visited}
  })
  const award=await stats()
  assert.equal(award.score.best,done.finish.time)
  assert.equal(award.cash,3500+done.finish.total)
  assert.equal(done.finish.bonus,done.finish.place===1?1200:0)
  assert.deepEqual(award.jumps,{})
  assert.equal(award.record,undefined)
  assert.ok(!award.visits.includes('crossring'))
  await press('v');await wait('replay');await paint()
  await page.locator('#tc-slider').evaluate(el=>{
    el.valueAsNumber=el.max*.38;el.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await press('c');await paint(.05,3);await shot('replay')
  await press('Escape');await wait('results')
  await press('Enter');await wait('play')
  assert.ok(await page.evaluate(()=>window.game.drive.atCrossring))
  await press('e');await wait('brief')
  assert.deepEqual(await stats(),award)
  await shot('best')
  assert.deepEqual(errors,[])
  console.log('Dirt Circuit verified',backend,high?'high':'low')
}finally{await browser.close()}
