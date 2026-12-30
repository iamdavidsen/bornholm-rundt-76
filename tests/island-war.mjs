/** Exercise the real menus, pointer lock, keyboard and controller under Vite.
 * Run npm run dev, then node tests/island-war.mjs. FILM=webgl forces
 * fallback rendering. NO_LOCK=1 exercises the drag-to-aim input path. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser,gpuInfo} from './browser.mjs'

const e=process.env,out='artifacts/'+(e.OUT||'island-war')
const fallback=e.FILM==='webgl',deny=!!e.NO_LOCK
const origin='http://127.0.0.1:'+(e.PORT||5173)+'/?test'+(fallback?'&webgl':'')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+(e.W||1600),height:+(e.H||900)})
try{
  const transfers=[]
  page.on('request',req=>{if(req.url().includes('/sound/dispatch.'))transfers.push(req.url().split('/').pop())})
  if(fallback)await page.route('**/sound/dispatch.flac',r=>r.fulfill({contentType:'audio/flac',body:'incomplete'}))
  await page.routeWebSocket('**/*',()=>{})
  await page.addInitScript(deny=>{
    if(deny)HTMLCanvasElement.prototype.requestPointerLock=()=>Promise.reject(new DOMException('Denied','SecurityError'))
    const buttons=Array.from({length:17},()=>({pressed:false,value:0}))
    const pad={index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons}
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]})
    window.pressPad=(i,pressed)=>Object.assign(buttons[i],{pressed,value:Number(pressed)})
  },deny)
  const press=key=>page.keyboard.press(key)
  const wait=ms=>page.waitForTimeout(ms)
  const until=(fn,arg,timeout=14000)=>page.waitForFunction(fn,arg,{timeout})
  const phase=p=>until(p=>window.game?.front?.phase===p,p,48000)
  const select=id=>page.locator('[data-iw="'+id+'"]:visible').first().click({timeout:6000})
  const read=()=>page.evaluate(()=>{
    const {front:f,stage:g,career:r,screen}=window.game,c=f.c,p=c.p
    return {screen,phase:f.phase,ride:p.ride,side:p.side,kit:p.kit,time:c.time,hp:p.hp,score:{...c.war.score},
      launch:c.air.launchSite,view:c.firstPerson,lock:f.controls.locked,fallback:f.controls.fallback,
      backend:g.backend,heading:p.aimHeading,x:p.x,z:p.z,shots:c.weapons.shotCount,grenades:c.weapons.grenades,
      cash:r.data.cash,car:r.data.current,mileage:r.data.mileage,pad:f.pad,order:c.war.command?.point}
  })
  const check=async name=>{
    const s=await read()
    assert.equal(s.backend,fallback?'WebGL 2':'WebGPU')
    assert.ok(Number.isFinite(s.time+s.x+s.z+s.hp))
    assert.deepEqual(errors,[])
    if(!e.NO_SHOTS)await page.screenshot({path:out+'/'+name+'.jpg',quality:92})
    console.log(name,s.phase,s.side,s.ride,s.time.toFixed(2),s.hp,s.lock?'locked':s.fallback?'drag':'')
    return s
  }
  const pad=async (button,ms=113)=>{
    await page.evaluate(i=>window.pressPad(i,true),button)
    await wait(ms)
    await page.evaluate(i=>window.pressPad(i,false),button)
    await wait(103)
  }
  const start=async()=>{
    await press('Enter')
    await phase('play')
    await until(()=>window.game.front.c.time-window.game.front.c.lastDeployAt>.14)
  }
  const rearm=async()=>{
    await press('p');await phase('pause')
    await press('r');await phase('deploy')
  }
  const warm=async()=>{
    await until(()=>window.game.front.prepareAfter===Infinity)
    await wait(85)
  }
  const birth=()=>page.evaluate(()=>JSON.stringify(window.game.front.c.checkpoint()))
  await page.goto(origin)
  await until(()=>window.game?.screen==='home',null,90000)
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  const money=await page.evaluate(()=>{
    const {cash,current,mileage}=window.game.career.data
    return {cash,car:current,mileage}
  })
  console.log('GPU',await gpuInfo(page))
  assert.deepEqual(transfers,[],'the driving game should not request the squad voices')
  await press('i')
  await phase('brief')
  await check('guard')
  const difficulty=async(name,index)=>{
    const choice=await page.evaluate(()=>{
      const f=window.game.front
      return [f.prefs.enemy,f.c.war.opposition.name,f.c.air.opposition.name]
    })
    assert.deepEqual(choice,[index,name,name])
    if((await read()).phase==='settings')assert.ok((await page.locator('[data-iw="enemy"]').innerText()).toLowerCase().includes(name.toLowerCase()))
  }
  await press('o');await phase('settings')
  await difficulty('Regular',1)
  await select('enemy');await difficulty('Veteran',2);await check('settings')
  await select('enemy');await difficulty('Recruit',0)
  await select('enemy');await difficulty('Regular',1)
  await select('back');await phase('brief')
  await press('t')
  await until(()=>window.game.front.plan.side==='alien')
  await check('choir')
  await press('Enter')
  await phase('deploy')
  const empty=await birth()
  // The target stays behind the line. Planning through the live G
  // foothold primes a throwaway preview without spending a life or flight.
  await select('post-2')
  await until(()=>document.querySelector('.iw-approach')?.dataset.iw==='post-6')
  await press('Enter');await warm()
  assert.deepEqual(await page.evaluate(()=>{
    const f=window.game.front
    return [f.phase,f.pendingPush?.goal,f.c.lives,f.c.war.directive?.goal??-1,
      document.querySelector('.iw-main')?.dataset.iw,document.querySelector('.iw-picked b')?.textContent]
  }),['deploy',2,0,-1,'start-push','Almindingen'])
  assert.deepEqual(await birth(),empty)
  await select('cancel-push')
  await until(()=>!window.game.front.pendingPush)
  await press('z')
  await until(()=>window.game.front.expanded)
  assert.equal(await page.locator('.iw-pin:visible').count(),13)
  await select('post-10')
  await select('atlas')
  await until(()=>!window.game.front.expanded)
  assert.equal(await page.evaluate(()=>window.game.front.focus),10)
  await select('kit-recon')
  await select('ride-fighter')
  await select('from-portal')
  await warm()
  await until(()=>window.game.front.art.gun.stowed.length===0)
  assert.ok(await page.evaluate(()=>{
    const {sail,models,group,primed}=window.game.front.art.gun
    return primed.has('marksmanalien')&&!group.visible&&sail.alien&&!sail.active&&['marksman','pistol','launcher'].every(slot=>models.has(slot+'alien'))
  }),'an aircraft deployment stows the wing and the complete infantry kit')
  await check('gateway')
  const footer=()=>page.locator('.iw-under').textContent()
  assert.match(await footer(),/1–4 Vehicle.*\[ \] Launch site/)
  await press(']');assert.equal(await page.evaluate(()=>window.game.front.plan.entry),'front')
  await press('[');assert.equal(await page.evaluate(()=>window.game.front.plan.entry),'portal')
  assert.equal(await birth(),empty,'previewing a pilot changed the battle')
  await press('t');await press('1');await select('kit-line');await warm()
  assert.match(await footer(),/1–5 Vehicle.*\[ \] Insertion/)
  assert.equal(await birth(),empty,'previewing infantry changed the battle')
  await start()
  await until(()=>window.game.front.controls.locked||window.game.front.controls.fallback)
  await until(()=>window.game.front.subtitle&&window.game.audio.squad?.active)
  const foot=await check('foot')
  assert.deepEqual(transfers,fallback?['dispatch.flac','dispatch.wav']:['dispatch.flac'])
  await press('b');await phase('supply')
  const cargo=await birth()
  await select('cargo-aa');await check('supply')
  await wait(90)
  assert.equal(await birth(),cargo)
  assert.equal(await page.evaluate(()=>window.game.front.subtitle),'')
  await press('b');await phase('play')
  assert.equal(foot.ride,'foot');assert.equal(foot.side,'human')
  if(deny){
    assert.ok(foot.fallback&&!foot.lock)
    await page.keyboard.down('v')
  }else await page.mouse.down({button:'right'})
  await until(()=>window.game.front.c.p.ads>.93)
  await page.keyboard.down('ArrowLeft')
  await until(h=>Math.abs(window.game.front.c.p.aimHeading-h)>.05,foot.heading)
  await page.keyboard.up('ArrowLeft')
  if(deny)await page.keyboard.down('Enter')
  else await page.mouse.down()
  await until(()=>window.game.front.c.weapons.shotCount>=3)
  if(deny)await page.keyboard.up('Enter')
  else await page.mouse.up()
  const fired=await check('sights')
  await wait(182)
  assert.equal((await read()).shots,fired.shots,'releasing the trigger while aiming should stop fire')
  if(deny)await page.keyboard.up('v')
  else await page.mouse.up({button:'right'})
  await press('g');await until(()=>window.game.front.c.weapons.grenades===1)
  await press('2');await until(()=>window.game.front.c.weapons.weapon==='pistol')
  await press('3');await until(()=>window.game.front.c.weapons.weapon==='launcher')
  // Inspect the HUD within one frame. Use isolated magazines so this
  // exercise cannot change the live loadout.
  const advice=await page.evaluate(()=>{
    const f=window.game.front,c=f.c,ink=f.visor.ink
    const w=Object.create(c.weapons)
    w.belt=w.belt.map(m=>Object.assign(Object.create(m),{reserve:0,loaded:0}))
    w.loading=w.drawn=0
    const tracker=Object.create(c.ball.tracker,{locked:{value:true}})
    const battle=Object.assign(Object.create(c),{weapons:w,ball:{...c.ball,tracker}})
    const view=Object.assign(Object.create(f),{c:battle})
    const seen=[]
    ink.prompt=(message,x,y,width,size,key)=>seen.push([message,key])
    try{
      const readHint=(slot,spare)=>{
        w.slot=slot
        w.belt.forEach((m,k)=>m.loaded=Number(k===spare))
        seen.length=0
        f.visor.draw(view,f.art,0,'','')
        return seen.find(([s])=>/^(Switch to|Resupply at|Fire on lock)/.test(s))?.[1]
      }
      return [readHint(1,0),readHint(0,2),readHint(2,1),readHint(2,-1)]
    }finally{delete ink.prompt}
  })
  assert.deepEqual(advice,['1','3','2',''],'empty weapons must suggest a stocked slot or resupply, even with a lock')
  await press('m');await phase('map')
  const frozen=await birth()
  await select('atlas')
  await until(()=>window.game.front.expanded)
  await select('post-6');await check('command')
  await press('Backspace')
  assert.equal((await read()).phase,'map')
  await wait(144);assert.equal(await birth(),frozen,'map should suspend the battle')
  await press('Enter');await phase('play')
  assert.equal((await read()).order,6)
  // Re-enter before the previous pointer lock request has necessarily settled.
  for(const key of ['p','r','2','Enter'])await press(key)
  await phase('play');await wait(520)
  const tank=await check('tank')
  assert.equal(tank.phase,'play')
  assert.ok(tank.lock||tank.fallback,'rapid map → redeploy must restore mouse look')
  assert.equal(tank.ride,'tank')
  await press('c')
  await until(()=>window.game.front.art.optics.group.visible)
  await page.mouse.down()
  await until(()=>window.game.front.c.turret.stock<4)
  await page.mouse.up()
  await check('periscope')
  await press('e');await until(()=>window.game.front.c.onFoot)
  await wait(425)
  await press('e');await until(()=>window.game.front.c.p.ride==='tank')
  await rearm()
  const mounted=await birth()
  await press('3');await warm()
  assert.equal(await birth(),mounted,'gunnery preview dismounted the tank')
  await start()
  assert.equal((await read()).ride,'aa')
  await rearm()
  await select('ride-car');await warm();await start()
  const car=await read()
  await page.keyboard.down('w')
  await until(()=>window.game.front.c.p.speed>4)
  await page.keyboard.up('w')
  const drove=await check('rally')
  assert.ok(Math.hypot(car.x-drove.x,car.z-drove.z)>.4)
  await rearm()
  await press('5');await select('from-deck');await warm();await start()
  const deck=await check('carrier')
  assert.equal(deck.ride,'jet');assert.equal(deck.launch,'deck')
  await press('c')
  await until(()=>window.game.front.art.cockpits.group.visible)
  await until(()=>!window.game.front.c.air.rolling)
  await press('q');await until(()=>window.game.front.c.air.flare>0)
  await check('mako')
  await press('e')
  await until(()=>window.game.front.c.p.glide&&window.game.front.c.landing)
  await check('eject')
  await rearm()
  await press('t');await select('ride-fighter');await select('from-portal')
  await warm();await start()
  const jet=await check('vesper')
  assert.equal(jet.side,'alien');assert.equal(jet.ride,'fighter');assert.equal(jet.launch,'portal')
  await press('c')
  await until(()=>window.game.front.c.firstPerson)
  await check('talon')
  await rearm()
  await press('1');await select('kit-recon');await select('drop')
  await select('post-10');await warm();await start()
  await until(()=>window.game.front.c.p.glide&&window.game.front.c.landing)
  await page.keyboard.down('w');await page.keyboard.down('Shift')
  await until(()=>window.game.front.c.p.vy< -18)
  await check('airdrop')
  await press('F1');await phase('help')
  const paused=await birth()
  await select('help-sky')
  await wait(255)
  assert.equal(await birth(),paused)
  await press('F1');await phase('play')
  await page.keyboard.up('w');await page.keyboard.up('Shift')
  await page.keyboard.down('w');await page.keyboard.down('Shift')
  await until(()=>!window.game.front.c.p.glide)
  await page.keyboard.up('w');await page.keyboard.up('Shift')
  const onLand=await check('touchdown')
  assert.equal(onLand.ride,'foot');assert.equal(onLand.kit,'recon');assert.ok(onLand.hp>0)

  // Set up two boundary conditions in the dev build. Let the usual
  // simulation resolve a lethal fall and then a final scoring tick.
  await page.evaluate(()=>{
    const c=window.game.front.c,p=c.p
    p.protect(0);p.airborne=true;p.y=c.island.height(p.x,p.z)+.6
    p.vy=-29
  })
  await phase('down')
  assert.equal((await check('down')).hp,0)
  await phase('deploy')
  await select('land');await select('ride-skimmer')
  await warm();await start()
  await press('c')
  await until(()=>window.game.front.art.optics.group.visible)
  await check('manta')
  await page.evaluate(()=>{
    const {score}=window.game.front.c.war
    score.alien=score.limit-.025
  })
  await phase('results')
  const result=await check('victory')
  const resultSave=await page.evaluate(()=>localStorage.getItem('bornholm.island-war.v1'))
  assert.equal(result.score.winner,'alien')
  assert.equal(await page.locator('.iw-comm').textContent(),'The island sings in our voice.')
  assert.equal(await page.locator('.iw-respite h2').textContent(),'Victory')
  await select('new');await phase('brief');await press('t')
  assert.equal(await page.locator('[data-iw=new]').textContent(),'Keep current battle')
  assert.match(await page.locator('[data-iw=back]').innerText(),/back/i)
  await select('new');await phase('results')
  assert.equal((await read()).score.winner,'alien')
  await select('new');await phase('brief');await press('t')
  await select('choose');await phase('deploy');await warm()
  await select('back');await select('back');await phase('results')
  assert.equal((await read()).score.winner,'alien')
  await select('continue');await phase('play')
  await press('p');await phase('pause')
  const stamp=await read()
  await select('exit');await phase('closed')
  await until(()=>window.game.screen==='home')
  const left=await read()
  assert.deepEqual({cash:left.cash,car:left.car,mileage:left.mileage},money)
  assert.equal(await page.evaluate(()=>window.game.front.art.group.visible),false)
  assert.equal(await page.evaluate(()=>window.game.stage.camera.far),3500)
  // Reopen from the road menu with a standard controller. The first
  // button must not be repeated in either game when control changes.
  await pad(5);await phase('brief')
  const back=await read()
  assert.ok(back.pad)
  assert.equal(back.time,stamp.time)
  assert.equal(back.side,'alien')
  await pad(4);assert.equal(await page.evaluate(()=>window.game.front.plan.side),'human')
  await pad(0);await phase('deploy')
  await select('ride-jet');await pad(3);await warm()
  assert.match(await footer(),/Y Vehicle.*↑ ↓ Navigate/)
  assert.equal(await page.evaluate(()=>window.game.front.plan.ride),'foot')
  await pad(0);await phase('play')
  const viaPad=await check('controller')
  assert.equal(viaPad.side,'human')
  assert.ok(viaPad.pad)
  assert.equal(await page.evaluate(()=>window.game.front.c.p.airborne),false,'holding deploy must not jump')
  await pad(15);await phase('supply')
  assert.equal(await page.locator('.iw-cargo kbd').count(),0,'controller drops should not show keyboard numbers')
  await pad(1);await phase('play')
  await pad(8);await phase('map')
  await pad(11);assert.equal(await page.evaluate(()=>window.game.front.expanded),true)
  await pad(1);assert.equal((await read()).phase,'map')
  await pad(1);await phase('play')
  await pad(9);await phase('pause')
  if(await page.locator('.iw-tape').isVisible()){
    await pad(14)
    await until(()=>window.game.front.focusItem==='timeline')
    const at=await page.evaluate(()=>window.game.front.review.cursor)
    await pad(0);await phase('history')
    assert.equal(await page.evaluate(()=>window.game.front.review.index),at)
    await pad(1);await phase('pause')
  }
  await pad(12)
  await until(()=>window.game.front.focusItem==='exit')
  await pad(0,320)
  await phase('closed')
  assert.equal((await read()).screen,'home')
  await page.goto(origin+'#invasion')
  await phase('brief')
  await press('o');await phase('settings')
  await select('enemy');await difficulty('Veteran',2)
  await page.reload()
  await phase('brief')
  await check('resumed')
  await difficulty('Veteran',2)
  assert.equal((await read()).side,'human')
  assert.ok((await read()).time>=viaPad.time)
  await select('back')
  await until(()=>window.game.screen==='home')
  assert.equal(await page.evaluate(()=>location.hash),'')
  // Reopen the save made at the results screen, before Keep playing.
  // Choosing the other side must not be overwritten by the winner.
  assert.ok(resultSave)
  await page.evaluate(value=>localStorage.setItem('bornholm.island-war.v1',value),resultSave)
  await page.goto(origin+'&from-results#invasion')
  await phase('brief')
  assert.equal((await read()).side,'alien')
  assert.equal((await read()).score.winner,'alien')
  await select('side-human');await select('choose')
  await phase('deploy')
  assert.equal(await page.evaluate(()=>window.game.front.plan.side),'human')
  await select('ride-tank');await warm();await start()
  const free=await check('free')
  assert.equal(free.side,'human')
  assert.equal(free.score.winner,'alien')
  assert.equal(free.ride,'tank')
  assert.equal(free.phase,'play')
  await press('p');await phase('pause');await select('exit');await phase('closed')
  assert.deepEqual(errors,[])
  console.log('Island War integration passed')
}catch(error){
  await page.screenshot({path:out+'/error.jpg',quality:94,timeout:5500}).catch(()=>{})
  console.log(await page.evaluate(()=>{
    const g=window.game,f=g?.front,c=f?.c
    return {screen:g?.screen,phase:f?.phase,focus:f?.focusItem,ride:c?.p.ride,weapon:c?.weapons.weapon,
      pad:f?.pad,hp:c?.p.hp,actions:[...document.querySelectorAll('#front [data-iw]')].map(b=>b.dataset.iw)}
  }).catch(()=>null))
  throw error
}finally{await browser.close()}
