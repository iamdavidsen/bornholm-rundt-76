/** Check the near wheel material and moving hubs after changing chassis in
 * the garage. Use the actual suspension, throttle and a wheel-height lens. */
import {openBrowser} from './browser.mjs'
import {mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const env=process.env,out='artifacts/'+(env.OUT||'rims')
mkdirSync(out,{recursive:true})
const {page,browser,errors}=await openBrowser({width:1920,height:1080})
try{
  await page.routeWebSocket('**/*',()=>{})
  const until=async scr=>page.waitForFunction(scr=>window.game?.screen===scr,scr,{timeout:85000})
  const press=async key=>page.keyboard.press(key)
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  await until('home')
  await page.addStyleTag({content:'body > :not(#world){visibility:hidden!important}'})
  await page.evaluate(()=>{
    const g=window.game
    g.pacer.draw=()=>false
    g.camera.drive=(car,rig)=>{
      rig.setCockpit(false)
      const cam=g.stage.camera
      const st=Math.sin(car.heading),ct=Math.cos(car.heading)
      const front=rig.spec.wheelbase*.5
      const x=car.x+front*st,z=car.z-front*ct
      if(cam.view?.enabled)cam.clearViewOffset()
      const side=2.23+car.spec.width*.5
      cam.position.set(x+side*ct-.92*st,car.y+.55,z+side*st+.92*ct)
      cam.near=.04;cam.fov=27
      cam.lookAt(x+.8*ct,car.y+.42,z+.8*st)
      cam.updateProjectionMatrix();cam.updateMatrixWorld()
    }
  })
  const settle=async moving=>page.evaluate(async moving=>{
    const g=window.game,c=g.drive.car
    const input={steer:0,brake:0,handbrake:0,throttle:1}
    if(moving)for(let i=0;i<60;i++)g.simulation(1/15,input)
    for(let i=0;i<18;i++){
      if(moving)g.simulation(1/60,input)
      g.render(1/60);g.frameCounter++
      await new Promise(requestAnimationFrame)
    }
    const hero=g.fleet.hero,wheel=hero.rolling,p=g.fleet.cars[0]
    const graph=!!(wheel.clearcoatNode&&wheel.clearcoatNormalNode&&wheel.clearcoatRoughnessNode)
    let error=0
    for(const [i,v] of hero.wheels.entries()){
      const q=hero.body.worldToLocal(v.steer.getWorldPosition(v.steer.position.clone()))
      const h=hero.spec.wheels[i]
      error=Math.max(error,Math.abs(q.x-h[0]),Math.abs(q.z-h[2]),Math.abs(v.axle.rotation.x-p.wheels[i].spin))
    }
    return {body:c.body,id:hero.spec.id,mount:error,kmh:Math.round(c.speed*3.6),omega:c.wheels.map(w=>Math.round(w.omega)),graph}
  },moving)
  await press('g');await until('garage')
  for(const name of (env.CARS||'gt,dune,pickup,rs,arrow,estate,gt').split(',')){
    await page.evaluate(name=>game.action('model-'+name),name)
    await page.waitForFunction(name=>game.fleet.hero.spec.body===name,name)
    await press('t')
    await page.evaluate(()=>game.action('tune-tarmac'))
    await press('x');await until('play')
    for(const moving of [false,true]){
      const row=await settle(moving)
      console.log(JSON.stringify(row))
      await page.screenshot({path:out+'/'+name+(moving?'-fast':'-still')+'.png'})
      assert.ok(row.mount<1e-5&&row.body===name&&row.graph)
      if(moving)assert.ok(row.kmh>53&&row.omega.every(w=>Math.abs(w)>20))
    }
    await press('Escape');await until('garage')
    await press('Escape')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
