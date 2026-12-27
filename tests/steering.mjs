/** Exercise the release controls and native save in an isolated browser. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const url=new URL(process.env.GAME_URL||'http://127.0.0.1:4173/')
const gl=process.env.FILM==='webgl'
if(gl)url.searchParams.set('webgl','')
const dir='artifacts/steering/'+(url.protocol==='https:'?'public-':'')+(gl?'gl':'gpu')+'/'
mkdirSync(dir,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('bornholm.rundt.76.v1')))
const press=k=>page.keyboard.press(k)
const click=k=>page.locator('[data-action="'+k+'"]').click({timeout:17000})
const wait=s=>page.waitForFunction(k=>document.body.dataset.screen===k,s,{timeout:35000})
const shot=name=>page.screenshot({path:dir+name+'.png'})
const choice=page.locator('.setting:has([data-action="steeringNext"])')
const value=()=>choice.locator('strong').innerText().then(s=>s.toLowerCase())
const load=async()=>{
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:85000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:180000})
  await press('o')
  await wait('options')
}
const failures=[]
page.on('response',r=>{if(r.status()>=400)failures.push([r.status(),r.url()])})
try{
  await load()
  assert.equal(await value(),'direct')
  for(const [width,height] of [[1920,1080],[1280,720],[390,844]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(330)
    await choice.scrollIntoViewIfNeeded()
    const fit=await choice.evaluate(e=>{
      const r=e.getBoundingClientRect(), l=e.firstElementChild.getBoundingClientRect()
      return r.left>=0 && r.right<=innerWidth+.5 && r.top>=0 && r.bottom<=innerHeight+.5 &&
        l.right<=e.lastElementChild.getBoundingClientRect().left && e.scrollWidth<=e.clientWidth+1
    })
    await shot('settings-'+width)
    assert.ok(fit,'Steering selector at '+width)
  }
  await click('steeringPrev')
  assert.equal(await value(),'smooth')
  assert.equal((await save()).options.steering,0)
  await click('steeringPrev')
  assert.equal(await value(),'quick')
  assert.equal((await save()).options.steering,2)
  await page.setViewportSize({width:1920,height:1080})
  await load()
  assert.equal(await value(),'quick')
  await click('steeringPrev')
  assert.equal(await value(),'direct')
  assert.equal((await save()).options.steering,1)
  await press('o');await wait('home')
  await press('Enter');await wait('play')
  await press('k')
  await click('runway')
  await wait('play')
  await press('F3')
  const speed=kmh=>page.waitForFunction(s=>Number(document.getElementById('speed').innerText)>=s,kmh,{timeout:30000})
  await page.keyboard.down('w')
  for(const kmh of [100,195]){
    await speed(kmh)
    const stats=await page.locator('#statistics').innerText()
    console.log('Runway',await page.locator('#speed').innerText(),stats.replaceAll('\n',' '))
    assert.match(stats,gl?/WebGL/i:/WebGPU/i)
    await shot('runway-'+kmh)
  }
  await page.keyboard.press('d',{delay:170})
  await page.keyboard.press('a',{delay:170})
  await page.keyboard.up('w')
  await shot('change')
  await press('r')
  await page.waitForFunction(()=>Number(document.getElementById('speed').innerText)<4)
  await press('o')
  await wait('options')
  await click('steeringNext')
  assert.equal(await value(),'quick')
  await press('o')
  await wait('play')
  await page.keyboard.down('w')
  await speed(65)
  await page.keyboard.press('d',{delay:440})
  await page.keyboard.up('w')
  await shot('quick')
  await press('Escape')
  await wait('pause')
  assert.deepEqual(errors,[])
  assert.deepEqual(failures,[])
  console.log('Direct default, Smooth and Quick, reload, three layouts, runway and live steering passed.')
}catch(e){
  await shot('error')
  console.log('Context',await page.locator('body').innerText().then(s=>s.slice(0,440)))
  throw e
}finally{await browser.close()}
