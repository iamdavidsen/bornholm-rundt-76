/** Traverse the same part of the coast repeatedly, forcing eviction of
 * streamed meshes. Run against Vite, FILM=webgl for the fallback.
 * Count retained buffers directly. Heap timing alone is GC-dependent. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const {browser,page,errors}=await openBrowser({width:1280,height:720,backend:process.env.BACKEND||'vulkan'})
const {PORT=5173,FILM='',PASSES=3,STEPS=54,STEP=222,VIEW=3}=process.env
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto(`http://127.0.0.1:${PORT}/?test&${FILM}`)
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  const backend=await page.evaluate(async view=>{
    const g=window.game,d=g.drive
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    const event=d.events.find(e=>e.id==='rundt')
    d.career.data.visited.push(event.id)
    if(!d.travel(event))throw Error('Travel failed')
    Object.assign(d.career.options,{view,quality:4,resolution:1})
    g.quality.apply()
    g.event=event
    g.screenTo('brief')
    await g.begin()
    for(const entry of d.session.entrants)if(entry!==d.session.player)entry.finish=1
    const {sample}=await import('/src/race/line.ts')
    const BufferGeometry=g.stage.terrain.active[0].geometry.constructor
    const disposed=new WeakSet(),dispose=BufferGeometry.prototype.dispose
    BufferGeometry.prototype.dispose=function(){disposed.add(this);return dispose.call(this)}
    window.survey=async(steps,step)=>{
      const r=d.session
      for(let i=0;i<steps;i++){
        const s=(i*step+19)%event.length,p=sample(event.line,s)
        r.player.car.reset(p.x,p.z,p.heading,g.island.ground,27)
        r.player.s=s;r.player.next=event.gates.findIndex(point=>point.s>s)
        r.elapsed=s/30.83;d.playerChanged++;g.camera.reset()
        for(let j=0;j<2;j++){
          g.render(1/60);g.frameCounter++
          await new Promise(requestAnimationFrame)
        }
      }
      const {renderer,terrain,mirror}=g.stage
      // RenderObjects is a strong Set in the pinned Three renderer.
      const objects=renderer._objects._renderObjects,arrays=new Set(),stale={}
      let detached=0,verges=0,sites=0
      for(const {object:m} of objects){
        if(!m.geometry)continue
        if(m.name.startsWith('Verge '))verges++
        if(m.name.startsWith('Rundt • ')||m.name.startsWith('Dannebrog'))sites++
        if(/^Bornholm \d+\/\d+ L/.test(m.name)&&!m.parent){
          detached++
          arrays.add(m.geometry.attributes.position.data.array)
        }
        if(disposed.has(m.geometry)){
          const key=m.name.split(' ')[0]||'unnamed'
          stale[key]=(stale[key]||0)+1
        }
      }
      return {held:objects.size,geometries:renderer.info.memory.geometries,terrain:terrain.cache.size,
        listeners:terrain.material._listeners?.dispose?.length,mirror:mirror.frames,
        verges,sites,detached,MiB:+([...arrays].reduce((n,a)=>n+a.byteLength,0)/1048576).toFixed(2),stale}
    }
    return g.stage.backend
  },+VIEW)
  console.log(backend,STEPS,'poses at',STEP,'m, view',VIEW)
  const reports=[]
  for(let n=0;n<+PASSES;n++){
    const report=await page.evaluate(([steps,step])=>window.survey(steps,step),[+STEPS,+STEP])
    console.log(n+1,JSON.stringify(report))
    reports.push(report)
  }
  assert.deepEqual(errors,[])
  if(!process.env.BASELINE){
    for(const report of reports){
      assert.ok(report.held>100&&report.terrain>0&&report.listeners>0)
      assert.equal(report.detached,0)
      assert.deepEqual(report.stale,{})
      if(+VIEW===3&&!FILM.includes('nomirror'))assert.ok(report.mirror>=+STEPS)
    }
    const first=reports[0],last=reports.at(-1)
    assert.ok(last.held<first.held*1.1+100,'Draws should plateau across repeated trips')
    assert.ok(last.geometries<first.geometries*1.1+40,'Unexpected geometry growth')
  }
}finally{await browser.close()}
