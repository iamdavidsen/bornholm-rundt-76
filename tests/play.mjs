import {openBrowser,gpuInfo} from './browser.mjs'
const width=+(process.env.WIDTH||1536),height=+(process.env.HEIGHT||864)
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
const uri='http://127.0.0.1:'+(process.env.PORT||5173)+'/?test&'+(process.env.FILM||'')
const prefix=process.env.PREFIX||'app'
const shot=async label=>{
  await page.waitForTimeout(360)
  await page.screenshot({path:'artifacts/'+prefix+'-'+label+'.png'})
  console.log(label,await page.evaluate(()=>[document.body.dataset.screen,window.game?.drive.car.speed.toFixed(2),window.game?.quality.label].join(' · ')))
}
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto(uri)
  console.log(await gpuInfo(page))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  const steps=process.env.STEPS||'@home g @garage ArrowRight @rally Escape m @map ArrowRight @map2 Escape o @options Escape Enter @play c @low c @hood c @cockpit c e @brief Enter @grid +w 3800 @race 660 @pack -w Escape @pause'
  for(const item of steps.trim().split(/\s+/)){
    if(item.startsWith('@'))await shot(item.slice(1))
    else if(item.startsWith('+'))await page.keyboard.down(item.slice(1))
    else if(item.startsWith('-'))await page.keyboard.up(item.slice(1))
    else if(item.startsWith('#'))await page.locator('[data-action="'+item.slice(1)+'"]:visible').first().click()
    else if(item.match(/^[0-9]+$/))await page.waitForTimeout(+item)
    else await page.keyboard.press(item)
  }
  if(errors.length)process.exitCode=1
}catch(e){
  await shot('error')
  console.error(e.message)
  process.exitCode=1
}finally{await browser.close()}
