import {openBrowser} from './browser.mjs'
const {page,browser,errors}=await openBrowser({width:1280,height:720,backend:process.env.BACKEND||'vulkan'})
try{
  await page.routeWebSocket("**/*",()=>{})
  await page.goto('http://127.0.0.1:5173/tests/roadside.html'+(process.env.WEBGL||process.argv.includes('--webgl')?'?webgl':''))
  await page.waitForFunction(()=>window.roadtest!=null,null,{timeout:50000})
  const detail={
    hammer:[16,88,15,2,7.1,1.52,40,1.46],
    swan:[2,290,-12,-1,-6,1.1,43,1.5],
    north:[28,19,17,2,6,1.58,47,1.33],
    armco:[11,163,4,4.78,7.4,.74,44,.58],
    cable2:[74,645,43,2,16,2.1,46,3.8],
    field:[3,768,17,2,6,1.65,46,1.32],
    back:[3,796,-13,3,7,1.53,43,1.56],
    post2:[11,168,12,-2,-7,1.13,46,.6],
    flight:[103,120,71,-4,0,38,53,0],
  }
  const frames=JSON.parse(process.env.VIEWS||JSON.stringify(process.argv.includes('--detail')?detail:{
    beam:[10,339,9,4.7,6.51,.94,54,.59],
    approach:[6,367,17,2,6,1.77,47,1.3],
    exit:[6,401,-17,-1,6,1.77,47,1.3],
    turn:[3,768,17,2,6,1.65,46,1.32],
    curve:[11,279,20,2,4,1.56,44,1],
    quarry:[105,274,20,2,4,1.45,46,1.1],
    cable:[59,282,29,1,7,2.4,46,2.3],
    pasture:[129,422,24,-2,-7,1.48,48,1.17],
    post:[4,230,30,-1,0,1.35,47,.9]
  }))
  for(const [name,args] of Object.entries(frames)){
    const r=await page.evaluate(async(a)=>{
      for(let i=0;i<3;i++){window.roadtest.draw(...a);await new Promise(requestAnimationFrame)}
      return window.roadtest.draw(...a)
    },args)
    await page.waitForTimeout(100)
    await page.screenshot({path:'/tmp/roadside-'+name+'.png'})
    console.log(name,r)
  }
  console.log('CPU',await page.evaluate(()=>window.roadtest.bench()))
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
