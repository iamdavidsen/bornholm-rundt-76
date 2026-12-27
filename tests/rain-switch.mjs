/** First-use rain, glass and wiper transitions with the real open-road
 * renderer, gear changes and controls on the island's long runway. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const count=+(process.env.FRAMES||126)
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
try{
  await page.goto('http://127.0.0.1:5173/?test'+(process.env.WEBGL?'&webgl':''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await page.keyboard.press('Enter')
  const rows=await page.evaluate(async({tier,count})=>{
    const g=window.game,clock=g.clock,fx=g.effects,quality=g.quality
    const opts=g.career.options
    Object.assign(opts,{view:3,quality:tier,resolution:1})
    quality.apply()
    if(!g.drive.practice(true))throw Error('Runway unavailable')
    g.inputOverride=()=>({throttle:Math.max(0,Math.min(1,(20-g.drive.car.speed)*.27)),brake:0,steer:0,handbrake:0})
    const update=fx.update.bind(fx),check=quality.check.bind(quality)
    let cpu=0
    const rows=[],samples=[]
    fx.update=(...args)=>{
      const start=performance.now()
      update(...args)
      cpu=performance.now()-start
    }
    quality.check=(dt,live)=>{
      if(live){
        const rain=fx.shower
        samples.push({dt:dt*1000,cpu,rain:rain?.count||0,pane:!!rain?.windshield?.mesh.visible,
          phase:rain?.wipers.phase||0,damp:g.island.damp,speed:g.drive.car.speed})
      }
      check(dt,live)
    }
    const series=[
      ['clear',3],['rain',3],['squall',3],['damp',3],['clear',3],
      ['rain',0],['squall',3],['clear',0],['rain',3],['clear',3]
    ]
    for(const [weather,view] of series){
      opts.view=view
      clock.edit()
      clock.changeCycle(0)
      clock.changeTime(14)
      clock.changeWeather(weather)
      clock.apply()
      samples.length=0
      const end=performance.now()+12000
      while(samples.length<count){
        if(performance.now()>end)throw Error('Renderer stalled during '+weather)
        await new Promise(requestAnimationFrame)
      }
      const timers=samples.slice(1).map(s=>s.dt).sort((a,b)=>a-b)
      const costs=samples.map(s=>s.cpu).sort((a,b)=>a-b)
      const last=samples.at(-1)
      rows.push({weather,view,cpuFirst:samples[0].cpu,cpuPeak:costs.at(-1),
        cpu95:costs[Math.floor(costs.length*.95)],next:samples[1].dt,
        peak:timers.at(-1),slow:timers.filter(v=>v>20).length,p95:timers[Math.floor(timers.length*.95)],
        fps:1000*timers.length/timers.reduce((sum,v)=>sum+v,0),
        rain:last.rain,pane:last.pane,sweep:samples.some(s=>s.phase>.25),stopped:last.phase===0,
        kmh:last.speed*3.6})
    }
    return {measurements:rows,label:quality.label}
  },{tier:+process.env.TIER||3,count})
  console.log('Measured on '+rows.label)
  for(const [index,row] of rows.measurements.entries()){
    console.log(JSON.stringify(row,(_,v)=>typeof v==='number'?+v.toFixed(2):v))
    const wet=row.weather==='rain'||row.weather==='squall'
    assert.equal(row.rain>0,wet)
    assert.equal(row.pane,wet&&row.view===3)
    if(wet)assert.ok(row.sweep)
    else assert.ok(row.stopped)
    if(index>1)assert.ok(row.kmh>29)
  }
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
}
