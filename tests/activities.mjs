/** Exercise the real map and keyboard shortcuts, including the generated canvas pins. */
import {openBrowser} from './browser.mjs'
import {mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const dst='artifacts/'+(process.env.OUT||'season/activities')
mkdirSync(dst,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+(process.env.WIDTH||1720),height:+(process.env.HEIGHT||960)})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  const click=async cmd=>page.locator('[data-action='+cmd+']:visible').first().click({timeout:17000})
  const shot=async label=>{
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const over=await page.evaluate(()=>{
      if(window.game.screen!=='map')return []
      const elements=[...document.querySelectorAll('#menu button,.challenge-pb,.challenge-road,.map-tabs,.challenge-targets')]
      const boxes=[...document.querySelectorAll('.map-modes button,.map-tools button')].map(b=>b.getBoundingClientRect())
      const clipped=elements.filter(b=>b.scrollWidth>b.clientWidth+3).map(b=>b.dataset.action||b.innerText)
      if(boxes.some((a,i)=>boxes.some((b,j)=>j>i&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)))clipped.push('modes overlapping')
      return clipped
    })
    await page.screenshot({path:dst+'/'+label+'.png'})
    assert.deepEqual(over,[],label+' layout: '+over.join(', '))
  }
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await until('home')
  await press('z');await until('map')
  await shot('map')
  const id=await page.evaluate(()=>window.game.atlas.selectedChallenge)
  assert.ok(id>=0)
  await press('ArrowRight')
  assert.equal(await page.evaluate(()=>window.game.atlas.selectedChallenge),(id+1)%8)
  const pins=await page.evaluate(()=>{
    const a=window.game.atlas,rect=document.getElementById('island-map').getBoundingClientRect()
    return a.icons.map(p=>({x:p.x+rect.x,y:p.y+rect.y,title:a.label(p.id)}))
  })
  assert.equal(pins.length,8)
  for(const [i,p] of pins.entries()){
    await page.mouse.click(p.x,p.y)
    assert.equal(await page.locator('.challenge-copy h3').textContent(),p.title)
    if(i===1||i===5)await shot('site-'+i)
  }
  await press('Enter');await until('play')
  const target=await page.evaluate(()=>window.game.drive.guide.target)
  assert.ok(target.challenge)
  await press('m');await until('map')
  assert.equal(await page.locator('.challenge-copy h3').textContent(),target.name)
  await click('clear');await until('play')
  assert.equal(await page.evaluate(()=>window.game.drive.guide),null)
  await press('l');await until('map')
  assert.equal(await page.evaluate(()=>window.game.atlas.exploring),true)
  await click('challenges')
  await page.evaluate(()=>{
    const g=window.game
    const site=g.drive.challenges.sites[0]
    g.career.recordChallenge(site,site.targets[1])
    g.atlas.selectChallenge(0);g.selectEvent()
  })
  await shot('earned')
  for(const [width,height] of [[1280,720],[380,820],[844,390],[340,715]]){
    await page.setViewportSize({width,height})
    await shot('earned-'+width)
  }
  await page.setViewportSize({width:1600,height:900})
  await click('retryChallenge');await until('play')
  const pose=await page.evaluate(()=>{
    const d=window.game.drive,p=d.challenges.sites[0].approach
    return {travelled:Math.hypot(p.x-d.car.x,p.z-d.car.z),guide:d.guide?.target.name}
  })
  assert.ok(pose.travelled<2&&pose.guide===pins[0].title)
  await shot('runup')
  await press('z');await until('map');await press('z')
  assert.equal(await page.evaluate(()=>window.game.atlas.challenging),false)
  await click('practice');assert.equal(await page.evaluate(()=>window.game.atlas.practice),true)
  await shot('practice')
  console.log('Eight map pins, route, directions, stars, travel, practice and Explore',JSON.stringify(pose))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
