/** CPU-only listening tests. Run with node tests/replay-audio.mjs.
 * The stereo PCM never leaves this local, offline audio context. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {createServer} from 'vite'

const server=await createServer({configFile:false,logLevel:'error',optimizeDeps:{noDiscovery:true},
  server:{hmr:false,watch:null,host:'127.0.0.1',port:0}})
await server.listen()
let browser
try{
  browser=await chromium.launch({channel:'chromium',headless:true,
    args:['--disable-gpu','--mute-audio','--disable-background-networking']})
  const page=await browser.newPage()
  const faults=[]
  page.on('pageerror',err=>faults.push(err.message))
  page.on('console',m=>{if(m.type()==='error')faults.push(m.text())})
  const url=server.resolvedUrls.local[0]+'listening'
  await page.route(url,r=>r.fulfill({contentType:'text/html',
    body:'<!doctype html><link rel="icon" href="data:,"><base href="/"><button>Listen</button>'}))
  await page.goto(url)
  await page.evaluate(async()=>{
    const {Car}=await import('/src/drive/physics.ts')
    const {GameAudio}=await import('/src/audio/index.ts')
    const {DrivingMix}=await import('/src/audio/driving.ts')
    const {Stage,decode,loadFiles}=await import('/src/audio/voices.ts')
    const {Airspace}=await import('/src/race/airspace.ts')
    const {FlightMix,loadFlight}=await import('/src/audio/flight.ts')
    const mic={x:0,y:1.55,z:0,heading:0,vx:0,vz:0}
    const field=(i=0)=>{
      const body=['gt','rs','estate','muscle','rally','arrow','wedge','pickup'][i%8]
      const wet=()=>({height:0,surface:i%3===0?'gravel':'asphalt',rain:.6,damp:1})
      const c=new Car(body).reset(-100-i*3,i%2?-6:-3,Math.PI/2,i?wet:undefined,50)
      c.throttle=1;c.rpm=5687.5+i*30;c.gear=4
      return c
    }
    const audio=new GameAudio()
    await audio.preload()
    document.querySelector('button').onclick=async()=>{
      await audio.resume()
      const player=field(),rivals=Array.from({length:19},(_,i)=>field(i+1))
      const quiet=()=>{
        if(audio.mix.field.size||audio.mix.driver||audio.mix.track||audio.mix.road)throw Error('Live sources left over')
      }
      audio.update(player,rivals)
      audio.replay(player,rivals,mic,1,true)
      if(audio.mix.field.size!==5||!audio.mix.track||audio.mix.road)throw Error('Trackside selection')
      audio.setMuted(true);quiet();audio.setMuted(false)
      audio.replay(player,rivals,mic,1,false)
      audio.setPaused(true);quiet();audio.setPaused(false)
      audio.replay(player,rivals,mic,.5,true)
      audio.setVolume(0);quiet();audio.setVolume(.6)
      audio.replay(player,rivals,mic,2,false)
      audio.replay(player,rivals,mic,0,false);quiet()
      for(let n=0;n<40;n++)audio.replay(player,rivals,mic,1,true)
      quiet()
      await new Promise(resolve=>setTimeout(resolve,130))
      audio.replay(player,rivals,mic,1,false)
      if(!audio.mix.track||!audio.mix.driver)throw Error('Playback did not resume after scrubbing')
      audio.replay(player,rivals,{...mic,cockpit:true},1,false)
      if(audio.mix.track||!audio.mix.road)throw Error('Missing cabin perspective')
      audio.update(player,rivals)
      if(audio.mix.track||!audio.mix.road||audio.flightTrim!==1)throw Error('Driver mix did not resume')
      const sky=new Airspace({height:()=>0})
      sky.mode=2
      sky.cues.push({x:171.5,y:2.7,z:0,time:0,id:1,size:1,kind:'tank'})
      audio.wing=new FlightMix(audio.stage,flight)
      audio.replay(player,rivals,mic,.5,false)
      audio.flight(sky,mic,0,false)
      sky.cues.length=0
      sky.time=.08
      audio.replay(player,rivals,mic,.5,true)
      audio.flight(sky,mic,0,false)
      if(audio.wing.pending.length!==1)throw Error('Camera cut erased a travelling report')
      audio.flight(null,mic,0,false)
      if(audio.wing.pending.length||audio.wing.currentMode)throw Error('Disabled recording retained active voices')
      audio.dispose()
      window.done=true
    }
    const hz=48000, loader=new OfflineAudioContext(2,128,hz)
    const bank=await decode(loader,await loadFiles())
    const flight=await loadFlight(loader)
    window.measure=async test=>{
      const ctx=new OfflineAudioContext(2,hz*4,hz)
      const stage=new Stage(ctx,1,false)
      const mix=new DrivingMix(stage,bank)
      const air=new Airspace({height:()=>0})
      const wing=new FlightMix(stage,flight)
      const player=field(),cars=Array.from({length:19},(_,i)=>field(i+1))
      const camera={...mic}
      const pack=test==='pack',cut=test==='cut'
      for(let n=0;n<240;n++){
        const t=n/60
        if(test==='salvo'){
          air.time=t*.25
          air.mode=2
          air.cues.length=0
          if(!n)air.cues.push({x:171.5,y:2.7,z:0,time:0,id:1,size:1,kind:'tank'})
          wing.frame(t,air,mic,0,false,.82,.25)
          continue
        }
        player.x=50*(t-2)
        if(test==='pass')Object.assign(camera,
          {heading:Math.atan2(player.x,-player.z),tripod:true,tripodHeading:0})
        if(test==='aerial')Object.assign(camera,{x:player.x,vx:50,y:54})
        if(test==='cabin')Object.assign(camera,{x:player.x,y:1.13,z:player.z,vx:50,heading:Math.PI/2,cockpit:true})
        if(cut&&n===87){player.gear++;player.impact=16}
        if(cut&&n===90)Object.assign(camera,{x:5,z:-8,heading:Math.PI})
        if(pack){
          cars.forEach((car,i)=>{car.x=player.x+(i-10)*3;car.skid=.51})
          if(n===120){player.gear++;player.impact=10}
          air.cues.length=0
          air.advance(1/60,player,2)
          wing.frame(t,air,camera,0,false,.82)
        }
        mix.replay(t,player,pack?cars:[],camera,cut?(n<90?.5:n<150?2:0):1,n===0||cut&&n===90)
        if(mix.field.size>5)throw Error('Rival voice limit exceeded')
      }
      const pcm=await ctx.startRendering()
      const l=pcm.getChannelData(0),r=pcm.getChannelData(1)
      const db=v=>+(10*Math.log10(v+1e-14)).toFixed(2)
      const energy=(a,start,end)=>{
        let power=0
        for(let i=hz*start;i<hz*end;i++)power+=a[i]*a[i]
        return power/(hz*(end-start))
      }
      // Dominant low firing order of the GT at 5,687.5 crank rpm.
      const note=(a,start)=>{
        let peak=0,hzAt=0
        for(let tone=115;tone<=180;tone++){
          const w=2*Math.PI*tone/hz
          let real=0,imag=0
          for(let i=start*hz;i<(start+.6)*hz;i+=8){
            real+=a[i]*Math.cos(w*i)
            imag+=a[i]*Math.sin(w*i)
          }
          const e=real*real+imag*imag
          if(e>peak){peak=e;hzAt=tone}
        }
        return hzAt
      }
      let peak=0
      for(let i=0;i<l.length;i++)peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]))
      const rms=(a,b)=>db((energy(l,a,b)+energy(r,a,b))*.5)
      if(test==='salvo')return {before:rms(0,1.98),after:rms(2,2.35)}
      return {peak:db(peak*peak),near:rms(1.8,2.2),far:rms(.2,.6),tail:rms(3.2,3.8),
        leftDb:db(energy(l,.75,1.35)/energy(r,.75,1.35)),
        rightDb:db(energy(r,2.65,3.25)/energy(l,2.65,3.25)),
        before:note(l,.75),after:note(r,2.65)}
    }
  })
  await page.click('button')
  await page.waitForFunction(()=>window.done)
  const measure=name=>page.evaluate(n=>window.measure(n),name)
  const pass=await measure('pass'),aerial=await measure('aerial')
  const cut=await measure('cut'),pack=await measure('pack'),cabin=await measure('cabin')
  const salvo=await measure('salvo')
  console.table({pass,aerial,cut,pack,cabin})
  assert.deepEqual(faults,[])
  assert.ok(pass.leftDb>8&&pass.rightDb>8)
  assert.ok(pass.near-pass.far>8)
  assert.ok(Math.abs(pass.before-166)<=4&&Math.abs(pass.after-124)<=4)
  assert.ok(Math.abs(aerial.before-142)<=4&&Math.abs(aerial.after-142)<=4)
  assert.ok(aerial.near>pass.far&&aerial.near<pass.near-4)
  assert.ok(cut.tail< -90)
  assert.ok(pack.peak< -1&&pack.near> -34)
  assert.ok(Math.abs(cabin.before-142)<=4&&Math.abs(cabin.after-142)<=4)
  assert.ok(Math.abs(cabin.leftDb)<3&&Math.abs(cabin.rightDb)<3)
  assert.ok(cabin.near>aerial.near+4)
  assert.ok(salvo.before< -100&&salvo.after> -55)
} finally {
  await browser?.close()
  await server.close()
}
