/** Capture live gameplay and the game's own mix in a disposable local browser
 * profile. No path animation. The built-in CPU driver steers the player car
 * in events, with the same physics as the keyboard run on the skidpad.
 * Run on a local Vite dev server. SHOTS is an array of shot descriptors. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const fps=+(process.env.FPS||60),bits=+(process.env.BPS||32e6)
const codec=process.env.CODEC||'vp8'
const tier=+(process.env.TIER||4)
const shots=JSON.parse(process.env.SHOTS||'[{"id":"fyr","label":"test","weather":"damp","hour":0,"start":1.8,"duration":5.2}]')
const {page,browser,errors}=await openBrowser({width,height})
const dir='artifacts/clips/'
mkdirSync(dir,{recursive:true})
const key=async(...keys)=>{for(const k of keys)await page.keyboard.press(k)}
const wait=async(screen='play')=>page.waitForFunction(target=>window.game?.screen===target,screen,{timeout:35000})
const load=async()=>{await page.goto('http://127.0.0.1:5173/?test');await wait('home')}
try{
  await page.routeWebSocket('**/*',()=>{})
  for(const s of shots){
    assert.ok(/^[A-Za-z0-9_-]+$/.test(s.label))
    const file=dir+s.label
    await load()
    await key('Enter')
    await page.evaluate(async({s,tier})=>{
      const g=window.game,d=g.drive
      await g.audio.resume()
      Object.assign(d.career.options,{view:s.view??0,quality:tier,resolution:1,
        difficulty:s.difficulty??0,racingLine:s.guide??false})
      if(s.car!==undefined){
        const {VEHICLES}=await import('/src/render/vehicles.ts')
        const id=s.car
        if(!d.career.data.owned.includes(VEHICLES[id].body))d.career.data.owned.push(VEHICLES[id].body)
        d.switchVehicle(id)
        await g.fleet.use(id)
      }
      g.quality.apply()
      const cust={hour:s.hour??14,cycle:s.cycle??0,phase:0,weather:s.weather??'clear'}
      if(['skid','jump','birch','runway'].includes(s.id)){
        g.clock.free.hour=cust.hour;g.clock.free.weather=cust.weather;g.clock.free.cycle=0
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
      }else{
        const {Driver}=await import('/src/race/ai.ts')
        const event=d.events.find(e=>e.id===s.id)
        d.career.data.visited.push(s.id)
        if(!d.travel(event))throw Error('Travel failed')
        if(s.hour!=null||s.weather)d.career.data.skies[s.id]=cust
        else delete d.career.data.skies[s.id]
        g.event=event
        g.screenTo('brief')
        await g.begin()
        const race=d.session,pace=new Driver(event.line,4,s.skill??.85,g.island.ground)
        g.inputOverride=()=>pace.update(d.car,race.player.s,race.cars,race.player.s)
      }
    },{s,tier})
    await wait()
    const practice=['skid','jump','birch','runway'].includes(s.id)
    if(practice){
      await page.waitForTimeout(775)
      if(s.id==='skid')await page.keyboard.down('a')
      await page.keyboard.down('w')
      if(s.id==='jump'&&s.high){
        const t=s.turn??2.3,duration=s.tap??.175
        await page.waitForTimeout(t*1000)
        await page.keyboard.down('a')
        await page.waitForTimeout(duration*1000)
        await page.keyboard.up('a')
        await page.waitForTimeout(Math.max(0,s.start-t-duration)*1000)
      }else await page.waitForTimeout(s.start*1000)
    }else{
      if(s.rear)await page.keyboard.down('Shift')
      await page.waitForFunction(start=>window.game.drive.session?.elapsed>=start,s.start,{timeout:120000})
    }
    if(s.orbit){
      await page.evaluate(({orbit,elevation})=>{
        const g=window.game
        g.camera.orbit=orbit
        g.camera.elevation=elevation||0
        g.camera.hold=60
      },s)
      await page.waitForTimeout(325)
    }
    const meta=await page.evaluate(async({fps,bits,duration,codec})=>{
      const g=window.game,ctx=g.audio.ctx,stage=g.audio.stage
      const screen=document.querySelector('#world')
      const audio=ctx.createMediaStreamDestination()
      stage.output.connect(audio)
      const stream=screen.captureStream(fps)
      stream.addTrack(audio.stream.getAudioTracks()[0])
      const chunks=[],type='video/webm;codecs='+codec+',opus'
      const recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:bits,audioBitsPerSecond:190000})
      const end=new Promise((resolve,reject)=>{
        recorder.ondataavailable=evt=>{if(evt.data.size)chunks.push(evt.data)}
        recorder.onstop=()=>resolve(new Blob(chunks,{type}))
        recorder.onerror=err=>reject(new Error('MediaRecorder '+String(err)))
      })
      const start=performance.now(),timeline=[]
      const t0=g.drive.session?.elapsed
      recorder.start(500)
      while(performance.now()-start<duration*1000){
        await new Promise(requestAnimationFrame)
        const c=g.drive.car
        timeline.push([performance.now()-start,c.speed*3.6,c.rpm,c.gear,g.drive.session?.player.s,c.grounded,g.drive.obstacles.breakables.down.length,g.drive.jumps.metres])
      }
      recorder.stop()
      window.recorded=await end
      stream.getTracks().forEach(t=>t.stop())
      stage.output.disconnect(audio)
      const t1=g.drive.session?.elapsed
      return {backend:g.stage.backend,label:g.quality.label,t0,t1,frameRate:timeline.length/duration,
        bytes:window.recorded.size,weather:g.clock.live,mime:type,timeline}
    },{fps,bits,duration:s.duration,codec})
    if(practice){
      await page.keyboard.up('a')
      await page.keyboard.up('w')
    }
    if(s.rear)await page.keyboard.up('Shift')
    await key('Escape')
    const {timeline,...stats}=meta
    console.log(s.label,JSON.stringify(stats),timeline[0][1].toFixed(0)+'–'+timeline.at(-1)[1].toFixed(0)+' km/h')
    writeFileSync(file+'.json',JSON.stringify({s,width,height,fps,bits,...meta}))
    writeFileSync(file+'.webm','')
    for(let b=0;b<meta.bytes;b+=1048576){
      const base64=await page.evaluate(n=>new Promise((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result.split(',')[1])
        reader.onerror=()=>reject(reader.error)
        reader.readAsDataURL(window.recorded.slice(n,n+1048576))
      }),b)
      appendFileSync(file+'.webm',Buffer.from(base64,'base64'))
    }
    assert.ok(meta.bytes>10000)
    assert.deepEqual(errors,[])
  }
}finally{await browser.close()}
