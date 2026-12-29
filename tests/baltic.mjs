/** Local render regression. Run with Vite serving the game, WEBGL=1 for fallback.
 * The lens is fixed at Vang. The preview advances independently of simulation
 * time so that accidentally using the wall clock or a static texture fails. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const webgl=!!process.env.WEBGL
const {page,browser,errors}=await openBrowser({width:1280,height:720})
try {
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:5173/tests/look.html?hour=14'+(webgl?'&webgl':''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:55000})
  const result=await page.evaluate(async ()=>{
    const {draw,stage,setConditions}=window.preview
    const {patterns,darkAt}=await import('/src/world/conditions.ts')
    const canvas=stage.renderer.domElement
    const w=640,h=360
    const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true})
    // Let temporal filtering settle after changing the position of a crest.
    async function at(time){
      setConditions({...patterns.clear,time,hour:14,night:0})
      for(let i=0;i<20;i++){
        await new Promise(requestAnimationFrame)
        draw('vang',129,.95,6.7,11,45,2,.33)
      }
      ctx.drawImage(canvas,0,0,w,h)
      return ctx.getImageData(0,0,w,h).data
    }
    const first=await at(0),pause=await at(0)
    const advance=await at(.38),later=await at(1.16),rewind=await at(0)
    function compare(x,y,width,height){
      function delta(data){
        let sum=0
        for(let v=y;v<y+height;v++)for(let u=x;u<x+width;u++){
          const index=(v*w+u)*4
          for(let c=0;c<3;c++)sum+=Math.abs(first[index+c]-data[index+c])
        }
        return sum/(width*height*3)
      }
      return {pause:delta(pause),advance:delta(advance),later:delta(later),rewind:delta(rewind)}
    }
    // At blue hour a flat blue water tint can leave a sharp seam below
    // the pink afterglow. Look out over open sea above the north coast.
    setConditions({...patterns.damp,time:53,hour:21.25,night:darkAt(21.25)})
    const {camera}=stage
    camera.position.set(951,134,2860)
    camera.rotation.set(0,.36,0,'YXZ')
    camera.fov=48
    camera.updateProjectionMatrix()
    for(let i=0;i<12;i++){
      await new Promise(requestAnimationFrame)
      stage.render(53,stage.film.distance,0)
    }
    ctx.drawImage(canvas,0,0,w,h)
    const edge=Math.round(h*.5*(1+camera.position.y/camera.far/Math.tan(camera.fov*Math.PI/360)))
    function band(y){
      const pixels=ctx.getImageData(102,y,144,3).data
      return [0,1,2].map(c=>{
        let sum=0
        for(let i=c;i<pixels.length;i+=4)sum+=pixels[i]
        return sum/(pixels.length/4)
      })
    }
    return {
      backend:stage.backend,
      sky:band(edge-5),sea:band(edge+2),
      offshore:compare(89,86,209,40),
      breakers:compare(218,150,38,19),
      road:compare(38,257,142,58)
    }
  })
  console.log(result.backend)
  console.table({offshore:result.offshore,breakers:result.breakers,road:result.road})
  assert.equal(result.backend,webgl?'WebGL 2':'WebGPU')
  assert.deepEqual(errors,[])
  assert(result.sky[0]>result.sky[2]+12,'the camera must face the afterglow')
  assert(result.sky.every((value,i)=>Math.abs(value-result.sea[i])<18),
    `the sea must meet the sky at dusk (${result.sky} vs ${result.sea})`)
  for(const water of [result.offshore,result.breakers]){
    const motion=Math.min(water.advance,water.later)
    assert(motion>1,'waves must move with the simulation')
    assert(motion>2*Math.max(water.pause,water.rewind),'paused and rewound water must stay consistent')
    assert(motion>2*result.road.later,'the moving signal must be local to the water')
  }
}finally{
  await browser.close()
}
