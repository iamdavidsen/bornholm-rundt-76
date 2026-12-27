import { createServer } from 'vite'
import { openBrowser } from '../../tests/browser.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here=dirname(fileURLToPath(import.meta.url))
const args=process.argv.slice(2).filter(s=>s!=='--gl')
const width=Number(process.env.WIDTH||1050)
const height=Math.round(width*9/16)
const out=process.env.TAKE||'frame'
if(!/^[a-z0-9._-]+$/i.test(out)||args.some(a=>!/^[a-z0-9._-]+$/i.test(a)))throw Error('Bad capture name')
const dev=await createServer({root:join(here,'../..'),configFile:false,cacheDir:join(here,'.work/vite'),
  resolve:{alias:[{find:/^three$/,replacement:'three/webgpu'}]},
  server:{host:'127.0.0.1',port:5499,strictPort:true,open:false},
  optimizeDeps:{include:['three/webgpu','three/addons/libs/meshopt_decoder.module.js']},logLevel:'error'})
await dev.listen()
let browser
try {
  const session=await openBrowser({width,height})
  browser=session.browser
  const page=session.page
  let fault
  page.on('pageerror',m=>{ console.log('FAIL',String(m).slice(0,1500));fault=m })
  page.on('requestfailed',q=>console.log('FAILED',q.url()))
  await page.goto(dev.resolvedUrls.local[0]+'tools/sport-cars/preview.html?width='+width+'&height='+height+(process.env.FORCE_GL||process.argv.includes('--gl')?'&gl':''))
  await page.waitForFunction(()=>window.ready,{},{timeout:20000})
  console.log('Renderer',await page.evaluate(()=>window.backend))
  for (const arg of args.length?args:['28-front','28-rear','28-cabin2','30-front','30-rear','30-cabin2','check']) {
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
  if(session.errors.length)throw Error(session.errors.join('\n'))
} finally {
  if(browser) await browser.close()
  await dev.close()
}
