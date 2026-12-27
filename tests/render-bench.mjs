import {openBrowser,gpuInfo} from './browser.mjs'
import {writeFileSync} from 'node:fs'
const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
const uri='http://127.0.0.1:5173/tests/look.html?'+(process.env.FILM||'')
const tiers=JSON.parse(process.env.TIERS||'[4,3]')
const samples=+(process.env.SAMPLES||190)
const jobs=JSON.parse(process.env.JOBS||'[["forest",1355,0.65],["fyr",50,0.51],["town",70,0.51],["hammer",2411,0.57],["vang",108,0.5]]')
const params={width,height,samples,tiers,jobs}
try{
  await page.goto(uri)
  const info=await gpuInfo(page)
  console.log(info,params.width,params.height)
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:60000})
  const results=[]
  for(const tier of tiers)for(const job of jobs){
    const row=await page.evaluate(async({tier,job,samples,override})=>{
      const {stage,bench,draw}=window.preview
      stage.film.configure(tier)
      if(override)stage.film.setResolution(+override)
      await bench(32,job[0],job[1]-10,.3)
      const start=performance.now()
      const timings=await bench(samples,...job)
      let queue=[]
      const q=stage.renderer.backend.device?.queue
      if(q){
        await q.onSubmittedWorkDone()
        for(let i=0;i<32;i++){
          const now=performance.now()
          draw(job[0],job[1]+i*.52)
          await q.onSubmittedWorkDone()
          queue.push(performance.now()-now)
        }
        queue.sort((a,b)=>a-b)
      }
      return {id:job[0],tier,backend:stage.backend,scale:stage.film.scale,distance:stage.film.distance,
        ...timings,waitMedian:queue[16],wait95:queue[30]}
    },{tier,job,samples,override:process.env.SCALE})
    results.push(row);console.log(JSON.stringify(row,(_,v)=>typeof v==='number'?+v.toFixed(2):v))
    writeFileSync('artifacts/'+(process.env.OUT||'render-bench')+'.json',JSON.stringify({params,info,results,errors},null,2))
  }
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
