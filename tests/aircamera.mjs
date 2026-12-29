/** Freeze the combat and photograph each subject using the player controls.
 * Exercise both types of flight and verify Off, save and forecast behavior. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,readFileSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'aircamera')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:65000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:5000})
  const render=async(step=0,count=3)=>page.evaluate(async({step,count})=>{
    const g=window.game
    for(let i=0;i<count;i++){g.render(step);g.frameCounter++;await new Promise(requestAnimationFrame)}
    const a=g.airshow.air,cam=g.stage.camera
    return {screen:g.screen,menu:g.subjects,target:g.subject,label:g.skyCam.label,eye:cam.position.toArray(),
      lens:cam.fov,wing:g.airborne,time:a.time,mode:a.mode,cash:g.career.data.cash,car:g.drive.car.x}
  },{step,count})
  const issues=[]
  const snap=async label=>{
    const d=await render()
    await page.screenshot({path:out+'/'+label+'.png'})
    const over=await page.evaluate(()=>[...document.querySelectorAll('.photo-tools button')]
      .filter(b=>b.offsetWidth&&(b.scrollWidth>b.clientWidth+4||b.getBoundingClientRect().right>innerWidth+2||b.getBoundingClientRect().left< -2||b.getBoundingClientRect().bottom>innerHeight+1))
      .map(b=>b.dataset.action))
    if(over.length)issues.push([label,over])
    console.log(label,'subject',d.target,'fov',d.lens.toFixed(2),over)
    return d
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
  await press('Enter');await until('play')
  const live=await render(.052,9)
  assert.equal(live.mode,2)
  await press('v');await until('photo')
  const parked=await snap('car')
  assert.deepEqual(parked.menu,['lark','mako','needle','talon','anvil','portal'])
  for(const name of parked.menu){
    await press('c')
    const view=await snap(name)
    assert.ok(view.wing&&view.target===name)
    assert.match(view.label,new RegExp(name==='portal'?'Eclipse':name,'i'))
    assert.equal(view.time,live.time)
    assert.ok(view.eye.every(Number.isFinite)&&Number.isFinite(view.lens))
  }
  const lens=await render()
  await page.mouse.move(900,510)
  await page.mouse.down()
  await page.mouse.move(1050,539,{steps:10})
  await page.mouse.up()
  await page.mouse.wheel(0,-195)
  await page.waitForTimeout(100)
  const orbit=await snap('orbit')
  assert.ok(orbit.lens<lens.lens)
  assert.notDeepEqual(orbit.eye,lens.eye)
  await press('j');await until('forecast')
  await click('sky-damp')
  await click('weatherApply');await until('photo')
  const rain=await snap('damp')
  assert.deepEqual(orbit.eye,rain.eye)
  assert.equal(orbit.lens,rain.lens)
  const save=page.waitForEvent('download')
  await press('Enter');await render()
  const file=await save
  assert.match(file.suggestedFilename(),/Eclipse.*\.png$/)
  await file.saveAs(out+'/capture.png')
  const size=readFileSync(out+'/capture.png')
  assert.deepEqual([size.readUInt32BE(16),size.readUInt32BE(20)],[1920,1080])
  for(const [width,height] of [[1280,720],[965,583],[844,390],[740,360],[520,680],[390,844],[360,740],[320,640],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(100)
    await snap('size-'+width)
  }
  await click('camera')
  assert.equal((await render()).wing,false)
  await press('ArrowLeft')
  assert.equal((await render()).target,'portal')
  await press('Escape');await until('play')
  const back=await render()
  assert.ok(!back.wing&&back.cash===live.cash&&back.car===live.car&&back.time===live.time)
  for(const [mode,menu] of [[1,['lark','mako']],[0,[]]]){
    await press('o');await until('options')
    await click('airPrev')
    await press('Escape');await until('play')
    await render(.03)
    await press('v')
    await until('photo')
    const d=await render()
    assert.equal(d.mode,mode)
    assert.deepEqual(d.menu,menu)
    await page.evaluate(()=>window.game.action('camera',true))
    const after=await snap('mode-'+mode)
    assert.equal(after.wing,!!mode)
    await press('Escape');await until('play')
  }
  assert.deepEqual(issues,[])
  assert.deepEqual(errors,[])
}finally{await browser.close()}
