/** Exercise title-screen links on a development server, a release or Pages.
 * The only injected value is a clipboard stand-in. It can also reject writes. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'venue')
mkdirSync(out,{recursive:true})
const url=new URL(env.GAME_URL||'http://127.0.0.1:'+(env.TESTPORT||5173)+'/')
if(env.FILM)url.searchParams.set(env.FILM,'')
const {browser,page,errors}=await openBrowser({width:+env.WIDTH||1440,height:+env.HEIGHT||900})
const press=key=>page.keyboard.press(key)
const wait=view=>page.waitForFunction(t=>document.body.dataset.screen===t,view,{timeout:85000})
const shot=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:92})
const copy=page.locator('button[data-action=shareVenue]')
const enter=async hash=>{
  url.hash=hash
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:85000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:150000})
}
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
      if(window.offlineClipboard)throw Error('No clipboard')
      window.exhibitionLink=text
    }}})
  })
  for(const name of ['split-second','runway-29','third-light','dirt-circuit']){
    const hash='#event='+name
    await enter(hash)
    await wait('brief')
    const heading=await page.locator('.mako-cover h2').innerText()
    assert.equal(heading.toLowerCase().trim().replace(/\s+/g,'-'),name)
    await shot(name)
    if(name==='split-second')await press('c')
    else await copy.click({timeout:6000})
    await page.waitForFunction(h=>window.exhibitionLink?.endsWith(h),hash,{timeout:5500})
    const link=new URL(await page.evaluate(()=>window.exhibitionLink))
    assert.ok(link.origin===url.origin||link.origin==='https://iamdavidsen.github.io')
    assert.ok(!link.search&&!link.username&&!link.password)
    assert.equal(link.hash,hash)
    if(name==='runway-29'){
      await page.evaluate(()=>window.offlineClipboard=true)
      await press('c')
      const box=page.locator('.race-link-box input')
      await box.waitFor({timeout:5000})
      assert.equal(await box.inputValue(),link.href)
      await shot('manual')
      await press('Escape')
      await box.waitFor({state:'hidden',timeout:4000})
      await wait('brief')
      await page.evaluate(()=>window.offlineClipboard=false)
    }
    await press('Escape');await wait('home')
  }
  await enter('#event=mill')
  await page.evaluate(()=>new Promise(requestAnimationFrame))
  await wait('home')
  await enter('#event=split-second')
  await wait('brief')
  await press('Enter');await wait('play')
  await page.keyboard.down('w')
  await page.waitForFunction(()=>+document.getElementById('speed').innerText>51,undefined,{timeout:30000})
  await page.keyboard.up('w')
  await shot('go')
  // An incoming link must never replace a hot race or touch its pause state.
  await page.evaluate(()=>location.hash='#event=third-light')
  await page.evaluate(()=>new Promise(requestAnimationFrame))
  await wait('play')
  await press('Escape')
  await wait('pause')
  await shot('pause')
  assert.deepEqual(errors,[])
  console.log('All four exhibition links, manual copy, keyboard start and active race protection passed.')
}catch(e){
  await shot('error')
  throw e
}finally{await browser.close()}
