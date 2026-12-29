/** Capture original travel cards directly from the WebGPU game stage. Start
 * the development server before running. Optional IDs limit a recapture. */
import {openBrowser} from '../tests/browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
const views={
  svaneke:[7990,10,4923,7926,10.5,4887,25],
  roegeri:[7832,11,4685,7783,9,4683,28],
  melsted:[5243,16.3,3060,5227,14.4,3062,24],
  gudhjem_town:[5094,24,2578,5048,5.6,2640,31],
  gudhjem_moelle:[4962,48,2914,4932,46,2953,39],
  osterlars:[4830,88,3731,4880,77,3783,31],
  bromme:[4333,77,3594,4320,77,3624,31],
  hammerfyr:[1630,55,594,1683,54,569,29],
  opal:[1746,51,730,1704,19,675,39],
  hammershus:[1549,86,949,1616,58,1014,32],
  vang:[1182,59,1798,1285,30,1735,26],
  rutsker_gard:[1881,78,2614,1869,76,2629,25],
  faerge:[588,29,5510,520,8.5,5613,30],
  roenne:[594,25,5838,664,16,5746,28],
  lookout:[3693,124,5407,3734,120,5444,33],
  echo:[3808,99,5552,3762,94,5515,29],
  oele:[6161,39,6838,6187,37.5,6798,28],
  dueodde:[6731,21,8861,6680,24,8778,35],
  aarsdale:[7834,21,5679,7761,19,5675,30],
  vandtaarn:[7588,13.41,4634,7613,25.9,4677,36],
  hasle:[833,11.169,3515,797,11.58,3534,31],
  nyker:[1800,38.4,4688,1818,43.53,4654,34,1],
  aakirke:[4238,58.4,6560,4206,65.53,6594,36]
}
const width=+(process.env.WIDTH||1440),height=width*4/9
const dest=process.env.DEST||'public/sights'
const use=process.argv.slice(2)
mkdirSync(dest,{recursive:true})
const {browser,page,errors}=await openBrowser({width,height})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:5173/tests/look.html')
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:35000})
  const filters=Object.entries(views).filter(([id])=>!use.length||use.includes(id))
  for(const [id,coords] of filters){
    const raw=await page.evaluate(async(a)=>{
      const {stage,rig}=window.preview
      const {camera}=stage
      rig.root.visible=false
      const [x,y,z,tx,ty,tz,fov,light=0]=a
      window.preview.setLight(light)
      camera.position.set(x,y,z);camera.lookAt(tx,ty,tz)
      camera.fov=fov;camera.updateProjectionMatrix()
      stage.shadows.update([],camera)
      for(let i=0;i<20;i++){
        await new Promise(requestAnimationFrame)
        stage.render(14+i/60,1.28,0)
      }
      const thumb=document.createElement('canvas')
      thumb.width=900;thumb.height=400
      const ctx=thumb.getContext('2d',{alpha:false})
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(stage.renderer.domElement,0,0,900,400)
      return thumb.toDataURL('image/webp',.9).split(',')[1]
    },coords)
    const bytes=Buffer.from(raw,'base64')
    if(bytes.length<2000||bytes.toString('ascii',8,12)!=='WEBP')throw Error('Missing capture '+id)
    writeFileSync(dest+'/'+id+'.webp',bytes)
    console.log(id,bytes.length)
  }
  if(errors.length)throw Error(errors.join('\n'))
}finally{await browser.close()}
