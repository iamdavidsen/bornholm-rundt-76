/** Against npm run dev. WEBGL=1 repeats the material checks on the fallback. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const webgl=!!process.env.WEBGL
const {browser,page,errors}=await openBrowser({width:1440,height:810})
try{
  await page.goto('http://127.0.0.1:5173/tests/look.html'+(webgl?'?webgl':''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:35000})
  const {backend,rows,contrast}=await page.evaluate(async ()=>{
    const {draw,stage,setWet,setConditions}=window.preview
    const {patterns,darkAt}=await import('/src/world/conditions.ts')
    stage.film.configure(3)
    const image=new OffscreenCanvas(1440,810).getContext('2d',{willReadFrequently:true})
    async function view(event,s,hour,yaw,wet){
      setConditions({...patterns.clear,time:40,hour,night:darkAt(hour)})
      setWet(wet)
      for(let f=0;f<16;f++){
        await new Promise(requestAnimationFrame)
        draw(event,s,yaw)
      }
      image.drawImage(stage.renderer.domElement,0,0)
    }
    function luminance(x,y,w,h){
      const {data}=image.getImageData(x,y,w,h)
      let total=0,m2=0,n=0
      for(let i=0;i<data.length;i+=4){
        const y=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2]
        total+=y
        m2+=y*y
        n++
      }
      return {mean:total/n,contrast:Math.sqrt(Math.max(0,m2/n-(total/n)**2))}
    }
    // Hold sky and sun constant. The modelling in the wall comes from
    // stone.bin.gz, so a change to the dirt road alone cannot pass this.
    const rows=[]
    for(const wet of [0,.5,1,0]){
      await view('rundt',10977,17,-.72,wet)
      rows.push({wet,wall:luminance(65,30,492,224).mean,sky:luminance(1270,5,103,30).mean})
    }
    // The sunlit bank on the summit route is continuous terrain.
    // Avoid the sky, tree line, shrubs and rail along its top and foot.
    await view('summit',1877,14,0,0)
    return {backend:stage.backend,rows,contrast:luminance(106,234,258,76).contrast}
  })
  console.log(backend,rows,contrast)
  assert.deepEqual(errors,[])
  assert.equal(backend,webgl?'WebGL 2':'WebGPU')
  const [dry,damp,wet,again]=rows
  assert.ok(dry.wall>damp.wall+2&&damp.wall>wet.wall+2)
  assert.ok(Math.abs(dry.wall-again.wall)<2)
  assert.ok(Math.abs(dry.sky-wet.sky)<2)
  assert.ok(contrast>12.5&&contrast<31)
}finally{await browser.close()}
