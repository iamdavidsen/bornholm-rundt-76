/** Use a straight on the actual island. Only the rolling start and the
 * clock are controlled. Cruise places and drives the other five cars. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'season/skills')
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  const shot=async label=>{
    await page.evaluate(async()=>{
      const g=window.game
      for(let i=0;i<4;i++){g.render(0);g.frameCounter++;await new Promise(requestAnimationFrame)}
    })
    await page.screenshot({path:out+'/'+label+'.png'})
    const info=await page.evaluate(()=>{
      const g=window.game,s=g.drive.chain,el=document.getElementById('jump'),r=el.getBoundingClientRect()
      return {points:s.points,state:s.state,name:s.name,readout:el.innerText,hidden:el.hidden||!el.offsetWidth,
        best:g.career.data.chainBest,cash:g.career.data.cash,left:r.left,right:innerWidth-r.right,
        speed:Math.round(g.drive.car.speed*3.6),notice:g.drive.notice}
    })
    console.log(label,info)
    if(!info.hidden)assert.ok(info.left>0&&info.right>0,'chain cropped')
    return info
  }
  const load=async()=>{
    await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
    await until('home')
    await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
    await page.evaluate(async()=>{
      const g=window.game
      g.pacer.draw=()=>false
      await Promise.all([g.airshow.loading,g.airshow.patrols])
    })
    await press('Enter');await until('play')
  }
  const place=()=>page.evaluate(async()=>{
    const g=window.game,d=g.drive,c=d.car,line=d.events.find(e=>e.id==='rundt').line
    const {sample}=await import('/src/race/line.ts')
    const p=sample(line,6125),q=sample(line,6725)
    c.reset(p.x,p.z,Math.atan2(q.x-p.x,p.z-q.z),d.island.ground,43.5)
    d.playerChanged++
    d.chain.clear()
    g.camera.reset()
    g.traffic()
    await g.fleet.prepare(g.cruise.entrants.map(e=>e.id))
  })
  const run=async(frames,key)=>{
    if(key)await page.keyboard.down(key)
    await page.evaluate(frames=>{
      const g=window.game
      for(let i=0;i<frames;i++){g.simulation(1/60,g.controls.sample());g.time+=1/60}
    },frames)
    if(key)await page.keyboard.up(key)
  }
  await load()
  await place()
  await run(176,'w')
  const speed=await shot('speed')
  assert.equal(speed.state,'live')
  assert.equal(speed.points,100)
  assert.match(speed.readout,/clean speed/i)
  await run(64,'w')
  const pass=await shot('pass')
  assert.equal(pass.state,'live')
  assert.ok(pass.points>=390)
  assert.match(pass.readout,/pass/i)
  for(const [width,height] of [[1280,720],[844,390],[375,812],[320,640],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(100)
    await shot('pass-'+width)
  }
  await run(150,'w')
  await run(288,'s')
  await run(90)
  const bank=await shot('bank')
  assert.equal(bank.state,'banked')
  assert.match(bank.readout,/new best/i)
  assert.match(bank.readout,/250 kr/i)
  assert.ok(bank.best>=500&&bank.best<1500)
  assert.equal(bank.cash,speed.cash+250)
  await place()
  await run(186,'w')
  assert.equal((await shot('next')).state,'live')
  await press('o');await until('options')
  const value=()=>page.locator('.setting:has([data-action="skillsNext"])').innerText()
  assert.match(await value(),/Best/)
  await page.locator('[data-action=skillsNext]').click()
  assert.match(await value(),/Off/)
  await shot('settings')
  await press('Escape');await until('play')
  assert.ok((await shot('hidden')).hidden)
  await load()
  assert.equal(await page.evaluate(()=>window.game.career.options.skills),false)
  await place();await run(194,'w')
  const muted=await shot('muted')
  assert.ok(muted.hidden)
  assert.equal(muted.points,0)
  assert.equal(muted.cash,bank.cash)
  assert.equal(muted.best,bank.best)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
