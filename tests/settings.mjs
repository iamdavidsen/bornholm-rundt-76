/** Menu layout coverage without starting the 3D renderer. Use a Vite dev server. */
import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'

const env=process.env,out='artifacts/'+(env.OUT||'settings')
mkdirSync(out,{recursive:true})
const origin='http://127.0.0.1:'+(env.PORT||5173)
const browser=await chromium.launch({channel:'chromium',headless:true,
  args:['--disable-gpu','--mute-audio','--disable-background-networking']})
const page=await browser.newPage({reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.route('**/menu-test.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="menu"></div>'}))
  await page.goto(origin+'/menu-test.html')
  await page.evaluate(async()=>{
    await import('/src/ui/style.css')
    const {settings,home}=await import('/src/ui/panels.ts')
    const {flightBrief}=await import('/src/ui/exhibition.ts')
    const {Career}=await import('/src/profile.ts')
    const {IslandClock}=await import('/src/race/sky.ts')
    const career=new Career(localStorage)
    Object.assign(career.options,{radio:2,manual:true,quality:4,view:1,handling:2,steering:2})
    career.data.mileage=12345678
    career.data.topSpeed=78
    career.data.chainBest=1305
    const clock=new IslandClock(career)
    window.showPanel=name=>{
      const menu=document.getElementById('menu')
      const exhibition={id:'mako',length:3147,prize:5200,special:{kind:'mako'}}
      if(name==='third'){Object.assign(exhibition,{id:'eclipse',length:4708,prize:7000,special:{kind:'eclipse'},description:'Chase two rivals over the ridge to Helligdommen. Brake early for the right turns above Vang and south of Allinge.'});name='brief'}
      menu.innerHTML=name==='home'?home(career):name==='brief'?flightBrief({career,exhibition}):settings({career},'WebGPU','Ultra · 3840 × 2160',clock)
      document.body.dataset.screen=name
    }
    showPanel('options')
    await document.fonts.ready
  })
  for(const [width,height] of [[3840,2160],[2560,1440],[1920,1080],[1366,768],[1280,720],[1052,592],[1024,612],[910,690],[844,390],[740,360],[680,1000],[600,900],[390,844],[360,740],[320,640],[3440,1440],[2560,1080]]){
    await page.setViewportSize({width,height})
    for(const mode of ['options','home','brief','third']){
      const measure=await page.evaluate(async mode=>{
        showPanel(mode)
        await document.fonts.ready
        await new Promise(requestAnimationFrame)
        const list=[...document.querySelectorAll('button,.setting,h1,h2,.settings-sheet,.caption,.home-actions')]
        const over=[]
        for(const node of list){
          if(!node.offsetWidth)continue
          const box=node.getBoundingClientRect()
          if(box.left< -2||box.right>innerWidth+2||node.scrollWidth>node.clientWidth+3)
            over.push(node.dataset.action||node.className||node.tagName)
        }
        if(mode==='home'){
          const buttons=[...document.querySelectorAll('button')].filter(n=>n.offsetWidth)
          for(const [i,n] of buttons.entries()){
            const a=n.getBoundingClientRect()
            if(a.bottom>innerHeight+2||a.top< -2)over.push(n.dataset.action+' outside')
            for(const b of buttons.slice(i+1)){
              const q=b.getBoundingClientRect()
              if(Math.min(a.bottom,q.bottom)-Math.max(a.top,q.top)>3&&Math.min(a.right,q.right)-Math.max(a.left,q.left)>3)
                over.push(n.dataset.action+' / '+b.dataset.action)
            }
          }
        }
        const root=document.querySelector('.settings-sheet,.exhibition')
        return {over,scroll:root?root.scrollHeight-root.clientHeight:0}
      },mode)
      if(measure.over.length||width>1050&&height>=720&&measure.scroll>2)errors.push([width,mode,measure])
      if([3840,1920,1280,844,390,320].includes(width))await page.screenshot({path:out+'/'+mode+'-'+width+'.png'})
      console.log(width,mode,measure)
    }
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
