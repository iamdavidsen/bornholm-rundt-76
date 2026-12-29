/** Exercise the real media clock, crossfade, pause, persistence and silent start.
 * Local Vite server, isolated Chromium. This test never needs a GPU. */
import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'
const origin='http://127.0.0.1:'+(process.env.PORT||5173)
const browser=await chromium.launch({channel:'chromium',headless:true,
  args:['--disable-gpu','--mute-audio','--disable-background-networking']})
const page=await browser.newPage()
const requests=new Set(),errors=[]
page.on('console',m=>{if(m.type()!=='debug')console.log(m.type(),m.text().slice(0,200))})
page.on('response',r=>{if(r.url().includes('/radio/'))console.log('Stream',r.url(),r.status(),r.headers()['content-type'])})
page.on('pageerror',err=>errors.push(err.message))
page.on('request',req=>{
  const u=new URL(req.url())
  if(u.pathname.startsWith('/radio/'))requests.add(u.pathname)
})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.route('**/playlist.html',r=>r.fulfill({contentType:'text/html',body:'<button>Radio</button>'}))
  await page.goto(origin+'/playlist.html')
  await page.evaluate(async()=>{
    const {IslandRadio}=await import('/src/audio/radio.ts')
    const {Stage}=await import('/src/audio/voices.ts')
    window.radio=new IslandRadio()
    window.events=[]
    radio.onChange=id=>events.push(id)
    document.querySelector('button').onclick=()=>{
      window.ctx=new AudioContext()
      void ctx.resume()
      window.stage=new Stage(ctx,.8,true)
      window.meter=ctx.createAnalyser()
      meter.fftSize=4096
      stage.output.connect(meter)
      radio.attach(ctx,stage.ui)
      radio.configure(0,.5,true,false)
    }
  })
  const wait=ms=>page.waitForTimeout(ms)
  await page.click('button')
  await wait(180)
  assert.equal(requests.size,0)
  const set=(id,running=true,vol=.5)=>page.evaluate(([id,running,vol])=>radio.configure(id,vol,running,true),[id,running,vol])
  const read=()=>page.evaluate(()=>{
    const a=new Float32Array(meter.fftSize)
    meter.getFloatTimeDomainData(a)
    return {now:radio.playing,t:radio.now?.el.currentTime,paused:radio.now?.el.paused,
      tail:radio.tail?.id,fade:radio.now?.fade.gain.value,out:radio.tail?.fade.gain.value,target:radio.bus.gain.value,
      peak:Math.max(...a.map(Math.abs)),rms:Math.sqrt(a.reduce((n,x)=>n+x*x,0)/a.length),failed:radio.failed}
  })
  const live=id=>page.waitForFunction(id=>radio.playing===id&&radio.now?.el.currentTime>.38,id,{timeout:5500})
  await set(1,false)
  await wait(240)
  assert.equal(requests.size,0,'a muted launch must not fetch music')
  await set(1)
  await wait(645)
  console.log('Initial media',await read(),await page.evaluate(()=>[ctx.state,radio.standby?.el.error?.message,radio.standby?.el.paused,radio.standby?.el.readyState,radio.standby?.pending,document.visibilityState,window.events]))
  await live(1)
  const first=await read()
  console.log('Playing',first)
  assert.ok(first.peak>.001&&first.rms>.0005&&!first.failed)
  await page.evaluate(()=>radio.mix(.9,1,true))
  await wait(225)
  assert.ok((await read()).target<first.target*.8)
  await set(1,false)
  await wait(510)
  const paused=await read()
  assert.ok(paused.paused&&paused.peak<.0005)
  await set(1)
  await wait(430)
  assert.ok((await read()).t>paused.t+.25)
  for(const id of [1,2,3,4]){
    await page.evaluate(()=>{const a=radio.now.el;a.currentTime=a.duration-3.1})
    await page.waitForFunction(id=>radio.tail?.id===id&&radio.tail.fade.gain.value<.96,id,{timeout:6000})
    const cut=await read()
    assert.equal(cut.now,id%4+1)
    assert.equal(cut.tail,id)
    assert.ok(Math.abs(cut.fade**2+cut.out**2-1)<.02)
    assert.ok(cut.peak>.0009&&cut.peak<.97)
    console.log('Crossfade',id,cut.now,'gain',cut.out.toFixed(3),cut.fade.toFixed(3),'peak',cut.peak.toFixed(3))
    await wait(2210)
    assert.equal((await read()).tail,undefined)
  }
  assert.equal(requests.size,4)
  assert.deepEqual(await page.evaluate(()=>events),[2,3,4,1])
  await set(2);await set(3);await set(4);await set(2)
  await live(2)
  await set(0)
  await wait(465)
  const done=await read()
  assert.ok(!done.now&&!done.tail&&done.peak<.0005)
  await page.route('**/radio/signal.ogg',r=>r.abort('failed'))
  await set(1);await live(1)
  await page.evaluate(()=>{const a=radio.now.el;a.currentTime=a.duration-3.1})
  await live(3)
  assert.equal((await read()).failed,false,'a broken standby should skip to the next track')
  await set(2)
  await page.waitForFunction(()=>radio.failed&&!radio.now,null,{timeout:3500})
  await set(4);await live(4)
  assert.equal((await read()).failed,false,'a manual skip must recover from a missing file')
  await set(0)
  await page.evaluate(()=>{radio.dispose();return ctx.close()})
  assert.deepEqual(errors,[])
  console.log('Radio idle, playback and crossfades passed')
}finally{await browser.close()}
