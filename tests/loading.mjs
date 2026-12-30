/** Freeze the real loading screen before Three starts. Check the first
 * and longest labels, reduced-motion layout and the fallback controls. */
import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const env=process.env,out='artifacts/'+(env.OUT||'loading')
mkdirSync(out,{recursive:true})
const origin='http://127.0.0.1:'+(env.PORT||5173)
const browser=await chromium.launch({channel:'chromium',headless:true,
  args:['--disable-gpu','--mute-audio','--disable-background-networking']})
const page=await browser.newPage({reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:'export {}'}))
  for(const war of [false,true]){
    await page.goto('about:blank')
    const shots=[]
    const saw=r=>{if(r.resourceType()==='image'&&/season\/.+\.webp/.test(r.url()))shots.push(new URL(r.url()).pathname)}
    page.on('request',saw)
    await page.goto(origin+(war?'/#invasion':''))
    assert.equal(await page.locator('#landing').textContent(),war?'Aakirkeby':'Svaneke')
    assert.match(await page.locator('#tip').textContent(),war?/sectors/:/harbour/)
    assert.deepEqual(shots,[war?'/season/island-war.webp':'/season/svaneke.webp'])
    page.off('request',saw)
    await page.evaluate(async()=>{
      await document.fonts.ready
      await document.querySelector('.loading-shot').decode()
      const field=(id)=>document.getElementById(id)
      field('meter').style.strokeDashoffset='31'
      field('status').textContent='Loading the scenery  ·  76 MB'
      field('percent').textContent='69%'
    })
    for(const [width,height] of [[3840,2160],[2560,1440],[1920,1080],[1366,768],[1024,768],[910,690],[844,390],[740,360],[568,320],[680,1000],[600,900],[390,844],[360,740],[320,640],[2560,1080],[3440,1440]]){
      await page.setViewportSize({width,height})
      const measure=await page.evaluate(async()=>{
        await new Promise(requestAnimationFrame)
        const list=[...document.querySelectorAll('.loader-logo,.loading-info,.loader-label,.loading-location,.loading-location small,.load-island,#percent,#status,#tip')]
        const over=[]
        for(const node of list){
          const box=node.getBoundingClientRect()
          if(box.left<0||box.right>innerWidth||box.bottom>innerHeight||box.top<0||node.scrollWidth>node.clientWidth+3)
            over.push(node.id||node.tagName)
        }
        return over
      })
      if(measure.length)errors.push([width,measure])
      if([3840,1920,844,320,390,2560].includes(width))await page.screenshot({path:out+(war?'/combat-':'/admit-')+width+'.png'})
      if(!war)await page.evaluate(()=>{
        document.querySelector('#tip').textContent='Race your best time or load a friend’s ghost in Time trials.'
      })
    }
    await page.evaluate(()=>{
      document.querySelector('#bootissue').hidden=false
      document.querySelector('#issue').textContent='Could not load the island. Check your connection.'
    })
    assert.ok(await page.locator('#retry').isVisible())
    assert.equal(await page.locator('#compat').getAttribute('href'),'?webgl')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
