/** A route from an arbitrary waypoint all the way through the paid race and replay.
 * Also check keyboard navigation, the pad's X shortcut, mobile and ultrawide.
 * Run on a local dev server, optionally with FILM=webgl. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'quick')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+(env.WIDTH||1920),height:+(env.HEIGHT||1080)})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:65000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:3000})
  const draw=async(n=3)=>page.evaluate(async n=>{
    const g=window.game
    for(let i=0;i<n;i++){
      if(g.screen!=='map'){g.render(0);g.frameCounter++}
      else g.drawMap()
      await new Promise(requestAnimationFrame)
    }
  },n)
  const overflow=[]
  const shot=async label=>{
    await draw()
    await page.screenshot({path:out+'/'+label+'.png'})
    const over=await page.evaluate(()=>{
      const ui=[...document.querySelectorAll('#menu button,.pin-race h3')].filter(n=>n.offsetWidth)
      const result=[]
      const actions=ui.map(n=>({el:n,r:n.getBoundingClientRect(),key:n.dataset.action??'name'}))
      for(const {el,r,key} of actions){
        if(el.scrollWidth>el.clientWidth+4||r.left< -2||r.right>innerWidth+2)result.push(key+' clipped')
        if(el.matches('.map-modes button,.map-tools button'))for(const b of actions){
          if(b.el!==el&&r.left+1<b.r.right&&r.right-1>b.r.left&&r.top+1<b.r.bottom&&r.bottom-1>b.r.top)result.push(key+' '+b.key+' overlap')
        }
        if(key==='pinStart'&&r.bottom>innerHeight+1)result.push(key+' below fold')
      }
      return result
    })
    if(over.length)overflow.push([label,over])
    console.log(label,over)
  }
  const status=async()=>page.evaluate(()=>{
    const g=window.game,p=g.atlas.pin,r=p.route,s=g.drive.session
    return {active:p.active,id:p.event?.id,name:r?.to,cars:p.field,max:r?.maxField,
      length:r?.length,choice:r?.style,reason:p.routes.reason,weather:g.clock.live.weather,plan:g.clock.free,
      cash:g.career.data.cash,records:g.career.data.records,archive:g.career.data.skies,
      screen:g.screen,session:s?.event.id,t:s?.elapsed,won:s?.result?.total,done:s?.result?.time,position:s?.position,
      gate:s?.player.next,place:g.drive.town,finish:r&&Math.hypot(g.drive.car.x-r.finish.x,g.drive.car.z-r.finish.z)}
  })
  const pin=async town=>{
    const pt=await page.evaluate(town=>{
      const g=window.game,a=g.atlas
      const t=town?g.net.towns.find(s=>s.name===town):g.drive.car
      const b=document.getElementById('island-map').getBoundingClientRect()
      return [b.x+a.sx(t.x),b.y+a.sy(t.z)]
    },town)
    await page.mouse.click(...pt)
  }
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
  })
  await press('m');await until('map')
  await shot('regular')
  await press('x')
  const baseline=await status()
  console.log('Initial plan',JSON.stringify(baseline))
  assert.ok(baseline.id&&baseline.cars===6)
  await shot('quick')
  await click('pin-scenic')
  const detour=await status()
  assert.equal(detour.choice,'scenic')
  assert.notEqual(detour.id,baseline.id)
  await shot('scenic')
  await press('ArrowRight')
  assert.notEqual((await status()).id,detour.id)
  await press('ArrowLeft')
  assert.equal((await status()).id,detour.id)
  await click('pin-quick')
  await click('pin-20')
  assert.equal((await status()).cars,20)
  await press('Enter')
  await until('brief')
  await shot('entry')
  await press('u')
  assert.equal((await status()).screen,'brief')
  await press('Escape')
  await until('map')
  assert.equal((await status()).id,baseline.id)
  await pin(null)
  assert.equal((await status()).reason,'near')
  await shot('near')
  await pin('Gudhjem')
  assert.equal((await status()).name,'Gudhjem')
  await click('pin-scenic')
  await click('pin-6')
  const angles=await status()
  for(const [width,height] of [[1366,768],[1280,720],[844,390],[740,360],[390,844],[360,740],[320,640],[2560,1080],[3440,1440],[3840,2160],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(100)
    await shot('map-'+width)
  }
  assert.equal(angles.id,(await status()).id)
  await click('explore')
  assert.equal((await status()).active,false)
  await page.evaluate(()=>window.game.action('reset',true))
  assert.equal((await status()).active,true)
  await pin('Årsdale')
  await click('pin-quick')
  await click('pin-2')
  const duel=await status()
  assert.ok(duel.id&&duel.cars===2)
  await shot('duel')
  await click('pinStart')
  await until('brief');await press('j');await until('forecast')
  await click('sky-damp')
  await click('weatherApply')
  await until('brief')
  await press('Enter')
  await until('play')
  const grid=await status()
  assert.equal(grid.cars,2)
  assert.equal(grid.session,duel.id)
  assert.equal(grid.weather,'damp')
  await shot('start')
  const drive=async seconds=>page.evaluate(async seconds=>{
    const g=window.game,d=g.drive,s=d.session,a=g.airshow.air,r=g.recording
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,1,.92,g.island.ground)
    pace.reset(s.player.s)
    g.inputOverride=()=>pace.update(d.car,s.player.s,s.cars,s.player.s)
    const end=s.elapsed+seconds
    while(!s.result&&s.elapsed<end){
      g.simulation(1/15,{})
      a.cues.length=0
      a.advance(1/15,d.car,2)
      r.air.record(s.result?.time??s.elapsed,a)
      r.states.capture(g.time)
      g.time+=1/15
    }
    g.inputOverride=null
  },seconds)
  await drive(11)
  const progress=await status()
  await shot('race')
  await press('Backspace');await until('retake')
  await page.evaluate(()=>{for(let i=0;i<17;i++)window.game.retake.advance(.1)})
  await press('Enter');await until('play')
  assert.ok(progress.t-(await status()).t>2)
  await drive(165)
  await until('results')
  const end=await status()
  assert.ok(end.done&&end.gate>0&&end.cash===baseline.cash+end.won&&end.won>0)
  assert.deepEqual(end.archive,baseline.archive)
  assert.deepEqual(end.records,baseline.records)
  console.log('Finish',JSON.stringify(end))
  await shot('result')
  await press('v');await until('replay')
  await draw()
  await press('l')
  await shot('replay')
  await press('Escape');await until('results')
  await press('Enter');await until('play')
  const back=await status()
  assert.deepEqual(back.plan,baseline.plan)
  assert.ok(back.finish<5&&back.cash===end.cash)
  await press('m');await until('map')
  assert.equal((await status()).active,false)
  assert.deepEqual(overflow,[])
  assert.deepEqual(errors,[])
}finally{await browser.close()}
