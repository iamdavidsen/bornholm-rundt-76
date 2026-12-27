import { createServer } from 'vite'
import { chromium } from 'playwright'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here=dirname(fileURLToPath(import.meta.url))
const args=process.argv.slice(2).filter(s=>s!=='--gl')
const width=Number(process.env.WIDTH||1050)
const height=Math.round(width*9/16)
const out=process.env.TAKE||'frame'
const dev=await createServer({root:join(here,'../..'),configFile:false,cacheDir:join(here,'.work/vite'),
  resolve:{alias:[{find:/^three$/,replacement:'three/webgpu'}]},
  server:{host:'127.0.0.1',port:5498,strictPort:true,open:false},
  optimizeDeps:{include:['three/webgpu','three/addons/libs/meshopt_decoder.module.js']},logLevel:'error'})
await dev.listen()
let browser
try {
  browser=await chromium.launch({headless:true,args:[
    '--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPU',
    '--disable-vulkan-surface','--use-vulkan=swiftshader','--use-angle=swiftshader',
    '--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage'
  ]})
  const page=await browser.newPage({viewport:{width,height}})
  let fault
  page.on('console',m=>{ if(m.type()!=='debug')console.log(m.type(),m.text().slice(0,940)) })
  page.on('pageerror',m=>{ console.log('FAIL',String(m).slice(0,1500));fault=m })
  page.on('requestfailed',q=>console.log('FAILED',q.url()))
  await page.goto(dev.resolvedUrls.local[0]+'tools/offroad-cars/preview.html?width='+width+'&height='+height+(process.env.FORCE_GL||process.argv.includes('--gl')?'&gl':''))
  await page.waitForFunction(()=>window.ready,{},{timeout:20000})
  console.log('Renderer',await page.evaluate(()=>window.backend))
  for (const arg of args.length?args:['20-front','20-rear','20-cabin2','22-front','22-rear','22-cabin2']) {
    if(arg==='glb'||arg==='lineup'){
      console.log(arg,JSON.stringify(await page.evaluate(task=>window[task](),arg)))
      if(arg==='lineup')await page.screenshot({path:join(here,'.work',out+'-lineup.png')})
      continue
    }
    if(arg==='check') {
      console.log('Fleet check',JSON.stringify(await page.evaluate(()=>window.check())))
      continue
    }
    const [id,angle,n=0,q='hero',steer=0,brake=0,lights=0,distance=0]=arg.split('-')
    const values=[Number(id),angle,Number(n),q,Number(steer),Number(brake),Boolean(Number(lights)),Number(distance)]
    console.log(arg,JSON.stringify(await page.evaluate(opts=>window.take(...opts),values)))
    await page.screenshot({path:join(here,'.work',out+'-'+arg+'.png')})
    if(fault)throw fault
  }
  if(fault) throw fault
} finally {
  if(browser) await browser.close()
  await dev.close()
}
