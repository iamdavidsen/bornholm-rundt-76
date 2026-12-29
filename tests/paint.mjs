/** Play the garage with a real renderer, keyboard, pointer, emulated pad
 * and local storage. Run against Vite, optionally with FILM=webgl. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'paint')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
const press=key=>page.keyboard.press(key)
const click=key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:3800})
const until=scr=>page.waitForFunction(scr=>window.game?.screen===scr&&!window.game.inProgress,scr,{timeout:50000})
const start=async()=>{
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await page.evaluate(async()=>{
    const g=window.game
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    g.pacer.draw=()=>false
    const pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:16},()=>({pressed:false,value:0}))}
    window.fakePad=pad
    navigator.getGamepads=()=>[pad]
  })
}
const tap=i=>page.evaluate(i=>{
  const slot=fakePad.buttons[i],g=window.game
  slot.pressed=true
  g.controls.sample()
  slot.pressed=false
  g.controls.sample()
},i)
const show=async(label,n=4)=>{
  const state=await page.evaluate(async n=>{
    const g=window.game
    for(let i=0;i<n;i++){
      await new Promise(requestAnimationFrame)
      g.render(0);g.frameCounter++
    }
    const hero=g.fleet.hero
    return {screen:g.screen,rig:hero.spec.id,ink:hero.enamel.toArray(),shop:g.booth?.choice,preview:g.booth?.locked,
      pilot:g.career.data.current,cash:g.career.data.cash,paint:g.career.data.paint,trip:g.atlas.travel?.trip.id,
      title:document.querySelector('.enamel h2')?.textContent,trial:g.drive.trial?.id,award:g.drive.notice?.paintAward,
      row:document.querySelector('.garage-info .chips .chip.active')?.title,used:g.stage.backend}
  },n)
  if(label){
    console.log(label,state.screen,state.title,state.rig,state.ink.map(a=>a.toFixed(3)),state.cash)
    await page.screenshot({path:out+'/'+label+'.png'})
  }
  return state
}
const original=[0,0,0,0]
try{
  await page.routeWebSocket('**/*',()=>{})
  await start()
  let s=await show(undefined,2)
  assert.equal(s.used,env.FILM==='webgl'?'WebGL 2':'WebGPU')
  await press('g');await until('garage')
  await show('garage')
  await press('c')
  assert.deepEqual((await show('original')).ink,original)
  await press('ArrowRight');await press('ArrowDown');await press('ArrowRight')
  await press('c');await press('c')
  s=await show('metal')
  const ink=s.ink
  assert.ok(ink[2]>ink[0]*2)
  assert.equal(ink[3],2)
  assert.equal(s.title,'Sea Glass')
  await page.keyboard.down('Shift')
  assert.deepEqual((await show('compare')).ink,original)
  await page.keyboard.up('Shift')
  assert.deepEqual((await show()).ink,ink)
  await press('x');await until('play')
  s=await show('loan')
  assert.equal(s.trial,0)
  assert.deepEqual(s.ink,ink)
  assert.deepEqual(s.paint,{})
  await press('Escape');await until('garage')
  assert.equal((await show()).title,'Sea Glass')
  await press('Enter')
  s=await show('applied')
  assert.equal(s.title,undefined)
  assert.deepEqual(s.paint,{0:{colour:'jade',finish:'metallic'}})
  assert.equal(s.cash,3500)
  await press('ArrowDown')
  await page.waitForFunction(()=>window.game.fleet.hero.spec.id!==0)
  s=await show('teammate')
  assert.deepEqual(s.ink,original)
  await click('paint');await click('sample-violet')
  s=await show('locked')
  assert.equal(s.preview,'eclipse')
  await press('Escape')
  assert.deepEqual((await show()).ink,original)
  await press('ArrowRight')
  await page.waitForFunction(()=>window.game.fleet.hero.spec.body==='rally')
  await press('c');await click('sample-spruce');await click('coat-satin')
  s=await show('unowned')
  assert.equal(s.ink[3],-1)
  await press('Enter');await until('play')
  s=await show('trial')
  assert.equal(s.pilot,0)
  assert.equal(s.ink[3],-1)
  assert.equal(s.cash,3500)
  await press('Escape');await until('garage');await press('Escape');await press('Escape');await until('home')
  assert.deepEqual((await show()).ink,ink)
  await start()
  s=await show('reload')
  assert.deepEqual(s.ink,ink)
  await tap(4);await until('garage');await tap(5)
  assert.equal((await show('controller')).title,'Sea Glass')
  await tap(3)
  assert.equal((await show()).ink[3],1)
  await tap(15);await tap(13);await tap(13)
  assert.equal((await show()).preview,'granite')
  await tap(0);await until('map')
  s=await show('trip')
  assert.equal(s.trip,'granite')
  assert.equal(s.cash,3500)
  assert.deepEqual(s.ink,ink)
  await press('Enter');await until('play')
  for(let i=0;i<4;i++)await page.evaluate(()=>{
    const g=window.game,d=g.drive,p=d.guide.target
    d.car.reset(p.x,p.z,d.net.nearest(p.x,p.z).heading,d.island.ground)
    d.car.controls.parked=true
    for(let j=0;j<5;j++)g.simulation(1/15,g.controls.sample())
  })
  s=await show('earned',8)
  assert.equal(s.award,'granite')
  assert.equal(s.cash,5300)
  await press('g');await until('garage');await press('c');await click('sample-granite')
  assert.equal((await show('reward')).preview,undefined)
  await press('Enter')
  assert.equal((await show()).paint[0].colour,'granite')
  await click('paint');await click('sample-violet');await click('findPaint')
  await until('brief')
  assert.equal(await page.evaluate(()=>window.game.event.id),'eclipse')
  await press('Escape');await until('play')
  await press('g');await until('garage');await press('c');await click('sample-gold');await press('Enter')
  await until('season')
  await press('Escape');await until('play')
  await press('g');await until('garage');await press('c');await click('sample-alloy');await press('Enter')
  await until('brief')
  assert.equal(await page.evaluate(()=>window.game.event.id),'mako')
  await press('g');await until('garage');await press('c');await click('sample-violet')
  assert.equal(await page.locator('[data-action=findPaint]').count(),0)
  await tap(4);await tap(0)
  assert.deepEqual((await show()).paint,{})
  await press('Escape');await until('brief')
  s=await show('restore')
  assert.equal(s.cash,5300)
  assert.deepEqual(s.ink,original)
  assert.deepEqual(errors,[])
  console.log('Keyboard, gamepad, trial, cancellation, reload, trip, flight and cup links passed.')
}finally{await browser.close()}
