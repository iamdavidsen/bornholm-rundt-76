/** Local replay camera and encoder integration. Uses the real race tape.
 * Run against Vite. FILM=webgl, WIDTH, HEIGHT, LONG=1 and OUT are optional. */
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const {WIDTH=1920,HEIGHT=1080,PORT=5173,OUT='clips',LONG,FILM=''}=process.env
const out='artifacts/'+OUT
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+WIDTH,height:+HEIGHT,backend:process.env.BACKEND||'vulkan'})
const press=key=>page.keyboard.press(key)
const wait=ms=>page.waitForTimeout(ms)
const screen=name=>page.waitForFunction(t=>window.game?.screen===t,name,{timeout:85000})
const button=name=>page.locator('[data-action="'+name+'"]:visible').first()
const shot=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:92})
const details=()=>page.evaluate(()=>{
  const g=window.game,c=g.stage.renderer.domElement,p=g.playback
  return {screen:g.screen,mode:p?.mode,rate:p?.rate,time:p?.time,wing:p?.wing,cash:g.career.data.cash,
    result:g.drive.session.result,width:c.width,height:c.height,linked:!!g.audio.recording,inputs:window.mics,
    tracks:window.takes.map(t=>t.getTracks().map(t=>[t.kind,t.readyState]))}
})
const preview=page.locator('.tc-preview')
const reports=[]
async function saved(label){
  await preview.waitFor({state:'visible',timeout:39000})
  const video=preview.locator('video')
  assert.ok(await video.isVisible(),await preview.locator('p').textContent())
  await page.waitForFunction(()=>document.querySelector('.tc-preview video')?.readyState>=2,null,{timeout:7000})
  const row=await video.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration}))
  const event=page.waitForEvent('download')
  await button('saveClip').click()
  const file=await event
  const name=file.suggestedFilename()
  assert.match(name,/^Bornholm-76-.+\.(mp4|webm)$/i)
  const dest=label+'.'+name.split('.').at(-1)
  await file.saveAs(out+'/'+dest)
  assert.ok(row.width>0&&row.height>0&&row.width<=1920&&row.height<=1080)
  assert.ok(Number.isFinite(row.duration)&&row.duration>.2)
  await video.evaluate(v=>{v.currentTime=v.duration*.55})
  await page.waitForFunction(()=>!document.querySelector('.tc-preview video').seeking)
  await shot(label+'-preview')
  const s=await details()
  assert.equal(s.inputs,0)
  assert.equal(s.linked,false)
  assert.ok(s.tracks.every(t=>t.every(([,state])=>state==='ended')))
  const report={label,...row,tracks:s.tracks.at(-1),file:dest,caption:await preview.locator('p').textContent()}
  assert.ok(report.caption.includes(row.width+' × '+row.height),JSON.stringify(report))
  reports.push(report);console.log(JSON.stringify(report))
  await press('Escape')
  await preview.waitFor({state:'hidden',timeout:5000})
  assert.equal(await video.getAttribute('src'),null)
  return report
}
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.addInitScript(()=>{
    window.takes=[];window.mics=0
    const capture=HTMLCanvasElement.prototype.captureStream
    HTMLCanvasElement.prototype.captureStream=function(...args){
      const stream=capture.apply(this,args)
      window.takes.push(stream)
      return stream
    }
    if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{window.mics++;throw Error('No input allowed')}
  })
  await page.goto(`http://127.0.0.1:${PORT}/?test&${FILM}`)
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await screen('home')
  await page.evaluate(()=>{
    const g=window.game
    Object.assign(g.career.options,{quality:4,resolution:1})
    g.quality.apply()
    window.draw=g.pacer.draw
    g.pacer.draw=()=>false
  })
  await press('x');await screen('brief')
  await press('Enter');await screen('play')
  const backend=await page.evaluate(async()=>{
    const g=window.game,d=g.drive,s=d.session
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,4,.5,g.island.ground)
    pace.reset(s.player.s)
    g.inputOverride=()=>pace.update(d.car,s.player.s,s.cars,s.player.s)
    while(!s.result&&s.elapsed<170)g.simulation(1/15,{})
    g.inputOverride=null
    if(!s.result)throw Error('No finish')
    return g.stage.backend
  })
  await screen('results')
  const initial=await details()
  assert.deepEqual(initial.tracks,[])
  await press('v');await screen('replay')
  await page.evaluate(()=>{
    const g=window.game
    g.playback.paused=true;g.lastTime=0;g.pacer.draw=window.draw
  })
  await wait(350)
  await shot('replay')
  await press('k')
  await wait(800)
  const recording=await details()
  console.log(backend,recording.width,recording.height)
  assert.equal(recording.linked,true)
  assert.ok(recording.width<=1920&&recording.height<=1080)
  assert.equal(recording.rate,1)
  await shot('recording')
  await press('v')
  assert.ok(await page.locator('.telecast').isHidden())
  assert.ok(await button('clip').isVisible())
  await wait(900);await press('x')
  await wait(800)
  assert.equal((await details()).wing,true)
  await press('ArrowDown');await wait(800);await press('k')
  const mixed=await saved('runway')
  assert.ok(mixed.tracks.some(([name])=>name==='audio'))
  assert.ok(mixed.duration>2.9&&mixed.duration<6)
  const back=await details()
  assert.equal(back.width,initial.width);assert.equal(back.height,initial.height)
  assert.equal(back.rate,0)
  await press('ArrowUp');await press('c')
  await button('clip').click();await wait(330)
  await press('Escape')
  await wait(220)
  assert.ok(await preview.isHidden())
  assert.equal((await details()).linked,false)
  await press('n');await press('l')
  await wait(330);await press('ArrowRight')
  await press('k')
  const silent=await saved('finish')
  assert.equal(silent.tracks.length,1)
  assert.equal(silent.tracks[0][0],'video')
  await press('n')
  // At the end K starts another take from the final eight seconds.
  await press('k');await wait(600)
  const again=await details()
  assert.ok(again.time<back.result.time-5)
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await saved('blur')
  const sizes=[[1440,810],[1120,620],[844,390],[740,360],[560,760],[390,844],[360,740],[320,640]]
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height})
    await wait(165)
    const overlaps=await page.evaluate(()=>{
      const nodes=Array.from(document.querySelectorAll('.tc-actions button, .tc-caption > *'))
        .map(n=>n.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0)
      return nodes.some((n,i)=>n.x<0||n.right>innerWidth+.5||nodes.slice(i+1).some(m=>m.right>n.x+.5&&m.x<n.right-.5))
    })
    if(overlaps)await shot('header-'+width)
    assert.equal(overlaps,false,'Replay tools overlap at '+width)
    if([1440,740,390,320].includes(width))await shot('size-'+width)
  }
  await page.setViewportSize({width:1280,height:720})
  await wait(200)
  await press('r');await press('k');await wait(450)
  await page.setViewportSize({width:1366,height:768})
  await saved('resize')
  if(LONG){
    await page.setViewportSize({width:+WIDTH,height:+HEIGHT})
    await wait(300)
    await press('r');await press('k')
    const long=await saved('limit')
    assert.ok(long.duration>29.5&&long.duration<30.6)
  }
  await page.evaluate(()=>{
    window.capture=HTMLCanvasElement.prototype.captureStream
    HTMLCanvasElement.prototype.captureStream=()=>{throw new Error('Rejected')}
  })
  await press('k');await preview.waitFor({state:'visible'})
  assert.ok(await preview.locator('video').isHidden())
  assert.ok(await preview.locator('[data-action=saveClip]').isHidden())
  await press('Escape')
  await page.evaluate(()=>{HTMLCanvasElement.prototype.captureStream=window.capture})
  const after=await details()
  assert.equal(after.linked,false)
  assert.equal(after.inputs,0)
  assert.deepEqual(after.result,initial.result)
  assert.equal(after.cash,initial.cash)
  await press('Escape');await screen('results')
  await page.evaluate(()=>{window.MediaRecorder=undefined})
  await press('v');await screen('replay')
  assert.ok(await page.locator('[data-action=clip]').isHidden())
  await press('k');await press('Escape');await screen('results')
  assert.deepEqual(errors,[])
  writeFileSync(out+'/report.json',JSON.stringify({backend,reports,errors}))
  console.log('Replay, sound, silence, camera change, pause, resize, disabled recorder and cleanup passed.')
}catch(e){
  await shot('failed').catch(()=>{})
  const context=await details().catch(()=>({}))
  console.error(JSON.stringify({...context,result:undefined}))
  throw e
}finally{await browser.close()}
