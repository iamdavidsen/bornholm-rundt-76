/** Fresh standalone browser context. Pre-position a standard GT using its save
 * file, then exercise the production keyboard controls across a real field. */
import {openBrowser,gpuInfo} from './browser.mjs'
import {strict as assert} from 'node:assert'
const {page,browser,errors}=await openBrowser({width:1920,height:1080,backend:process.env.BACKEND||'vulkan'})
const uri='http://127.0.0.1:'+(process.env.PORT||4173)+'/?'+(process.env.FILM||'')
const prefix=process.env.PREFIX||'field-release'
try{
  await page.addInitScript(()=>{
    localStorage.setItem('bornholm.rundt.76.v1',JSON.stringify({position:{x:2530,z:5550,heading:130*Math.PI/180}}))
  })
  await page.goto(uri)
  console.log(await gpuInfo(page))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  const press=key=>page.keyboard.press(key)
  await press('Enter')
  await press('F3')
  await press('t')
  await page.locator('#statistics').waitFor({state:'visible',timeout:5000})
  const read=()=>page.evaluate(()=>['statistics','town','surface','speed','dial-gear'].map(key=>document.getElementById(key)?.innerText))
  await page.waitForTimeout(1000)
  console.log('Start',await read())
  await page.keyboard.down('w')
  for(const t of [5,10,14]){
    await page.waitForTimeout(t===14?4000:5000)
    const row=await read()
    console.log(t,row)
    if(t===14){
      await page.screenshot({path:'artifacts/'+prefix+'.png'})
      assert.ok(+row[3]>110)
    }
    assert.equal(row[2].toLowerCase(),'grass')
  }
  await page.keyboard.up('w')
  await press('Escape')
  assert.equal(errors.length,0)
}finally{await browser.close()}
