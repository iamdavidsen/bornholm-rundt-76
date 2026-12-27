/** Traverse the release with real inputs and an empty, isolated save. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
const gl=process.env.FILM==='webgl'
const port=process.env.PORT||4173
const width=+process.env.WIDTH||1920,height=+process.env.HEIGHT||1080
const root='artifacts/garage/'+(process.env.OUT||'first')+(gl?'-gl':'')
mkdirSync('artifacts/garage',{recursive:true})
const {page,browser,errors}=await openBrowser({width,height})
const base=new URL(process.env.GAME_URL||'http://127.0.0.1:'+port+'/')
const url=base.href+'?'+(process.env.FILM||'')
const slow=base.protocol==='https:'
const failures=[]
page.on('response',r=>{if(r.status()>=400)failures.push([r.status(),r.url()])})
const outside=[]
const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('bornholm.rundt.76.v1')||'null'))
const press=k=>page.keyboard.press(k)
const show=n=>page.waitForFunction(k=>document.body.dataset.screen===k,n,{timeout:slow?70000:13000})
const wait=d=>page.waitForTimeout(d)
const shot=async label=>{await wait(250);await page.screenshot({path:root+'-'+label+'.png'})}
const read=()=>page.evaluate(()=>['town','roadname','statistics','speed','surface'].map(k=>document.getElementById(k)?.innerText))
const pick=async n=>{await page.locator('[data-action="model-'+n+'"]').click();await wait(580)}
const log=[]
try {
  await page.routeWebSocket('**/*',()=>{})
  await page.route('**/*',route=>{
    const u=new URL(route.request().url())
    if(u.origin===base.origin&&u.pathname.startsWith(base.pathname)||u.protocol==='data:'||u.protocol==='blob:')return route.continue()
    outside.push(u.origin)
    return route.abort()
  })
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:slow?75000:30000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:slow?180000:45000})
  const start=await save()
  await press('g');await show('garage')
  await pick('dune')
  await shot('orange')
  await press('x');await show('play')
  await press('F3');await wait(750)
  assert.ok((await read())[0].toLowerCase().includes('test drive'))
  await page.keyboard.down('w')
  for(const [stage,t] of [['1',4600],['2',2590]]){
    await wait(t);log.push(await read());await shot('first-hop'+stage)
  }
  await page.keyboard.up('w')
  console.log('Keyboard jump',log)
  assert.ok(+log[1][3]>65)
  await press('k');await wait(350)
  assert.match((await read())[0],/Skidpad/i)
  await press('k');await wait(350)
  assert.match((await read())[0],/Runway/i)
  await press('Escape');await show('garage')
  assert.ok((await page.locator('.model.chosen').textContent()).toLowerCase().includes('sandpil'))
  const end=await save()
  for(const n of ['cash','owned','current','mileage','position','records','jumps','visited','spots','total']){
    if(start)assert.deepEqual(end[n],start[n])
  }
  assert.equal(end.current,0);assert.equal(end.cash,3500);assert.equal(end.mileage,0)
  await press('ArrowDown');await wait(610)
  await press('Enter');await wait(120);await shot('confirm')
  assert.equal((await save()).cash,3500)
  await press('Enter');await show('play')
  const bought=await save()
  assert.equal(bought.current,21);assert.equal(bought.cash,300)
  assert.ok(bought.owned.includes('dune'))
  await press('k');await show('map');await shot('airfield')
  await page.locator('[data-action="jumps"]').click()
  await show('play')
  await wait(840);await shot('jumps')
  assert.match((await read())[1],/Dirt jumps/i)
  await page.keyboard.down('w')
  await page.waitForFunction(()=>document.getElementById('jump-bonus')?.textContent==='+500 kr',{},{timeout:19000})
  await page.keyboard.up('w')
  await shot('earned')
  const jump=await save()
  assert.ok(jump.jumps.dune>20)
  assert.equal(jump.cash,1050)
  await page.reload()
  await page.locator('#loading').waitFor({state:'hidden',timeout:slow?180000:45000})
  assert.equal((await save()).cash,jump.cash);assert.equal((await save()).current,21)
  await shot('loaded')
  await press('Enter');await show('play')
  await wait(440)
  assert.match((await read())[1],/Dirt jumps/i)
  await press('g');await show('garage')
  await pick('arrow')
  await shot('unowned')
  await page.locator('[data-action=tryCar]').click()
  await show('play')
  await press('c');await press('c');await press('c')
  await wait(1020);await shot('driver')
  await press('Escape');await show('garage')
  await press('Escape');await show('play')
  await wait(570);await shot('return')
  assert.equal((await save()).current,21)
  assert.equal((await save()).cash,jump.cash)
  assert.equal((await save()).jumps.dune,jump.jumps.dune)
  assert.deepEqual(outside,[])
  assert.deepEqual(failures,[])
  assert.deepEqual(errors,[])
  const result={mode:gl?'WebGL':'Auto',port,origin:base.href,log,garage:(await save()).owned,remaining:(await save()).cash,errors}
  console.log(result)
  writeFileSync(root+'.json',JSON.stringify(result,null,2))
}catch(e){
  await shot('error')
  console.log('Context',await read())
  throw e
}finally{await browser.close()}

