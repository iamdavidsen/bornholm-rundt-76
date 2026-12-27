/** Regression for the Østermarie bank in Photo mode. The CPU solver places
 * and settles the car, then measure the actual glTF steering transforms. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const dir='artifacts/wheels/'
mkdirSync(dir,{recursive:true})
const label=process.env.OUT||'bank'
const {page,browser,errors}=await openBrowser({width:+process.env.WIDTH||1728,height:+process.env.HEIGHT||972})
const samples=JSON.parse(process.env.PLACES||'[[5488,5074,-0.17,0.43,0.24,6.9,45],[5486,4194,-0.17,0.43,0.24,6.9,45],[5502,5462,3.04,0.43,0.24,6.9,45]]')
const cars=JSON.parse(process.env.CARS||'[2,0,1,3]')
const rows=[]
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await page.keyboard.press('Enter')
  await page.keyboard.press('v')
  await page.waitForFunction(()=>window.game?.screen==='photo')
  await page.addStyleTag({content:'body > :not(#world){visibility:hidden!important}'})
  for(const id of cars){
    await page.evaluate(async(id)=>{
      const g=window.game,d=g.drive
      const {VEHICLES}=await import('/src/render/vehicles.ts')
      if(!d.career.data.owned.includes(VEHICLES[id].body))d.career.data.owned.push(VEHICLES[id].body)
      d.switchVehicle(id)
      await g.fleet.use(id)
    },id)
    for(const [scene,location] of samples.entries()){
      const row=await page.evaluate(async([x,z,h,orbit=.43,elevation=.24,radius=6.9,fov=45,ticks=15,steer=0])=>{
        const g=window.game,d=g.drive,c=d.car
        c.reset(x,z,h,g.island.ground)
        for(let i=0;i<ticks;i++)c.step({steer,throttle:0,brake:1,handbrake:1},g.island.ground)
        g.poses.present(1,++d.playerChanged)
        Object.assign(g.camera,{orbit,elevation,radius,photoFov:fov})
        const at=g.frameCounter
        do{await new Promise(requestAnimationFrame)}while(g.frameCounter<at+14)
        const hero=g.fleet.hero
        hero.root.updateMatrixWorld(true)
        const car=g.fleet.cars[0]
        const mounts=hero.wheels.map(({steer,axle},i)=>{
          const w=car.wheels[i],m=steer.matrixWorld.elements
          const v=hero.body.worldToLocal(steer.getWorldPosition(steer.position.clone()))
          const mount=hero.spec.wheels[i],r=hero.spec.radius
          const [sx,sy,sz]=[m[12]-r*m[4],m[13]-r*m[5],m[14]-r*m[6]]
          const local=hero.body.matrixWorld.elements
          return {error:Math.hypot(v.x-mount[0],v.z-mount[2]),travel:v.y-mount[1],
            tyre:sy-g.island.height(sx,sz),touch:w.grounded,point:Math.hypot(sx-w.x,sy-w.y,sz-w.z),
            normal:m[4]*local[4]+m[5]*local[5]+m[6]*local[6],spin:axle.rotation.x-w.spin,
            heading:steer.rotation.y+w.steer}
        })
        return {id:hero.spec.id,body:c.body,x,z,h,roll:c.roll,pitch:c.pitch,visible:hero.body.rotation.z,mounts}
      },location)
      rows.push(row)
      const name=label+'-'+id+'-'+scene
      await page.screenshot({path:dir+name+'.png'})
      console.log(name,row.body,'roll',row.roll.toFixed(2),'pitch',row.pitch.toFixed(2),'worst mount error',
        Math.max(...row.mounts.map(w=>w.error)).toFixed(4),'m, ground mm',
        row.mounts.map(w=>(w.touch?'':'air ')+Math.round(1000*w.tyre)).join(' '))
    }
  }
  writeFileSync(dir+label+'.json',JSON.stringify(rows,null,2))
  assert.deepEqual(errors,[])
  if(!process.env.BASELINE)for(const r of rows)for(const p of r.mounts){
    assert.ok(p.error<1e-5 && Math.abs(p.travel)<.17)
    assert.ok(p.normal>.99999)
    assert.ok(Math.abs(p.heading)<1e-6&&Math.abs(p.spin)<1e-6)
    assert.ok(p.point<.003)
  }
}finally{await browser.close()}
