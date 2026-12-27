/** Off-road model QA. Run from game/ with Vite on port 5173.
 * Each flight is sampled from a real standing start and held for the camera.
 * TAKE=bank node tests/playground.mjs start ramp air high bank return plan */
import {openBrowser,gpuInfo} from './browser.mjs'
import {mkdirSync} from 'node:fs'
const root='artifacts/playground'
mkdirSync(root,{recursive:true})
const {page,browser,errors}=await openBrowser({width:+process.env.WIDTH||1536,height:+process.env.HEIGHT||864,backend:process.env.BACKEND||'vulkan'})
const takes={
  start:[20,-467,-124],ramp:[20,-428,-124],air:[20,-393,-124,-1,.86,6.6,.083,48],
  split:[20,-355,-124,-.082,3.8,7.68,.22,60],
  low:[22,-301,-124,-.469,1.51,7.81,.06,47],
  high:[22,-292,-142,1.33,-.18,10.4,-.062,38],
  driver:[22,-294,-142,-.19,1.07,8.5,.20,61],
  bank:[20,-221,-99,.06,2.4,6.92,.17,62,Math.PI/2],
  return:[22,-293,-74,.06,2.4,7.23,.143,61,Math.PI],
  path:[24,-347,-74,-.13,3.03,7.8,.26,62,Math.PI],
  plan:[20,-350,-107,0,252,4,1.555,57,0],
  aerial:[20,-338,-113,.72,52,84,.541,66,0]
}
try{
  await page.routeWebSocket('**/*',()=>{})
  const url='http://127.0.0.1:5173/tests/look.html?'+(process.env.WEBGL?'webgl&':'')+(process.env.FILM||'')
  await page.goto(url)
  console.log(await gpuInfo(page))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:35000})
  const frames=process.argv.slice(2)
  const take=process.env.TAKE||'test'
  if(!/^[a-z0-9._-]+$/i.test(take))throw Error('Take name')
  for(const name of frames.length?frames:Object.keys(takes)){
    if(!Object.hasOwn(takes,name))throw Error('Unknown view')
    const result=await page.evaluate(async([id,u,v,yaw=0,height=2.21,radius=6.9,pitch=.142,fov=57,theta])=>{
      const {playground:p,playgroundSpawn}=await import('/src/world/playground.ts')
      const {loadVehicle}=await import('/src/render/vehicles.ts')
      const {Car,FIXED_DT}=await import('/src/drive/physics.ts')
      const {handlingModes}=await import('/src/profile.ts')
      const {stage,island,rig:old}=window.preview
      old.root.visible=false
      const {scene,camera,renderer}=stage
      const rig=await loadVehicle(id)
      const point=p.pos(theta===undefined?p.launch:u,v)
      const car=new Car(rig.spec.body).reset(point.x,point.z,playgroundSpawn.heading+(theta||0),island.ground)
      const mode=handlingModes.find(m=>m.name==='Sport')
      if(theta===undefined)for(let tick=0;tick<14/FIXED_DT&&p.uv(car.x,car.z).u<u;tick++){
        car.step({...mode,steer:0,throttle:1,brake:0,handbrake:0},island.ground)
        stage.obstacles.solve(car)
        stage.obstacles.tick(FIXED_DT)
      }
      scene.add(rig.root)
      const angle=car.heading+yaw
      rig.root.position.set(car.x,car.y,car.z)
      rig.root.rotation.y=-car.heading
      rig.update({...car,lights:true,cameraDistance:radius})
      camera.position.set(car.x-Math.sin(angle)*radius,car.y+height,car.z+Math.cos(angle)*radius)
      camera.rotation.set(-pitch,-angle,0,'YXZ')
      camera.fov=fov;camera.updateProjectionMatrix()
      stage.shadows.update([car],camera)
      let draws=0,tris=0
      for(let j=0;j<12;j++){
        stage.probe.update(rig,[{rig}],1+j/60,stage.film.distance)
        stage.render(1+j/60)
        draws=renderer.info.render.drawCalls;tris=renderer.info.render.triangles
        await new Promise(requestAnimationFrame)
      }
      window.inspectJump=rig
      return {kph:Math.round(car.speed*3.6),air:car.wheels.every(w=>!w.grounded),
        clearance:+(car.y-island.height(car.x,car.z)).toFixed(3),
        draws,tris}
    },takes[name])
    await page.waitForTimeout(80)
    await page.screenshot({path:root+'/'+take+'-'+name+'.png'})
    console.log(name,result)
    await page.evaluate(()=>window.inspectJump.dispose())
  }
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
