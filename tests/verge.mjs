/** Vite render check, launched locally with node tests/verge.mjs.
 * Set WEBGL=1 to check the compatibility path.
 * The First Light approach has a near roadside trunk and delineator.
 * Travel through the same mark with and without a short exposure. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const webgl=!!process.env.WEBGL
const {page,browser,errors}=await openBrowser({width:1536,height:864})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:5173/tests/look.html?hour=6.38'+(webgl?'&webgl':''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:55000})
  const result=await page.evaluate(async()=>{
    const {draw,stage}=window.preview
    const {roadShutter}=await import('/src/render/film.ts')
    const {film,renderer}=stage
    const canvas=renderer.domElement,ctx=new OffscreenCanvas(1536,864).getContext('2d',{willReadFrequently:true})
    // At 151 km/h the trunk travels about 28 px per frame and the post
    // moves twice as far. Set the lens to match the normal chase camera.
    const step=.7,dt=1/60
    async function approach(motion,cut=false){
      film.cut()
      for(let i=-12;i<=0;i++){
        await new Promise(requestAnimationFrame)
        if(!i&&cut)film.cut()
        draw('fyr',2766.1+step*i,.009,3.17,6.38,59.75,0,.216,roadShutter(step/dt,motion,dt))
      }
      ctx.drawImage(canvas,0,0)
      const {data}=ctx.getImageData(0,0,1536,864)
      // The median of each row's largest luma jump is insensitive to
      // fine foliage, a single hot glint or an extra isolated grain.
      function edge(x,y,width,height){
        const row=[]
        for(let v=y;v<y+height;v++){
          let previous=0,strongest=0
          for(let u=x;u<x+width;u++){
            const j=(v*1536+u)*4
            const value=(data[j]+2*data[j+1]+data[j+2])*.25
            if(u>x)strongest=Math.max(strongest,Math.abs(value-previous))
            previous=value
          }
          row.push(strongest)
        }
        return row.sort((a,b)=>a-b)[Math.floor(row.length/2)]
      }
      return {trunk:edge(145,285,66,102),post:edge(20,532,83,56),plate:edge(641,513,251,90)}
    }
    return {backend:stage.backend,off:await approach(0),drive:await approach(.65),cut:await approach(.65,true)}
  })
  const {backend,off,drive,cut}=result
  console.table({off,drive,cut})
  assert.equal(backend,webgl?'WebGL 2':'WebGPU')
  assert.deepEqual(errors,[])
  assert(off.post>70&&off.plate>43&&off.trunk>12,'camera must see both landmarks and the car')
  assert(drive.plate>.81*off.plate,'the player car must stay in focus')
  assert(cut.post>.79*off.post,'a camera cut must suppress the previous pose')
  if(!webgl){
    // Only the WebGPU compositor has per-object motion vectors.
    assert(drive.post<.64*off.post,'the passing post should expose its background')
    assert(drive.trunk<.72*cut.trunk,'the trunk must sweep across the hillside')
  }
}finally{
  await browser.close()
}
