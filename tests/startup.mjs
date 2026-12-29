/** Measure a production page from a fresh profile through a normal grid start.
 * Use GAME_URL with the launcher's local URL, or npm run preview. Optional
 * MBPS and RTT values throttle the browser's network. BASELINE=1 accepts
 * the older, unpacked build for local, side-by-side measurements. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'

const env=process.env,output='artifacts/'+(env.OUT||'startup')
const url=new URL(env.GAME_URL||'http://127.0.0.1:4173/')
const gl=env.FILM==='webgl'
if(gl)url.searchParams.set('webgl','')
mkdirSync(output,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  const cdp=await page.context().newCDPSession(page)
  const failures=[],files=[]
  page.on('response',r=>{
    const f=new URL(r.url()).pathname
    if(r.status()>=400)failures.push([r.status(),f])
    else files.push(f)
  })
  const press=k=>page.keyboard.press(k)
  const screen=s=>page.waitForFunction(t=>document.body.dataset.screen===t,s,{timeout:160000})
  const snap=id=>page.screenshot({path:output+'/'+id+'.jpg',quality:94})
  const mark=()=>page.evaluate(()=>Math.round(performance.now()))
  await cdp.send('Network.enable')
  if(+env.MBPS>0){
    const limit=+env.MBPS*125000
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:+env.RTT||35,
      downloadThroughput:limit,uploadThroughput:limit})
  }
  await page.addInitScript(()=>{
    performance.setResourceTimingBufferSize(1024)
    window.music=[]
    const play=HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play=function(...args){
      if(this instanceof HTMLAudioElement&&!window.music.includes(this))window.music.push(this)
      return play.apply(this,args)
    }
    window.driveSamples=[]
    window.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||window.driveSamples.length)return
      const now=performance.now()
      const take=()=>{
        window.driveSamples.push(Math.round(10*(performance.now()-now))*.1)
        if(window.driveSamples.length<15)requestAnimationFrame(take)
      }
      requestAnimationFrame(take)
    },true)
    window.steps=[]
    window.tasks=[]
    new PerformanceObserver(e=>{
      for(const row of e.getEntries())window.tasks.push([Math.round(row.startTime),Math.round(row.duration)])
    }).observe({type:'longtask',buffered:true})
    const observer=new MutationObserver(()=>{
      const boot=document.querySelector('#loading')
      if(!boot)return
      const step=boot.classList.contains('ready')?'Ready':document.querySelector('#status')?.textContent.split('  ·  ')[0]
      if(step&&step!==window.steps.at(-1)?.[0])window.steps.push([step,Math.round(performance.now())])
      if(step==='Ready')observer.disconnect()
    })
    observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class']})
  })
  const traffic=()=>page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin+'/'))
    .map(e=>[new URL(e.name).pathname,e.encodedBodySize,e.transferSize,Math.round(e.startTime),Math.round(e.responseEnd)]))
  const volume=rows=>+(rows.reduce((s,r)=>s+r[1],0)*1e-6).toFixed(3)
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:85000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:240000})
  await screen('home')
  const home=await mark(),loaded=await traffic()
  const steps=await page.evaluate(()=>window.steps)
  console.log('Home',home,volume(loaded),'MB',JSON.stringify(steps))
  await snap('home')
  await press('Enter');await screen('play')
  await press('F3');await page.waitForTimeout(820)
  const stats=await page.locator('#statistics').innerText()
  assert.match(stats,gl?/WebGL 2/:/WebGPU/)
  const first=await page.evaluate(()=>window.driveSamples)
  console.log('Enter to first five callbacks',first.slice(0,5).map(x=>x.toFixed(1)))
  await snap('play')
  await press('e');await screen('brief')
  await snap('brief')
  const start=await mark()
  await press('Enter');await screen('play')
  const grid=await mark()
  await page.waitForTimeout(2000)
  await snap('grid')
  const all=await traffic()
  const tasks=await page.evaluate(()=>window.tasks)
  const log={home,grid,first,wait:grid-start,homeMB:volume(loaded),totalMB:volume(all),
    requests:all.length,stats,steps,tasks,all,failures,errors}
  writeFileSync(output+'/data.json',JSON.stringify(log,null,2))
  console.log('Grid',grid,grid-start,'ms wait',volume(all),'MB',all.length,'requests',stats)
  assert.ok(!files.some(s=>s.includes('/radio/')),'radio fetched while off')
  if(!env.BASELINE){
    for(const f of ['paddock.flac','island.flac','blocks.bin.gz','gt.glb.gz','stone.bin.gz','trees.bin.gz','terrain.bin.gz']){
      const n=files.filter(u=>u.endsWith('/'+f)).length
      assert.equal(n,1,'expected one request for '+f)
    }
    assert.ok(!files.some(s=>s.endsWith('.glb')||s.endsWith('/paddock.wav')||s.endsWith('/island.wav')))
  }
  await press('Escape');await screen('pause')
  await page.locator('[data-action=leave]').click()
  await screen('play')
  await press('g');await screen('garage')
  await press('t')
  await page.locator('.workshop').waitFor()
  await page.waitForTimeout(350)
  await snap('garage')
  await press('Escape');await press('Escape')
  await screen('play')
  await Promise.all([page.waitForResponse(r=>r.url().includes('/radio/')&&r.ok(),{timeout:15000}),press('F2')])
  await page.waitForFunction(()=>window.music.some(el=>!el.paused&&el.currentTime>.7&&
    el.readyState>=3&&el.currentSrc.includes('/radio/sprint.ogg')),null,{timeout:16000})
  assert.deepEqual(errors,[])
  assert.deepEqual(failures,[])
}finally{await browser.close()}
