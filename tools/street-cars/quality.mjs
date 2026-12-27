// Inspect cockpit and rival LODs in the running island renderer via Vite.
// Example: node tools/street-cars/quality.mjs 24-driver 26-front 26-tail 24-rival
import {openBrowser,gpuInfo} from '../../tests/browser.mjs'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import { mkdirSync } from 'node:fs'
const work=join(dirname(fileURLToPath(import.meta.url)),'.work','qa')
mkdirSync(work,{recursive:true})
const presets={
  frontleft:['fyr',135,2.4,.69,4.32,43,0,.026],
  backleft:['fyr',710,.39,1.05,4.73,37,0,.078],
  chase:['fyr',135,0,1.78,5.32,47,0,.19],
  crest:['fyr',135,0,2.98,4.89,47,0,.375],
  near:['fyr',135,1.041,.71,5.13,42,0,.036],
  driver:['fyr',135], dark:['forest',1460], sunny:['hammer',2285],
  cockpit:['fyr',135], rival:['fyr',132,.25,1.42,5.7,47,0,.096],
  front:['fyr',135,-2.62,1.21,6.12,45,0,.065],
  low:['fyr',135,.52,1.29,5.49,40,0,.086],
  tail:['forest',1460], close:['forest',1460,.095,1.05,4.399,32,0,.091],
  detail:['fyr',135,-2.83,.77,4.92,36,0,.031],
  road:['fyr',724,.11,1.65,5.96,50,0,.069],
  hood:['fyr',135,-2.75,2.1,5.02,41,0,.243],
  rear:['fyr',0,-.52,1.11,5.9,41,0,.084],
  sun:['hammer',2285], cabin:['fyr',0], side:['fyr',135,-1.47,.76,5.46,42,0,.026]
}
const args=process.argv.slice(2)
const {page,browser,errors}=await openBrowser({
  width:+process.env.WIDTH||1440,height:+process.env.HEIGHT||810,backend:'vulkan'
})
try {
  await page.routeWebSocket('**/*',()=>{})
  const search=(process.env.WEBGL?'webgl&':'')+(process.env.FILM||'')
  await page.goto('http://127.0.0.1:5173/tests/look.html?'+search)
  console.log(await gpuInfo(page))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:30000})
  const series=process.env.TAKE||'island'
  if(!/^[a-z0-9._-]+$/i.test(series))throw Error('Take name')
  for(const name of args.length?args:['24-driver','24-front','24-close','26-driver','26-front','26-rear']){
    const [id,kind,brake='0',lights='1',steer='0']=name.split('-')
    if(!presets[kind]||!/^[a-z0-9._-]+$/i.test(name))throw Error(name)
    const info=await page.evaluate(async({id,kind,view,brake,lights,steer,frames,mode})=>{
      const {loadVehicle}=await import('/src/render/vehicles.ts')
      const {draw,stage,rig:old}=window.preview
      const {camera,scene,renderer}=stage
      if(mode==='probe')stage.probe.strength=1.56
      const car=await loadVehicle(id,kind==='rival'?'rival':'hero')
      if(car.spec.id!==id||!['sprint','muscle'].includes(car.spec.body)) throw Error('Wrong model for '+id)
      old.root.visible=true
      camera.near=.088
      draw(...view)
      old.root.visible=false
      car.root.position.copy(old.root.position)
      car.root.rotation.copy(old.root.rotation)
      car.body.position.copy(old.body.position)
      car.body.quaternion.copy(old.body.quaternion)
      scene.add(car.root)
      const corners=car.spec.wheels.map((_,i)=>({offset:0,spin:0,steer:i<2?steer:0}))
      car.update({steer,brake,lights,speed:41,rpm:5690,wheels:corners,cameraDistance:view[4]||3})
      if(mode==='unshaded')car.root.traverse(o=>{o.receiveShadow=false})
      if(mode==='studio')car.root.traverse(o=>{o.receiveShadow=false;o.castShadow=false})
      if(mode==='gloss'&&car.finish)car.finish.enamel.ior=1.86
      if(['driver','dark','sunny','cockpit','cabin'].includes(kind)) {
        car.setCockpit(true)
        car.root.updateMatrixWorld(true)
        camera.position.fromArray(car.spec.eyes)
        camera.position.y-=.045
        camera.position.z+=.09
        camera.position.applyMatrix4(car.body.matrixWorld)
        camera.rotation.set((kind==='cockpit'?-.384:-.142)+car.body.rotation.x,car.root.rotation.y,car.body.rotation.z*.77,'YXZ')
        camera.near=.025
        camera.fov=kind==='cockpit'?50:64
        camera.updateProjectionMatrix()
      }
      let stats
      for(let f=0;f<frames;f++){
        if(kind!=='rival')stage.probe.update(car,[{rig:car}],1+f/60,stage.film.distance)
        stage.render(1+f/60)
        stats=[car.lod,renderer.info.render.drawCalls,renderer.info.render.triangles]
        await new Promise(requestAnimationFrame)
      }
      window.inspectVehicle=car
      return stats
    },{id:+id,kind,view:presets[kind],brake:+brake,lights:!!+lights,steer:+steer,frames:+process.env.FRAMES||24,mode:process.env.STUDY})
    await page.waitForTimeout(70)
    await page.screenshot({path:join(work,series+'-'+name+'.png')})
    console.log(name,info)
    await page.evaluate(()=>window.inspectVehicle.dispose())
  }
  if(errors.length)process.exitCode=1
} finally {await browser.close()}
