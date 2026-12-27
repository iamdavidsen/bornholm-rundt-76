/** Exercise the real renderer and a complete solar and weather cycle.
 * Run with a local Vite server. WEBGL=1 selects Three's fallback. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const webgl=!!process.env.WEBGL
const {browser,page,errors}=await openBrowser({width:1152,height:648})
try{
  await page.goto('http://127.0.0.1:5173/tests/look.html?hour=14'+(webgl?'&webgl':''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:35000})
  const result=await page.evaluate(async ()=>{
    const {draw,stage,setConditions}=window.preview
    const {darkAt,patterns}=await import('/src/world/conditions.ts')
    const drawAt=async (hour,pattern,time)=>{
      setConditions({hour,time,night:darkAt(hour),...patterns[pattern]})
      draw('fyr',0,0,2.4,6.9,54,0,.135,.42)
      await new Promise(requestAnimationFrame)
    }
    // Warm up the chosen quality tier before measuring light changes.
    for(let i=0;i<16;i++)await drawAt(14,'clear',0)
    const api=stage.renderer.backend
    const device=api.device??api.gl
    const counts={},shadowPipelines=[]
    for(const key of ['createShaderModule','createRenderPipeline','createRenderPipelineAsync','createProgram']){
      if(!device[key])continue
      const create=device[key].bind(device)
      counts[key]=0
      device[key]=(...args)=>{
        if(key==='createRenderPipeline'&&args[0]?.label?.startsWith('renderPipeline_ShadowMaterial_')){
          shadowPipelines.push(args[0].label)
        }else counts[key]++
        return create(...args)
      }
    }
    const rows=[]
    const cycle=[[14,'clear'],[19,'damp'],[20.75,'clear'],[0,'clear'],
      [2,'squall'],[4.4,'cloud'],[5.75,'clear'],[7,'fog'],[9,'rain'],[14,'clear']]
    for(const [hour,pattern] of cycle){
      for(let f=0;f<7;f++)await drawAt(hour,pattern,rows.length*7+f)
      const s=stage.sky,key=s.sun.position.clone().sub(s.sun.target.position).normalize()
      rows.push({hour,pattern,x:key.x,y:key.y,power:s.sun.intensity,fill:s.hemi.intensity,visibility:s.visibility,
        bloom:stage.film.bloomPass.strength.value,threshold:stage.film.bloomPass.threshold.value})
    }
    const exposure=[]
    // At a fixed time, switching from direct sun to cloud should cut
    // the temporal history for one frame only. Small changes keep it.
    for(const [hour,pattern] of [[14,'clear'],[14,'cloud'],[14,'cloud'],[14.02,'cloud']]){
      await drawAt(hour,pattern,80+exposure.length)
      exposure.push(stage.film.shutter.value)
    }
    // At low angles Three can see new shadow casters outside the
    // daytime frustum, reusing its existing ShadowMaterial shader.
    // Even these raster pipelines must be reused on the next cycle.
    const initial=shadowPipelines.length
    for(const [hour,pattern] of cycle)await drawAt(hour,pattern,95)
    return {backend:stage.backend,rows,counts,exposure,initial,shadowPipelines}
  })
  console.log(result.backend,result.counts,result.shadowPipelines)
  console.table(result.rows)
  assert.equal(result.backend,webgl?'WebGL 2':'WebGPU')
  assert.deepEqual(errors,[])
  const [day,dusk,blue,night,storm,,dawn,fog,,restored]=result.rows
  assert.ok(dusk.x<0&&dawn.x>0)
  // During twilight the direct key fades to allow the moon to take
  // over, while the sky is much brighter than it will be at midnight.
  assert.ok(day.power>blue.power&&blue.fill>night.fill)
  assert.ok(day.bloom<night.bloom&&night.bloom<storm.bloom)
  assert.ok(day.threshold>night.threshold)
  assert.ok(fog.visibility<day.visibility*.42)
  assert.ok(Math.abs(day.power-restored.power)<1e-5)
  assert.ok(result.rows.every(row=>row.y>.15))
  assert.deepEqual(result.exposure,webgl?[.42,.42,.42,.42]:[.42,0,.42,.42])
  assert.equal(result.initial,result.shadowPipelines.length)
  assert.ok(Object.values(result.counts).every(n=>n===0))
}finally{await browser.close()}
