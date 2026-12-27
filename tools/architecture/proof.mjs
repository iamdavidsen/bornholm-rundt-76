import { chromium } from 'playwright'
import { build } from 'vite'
import { readFileSync as read, writeFileSync as write, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL,fileURLToPath } from 'node:url'

const here=dirname(fileURLToPath(import.meta.url))
const work=join(here,'.work')
const args=process.argv.slice(2)
const gl=args.includes('--gl')
const street=args.includes('--street')
const far=args.includes('--far')
const variation=args.includes('--rake')?2:args.includes('--high')?1:0
const dir=resolve(here,'../../public/architecture')
const list=args.filter(s=>!s.startsWith('--'))
const settings={configFile:false,root:here,publicDir:false,logLevel:'error',build:{
  lib:{entry:join(here,'proof.ts'),name:'architectureProof',formats:['iife'],fileName:()=> 'turntable.js'},
  minify:false,write:true,outDir:join(work,'viewer'),emptyOutDir:false,
}}
await build(settings)
const index=join(work,'viewer','index.html')
write(index,'<!doctype html><meta charset="utf-8"><body></body>')
const browser=await chromium.launch({headless:true,args:[
  '--disable-background-networking','--enable-unsafe-webgpu','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--use-vulkan=swiftshader','--disable-vulkan-surface',
  '--enable-features=Vulkan,UseSkiaRenderer','--disable-gpu-sandbox',
]})
try {
 const context=await browser.newContext({viewport:{width:960,height:540},offline:true})
 const page=await context.newPage()
 page.on('console',message=>{if(message.type()==='error'||message.type()==='warning')console.log(message.text().slice(0,360))})
 page.on('pageerror',err=>console.log('Page error',err.message))
 await page.goto(pathToFileURL(index).href)
 await page.addScriptTag({path:join(work,'viewer','turntable.js')})
 for(const file of [...readdirSync(dir).filter(k=>k.endsWith('.glb')||k.endsWith('.webp')),'../world/baltic.hdr']){
  const content=read(join(dir,file)).toString('base64')
  await page.evaluate(([name,bytes,type])=>globalThis.storeFile(name,bytes,type),
       [file.split('/').pop(),content,file.endsWith('.webp')?'image/webp':'application/octet-stream'])
 }
 const actual=await page.evaluate(([gl,street])=>globalThis.start(gl,street),[gl,street])
 console.log('Backend',actual)
 const names=street?[]:list.length?list:['house1','aarsdale','church','cutter']
 if(street)for(const s of [4,69,238]){
   console.log(s,await page.evaluate(s=>globalThis.street(s),s))
   await page.screenshot({path:join(work,'street-'+s+(gl?'-gl':'')+'.png')})
 }
 for(const [distant,view] of args.includes('--all')?[[false,0],[true,0],[false,2]]:[[far,variation]])
 for(const name of names) {
   if(view===2&&!['house1','house2','house3','house4','house5','house6','inn','bakery','smokehouse'].includes(name))continue
   console.log(name,await page.evaluate(([n,f,v])=>globalThis.proof(n,f,v),[name,distant,view]))
   const path=join(work,name+(distant?'-far':'')+(view?'-'+view:'')+'.png')
   await page.screenshot({path})
 }
 await page.evaluate(()=>globalThis.stop())
} finally {await browser.close()}

