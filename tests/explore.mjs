/** Fresh save. Browse the whole atlas, drive to Svaneke Fyr on the keyboard,
 * claim its reward, reload and travel there. Also smoke-test the light controls.
 * Run with a local dev server. Set FILM=webgl to exercise the other backend. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
const width=+(process.env.WIDTH||1440),height=+(process.env.HEIGHT||810)
const out=process.env.OUT||'explore'
const {page,browser,errors}=await openBrowser({width,height})
const key=k=>page.keyboard.press(k)
const step=async(...keys)=>{for(const k of keys)await key(k)}
const click=a=>page.locator('[data-action="'+a+'"]:visible').first().click({timeout:2600})
const snap=async label=>{
  await page.waitForTimeout(300)
  await page.screenshot({path:'artifacts/'+out+'-'+label+'.png'})
}
const state=()=>page.evaluate(()=>{
  const g=window.game,d=g.drive,car=d.car,c=g.career
  return {screen:g.screen,mode:g.stage.backend,cash:c.data.cash,spots:c.data.spots,
    target:d.guide?.target.spot,id:d.places[g.atlas.selectedSpot]?.id,route:d.guide?.remaining,
    light:c.options.light,shown:g.clock.shown.hour,weather:g.clock.shown.weather,beams:g.fleet.lights,x:car.x,z:car.z,v:car.speed*3.6}
})
const wait=async()=>{
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await page.waitForFunction(()=>window.game?.screen==='home')
}
try{
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await wait()
  const fresh=await state()
  console.log(fresh)
  assert.equal(fresh.cash,3500)
  await step('m','l')
  await snap('map')
  const places=await page.evaluate(()=>window.game.drive.places.length)
  assert.equal(places,23)
  const ids=new Set()
  for(let i=0;i<places;i++){
    const [id,card]=await page.evaluate(async()=>{
      const g=window.game
      const img=document.querySelector('.postcard img')
      await img.decode()
      return [g.drive.places[g.atlas.selectedSpot].id,[img.naturalWidth,img.naturalHeight]]
    })
    ids.add(id)
    assert.deepEqual(card,[900,400])
    if(i===5)await snap('north')
    await key('ArrowRight')
  }
  assert.equal(ids.size,places)
  assert.equal((await state()).id,'svaneke')
  const steps=[...ids].indexOf('melsted')
  assert.ok(steps>0)
  await step(...Array(steps).fill('ArrowRight'),'Enter')
  let s=await state()
  assert.equal(s.target,'melsted')
  assert.ok(s.route>2000)
  await key('m')
  assert.equal((await state()).id,'melsted')
  await step(...Array(steps).fill('ArrowLeft'),'Enter','i')
  await snap('gold')
  await key('i')
  await snap('blue')
  await key('h')
  assert.equal((await state()).beams,false)
  await snap('off')
  await step('h','v')
  assert.equal((await state()).screen,'photo')
  await snap('photo')
  await key('i')
  assert.equal((await state()).shown,0)
  await click('forecast')
  await click('sky-fog')
  await key('Enter')
  assert.equal((await state()).weather,'fog')
  assert.equal((await state()).light,2)
  await step('Escape','o')
  await snap('settings')
  await click('forecast')
  assert.equal((await state()).weather,'changing')
  await click('cycle-0')
  await key('Enter')
  assert.equal((await state()).light,2)
  await key('Escape')
  // Only W/A are sent to the game. Aim down the quay and into the left bend.
  await page.keyboard.down('w')
  const until=Date.now()+14000
  while(Date.now()<until){
    s=await state()
    if(s.spots.includes('svaneke'))break
    if(s.z<5018&&s.z>5004||s.z<4976&&s.z>4965){
      await page.keyboard.down('a')
      await page.waitForTimeout(97)
      await page.keyboard.up('a')
      await page.waitForTimeout(337)
    }else await page.waitForTimeout(62)
  }
  await page.keyboard.up('w')
  await snap('reward')
  console.log(s)
  assert.deepEqual(s.spots,['svaneke'])
  assert.equal(s.cash,3950)
  await page.reload()
  await wait()
  s=await state()
  assert.equal(s.light,2)
  assert.equal(s.cash,3950)
  await key('l')
  for(let i=0;i<places&&(await state()).id!=='svaneke';i++)await key('ArrowRight')
  await snap('claimed')
  await click('visit')
  await page.waitForTimeout(600)
  s=await state()
  console.log(s)
  assert.equal(s.cash,3950)
  assert.equal(s.screen,'play')
  assert.ok(Math.hypot(s.x-7936,s.z-4888)<62)
  assert.equal(errors.length,0)
  console.log('All 23 postcards, route selection, reward, repeat visit and time of day passed.')
}catch(e){
  await snap('error')
  console.log(await state().catch(()=>({})))
  throw e
}finally{await browser.close()}
