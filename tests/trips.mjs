/** Exercise the real atlas, GPS, notices and persistence with a fresh career.
 * Move to each sight in turn, leaving discovery and steering to the live game.
 * Serve with Vite. Add FILM=webgl for the compatibility renderer. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const {page,browser,errors}=await openBrowser({width:1440,height:810})
const env=process.env,out='artifacts/'+(env.OUT||'trips')
const key=k=>page.keyboard.press(k)
const click=a=>page.locator('[data-action="'+a+'"]:visible').first().click({timeout:3000})
const snap=async label=>{
  await page.waitForTimeout(170)
  await page.screenshot({path:out+'/'+label+'.png'})
}
const ready=async()=>{
  await page.waitForFunction(()=>window.game?.screen==='home',null,{timeout:60000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
}
const state=()=>page.evaluate(()=>{
  const g=window.game,d=g.drive,a=g.atlas,t=a.travel,book=d.career.data
  return {screen:g.screen,mode:g.stage.backend,cash:book.cash,spots:book.spots,book:book.trips,
    active:d.trip?.id,preview:t?.trip.id,stop:t?.trip.stops.indexOf(d.places[a.selectedSpot]),
    id:d.places[a.selectedSpot]?.id,legs:t?.trip.stops.length,next:d.tripNext,
    gps:d.guide?.target.spot,visit:d.notice?.visit,toast:document.getElementById('detail')?.textContent}
})
const preview=async()=>{
  const results=await page.evaluate(async()=>{
    const a=window.game.atlas,c=document.querySelector('#island-map'),rect=c.getBoundingClientRect()
    await document.fonts.ready
    await document.querySelector('.road-trip img').decode()
    const issues=[]
    const panel=document.querySelector('#map-panel')
    for(const n of document.querySelectorAll('#map-panel button,.road-trip h3,.trip-summary,.road-trip ol span,.map-modes button')){
      if(!n.offsetWidth)continue
      const box=n.getBoundingClientRect()
      if(box.left< -2||box.right>innerWidth+2||n.scrollWidth>n.clientWidth+3)
        issues.push(n.dataset.action||n.textContent)
    }
    const pins=a.icons.map(({x,y,id})=>{
      const px=rect.left+x,py=rect.top+y,at=document.elementFromPoint(px,py)
      if(at!==c||a.hit(x,y)!==id)issues.push([id,at?.className,Math.round(px),Math.round(py)])
      return {id,x:px,y:py}
    })
    return {pins,issues,overflow:panel.scrollHeight-panel.clientHeight}
  })
  return results
}
const reach=async(index,replay=false)=>{
  const id=await page.evaluate(()=>{
    const d=window.game.drive,c=d.car,p=d.guide.target
    c.reset(p.x,p.z,d.net.nearest(p.x,p.z).heading,d.island.ground)
    c.controls.parked=true
    return p.spot
  })
  await page.waitForFunction(id=>{
    const p=document.querySelector('.trip-toast:not([hidden]) #postcard')
    return p?.dataset.stop===id&&p.naturalWidth===900
  },id,{timeout:6000})
  const s=await state()
  assert.deepEqual(s.visit,{trip:'east',index,paid:!replay})
  assert.equal(s.cash,3500+450*(replay?5:index+1))
  assert.equal(s.toast.includes('450'),!replay)
  return s
}
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await ready()
  await key('l')
  await snap('landmarks')
  await key('t')
  assert.equal((await state()).preview,'east')
  const ids=new Set(),problems=[]
  for(let i=0;i<5;i++){
    const s=await state(),{pins,issues}=await preview()
    if(issues.length)problems.push([s.preview,issues])
    assert.equal(pins.length,s.legs)
    await snap(s.preview)
    for(const [j,pin] of pins.entries()){
      await page.mouse.click(pin.x,pin.y)
      const focus=await state()
      assert.equal(focus.stop,j,s.preview+' marker '+j)
      ids.add(focus.id)
      assert.equal(focus.active,undefined)
      assert.ok(await page.locator('[data-action="stop-'+j+'"][aria-pressed=true]').count())
    }
    await key('ArrowRight')
  }
  assert.equal(ids.size,23)
  await key('Enter')
  assert.equal((await state()).gps,'svaneke')
  assert.equal((await reach(0)).gps,'roegeri')
  await snap('arrived')
  await page.reload()
  await ready()
  assert.equal((await state()).gps,'roegeri')
  await key('m')
  await snap('resume')
  await click('parkTrip')
  assert.equal((await state()).gps,undefined)
  await key('l')
  await click('trips')
  for(let i=0;i<5&&(await state()).preview!=='east';i++)await key('ArrowRight')
  await click('stop-4')
  assert.equal((await state()).stop,4)
  await click('depart')
  assert.equal((await state()).gps,'roegeri')
  await key('m')
  // Include the pause button and a partially driven trip in layout checks.
  for(const [width,height] of [[3840,2160],[1920,1080],[1366,768],[1280,720],[1024,600],[844,390],[740,360],[680,1000],[600,900],[390,844],[360,740],[320,640],[1440,810]]){
    await page.setViewportSize({width,height})
    const scroll=[]
    for(let i=0;i<5;i++){
      await key('ArrowRight')
      const {issues,overflow}=await preview()
      if(issues.length)problems.push([width,i,issues])
      scroll.push(overflow)
      if(i===4)await snap('size-'+width)
    }
    console.log(width,height,'scroll',scroll)
  }
  await key('Enter')
  for(let i=1;i<5;i++)await reach(i)
  await snap('fin')
  const end=await state()
  assert.equal(end.gps,undefined)
  assert.deepEqual(end.book.east,{next:5,done:true})
  await key('l')
  await key('t')
  for(let i=0;i<5&&(await state()).preview!=='east';i++)await key('ArrowLeft')
  await snap('stamp')
  await key('Enter')
  await reach(0,true)
  await snap('again')
  await key('m')
  await key('t')
  assert.equal((await state()).preview,undefined)
  assert.equal((await state()).id,'roegeri')
  await key('t')
  await key('x')
  assert.equal((await state()).preview,undefined)
  assert.equal((await state()).active,'east')
  console.log('Layout',JSON.stringify(problems))
  assert.deepEqual(problems,[])
  assert.deepEqual(errors,[])
  console.log(end.mode,'23 clickable pins, 5 road trips, restore, pause, complete and replay passed.')
}catch(e){
  await snap('error')
  console.log(await state().catch(()=>({})))
  throw e
}finally{await browser.close()}
