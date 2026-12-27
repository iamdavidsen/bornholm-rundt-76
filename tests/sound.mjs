/** Headless Web Audio integration and render checks. No system audio output. */
import { chromium } from 'playwright'
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const keep=process.argv.includes('--keep')
const args=process.argv.slice(2).filter(key=>key!=='--keep')
const root=path.resolve('tools/sound/monitor')
const browser=await chromium.launch({channel:'chromium',headless:true,
  args:['--disable-gpu','--mute-audio','--disable-background-networking','--disable-features=MediaRouter']})
const page=await browser.newPage()
// Other assets can be cooking while this test runs. A Vite reload would
// invalidate a queued offline render. Keep this page on one compiled build.
await page.routeWebSocket('**/*', () => {})
const errors=[]
page.on('console',m=>{
  if(m.type()==='error' || m.type()==='warning')errors.push(m.text())
  if(m.type()!=='debug')console.log(m.text().slice(0,900))
})
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
try{
  if(keep)await mkdir(root,{recursive:true})
  await page.goto('http://127.0.0.1:5173/tests/sound.html')
  await page.waitForFunction(()=>window.audioTest!==undefined)
  for(const sample of args.length?args:['live','gt-drive','rs-drive','rally-drive','wedge-drive','gt-field','gt-road','gt-pass','gt-cues']){
    if(sample==='live'){
      console.log('Control RMS',await page.evaluate(()=>window.audioTest.controls()))
      await page.click('button')
      await page.waitForFunction(()=>window.audioTest.isLive())
      console.log('Live control median/p95/max ms',await page.evaluate(()=>window.audioTest.live()))
      continue
    }
    if(!/^(gt|rs|rally|wedge|pickup|dune|sprint|muscle|estate|arrow)-[a-z]+(-\d+){0,2}$/.test(sample))throw Error('Bad sample '+sample)
    const [model,test,rate,fps]=sample.split('-')
    const get=([m,t,r,f])=> ['harbour','vang','rundt'].includes(t)
      ? window.audioTest.route(m,t,+r||48000)
      : window.audioTest.render(m,t,+r||48000,+f||60)
    const raw=await page.evaluate(get,[model,test,rate,fps])
    if(keep)await writeFile(path.join(root,sample+'.wav'),Buffer.from(raw,'base64'))
  }
  if(errors.length)process.exitCode=1
} finally {
  await browser.close()
}
