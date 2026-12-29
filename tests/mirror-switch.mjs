/** Measure a driver's first camera change on the open road. The isolated
 * mirror time is CPU submission, distinct from a displayed frame interval.
 * Compare against FILM=nomirror using the same vehicle and window size. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const film=process.env.FILM||''
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
try{
  await page.goto('http://127.0.0.1:'+(process.env.PORT||5173)+'/?test&'+film)
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await page.keyboard.press('Enter')
  const rows=await page.evaluate(async()=>{
    const g=window.game,mirror=g.stage.mirror
    const render=g.render.bind(g),reflect=mirror.render.bind(mirror)
    const opts=g.career.options
    Object.assign(opts,{view:0,quality:4,resolution:1})
    g.quality.apply()
    g.inputOverride=()=>({throttle:1,brake:0,steer:0,handbrake:0})
    let cpu=0,mirrorMs=0
    const frames=[]
    mirror.render=()=>{
      const time=performance.now()
      reflect()
      mirrorMs=performance.now()-time
    }
    g.render=dt=>{
      const time=performance.now()
      render(dt)
      cpu=performance.now()-time
      frames.push({dt:dt*1000,cpu,mirrorMs})
    }
    const rows=[]
    for(const view of [0,3,0,3,0,3]){
      opts.view=view
      frames.length=0
      const until=performance.now()+12000
      while(frames.length<23){
        if(performance.now()>until)throw Error('Driver stopped drawing during a camera change')
        await new Promise(requestAnimationFrame)
      }
      rows.push({view,first:frames[0],next:frames[1].dt,
        peak:Math.max(...frames.map(f=>f.mirrorMs)),active:mirror.active,
        mirrors:g.fleet.hero.body.getObjectsByProperty('name','Live rear view').length})
    }
    return rows
  })
  console.log(film||'Live',JSON.stringify(rows,(_,v)=>typeof v==='number'?+v.toFixed(2):v))
  for(const entry of rows){
    const active=entry.view===3&&!film.includes('nomirror')
    assert.equal(entry.active,active)
    assert.equal(entry.mirrors,active?1:0)
  }
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
}
