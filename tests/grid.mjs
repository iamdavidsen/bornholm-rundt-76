/** Measure a live starting field. An ordinary AI driver supplies controls.
 * The player and all opponents keep the complete race and physics update.
 * WIDTH, HEIGHT, EVENTS (comma separated), SECONDS, FILM, VIEW, TIER,
 * RESOLUTION, LIGHT, WET, HOUR, WEATHER, SCHEDULE, OUT are optional environment settings.
 * COMPLETE=1 runs the full race. TIMELIMIT sets a timeout in seconds for that mode.
 * MEMORY=1 also records hardware and weather once per second to -usage.csv. */
import {openBrowser,gpuInfo} from './browser.mjs'
import {writeFileSync,readFileSync,appendFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const seconds=+(process.env.SECONDS||12),view=+(process.env.VIEW||0)
const tier=+(process.env.TIER||0),res=+(process.env.RESOLUTION||0),light=+(process.env.LIGHT||0)
const wet=process.env.WET==='1'
const override=process.env.SCHEDULE==='1'?null:{
  hour: +(process.env.HOUR??[14,19,20.75,0,5.75,9][light]),
  cycle: +(process.env.CYCLE??0),
  weather:process.env.WEATHER||(wet?'damp':'clear'),phase:0
}
const uri='http://127.0.0.1:'+(process.env.PORT||5173)+'/?test&'+(process.env.FILM||'')
const branch=process.env.BRANCH||'gravel'
const events=(process.env.EVENTS||'rundt,forest').split(',')
const out=process.env.OUT||'grid'
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
const data=[]
const monitor=process.env.MEMORY==='1',complete=process.env.COMPLETE==='1'
let poll
if(monitor){
  const filename='artifacts/'+out+'-usage.csv'
  const read=(name)=>{try{return readFileSync(name,'utf8')}catch{return ''}}
  const stat=k=>+read('/sys/class/drm/card'+(process.env.GPU_INDEX||1)+'/device/'+k)
  writeFileSync(filename,'time,availMB,busy,vramMB,gttMB,fps,heapMB,geos,tex,gameTime,scale,tier,paint,metres,resets,newFrames,frameMs,over25,maxMs,hour,rain,damp,cloud,mist,night,held,tiles,listeners\n')
  let row=[],pending=false
  const born=Date.now()
  page.on('crash',()=>console.error('Page crashed after',Math.round((Date.now()-born)/1000),'seconds'))
  poll=setInterval(()=>{
    if(!pending){
      pending=true
      page.evaluate(()=>{
        const g=window.game
        if(!g)return []
        const r=g.stage.renderer.info, q=g.quality, sample=window.samples?.at(-1)
        // Keep a rolling record on disk even if a long test is interrupted.
        const frames=window.samples??[],start=window.lastReport??0
        let elapsed=0,long=0,worst=0
        for(let i=start;i<frames.length;i++){
          const dt=frames[i][1]
          elapsed+=dt
          if(dt>25)long++
          worst=Math.max(worst,dt)
        }
        window.lastReport=frames.length
        const sky=g.clock.frame,terrain=g.stage.terrain
        return [Math.round(q.fps),Math.round(performance.memory.usedJSHeapSize/1e6),r.memory.geometries,r.memory.textures,
          g.drive.session?.elapsed.toFixed(2),q.scale.toFixed(3),q.tier,sample?.[3]?.toFixed(1),
          sample?.[9]?.toFixed(2),g.drive.session?.player.resets,frames.length-start,elapsed.toFixed(1),long,worst.toFixed(1),
          ...[sky.hour,sky.rain,sky.damp,sky.cloud,sky.mist,sky.night].map(n=>n.toFixed(3)),
          g.stage.renderer._objects?._renderObjects?.size,terrain.cache.size,terrain.material._listeners?.dispose?.length]
      }).then(val=>row=val).catch(()=>{}).finally(()=>{pending=false})
    }
    const cpu=+read('/proc/meminfo').match(/MemAvailable:\s*(\d+)/)?.[1]
    appendFileSync(filename,[(Date.now()-born)/1000,Math.round(cpu/1024),stat('gpu_busy_percent'),
      Math.round(stat('mem_info_vram_used')/1048576),Math.round(stat('mem_info_gtt_used')/1048576),...row].join(',')+'\n')
  },1000)
}
try{
  await page.routeWebSocket('**/*',()=>{})
  for(const id of events){
    await page.goto(uri)
    await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
    const info=await gpuInfo(page)
    console.log(id,width,height,info.webgpu)
    await page.keyboard.press('Enter')
    await page.evaluate(async({id,view,tier,res,override,branch})=>{
      const g=window.game,d=g.drive
      const {Driver}=await import('/src/race/ai.ts')
      const {splitSide}=await import('/src/race/split.ts')
      const e=id==='mako'?d.exhibition:id==='crossring'?d.crossring:d.starts.find(e=>e.id===id)
      if(!e)throw Error('Unknown event '+id)
      if(id==='crossring')d.switchVehicle(d.career.data.current,'gravel')
      if(!e.special){
        d.career.data.visited.push(id)
        if(!d.travel(e))throw Error('Travel failed')
      }
      Object.assign(d.career.options,{view,quality:tier,resolution:res})
      if(override)d.career.data.skies[id]=override
      else delete d.career.data.skies[id]
      g.quality.apply()
      g.event=e
      g.screenTo('brief')
      await g.begin()
      g.hud.toggleStats()
      const race=d.session,plan=race.split
      const pace=plan?new Driver(plan[branch].line,4,.93,g.island.ground,race.player.id,true):
        new Driver(e.line,4,id==='mako'?.5:.72,g.island.ground)
      const launch={throttle:1,brake:0,steer:0,handbrake:false}
      if(plan||race.light)pace.reset(race.player.s)
      g.inputOverride=()=>race.grid||race.light&&race.elapsed<2.2||plan&&race.elapsed<2.1?launch:
        plan?pace.update(d.car,race.player.s,race.cars,race.player.s,1/120,splitSide(plan,branch,race.player.s)):
          pace.update(d.car,race.player.s,race.cars,race.player.s)
      const q=window.samples=[], check=g.quality.check.bind(g.quality)
      let sim=0,paint=0
      for(const field of ['simulation','render']){
        const original=g[field].bind(g)
        g[field]=(...args)=>{
          const now=performance.now()
          original(...args)
          const ms=performance.now()-now
          if(field==='render')paint=ms
          else sim=ms
        }
      }
      g.quality.check=(dt,live)=>{
        if(live)q.push([race.elapsed,dt*1000,sim,paint,g.quality.tier,g.quality.scale,
          g.stage.renderer.info.render.triangles,g.stage.renderer.info.render.drawCalls,
          race.position,race.player.s,race.player.next,d.car.speed])
        check(dt,live)
      }
    },{id,view,tier,res,override,branch})
    if(complete)await page.waitForFunction(()=>window.game.screen==='results',null,{timeout:1000*+(process.env.TIMELIMIT||1500),polling:250})
    else await page.waitForFunction(time=>window.game.drive.session?.elapsed>=time,seconds,{timeout:1000*(seconds*3+30)})
    const summary=await page.evaluate(()=>{
      const s=window.game.drive.session
      const finish=s.result&&{position:s.position,time:s.result.time,length:s.routeFor().length,road:s.player.way,
        resets:s.resets,totalResets:s.entrants.reduce((n,r)=>n+r.resets,0),checkpoints:s.player.gateTimes.length}
      return {sky:window.game.clock.live,backend:window.game.stage.backend,rows:s.entrants.length,samples:window.samples,quality:window.game.quality.label,finish}
    })
    await page.screenshot({path:'artifacts/'+out+'-'+id+'.png'})
    const rows=summary.samples.filter(p=>p[0]>.25)
    const hz=(rows)=>rows.length*1000/rows.reduce((s,p)=>s+p[1],0)
    const percent=(n,pc)=>rows.map(p=>p[n]).sort((a,b)=>a-b)[Math.floor(pc*rows.length)]
    const changes=summary.samples.filter((v,i,a)=>i===0||v[4]!==a[i-1][4]||v[5]!==a[i-1][5]).map(v=>[v[0],v[4],v[5]])
    if(complete){
      assert.ok(summary.finish&&summary.finish.checkpoints>0)
      assert.ok(Math.abs(rows.at(-1)[0]-summary.finish.time)<.2)
      assert.ok(rows.at(-1)[9]>=summary.finish.length-6)
    }
    const report={id,sky:summary.sky,backend:summary.backend,entrants:summary.rows,quality:summary.quality,
      finish:summary.finish,frames:rows.length,long:rows.filter(p=>p[1]>25).length,slowest:rows.reduce((n,r)=>Math.max(n,r[1]),0),
      fps:hz(rows),last4seconds:hz(rows.filter(p=>p[0]>rows.at(-1)[0]-4)),p50:percent(1,.50),p95:percent(1,.95),p99:percent(1,.99),
      sim:percent(2,.50),sim95:percent(2,.95),submit:percent(3,.50),draw:percent(7,.5),tris:percent(6,.5),
      distance:rows.at(-1)[9],qualityChanges:changes}
    console.log(JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(2):v))
    data.push({report,info,...summary})
    writeFileSync('artifacts/'+out+'.json',JSON.stringify({width,height,seconds,view,tier,res,override,data,errors}))
    assert.equal(errors.length,0)
    assert.ok(report.distance>0)
    if(id==='rundt')assert.equal(report.entrants,20)
    if(id==='mako')assert.equal(report.entrants,1)
    if(id==='crossring'||id==='split')assert.equal(report.entrants,6)
    if(id==='split'&&complete)assert.equal(report.finish.road,branch)
  }
}finally{clearInterval(poll);await browser.close()}
