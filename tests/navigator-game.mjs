/** Normal release UI and Web Audio. Observe decoded notes and play
 * the first approach with W. Never drive through a physics override. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const env=process.env,out='artifacts/'+(env.OUT||'navigator')
const base=new URL(env.GAME_URL||'http://127.0.0.1:'+(env.TESTPORT||5173)+'/')
if(env.FILM)base.searchParams.set(env.FILM,'')
const {browser,page,errors}=await openBrowser({width:1366,height:768})
const press=key=>page.keyboard.press(key)
const wait=screen=>page.waitForFunction(t=>document.body.dataset.screen===t,screen,{timeout:85000})
const click=key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:8000})
const snap=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:94})
const level=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('bornholm.rundt.76.v1')||'{}').options?.notes||0)
const calls=()=>page.evaluate(()=>window.reads)
const read=()=>page.locator('.setting:has([data-action="notesNext"]) strong').textContent()
const banks=[]
mkdirSync(out,{recursive:true})
try{
  await page.routeWebSocket('**/*',()=>{})
  page.on('request',req=>{
    const f=new URL(req.url()).pathname
    if(/\/sound\/navigator\.(flac|wav)$/.test(f))banks.push(f.split('/').pop())
  })
  if(env.FALLBACK)await page.route('**/sound/navigator.flac',r=>r.fulfill({body:'broken',contentType:'audio/flac'}))
  await page.addInitScript(()=>{
    const input=new WeakSet(),output=new WeakSet(),played=new WeakMap()
    const bytes=Response.prototype.arrayBuffer,decode=BaseAudioContext.prototype.decodeAudioData
    Response.prototype.arrayBuffer=async function(...args){
      const data=await bytes.apply(this,args)
      if(this.url.includes('/sound/navigator.'))input.add(data)
      return data
    }
    BaseAudioContext.prototype.decodeAudioData=async function(...args){
      const buf=await decode.apply(this,args)
      if(input.has(args[0])){output.add(buf);window.notesReady=true}
      return buf
    }
    window.reads=[]
    const start=AudioBufferSourceNode.prototype.start,stop=AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.start=function(at,from,length){
      if(output.has(this.buffer)){
        const cue={at,from,length,channels:this.buffer.numberOfChannels,screen:document.body.dataset.screen,
          speed:document.getElementById('speed').innerText}
        window.reads.push(cue)
        window.spokenClock=this.context
        played.set(this,cue)
      }
      return start.apply(this,arguments)
    }
    AudioBufferSourceNode.prototype.stop=function(at){
      if(played.has(this))played.get(this).stop=at
      return stop.apply(this,arguments)
    }
  })
  await page.goto(base.href,{waitUntil:'domcontentloaded',timeout:85000})
  const loaded=async()=>{
    await page.locator('#loading').waitFor({state:'hidden',timeout:160000})
    await wait('home')
  }
  await loaded()
  await press('Enter');await wait('play')
  await press('e');await wait('brief')
  await snap('first')
  for(const [w,h] of [[320,640],[390,844],[1280,720]]){
    await page.setViewportSize({width:w,height:h})
    const clear=await page.locator('.racecard .pane-title').evaluate(row=>{
      const [l,b,r]=Array.from(row.children).map(c=>c.getBoundingClientRect())
      return l.right<=b.left+1&&b.right<=r.left+1&&l.left>=0&&r.right<=innerWidth+1&&row.scrollWidth<=row.clientWidth+1
    })
    await snap('first-'+w)
    assert.ok(clear,'Pace switch fits '+w)
  }
  assert.equal(await level(),0)
  assert.deepEqual(banks,[])
  await press('Escape');await wait('play')
  await press('o');await wait('options')
  assert.equal(await read(),'Off')
  for(const name of ['Soft','Normal','Loud']){
    await click('notesNext')
    assert.equal(await read(),name)
  }
  await snap('levels')
  await press('F4');assert.equal(await read(),'Off')
  await press('F4');assert.equal(await read(),'Loud')
  await click('notesPrev')
  await press('o');await wait('play')
  assert.deepEqual(banks,[],'no pace download for free roam')
  await page.reload({waitUntil:'domcontentloaded'})
  await loaded()
  assert.equal(await level(),2)
  assert.deepEqual(banks,[],'no pace download at the title')
  await press('k');await wait('map');await press('e');await wait('brief')
  await page.waitForFunction(()=>window.notesReady)
  assert.deepEqual(banks,env.FALLBACK?['navigator.flac','navigator.wav']:['navigator.flac'])
  await click('notes')
  assert.equal(await level(),0)
  await press('F4');assert.equal(await level(),2)
  await snap('jump-brief')
  await press('Enter');await wait('play')
  await page.keyboard.down('w')
  await page.waitForFunction(()=>window.reads.length>0,undefined,{timeout:23000})
  await page.waitForFunction(()=>window.spokenClock.currentTime>=window.reads[0].at+.21,undefined,{timeout:3500})
  await press('F4')
  await page.keyboard.up('w')
  assert.equal(await level(),0)
  const [cue]=await calls()
  assert.equal(cue.screen,'play')
  assert.equal(cue.channels,1)
  assert.ok(+cue.speed>25&&cue.stop>=cue.at+.21&&cue.stop<cue.at+cue.length)
  await press('Escape');await wait('pause')
  await page.waitForTimeout(425)
  assert.equal((await calls()).length,1)
  assert.deepEqual(errors,[])
  console.log('Calls on demand, saved settings, keyboard, first approach and stop',banks,cue)
}catch(err){
  await snap('error')
  console.error('Observed',banks,await calls())
  throw err
}finally{await browser.close()}
