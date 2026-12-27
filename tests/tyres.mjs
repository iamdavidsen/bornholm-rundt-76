import {openBrowser,gpuInfo} from './browser.mjs'
const {page,browser,errors}=await openBrowser({width:+process.env.WIDTH||1280,
  height:+process.env.HEIGHT||720,backend:process.env.BACKEND||'vulkan'})
const side={yaw:1.04,radius:8.4,height:1.69,fov:43,pitch:.10}
const drift={motion:'drift',road:'fyr',s:720}
const gravel={road:'forest',s:1405,id:1}
const shift={motion:'shift',s:635}
const cases={
  drift,slide:{motion:'slide',s:730,time:.82},tyremark:{...drift,...side,yaw:.69,height:3.7,pitch:.36},
  gravel,side:{...gravel,...side},spray:{...gravel,motion:'drift',yaw:-.38},
  pack:{...gravel,pack:6},shift,jet:{...shift,...side,radius:5.75,fov:36,height:.87,pitch:.06},
  sparks:{...side,motion:'strike',yaw:.69},
  donut:{motion:'donut',time:8},
  orbit:{motion:'donut',time:8,radius:12,yaw:.71,height:5,pitch:.35},
  sand:{motion:'drive',start:[6464,8706,5.11],speed:25,id:1},
  shoreline:{motion:'drive',start:[6464,8706,5.11],speed:25,id:1,...side},
  meadow:{motion:'drive',start:[6040,5420,.13],speed:25},
  chaff:{motion:'drive',start:[2608,5784,2.62],speed:23,...side}
}
try{
  const flags=new URLSearchParams(process.env.FLAGS??'')
  if(process.env.WEBGL)flags.set('webgl','')
  if(process.env.WET==='1')flags.set('wet','')
  if(process.env.LIGHT)flags.set('light',process.env.LIGHT)
  if(process.env.WEATHER)flags.set('weather',process.env.WEATHER)
  if(process.env.HOUR)flags.set('hour',process.env.HOUR)
  await page.goto('http://127.0.0.1:5173/tests/tyres.html?'+flags)
  console.log(await gpuInfo(page))
  await page.waitForFunction(()=>window.tyres!=null,null,{timeout:85000})
  const views=process.env.VIEWS?JSON.parse(process.env.VIEWS):cases
  for(const [name,args] of Object.entries(views)){
    const report=await page.evaluate(a=>window.tyres.draw(a),args)
    await page.waitForTimeout(100)
    await page.screenshot({path:(process.env.PREFIX||'/tmp/tyres-')+name+'.png'})
    console.log(name,report)
  }
  if(process.argv.includes('--bench'))console.log(await page.evaluate(()=>window.tyres.bench()))
  if(process.argv.includes('--framecost'))console.log(await page.evaluate(async()=>{
    const {draw,stage,field,fx,batches}=window.tyres
    const queue=stage.renderer.backend.device?.queue
    if(!queue)return 'WebGPU queue unavailable'
    await draw({road:'forest',s:1405,pack:8})
    const times=[[],[]]
    for(const enabled of [0,1,1,0]){
      for(let i=0;i<36;i++){
        const start=performance.now()
        if(enabled)fx.update(0,stage.camera,field,1)
        else for(const batch of batches)batch.visible=false
        stage.render(i/60,1)
        await queue.onSubmittedWorkDone()
        if(i>5)times[enabled].push(performance.now()-start)
      }
    }
    return times.map((row,i)=>{
      row.sort((a,b)=>a-b)
      return {effects:!!i,median:row[row.length>>1],p95:row[Math.floor(row.length*.95)]}
    })
  }))
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
