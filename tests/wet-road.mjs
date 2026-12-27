/** Against npm run dev. Use WEBGL=1 for the fallback path. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const webgl=!!process.env.WEBGL
const {browser,page,errors}=await openBrowser({width:1152,height:648})
try{
  await page.goto('http://127.0.0.1:5173/tests/look.html?light=2'+(webgl?'&webgl':''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:35000})
  const backend=await page.evaluate(()=>window.preview.stage.backend)
  assert.equal(backend,webgl?'WebGL 2':'WebGPU')
  const rows=[]
  for(const rain of [false,true,false]){
    await page.evaluate(async rain=>{
      const {setWet,draw,stage}=window.preview
      stage.film.configure(3)
      setWet(rain)
      for(let j=0;j<12;j++){
        draw('fyr',0)
        await new Promise(requestAnimationFrame)
      }
    },rain)
    const png=await page.screenshot()
    const row=await page.evaluate(async image=>{
      const binary=Uint8Array.from(atob(image),c=>c.charCodeAt(0))
      const frame=await createImageBitmap(new Blob([binary],{type:'image/png'}))
      const ctx=new OffscreenCanvas(frame.width,frame.height).getContext('2d',{willReadFrequently:true})
      ctx.drawImage(frame,0,0)
      frame.close()
      // The rear lamps are above these bounds. Only their reflections
      // should register as saturated red in the foreground asphalt.
      const pavement=ctx.getImageData(392,555,368,93).data
      let red=0
      for(let i=0;i<pavement.length;i+=4){
        if(pavement[i]-pavement[i+2]>15&&pavement[i]>68)red++
      }
      const sky=ctx.getImageData(460,5,220,124).data
      let lum=0
      for(let i=0;i<sky.length;i+=4)lum+=sky[i+1]
      return {red,sky:4*lum/sky.length}
    },png.toString('base64'))
    rows.push({rain,...row})
  }
  console.table(rows)
  assert.deepEqual(errors,[])
  const [day,wet,reset]=rows
  assert.ok(wet.red>day.red+100)
  assert.ok(Math.abs(day.red-reset.red)<20)
  assert.ok(Math.abs(day.sky-wet.sky)<2)
}finally{
  await browser.close()
}
