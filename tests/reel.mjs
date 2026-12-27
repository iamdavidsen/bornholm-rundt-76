/** Fixed-interval capture of the real game's canvas and synchronized Web Audio.
 * This is a recording tool. Use grid.mjs for real-time performance numbers.
 * No wheel, chassis or traffic transforms are animated here. Reuse the normal
 * two 120 Hz physics ticks per output frame and the game's chase cameras. */
import {openBrowser} from './browser.mjs'
import {appendFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'

const shots=JSON.parse(process.env.SHOTS||'[{"label":"clip","id":"birch","start":2.5,"duration":3,"car":22}]')
const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const fps=60,bitrate=+(process.env.BPS||58000000)
const dir='artifacts/reel/'
mkdirSync(dir,{recursive:true})
for(const s of shots){
  assert.match(s.label,/^[A-Za-z0-9_-]+$/)
  const base=dir+s.label
  const {page,browser,errors}=await openBrowser({width,height})
  try{
    await page.routeWebSocket('**/*',()=>{})
    await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
    await page.waitForFunction(()=>window.game?.screen==='home',null,{timeout:50000})
    const meta=await page.evaluate(async({s,width,height,bitrate,fps})=>{
      const g=window.game,d=g.drive
      g.pacer.draw=()=>false
      const {VEHICLES}=await import('/src/render/vehicles.ts')
      const {Driver}=await import('/src/race/ai.ts')
      const {Stage,decode,loadFiles,playCue}=await import('/src/audio/voices.ts')
      const {DrivingMix}=await import('/src/audio/driving.ts')
      const free=['skid','jump','birch','runway'].includes(s.id)
      const id=s.car??0
      const car=VEHICLES[id]
      g.action('confirm')
      if(!d.career.data.owned.includes(car.body))d.career.data.owned.push(car.body)
      d.switchVehicle(id)
      await g.fleet.use(id)
      Object.assign(d.career.options,{view:s.view??0,quality:4,resolution:1,
        difficulty:s.difficulty??0,racingLine:s.guide??false})
      g.quality.apply()
      const cust={hour:s.hour??14,cycle:s.cycle??0,phase:0,weather:s.weather??'clear'}
      if(free){
        Object.assign(g.clock.free,cust)
        g.island.setConditions(g.clock.sample())
        d.practice(s.id==='jump'?'jumps':s.id==='runway')
        if(s.id==='birch'){
          const {playground:p,playgroundSpawn}=await import('/src/world/playground.ts')
          const q=p.pos(-467,s.lane??-82.1)
          d.car.reset(q.x,q.z,playgroundSpawn.heading,g.island.ground)
          d.car.controls.parked=true
          d.playerChanged++
        }
        g.traffic()
        await g.fleet.prepare(g.cruise.entrants.map(e=>e.id))
      }else{
        const event=d.events.find(e=>e.id===s.id)
        d.career.data.visited.push(event.id)
        if(!d.travel(event))throw Error('Travel failed')
        if(s.hour!=null||s.weather)d.career.data.skies[event.id]=cust
        g.event=event
        g.screenTo('brief')
        await g.begin()
        const race=d.session,pace=new Driver(event.line,4,s.skill??.85,g.island.ground)
        g.inputOverride=()=>pace.update(d.car,race.player.s,race.cars,race.player.s)
      }
      const rate=48000,frames=Math.round(s.duration*fps)
      const pre=Math.round(fps*(s.start-(d.session?.elapsed??0)))
      const lead=Math.min(pre,fps*2)
      const ctx=new OfflineAudioContext(2,Math.ceil(rate*((frames+lead)/fps+.25)),rate)
      const banks=await decode(ctx,await loadFiles())
      const audio=new Stage(ctx,1,false),mix=new DrivingMix(audio,banks)
      mix.roadside.set(g.stage.roadside.survey)
      let now=0
      g.audio.update=(car,cars,options)=>mix.frame(now,car,cars,options)
      g.audio.cue=type=>{if(now>=0)playCue(audio.ui,banks,type,now)}
      g.controls.sample=()=>({throttle:0,brake:0,handbrake:0,steer:0})
      g.controls.rear=!!s.rear
      const canvas=document.querySelector('#world')
      const parts=[],info=[],configuration={codec:'vp8',width,height,bitrate,framerate:fps,latencyMode:'quality'}
      if(!(await VideoEncoder.isConfigSupported(configuration)).supported)throw Error('Unsupported codec')
      let error
      const enc=new VideoEncoder({
        output:chunk=>{
          const block=new Uint8Array(chunk.byteLength+12),header=new DataView(block.buffer)
          header.setUint32(0,chunk.byteLength,true)
          header.setUint32(4,Math.round(chunk.timestamp*fps/1e6),true)
          chunk.copyTo(block.subarray(12))
          parts.push(block)
        },
        error:e=>{error=e}
      })
      enc.configure(configuration)
      const timeline=[]
      const delay=n=>new Promise(r=>setTimeout(r,n))
      for(let i=0;i<pre+frames;i++){
        const f=i-pre,elapsed=i/fps
        const turning=s.id==='skid'||s.id==='jump'&&s.high&&elapsed>=(s.turn??2.3)&&elapsed<(s.turn??2.3)+(s.tap??.175)
        const command={throttle:1,brake:0,handbrake:0,steer:turning?-1:0}
        now=(f+lead)/fps
        g.simulation(1/fps,command)
        if(f < -lead)continue
        if(s.orbit&&i>pre-lead){
          g.camera.orbit=s.orbit
          g.camera.elevation=s.elevation??0
          g.camera.hold=60
        }
        g.render(1/fps)
        g.frameCounter++
        if(f>=0){
          const frame=new VideoFrame(canvas,{timestamp:Math.round(f*1e6/fps),duration:Math.round(1e6/fps)})
          enc.encode(frame,{keyFrame:f%120===0})
          frame.close()
          const c=d.car
          timeline.push([f,c.speed*3.6,c.rpm,c.gear,d.session?.player.s,c.grounded,d.obstacles.breakables.down.length,d.jumps.metres,c.skid,c.impact])
        }
        if(error)throw error
        while(enc.encodeQueueSize>5&&!error)await delay(2)
        // Let the browser present each WebGPU canvas before the next draw.
        // Batching draws can encode the same surface with new timestamps.
        // The game clock still advances by exactly two physics ticks.
        await new Promise(requestAnimationFrame)
      }
      await enc.flush()
      enc.close()
      if(error)throw error
      if(parts.length!==frames)throw Error('Missing frames '+parts.length+'/'+frames)
      const header=new Uint8Array(32),v=new DataView(header.buffer)
      header.set([68,75,73,70,0,0,32,0,86,80,56,48])
      v.setUint16(12,width,true);v.setUint16(14,height,true)
      v.setUint32(16,fps,true);v.setUint32(20,1,true);v.setUint32(24,frames,true)
      const buffer=await ctx.startRendering()
      const sound=new Int16Array(frames*rate/fps*2)
      let peak=0
      for(let c=0;c<2;c++){
        const row=buffer.getChannelData(c).subarray(lead*rate/fps)
        for(let i=0;i<sound.length/2;i++){
          peak=Math.max(peak,Math.abs(row[i]))
          sound[2*i+c]=Math.max(-32767,Math.min(32767,Math.round(32767*row[i])))
        }
      }
      window.film={ivf:new Blob([header,...parts]),pcm:new Blob([sound])}
      return {rate,width,height,fps,frames,peak,timeline,model:car.model,team:car.team,drive:d.car.spec.drive,
        power:d.car.spec.power,mass:d.car.spec.mass,number:car.number,title:d.session?.event.name,
        video:window.film.ivf.size,audio:window.film.pcm.size,backend:g.stage.backend,label:g.quality.label}
    },{s,width,height,bitrate,fps})
    for(const [suffix,bytes] of [['ivf',meta.video],['pcm',meta.audio]]){
      const file=base+'.'+suffix
      writeFileSync(file,'')
      for(let k=0;k<bytes;k+=1024*1024){
        const data=await page.evaluate(([key,i])=>new Promise((resolve,reject)=>{
          const reader=new FileReader()
          reader.onload=()=>resolve(reader.result.split(',')[1])
          reader.onerror=()=>reject(reader.error)
          reader.readAsDataURL(window.film[key].slice(i,i+1024*1024))
        }),[suffix,k])
        appendFileSync(file,Buffer.from(data,'base64'))
      }
    }
    writeFileSync(base+'.json',JSON.stringify({s,...meta}))
    assert.deepEqual(errors,[])
    assert.ok(meta.peak>.06&&meta.peak<1)
    const t=meta.timeline
    console.log(s.label,meta.frames,meta.model,'peak',meta.peak.toFixed(3),'top km/h',Math.round(Math.max(...t.map(r=>r[1]))),'hits',t.at(-1)[6],'air',t.at(-1)[7].toFixed(2))
  }finally{await browser.close()}
}

