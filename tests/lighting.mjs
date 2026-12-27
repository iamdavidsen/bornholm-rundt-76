/** Run against the Vite dev server with node tests/lighting.mjs.
 * WEBGL=1 checks Three's WebGL 2 fallback. Keep the same view to avoid
 * shader compilation caused by entering a different part of the island. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const webgl=!!process.env.WEBGL
const {page,browser,errors}=await openBrowser({width:1280,height:720})
try{
  await page.goto('http://127.0.0.1:5173/tests/look.html'+(webgl?'?webgl':''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:35000})
  const backend=await page.evaluate(async ()=>{
    const {draw,stage}=window.preview
    for(let i=0;i<12;i++){
      draw()
      await new Promise(requestAnimationFrame)
    }
    const api=stage.renderer.backend
    const device=api.device??api.gl
    window.compiles=0
    for(const key of ['createShaderModule','createRenderPipeline','createRenderPipelineAsync','createProgram']){
      if(!device[key])continue
      const create=device[key].bind(device)
      device[key]=(...args)=>{window.compiles++;return create(...args)}
    }
    return stage.backend
  })
  assert.equal(backend,webgl?'WebGL 2':'WebGPU')
  const rows=[]
  for(const light of [0,1,2,0]){
    const compiles=await page.evaluate(async light=>{
      const {setLight,draw}=window.preview
      setLight(light)
      for(let i=0;i<6;i++){
        draw()
        await new Promise(requestAnimationFrame)
      }
      return window.compiles
    },light)
    const png=await page.screenshot()
    const readings=await page.evaluate(async image=>{
      const binary=Uint8Array.from(atob(image),c=>c.charCodeAt(0))
      const frame=await createImageBitmap(new Blob([binary],{type:'image/png'}))
      const ctx=new OffscreenCanvas(frame.width,frame.height).getContext('2d',{willReadFrequently:true})
      ctx.drawImage(frame,0,0)
      frame.close()
      // Clear asphalt to either side of the car. When temporal history is
      // stale the old sun leaves hundreds of amber glints on this surface.
      let luma=0,warm=0,sparks=0,n=0
      for(const x of [64,841]){
        const {data}=ctx.getImageData(x,445,371,275)
        for(let i=0;i<data.length;i+=4){
          luma+=data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722
          warm+=data[i]-data[i+2]
          if(data[i]>137&&data[i]-data[i+2]>32)sparks++
          n++
        }
      }
      return {brightness:luma/n,warmth:warm/n,sparks}
    },png.toString('base64'))
    rows.push({light,compiles,...readings})
  }
  console.table(rows)
  const [day,gold,blue,restored]=rows
  assert.deepEqual(errors,[])
  assert.equal(restored.compiles,0)
  assert.ok(gold.warmth>day.warmth+8)
  assert.ok(blue.warmth<day.warmth-8)
  assert.ok(blue.brightness>25&&blue.brightness<day.brightness*.75)
  assert.ok(blue.sparks<100)
  assert.ok(Math.abs(day.brightness-restored.brightness)<2)
}finally{
  await browser.close()
}
