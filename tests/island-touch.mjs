/** Multi-contact Playwright regression. Use a Vite dev server on PORT. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const e=process.env,out='artifacts/'+(e.OUT||'island-touch')
const width=+(e.W||896),height=+(e.H||414)
const {browser,page,errors}=await openBrowser({width,height,hasTouch:true,deviceScaleFactor:+(e.DPR||1.5)})
mkdirSync(out,{recursive:true})
const origin='http://127.0.0.1:'+(e.PORT||5173)+'/?test'+(e.FILM==='webgl'?'&webgl':'')+'#invasion'
const wait=ms=>page.waitForTimeout(ms)
const until=(fn,arg,timeout=5000)=>page.waitForFunction(fn,arg,{timeout})
const phase=p=>until(p=>window.game?.front?.phase===p,p,p==='brief'?65000:6500)
const tap=id=>page.locator('[data-iw="'+id+'"]:visible').first().tap({timeout:5600})
const control=id=>page.locator('[data-combat="'+id+'"]')
const press=id=>control(id).tap({timeout:5100})
const shot=async n=>{
  await wait(125)
  const data=await page.evaluate(()=>{
    const {front:f,stage}=window.game,{p}=f.c
    return [stage.backend,f.phase,p.side,p.ride,p.hp,p.speed.toFixed(2),p.ads.toFixed(2),f.c.weapons.shotCount]
  })
  console.log(n,data.join(' '))
  if(!e.NO_SHOTS)await page.screenshot({path:out+'/'+n+'.jpg',quality:94})
  assert.deepEqual(errors,[])
}
const session=await page.context().newCDPSession(page)
const contact=(type,...touchPoints)=>session.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints})
const point=(id,x,y)=>({id,x:Math.round(x),y:Math.round(y),force:1,radiusX:2,radiusY:2})
const drag=point(1,width*.16,height*.76)
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto(origin)
  await phase('brief');await tap('choose');await phase('deploy')
  await tap('post-3');await tap('ride-foot');await tap('kit-line');await tap('land')
  await shot('deploy')
  await tap('deploy');await phase('play')
  await until(()=>window.game.front.c.time>.27)
  assert.ok(await page.evaluate(()=>window.game.front.touch))
  await press('aim')
  await until(()=>window.game.front.c.p.ads>.93)
  await shot('aim')
  const box=await control('fire').boundingBox()
  const trigger=point(2,box.x+box.width*.5,box.y+box.height*.5)
  const heading=await page.evaluate(()=>window.game.front.c.p.heading)
  const tilt=point(drag.id,drag.x+8,drag.y-53)
  await contact('Start',drag)
  await contact('Move',tilt)
  await contact('Start',tilt,trigger)
  for(let n=1;n<=5;n++){
    await contact('Move',tilt,point(trigger.id,trigger.x-13*n,trigger.y-3*n))
    await wait(54)
  }
  await until(h=>{
    const {p,weapons}=window.game.front.c
    return p.speed>1&&p.ads>.9&&Math.abs(p.heading-h)>.1&&weapons.shotCount>=3
  },heading)
  await shot('fire')
  await contact('End')
  await wait(192)
  const sent=await page.evaluate(()=>window.game.front.c.weapons.shotCount)
  await press('aim')
  await until(()=>window.game.front.c.p.ads<.1&&window.game.front.c.p.speed<.15)
  assert.equal(await page.evaluate(()=>window.game.front.c.weapons.shotCount),sent)
  await press('swap');await until(()=>window.game.front.c.weapons.weapon==='pistol')
  await tap('supply');await phase('supply')
  await tap('cargo-tank');await shot('dispatch')
  await tap('back');await phase('play')
  await tap('map');await phase('map')
  await tap('atlas')
  await tap('post-6');await shot('command')
  await tap('atlas');await tap('command');await phase('play')
  assert.equal(await page.evaluate(()=>window.game.front.c.war.command?.point),6)
  await tap('menu');await phase('pause');await tap('redeploy');await phase('deploy')
  await tap('ride-tank');await tap('deploy');await phase('play')
  await press('camera')
  await until(()=>window.game.front.art.optics.group.visible)
  await shot('armour')
  await tap('menu');await phase('pause');await tap('redeploy');await phase('deploy')
  await tap('ride-jet');await tap('from-front');await tap('deploy');await phase('play')
  await press('grenade')
  await until(()=>window.game.front.c.air.recovery.phase!=='flight')
  await shot('air')
  await tap('menu');await phase('pause')
  await tap('exit');await phase('closed')
  assert.deepEqual(errors,[])
  console.log('Touch integration passed')
}catch(error){
  console.log(await page.evaluate(()=>{
    const f=window.game?.front
    return {phase:f?.phase,ride:f?.c.p.ride,touch:f?.touch,actions:Array.from(document.querySelectorAll('#front button')).filter(b=>b.offsetWidth).map(b=>b.dataset.iw||b.dataset.combat)}
  }))
  await page.screenshot({path:out+'/error.jpg',quality:92,timeout:4800}).catch(()=>{})
  throw error
}finally{await browser.close()}
