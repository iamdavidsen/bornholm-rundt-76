/** Reproducible forest comparisons from the driver's view, verge and above the crowns.
 * VIEWS='{"ref":["forest",1405],"back":["forest",1405,3.14]}' node tests/forest.mjs
 * Prefix a label with "low-", "medium-" or "ultra-" to compare graphics tiers.
 * --lod checks cross-fades in motion. --bench times a moving single-car preview.
 */
import {openBrowser,gpuInfo} from './browser.mjs'
const {page,browser,errors}=await openBrowser({
  width:+process.env.WIDTH||1440,height:+process.env.HEIGHT||810,backend:process.env.BACKEND||'vulkan'
})
try{
  await page.routeWebSocket('**/*',()=>{})
  const gl=process.argv.includes('--webgl')||process.env.WEBGL
  await page.goto('http://127.0.0.1:5173/tests/look.html?'+(gl?'webgl&':'')+(process.env.FILM||''))
  console.log(await gpuInfo(page))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:75000})
  const frames=JSON.parse(process.env.VIEWS||JSON.stringify({
    ref:['forest',1405],cross:['fyr',720],wood:['forest',1000],
    flank:['forest',1405,1.66,1.32,4,52,1,-.28],
    sunlight:['forest',1405,-2.62,1.2,5,55,0,-.12],
    aerial:['forest',1310,0,25,48,54,0,.4],
    'low-ref':['forest',1405], 'ultra-ref':['forest',1405]
  }))
  const results=await page.evaluate(()=>{
    const {stage}=window.preview
    const render=stage.render
    stage.render=t=>render(t,window.forestScale||stage.film.distance)
    return {backend:stage.backend}
  })
  console.log(results)
  if(results.backend!==(gl?'WebGL 2':'WebGPU'))throw new Error('Unexpected graphics backend')
  for(const [name,args] of Object.entries(frames)){
    const scale=+process.env.SCALE||0
    const tier=({ultra:4,high:3,medium:2,low:1}[name.split('-')[0]]||0)
    const result=await page.evaluate(async({args,tier,scale,settle})=>{
      const {stage,draw}=window.preview
      stage.film.configure(tier||(scale>=1.15?4:scale>=.9?3:scale>=.7?2:scale?1:3))
      window.forestScale=scale
      let info
      for(let i=0;i<settle;i++){info=draw(...args);await new Promise(requestAnimationFrame)}
      let instances=0,triangles=0,shadow=0
      const meshes=[]
      stage.grove.group.traverseVisible(mesh=>{
        if(!mesh.isInstancedMesh)return
        const n=mesh.geometry.index.count*mesh.count/3
        if(mesh.count>mesh.instanceMatrix.count)throw new Error('Instanced mesh overflow '+mesh.name)
        meshes.push([mesh.name,mesh.count,n])
        instances+=mesh.count
        triangles+=n
        if(mesh.castShadow)shadow+=n
      })
      return {info,instances,triangles,shadow,meshes,position:stage.camera.position.toArray(),scale:scale||stage.film.distance}
    },{args,tier,scale,settle:+process.env.SETTLE||8})
    if(!process.env.VERBOSE)delete result.meshes
    if(!result.triangles)throw new Error('Missing vegetation')
    await page.waitForTimeout(100)
    await page.screenshot({path:'/tmp/forest-'+(process.env.TAG||'')+name+'.png'})
    console.log(name,result)
  }
  if(process.argv.includes('--lod')){
    console.log('Living trees and distant crowns',await page.evaluate(()=>{
      const {stage,draw,island}=window.preview
      draw('forest',2050)
      const camera=stage.camera.clone()
      const start=camera.position.clone()
      const forward=camera.getWorldDirection(start.clone()).setY(0).normalize()
      // Shadow and optional coverage passes add their own mesh rows.
      // Compare only the three visible layers of each species.
      const meshes=stage.grove.group.children
      const species=meshes.filter(m=>m.name.endsWith(' · bark')).map(bark=>{
        const part=name=>meshes.find(m=>m.name===bark.name.replace(/bark$/,name))
        return [bark,part('shoots'),part('crown')]
      })
      const results=[]
      for(let tier=1;tier<=4;tier++){
        stage.film.configure(tier)
        const scale=stage.film.distance
        let pairs=0,peakLoad=0,maxChange=0,previous=new Map()
        for(let step=0;step<150;step++){
          camera.position.copy(start).addScaledVector(forward,step*.6)
          const {x,z}=camera.position
          camera.position.y=island.height(x,z)+2.4
          stage.grove.update(camera,scale,step/60)
          const current=new Map()
          for(const [bark,shoot,crown] of species){
            if(bark.instanceMatrix!==shoot.instanceMatrix||bark.count!==shoot.count)throw new Error('Detached branches')
            const overlap=new Map()
            for(const mesh of [bark,crown]){
              peakLoad=Math.max(peakLoad,mesh.count/mesh.instanceMatrix.count)
              if(mesh.count>=mesh.instanceMatrix.count)throw new Error('Reached batch limit on '+mesh.name)
              const info=mesh.geometry.getAttribute('forest')
              const a=mesh.instanceMatrix.array
              for(let i=0;i<mesh.count;i++){
                const k=i*16,fade=info.getX(i),angle=info.getY(i)
                if(!(fade>=0&&fade<=1&&angle>=0&&angle<=8))throw new Error('Invalid transition')
                if(mesh===crown){
                  const dx=x-a[k+12],dz=z-a[k+14]
                  if(!(Math.abs(a[k+8]*dz-a[k+10]*dx)<.003))throw new Error('Misaligned crown')
                }
                if(fade===0||fade===1)continue
                const key=a[k+12]+','+a[k+14]
                if(mesh===bark){
                  overlap.set(key,fade)
                  current.set(key,fade)
                  if(previous.has(key))maxChange=Math.max(maxChange,Math.abs(previous.get(key)-fade))
                }else if(overlap.has(key)){
                  if(overlap.get(key)!==fade)throw new Error('Mismatched cross-fade')
                  overlap.delete(key)
                  pairs++
                }
              }
            }
            if(overlap.size)throw new Error('Missing far crown on '+bark.name)
          }
          previous=current
        }
        if(!pairs||maxChange>.24)throw new Error('Discontinuous transition')
        results.push({scale,pairs,peakLoad,maxChange})
      }
      return results
    }))
  }
  if(process.argv.includes('--bench')){
    console.log('Walk through dense woodland',await page.evaluate(async({scale,event,start})=>{
      const {stage,draw}=window.preview
      stage.film.configure(scale>=1.15?4:scale>=.9?3:scale>=.7?2:1)
      const dt=[],cpu=[]
      const update=stage.grove.update
      stage.grove.update=(...args)=>{
        const start=performance.now()
        update(...args)
        cpu.push(performance.now()-start)
      }
      window.forestScale=scale
      for(let i=-16;i<120;i++){
        const t=performance.now()
        draw(event,start+i*.7)
        await new Promise(requestAnimationFrame)
        if(i>=0)dt.push(performance.now()-t)
      }
      const stats=a=>{
        a.sort((x,y)=>x-y)
        return {mean:a.reduce((x,y)=>x+y)/a.length,p50:a[a.length>>1],p95:a[Math.floor(.95*a.length)]}
      }
      stage.grove.update=update
      return {frame:stats(dt),update:stats(cpu)}
    },{scale:+process.env.SCALE||1,event:process.env.EVENT||'forest',start:+process.env.START||1400}))
  }
  if(errors.length)process.exitCode=1
}finally{await browser.close()}
