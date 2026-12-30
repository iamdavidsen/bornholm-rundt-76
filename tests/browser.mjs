/** Local integration harness. Extra Chromium flags are test-only, never required in the game. */
import {chromium} from 'playwright'
export async function openBrowser({width=1440,height=900,backend='vulkan',deviceScaleFactor=1,headless=true,hasTouch=false}={}) {
  const args=['--no-first-run','--disable-background-networking','--disable-default-apps','--disable-sync',
              '--disable-component-update','--disable-dev-shm-usage','--disable-renderer-backgrounding',
              '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']
  if(backend==='native') args.push('--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=native','--use-angle=vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist')
  if(backend==='angle') args.push('--enable-unsafe-webgpu','--enable-features=Vulkan','--use-angle=vulkan','--disable-vulkan-surface')
  if(backend==='vulkan') args.push('--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPUService','--use-angle=vulkan','--ignore-gpu-blocklist')
  if(backend==='dawn') args.push('--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPUService','--use-angle=gl','--disable-vulkan-surface')
  if(backend==='mixed') args.push('--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPUService','--use-angle=gl','--use-vulkan=native')
  if(backend==='mesa') args.push('--enable-unsafe-webgpu','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=gl')
  if(backend==='cpu') args.push('--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader')
  const browser=await chromium.launch({channel:'chromium',headless,args})
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor,hasTouch})
  const errors=[]
  page.on('console',m=>{
    if(m.type()==='error')errors.push(m.text())
    if(m.type()!=='debug')console.log(m.type().slice(0,4),m.text().slice(0,1500))
  })
  page.on('pageerror',e=>{errors.push(e.message);console.error(String(e.stack).slice(0,2200))})
  page.on('requestfailed',r=>console.error('request failed:',r.url().slice(0,120),r.failure()?.errorText))
  return {browser,page,errors}
}
export async function gpuInfo(page) {
  return page.evaluate(async () => {
    const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
    const gl=document.createElement('canvas').getContext('webgl2')
    const debug=gl?.getExtension('WEBGL_debug_renderer_info')
    const gpu=adapter&&adapter.info
    return {webgpu:gpu?[gpu.vendor,gpu.architecture,gpu.device,gpu.description,gpu.isFallbackAdapter]:false,
      webgl:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):false}
  })
}
