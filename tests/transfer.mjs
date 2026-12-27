/** Verify an actual download, cross-origin import, reload and rollback.
 * All storage is isolated in the temporary Playwright profile. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {readFileSync,mkdirSync} from 'node:fs'

const {page,browser,errors}=await openBrowser({width:1600,height:900})
const base='artifacts/transfer/'
mkdirSync(base,{recursive:true})
const start=async url=>{
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:85000})
  await ready()
}
const ready=()=>page.locator('#loading').waitFor({state:'hidden',timeout:150000})
const press=key=>page.keyboard.press(key)
const button=k=>page.locator('[data-action="'+k+'"]')
const click=k=>button(k).click({timeout:20000})
const picture=async name=>{await page.waitForTimeout(260);await page.screenshot({path:base+name+'.png'})}
const profile=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('bornholm.rundt.76.v1')||'null'))
const open=async()=>{await press('o');await click('saves')}
const load=async file=>{
  const [dialog]=await Promise.all([page.waitForEvent('filechooser'),click('saveOpen')])
  await dialog.setFiles(file)
}
const apply=async()=>{
  await Promise.all([page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()}),click('saveApply')])
  await page.waitForLoadState('domcontentloaded')
  await ready()
}
try{
  await start('http://127.0.0.1:4173/')
  await press('g');await click('model-dune')
  await press('ArrowDown');await press('Enter')
  await page.locator('.purchase .primary').filter({hasText:/confirm/i}).waitFor()
  await press('Enter')
  await page.waitForFunction(()=>document.body.dataset.screen==='play')
  await open()
  const first=await profile()
  assert.equal(first.current,21)
  const [file]=await Promise.all([page.waitForEvent('download'),click('saveExport')])
  const pending=await file.path()
  const payload=readFileSync(pending)
  assert.equal(JSON.parse(payload.toString()).career.cash,300)
  console.log('Downloaded',file.suggestedFilename(),payload.length,'bytes')
  await start(process.env.IMPORT_URL||'http://127.0.0.1:5173/')
  await press('o')
  await click('unitsNext');await picture('settings')
  await click('saves');await picture('current')
  assert.equal((await profile()).cash,3500)
  await load({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')})
  await page.getByRole('alert').waitFor()
  assert.equal((await profile()).cash,3500)
  await load({name:'car.json',mimeType:'application/json',buffer:payload})
  await button('saveApply').waitFor()
  await picture('confirm')
  await click('saveCancel')
  assert.equal((await profile()).cash,3500)
  await load({name:'car.json',mimeType:'application/json',buffer:payload})
  await apply()
  const landed=await profile()
  assert.equal(landed.current,21)
  assert.equal(landed.cash,300)
  assert.deepEqual(landed.position,first.position)
  assert.deepEqual(landed.owned,['gt','dune'])
  assert.equal(landed.options.units,'mph')
  await picture('imported')
  await page.setViewportSize({width:390,height:844})
  await press('o');await picture('phone')
  await click('saves');await click('savePrevious')
  await picture('undo')
  await apply()
  const original=await profile()
  assert.equal(original.cash,3500)
  assert.deepEqual(original.owned,['gt'])
  assert.equal(original.options.units,'mph')
  assert.deepEqual(errors,[])
  console.log('Cancel, import, reload, previous career and device preferences passed.')
}catch(e){
  await picture('error')
  console.log('State',await page.locator('#menu').innerText().then(s=>s.slice(0,320)))
  throw e
}finally{await browser.close()}
