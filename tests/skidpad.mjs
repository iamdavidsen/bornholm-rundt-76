/** End-to-end test of the starter car and keyboard. No velocity or pose overrides. */
import {openBrowser} from './browser.mjs'
import {writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const prefix='artifacts/'+(process.env.PREFIX||'donut')
const {browser,page,errors}=await openBrowser({width:1920,height:1080,backend:process.env.BACKEND||'vulkan'})
const press=key=>page.keyboard.press(key),down=key=>page.keyboard.down(key),up=key=>page.keyboard.up(key)
const wait=t=>page.waitForTimeout(t)
const shot=s=>page.screenshot({path:prefix+'-'+s+'.png'})
const collect=label=>page.evaluate(key=>{window.stageName=key},label)
try{
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await press('Enter')
  await press('k')
  await press('Enter')
  await press('t')
  await press('F3')
  await wait(800)
  await page.evaluate(()=>{
    window.samples=[]
    function tick(t){
      const car=window.game.drive.car
      const {x,z,heading:h,speed:v,yawRate:r,slip:b,handbrake:brake,steer:a,surface,throttle,gear}=car
      if(window.stageName)window.samples.push({t,x,z,h,v,r,b,a,brake,throttle,gear,surface,
        stage:window.stageName,spin:car.wheels.slice(2).reduce((s,w)=>s+w.tread*.5,0)})
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await collect('circle')
  await down('a');await down('w')
  await wait(3050);await shot('onset')
  await wait(3350);await shot('circle')
  await wait(3550)
  await collect('exit');await up('a')
  await wait(1950);await shot('exit')
  await up('w');await press('r');await wait(600)
  await collect('straight');await down('w')
  await page.waitForFunction(()=>window.game.drive.car.speed*3.6>=69,null,{timeout:8500})
  await collect('turn');await down('a');await wait(245)
  await down('Space');await wait(260);await up('Space')
  await wait(490);await shot('swing')
  await wait(200);await up('a');await collect('drift')
  await wait(560);await up('w');await wait(1950);await shot('caught')
  const rows=await page.evaluate(()=>window.samples)
  writeFileSync(prefix+'.json',JSON.stringify(rows))
  const batch=s=>rows.filter(r=>r.stage===s)
  const tail=batch('circle').filter(r=>r.t>rows[0].t+4300)
  const mean=f=>tail.reduce((v,r)=>v+f(r)/tail.length,0)
  const results={
    fps:1000*(rows.length-1)/(rows.at(-1).t-rows[0].t),
    radius:mean(r=>r.v)/mean(r=>-r.r),
    revolutions:-batch('circle').at(-1).h/(Math.PI*2)+batch('circle')[0].h/(Math.PI*2),
    angle:mean(r=>57.296*r.b),
    rolling:mean(r=>r.v*3.6),
    rear:mean(r=>r.spin*3.6),
    exit:batch('exit').at(-1).b*57.296,
    speed:batch('turn')[0].v*3.6,
    pull:batch('turn').filter(r=>r.brake>.5).length,
    drift:Math.max(...rows.filter(r=>r.stage==='turn'||r.stage==='drift').map(r=>r.b*57.296)),
    caught:batch('drift').at(-1).b*57.296,
    surfaces:[...new Set(rows.map(r=>r.surface))]
  }
  console.log(results)
  assert.ok(results.revolutions>1.9&&results.radius>1&&results.radius<5)
  assert.ok(results.angle>30&&results.rear>1.6*results.rolling)
  assert.ok(results.drift>25&&results.drift<62)
  assert.ok(Math.abs(results.exit)<6&&Math.abs(results.caught)<4)
  assert.equal(errors.length,0)
}finally{await browser.close()}
