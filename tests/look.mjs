import {openBrowser,gpuInfo} from './browser.mjs'
const {page,browser,errors}=await openBrowser({width:+process.env.WIDTH||1440,height:+process.env.HEIGHT||810,backend:process.env.BACKEND||'vulkan'})
try{
  await page.goto('http://127.0.0.1:5173/tests/look.html'+'?'+(process.env.WEBGL?'webgl&':'')+(process.env.FILM||''))
  console.log(await gpuInfo(page))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:30000})
  const frames=JSON.parse(process.env.VIEWS||'{"first":[],"portrait":["fyr",0,-2.36,1.05,5.75,43,0,0.068],"north":["hammer",2285],"forest":["forest",1405],"road":["fyr",720]}')
  for(const [name,args] of Object.entries(frames)){
    const r=await page.evaluate(async([a,frames])=>{
      for(let i=0;i<frames;i++){
        const frame=a.slice()
        if(a[8])frame[1]-=(frames-i)*(a[9]||.6)
        window.preview.draw(...frame)
        await new Promise(requestAnimationFrame)
      }
      return window.preview.draw(...a)
    },[args,+process.env.FRAMES||24])
    await page.waitForTimeout(140)
    await page.screenshot({path:'artifacts/'+name+'.png'})
    console.log(name,r)
  }
  if(process.argv.includes('--bench'))console.log(await page.evaluate(()=>window.preview.bench()))
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
