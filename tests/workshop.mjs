/** Exercise the real key, pad, tap, vehicle swap, radio and storage paths.
 * Run against a local dev server, optionally with FILM=webgl. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'workshop')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const streams=[]
  page.on('request',req=>{if(req.url().includes('/radio/'))streams.push(req.url().split('/').pop())})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:50000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:3000})
  const pad=async cmd=>page.evaluate(cmd=>window.game.action(cmd,true),cmd)
  const draw=async(n=3)=>page.evaluate(async n=>{
    const g=window.game
    for(let i=0;i<n;i++){
      g.render(0);g.frameCounter++
      await new Promise(requestAnimationFrame)
    }
  },n)
  const overflow=[]
  const shot=async label=>{
    await draw()
    await page.screenshot({path:out+'/'+label+'.png'})
    const over=await page.evaluate(()=>{
      const ui=[...document.querySelectorAll('.workshop button,.tune-tabs button,.garage-tools button,.workshop h2,.tune-badge')].filter(n=>n.offsetWidth)
      const result=[]
      const actions=ui.map(n=>({el:n,r:n.getBoundingClientRect(),key:n.dataset.action??n.className}))
      for(const {el,r,key} of actions){
        if(el.scrollWidth>el.clientWidth+4||r.left< -2||r.right>innerWidth+2||r.top< -2||r.bottom>innerHeight+2)result.push(key+' clipped')
        if(el.tagName==='BUTTON')for(const b of actions){
          if(b.el!==el&&r.left+1<b.r.right&&r.right-1>b.r.left&&r.top+1<b.r.bottom&&r.bottom-1>b.r.top)result.push(key+' '+b.key+' overlap')
        }
      }
      return result
    })
    if(over.length)overflow.push([label,over])
    console.log(label,over)
  }
  const state=async()=>page.evaluate(async()=>{
    const {setupSpec,setups}=await import('/src/drive/setups.ts')
    const g=window.game,d=g.drive,c=g.career,o=c.options,r=g.audio.radio
    return {owned:c.data.owned,current:c.data.current,buy:g.buying,tune:g.tune,live:setups.find(k=>d.car.spec===setupSpec(d.car.body,k))??'factory',
      cfg:c.data.setups,cash:c.data.cash,shopping:g.shopping,area:d.trial?.area,screen:g.screen,body:d.car.body,solo:!!d.watch,
      channel:o.radio,music:o.music,song:r.playing,paused:r.now?.el.paused,muted:o.muted}
  })
  const load=async()=>{
    await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
    await until('home')
    await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
    await page.evaluate(async()=>{
      const g=window.game
      g.pacer.draw=()=>false
      await Promise.all([g.airshow.loading,g.airshow.patrols])
    })
    console.log('Load',JSON.stringify(await state()))
  }
  await load()
  await press('g');await until('garage')
  await shot('garage')
  await press('t')
  assert.equal((await state()).tune,'factory')
  await shot('stock')
  await press('ArrowLeft')
  assert.equal((await state()).tune,'slide')
  await shot('slide')
  await press('x');await until('play')
  assert.equal((await state()).live,'slide')
  assert.equal((await state()).area,0)
  assert.deepEqual((await state()).cfg,{})
  const speeds=await page.evaluate(()=>{
    const g=window.game,c=g.drive.car
    const values=[]
    g.controls.held.add('KeyW')
    for(let i=0;i<32;i++){
      g.simulation(1/15,g.controls.sample())
      if(i%4===0)values.push(Math.round(c.speed*3.6))
    }
    g.controls.held.delete('KeyW')
    return values
  })
  console.log('Slide acceleration',speeds)
  assert.ok(speeds.at(-1)>26)
  await shot('test')
  await press('Escape');await until('garage')
  assert.equal((await state()).tune,'slide')
  assert.equal((await state()).live,'factory')
  await press('Enter');await until('play')
  const fitted=await state()
  assert.deepEqual(fitted.cfg,{gt:'slide'})
  await press('g');await until('garage')
  await press('ArrowDown')
  assert.notEqual((await state()).shopping,0)
  await pad('camera')
  assert.equal((await state()).tune,'slide')
  await pad('next')
  assert.equal((await state()).tune,'factory')
  await press('Escape')
  await click('model-dune')
  await page.waitForFunction(()=>window.game.fleet.hero.spec.id===window.game.shopping)
  await click('workshop')
  await click('tune-gravel')
  for(const [width,height] of [[1366,768],[1280,720],[844,390],[740,360],[390,844],[360,740],[320,640],[3440,1440],[2560,1080],[3840,2160],[2560,1440],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(100)
    await shot('gravel-'+width)
  }
  await click('tryCar')
  await until('play')
  const demo=await state()
  assert.ok(demo.live==='gravel'&&demo.body==='dune'&&demo.area===2)
  await shot('jumps')
  await press('Escape');await until('garage')
  await press('Enter')
  assert.ok((await state()).buy)
  await shot('purchase')
  await press('Escape')
  assert.equal((await state()).cash,fitted.cash)
  await press('Enter')
  await press('Enter');await until('play')
  const bought=await state()
  assert.equal(bought.cash,fitted.cash-3200)
  assert.deepEqual(bought.cfg,{gt:'slide',dune:'gravel'})
  assert.deepEqual(streams,[])
  await load()
  assert.equal((await state()).live,'gravel')
  await press('u');await until('trials')
  await shot('solo')
  await press('Enter');await until('play')
  assert.ok((await state()).solo)
  assert.equal((await state()).live,'factory')
  await press('Escape');await until('pause')
  await click('leave');await until('play')
  assert.equal((await state()).live,'gravel')
  await press('g');await until('garage')
  await click('model-rs')
  await press('t');await press('ArrowRight')
  await press('Enter');await until('play')
  assert.equal((await state()).live,'tarmac')
  assert.equal((await state()).area,1)
  await press('Escape');await until('garage')
  await press('Escape');await press('Escape');await until('play')
  assert.deepEqual((await state()).cfg,bought.cfg)
  assert.equal((await state()).cash,bought.cash)
  assert.deepEqual(streams,[])
  const song=async id=>page.waitForFunction(id=>window.game.audio.radio.playing===id,id)
  await press('F2');await song(1)
  await press('n')
  await page.waitForTimeout(450)
  assert.ok((await state()).paused)
  await press('n')
  await page.waitForFunction(()=>window.game.audio.radio.now.el.currentTime>.2)
  await press('o');await until('options')
  await click('radioNext');await song(2)
  await page.locator('[data-slider=music]').evaluate(n=>{n.value=27;n.dispatchEvent(new Event('input',{bubbles:true}))})
  assert.equal((await state()).music,.27)
  await shot('radio')
  await press('F2');await song(3)
  await press('Escape');await until('play')
  await press('F2');await song(4)
  await press('Escape');await until('pause')
  await page.waitForTimeout(450)
  assert.ok((await state()).paused)
  await press('Escape');await until('play')
  await press('F2');await song(0)
  assert.equal(new Set(streams).size,4)
  console.log('Radio streams',streams)
  // Jump directly to a known cross-country gate using the normal arrival
  // code. Opening a comparison should never fit tyres until we confirm.
  await page.evaluate(()=>{
    const g=window.game,d=g.drive,c=g.career
    c.select(0,'factory')
    d.switchVehicle(0,'factory')
    c.data.visited.push('tide')
    g.event=d.events.find(e=>e.id==='tide')
    if(!d.travel(g.event))throw Error('Missing race')
    g.screenTo('brief')
  })
  await until('brief')
  await shot('sands')
  await press('t');await until('garage')
  await shot('suggested')
  assert.equal((await state()).tune,'gravel')
  assert.equal((await state()).live,'factory')
  await press('Escape');await until('brief')
  assert.equal((await state()).live,'factory')
  await click('fitSetup');await until('garage')
  await press('x');await until('play')
  assert.equal((await state()).area,2)
  await press('Escape');await until('garage')
  assert.equal((await state()).tune,'gravel')
  assert.equal((await state()).live,'factory')
  await press('Enter');await until('brief')
  assert.equal((await state()).live,'gravel')
  assert.equal((await state()).cash,bought.cash)
  await shot('ready')
  await press('Enter');await until('play')
  assert.equal((await state()).live,'gravel')
  assert.equal(await page.evaluate(()=>window.game.drive.session?.event.id),'tide')
  assert.deepEqual(overflow,[])
  assert.deepEqual(errors,[])
}finally{await browser.close()}
