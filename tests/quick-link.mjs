/** Share a race and open it from the real build. No debug hooks, saved
 * cars, in-game state access or OS clipboard permissions required. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'shared')
const url=new URL(env.GAME_URL||'http://127.0.0.1:'+(env.TESTPORT||5173)+'/')
if(env.FILM)url.searchParams.set(env.FILM,'')
const {browser,page,errors}=await openBrowser({width:1280,height:720})
const wait=state=>page.waitForFunction(t=>document.body.dataset.screen===t,state,{timeout:85000})
const press=key=>page.keyboard.press(key)
const click=k=>page.locator('[data-action="'+k+'"]:visible').first().click({timeout:5000})
const snap=k=>page.screenshot({path:out+'/'+k+'.jpg',quality:92})
const open=async target=>{
  await page.goto(target.href,{waitUntil:'domcontentloaded',timeout:85000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:180000})
}
const overview=()=>page.locator('#map-event').innerText()
mkdirSync(out,{recursive:true})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.shareTest=text}}})
  })
  await open(url);await wait('home')
  await press('m');await wait('map')
  await press('x');await press('v')
  assert.match(await overview(),/pick a finish/i)
  await press('ArrowRight')
  const go=page.locator('[data-action=pinStart]')
  for(let n=0;n<26&&!await go.count();n++)await press('ArrowRight')
  assert.equal(await go.count(),1)
  await press('r')
  for(let n=0;n<26&&!await go.count();n++)await press('ArrowRight')
  assert.equal(await go.count(),1)
  await click('pin-2')
  await press('Enter');await wait('brief')
  await press('j');await wait('forecast')
  await click('sky-rain');await click('weatherApply')
  await wait('brief')
  await press('Escape');await wait('map')
  const before=await overview()
  await click('shareRace')
  await page.waitForFunction(()=>window.shareTest,undefined,{timeout:5000})
  const link=new URL(await page.evaluate(()=>window.shareTest))
  assert.ok(link.hash.startsWith('#race=')&&link.hash.length<190)
  assert.ok(!link.search&&!link.username&&!link.password)
  assert.ok(link.origin===url.origin||link.origin==='https://iamdavidsen.github.io')
  console.log('Course',before.replace(/\s+/g,' '),'length of link',link.href.length)
  await snap('route')
  await page.goto('about:blank')
  url.hash=link.hash
  await open(url);await wait('map')
  assert.equal(await overview(),before)
  await snap('shared')
  await press('Enter');await wait('brief')
  assert.match(await page.locator('.racecard').innerText(),/rain/i)
  await snap('brief')
  await press('Enter');await wait('play')
  await page.keyboard.down('w')
  await page.waitForFunction(()=>+document.getElementById('speed').innerText>=55,undefined,{timeout:25000})
  await page.keyboard.up('w')
  await snap('drive')
  await press('Escape');await wait('pause')
  assert.deepEqual(errors,[])
  console.log('Sent a loop, restored route, grid and rain, keyboard start passed.')
}catch(e){
  await snap('error')
  throw e
}finally{await browser.close()}
