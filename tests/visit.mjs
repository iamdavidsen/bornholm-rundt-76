/** Regression for lost navigation when returning a preview, rapid model
 * changes, and grid preparation that finishes after the driver has left. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'

const env=process.env
const {browser,page,errors}=await openBrowser({width:1600,height:900})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=screen=>page.waitForFunction(screen=>window.game?.screen===screen,screen,{timeout:55000})
  const press=async key=>page.keyboard.press(key)
  const click=key=>page.locator('[data-action='+key+']:visible').first().click({timeout:6000})
  const cars=[]
  page.on('request',req=>{
    const url=new URL(req.url())
    if(url.pathname.includes('/cars/'))cars.push(url.pathname.split('/').pop())
  })
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await until('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await page.evaluate(async()=>{
    const g=window.game
    window.original=g.fleet.hero
    window.visitors=new Set()
    await g.fleet.prepare(g.cruise.entrants.map(e=>e.id))
  })
  for(let i=0;i<5;i++){
    await press('g');await until('garage')
    for(let n=0;n<i*2+1;n++)await press('ArrowRight')
    await page.waitForFunction(()=>{
      const f=window.game.fleet
      return f.hero!==window.original&&f.presented===f.hero&&f.hero.spec.id===window.game.shopping
    })
    await page.evaluate(()=>window.visitors.add(window.game.fleet.hero))
    if(i===2){
      await press('x');await until('play')
      await press('Escape');await until('garage')
    }
    await press('Escape');await press('m')
    await until('map')
    await press('Escape');await until('home')
    await page.waitForFunction(()=>!window.game.fleet.retiring)
    assert.ok(await page.evaluate(()=>{
      const f=window.game.fleet
      return f.hero===window.original&&!f.hero.released&&!f.parked&&[...window.visitors].every(r=>r.released&&!r.root.parent)
    }),'did not restore the warm car')
  }
  await press('Enter');await until('play')
  await press('e');await until('brief')
  await page.waitForTimeout(1100)
  const before=cars.slice()
  await page.evaluate(()=>{window.before=new Map(window.game.fleet.rivals)})
  await press('Enter');await until('play')
  const after=cars.slice()
  assert.deepEqual(after,before,'a prepared grid downloaded the same car a second time')
  const retained=await page.evaluate(()=>{
    const g=window.game,f=g.fleet
    return {shared:[...f.rivals].filter(([id,o])=>window.before.get(id)===o).length,
      ids:[...f.rivals.keys()].sort(),race:g.drive.session.ids.filter(id=>id!==g.career.data.current).sort()}
  })
  assert.deepEqual(retained.ids,retained.race)
  assert.ok(retained.shared>0)
  await press('Escape');await until('pause');await click('leave');await until('play')
  const reset=await page.evaluate(async()=>{
    const g=window.game,f=g.fleet
    const list=g.cruise.entrants.map(e=>e.id)
    const all=[...new Set([...list,8,7,9,13,16,30])]
    await Promise.all([f.prepare(all),f.prepare(list.slice(2)),f.prepare(list)])
    const rows=[...f.rivals].map(([id,v])=>({id,live:!v.released&&v.root.parent===g.stage.scene}))
    return {ids:rows.map(r=>r.id).sort(),live:rows.every(r=>r.live),list:list.sort(),pending:f.loading.size}
  })
  assert.deepEqual(reset.ids,reset.list)
  assert.equal(reset.pending,0)
  assert.ok(reset.live)
  const skins=cars.filter(n=>/^\d{2}\.webp$/.test(n))
  assert.equal(skins.length,new Set(skins).size,'downloaded duplicate paint')
  console.log('Navigation × 5, reused',retained.shared,'rivals. Unique liveries',skins.length,'pending',reset.pending)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
