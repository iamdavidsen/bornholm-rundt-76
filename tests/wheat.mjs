/** Validate pressure on crops, in one isolated test profile in a real field. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
const {page,browser,errors}=await openBrowser({width:1600,height:900,backend:process.env.BACKEND||'vulkan'})
const prefix=process.env.PREFIX||'straw'
const shot=name=>page.screenshot({path:'artifacts/'+prefix+'-'+name+'.png'})
try{
  await page.addInitScript(()=>localStorage.setItem('bornholm.rundt.76.v1',JSON.stringify({position:{x:4824,z:7348,heading:Math.PI*130/180}})))
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  const press=k=>page.keyboard.press(k)
  await press('Enter')
  await page.waitForTimeout(600)
  await shot('parked')
  await page.keyboard.down('w')
  await page.waitForTimeout(4100)
  await shot('run')
  await page.keyboard.up('w')
  await press('v')
  const s=await page.evaluate(()=>{
    const g=window.game,c=g.drive.car
    const wake=g.stage.wake
    const m=Math.max(...wake.pixels.filter((_,i)=>i%4===0))
    Object.assign(g.camera,{elevation:.65,radius:14,orbit:-.42,photoFov:48})
    return {speed:c.speed*3.6,x:c.x,z:c.z,land:g.island.land(c.x,c.z),strength:m,quality:g.quality.label,backend:g.stage.backend}
  })
  console.log(s)
  await page.waitForTimeout(880)
  await shot('trail')
  assert.ok(s.strength>207)
  assert.ok(s.speed>38)
  assert.equal(errors.length,0)
}finally{await browser.close()}
