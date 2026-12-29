/** Local offline stereo proof. Does not grant any origin microphone access.
 * node tests/flight-audio.mjs [--keep] */
import {strict as assert} from 'node:assert'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {writeFile,mkdir} from 'node:fs/promises'

const keep=process.argv.includes('--keep'),out='tools/sound/flight/.work'
const server=await createServer({server:{watch:null,port:0,strictPort:false,host:'127.0.0.1'},cacheDir:out+'/vite'})
await server.listen()
let browser
try {
  if(keep)await mkdir(out,{recursive:true})
  browser=await chromium.launch({channel:'chromium',headless:true,
    args:['--disable-gpu','--mute-audio','--disable-background-networking']})
  const page=await browser.newPage()
  const errors=[]
  page.on('console',m=>{ if(['warning','error'].includes(m.type()))errors.push(m.text()) })
  page.on('pageerror',e=>errors.push(String(e)))
  await page.routeWebSocket('**/*',()=>{})
  const {port}=server.httpServer.address()
  await page.goto('http://127.0.0.1:'+port+'/tests/sound.html')
  await page.waitForFunction(()=>window.audioTest!==undefined)
  await page.evaluate(async()=>{
    const {Airspace}=await import('/src/race/airspace.ts')
    const {Stage,loadFiles,decode}=await import('/src/audio/voices.ts')
    const {FlightMix,loadFlight}=await import('/src/audio/flight.ts')
    const {GameAudio}=await import('/src/audio/index.ts')
    const {DrivingMix}=await import('/src/audio/driving.ts')
    const {Car}=await import('/src/drive/physics.ts')
    const hill={height:()=>0},flat=()=>({height:0,surface:'asphalt'})
    const click=document.querySelector('button')
    const sound=new GameAudio()
    const active=new Airspace(hill),car=new Car('gt')
    await sound.preload()
    active.reset(car,0)
    click.addEventListener('click',async()=>{
      await sound.resume()
      sound.flight(active,car,0,false)
      if(sound.fetchingWing||sound.wing)throw Error('Air show disabled still loaded its bank')
      active.reset(car,2)
      sound.flight(active,car,0,false)
      window.flying=true
    })
    window.live=async()=>{
      if(!sound.wing)return false
      for(let f=0;f<120;f++){
        active.cues.length=0
        active.advance(1/60,car,2)
        sound.update(car)
        sound.flight(active,car,0,false)
      }
      if(!sound.wing.voices.size)throw Error('Live aircraft voices missing')
      const clear=()=>{
        if(sound.wing.voices.size||sound.wing.pending.length||sound.wing.sounded.length)
          throw Error('Playback not released')
      }
      sound.setMuted(true);clear();sound.setMuted(false)
      sound.flight(active,car,0,false)
      sound.setVolume(0);clear();sound.setVolume(.6)
      sound.flight(active,car,0,false)
      sound.setPaused(true);clear();sound.setPaused(false)
      sound.flight(active,car,0,false)
      active.reset(car,0)
      sound.flight(active,car,0,false)
      clear();sound.dispose()
      return true
    }
    const bankCache=new Map()
    window.renderFlight=async({test,seconds,rate,fps,keep})=>{
      const ctx=new OfflineAudioContext(2,rate*seconds,rate)
      if(!bankCache.has(rate)){
        const bank=await loadFlight(ctx)
        if(bank.numberOfChannels!==1||bank.duration<32)throw Error('Incomplete aircraft bank')
        bankCache.set(rate,bank)
      }
      const stage=new Stage(ctx,1,false),air=new Airspace(hill)
      const wing=new FlightMix(stage,bankCache.get(rate))
      const mix=['car','mix','parked','airfield'].includes(test)?new DrivingMix(stage,await decode(ctx,await loadFiles())):null
      const car=new Car('gt').reset(7877.7,5088.7,.378,flat)
      if(test==='airfield'){
        const {stations}=await import('/src/race/airspace.ts')
        const s=stations.ronne
        car.reset(s.x+14,s.z+7,s.heading,flat)
      }
      air.reset(car,2)
      const jet=air.aircraft[0]
      let frameCost=0,maxLoops=0,maxEvents=0
      for(let n=0;n<fps*seconds;n++){
        const at=n/fps,dt=1/fps
        air.cues.length=0
        const direct=test==='pass'||test==='impulse'
        if(direct){
          air.time=at
          for(const f of air.aircraft)f.phase='hangar'
          if(test==='pass'){
            Object.assign(jet,{x:car.x+(at-3)*134,y:39,z:car.z-14,
              vx:134,vy:0,vz:0,power:.91,phase:'combat'})
            if(at>=4.5)air.mode=0
          }else if(!n)air.cues.push({x:car.x+171.5,y:1.15,z:car.z,id:1,time:0,size:1,kind:'tank'})
        }else{
          const parked=['parked','airfield','sentry'].includes(test)
          car.step({steer:parked?0:.05*Math.sin(at*1.14),throttle:!parked&&at>1?1:0,brake:0,handbrake:parked?1:0},flat,dt)
          air.advance(dt,car,test==='airfield'?1:2)
          if(n%Math.round(.7*fps)===0&&air.targets[0]){
            const p={x:car.x+(parked?28:42),y:2.1,z:car.z-(parked?26:54)}
            air.fire(n%(7*fps)===0?'sam':n%(3.5*fps)===0?'tank':'aaa',p,air.targets[0])
          }
          if(mix)mix.frame(at,car,[],{heading:car.heading,view:test==='cockpit'?'cockpit':'chase'})
        }
        if(test!=='car'){
          const begin=performance.now()
          wing.frame(at,air,car,direct?0:car.heading,test==='cockpit')
          frameCost+=performance.now()-begin
          maxLoops=Math.max(maxLoops,wing.voices.size)
          maxEvents=Math.max(maxEvents,wing.sounded.length)
        }
      }
      const audio=await ctx.startRendering()
      const left=audio.getChannelData(0),right=audio.getChannelData(1)
      const db=v=>20*Math.log10(Math.max(.0000001,v))
      const levels=(a,b)=>{
        let l=0,r=0,h=0,peak=0,cross=0,step=0
        const count=Math.floor((b-a)*rate)
        for(let i=Math.round(a*rate);i<Math.round(b*rate);i++){
          const x=left[i],y=right[i]
          l+=x*x;r+=y*y;cross+=x*y
          if(i)step=Math.max(step,Math.abs(left[i]-left[i-1]),Math.abs(right[i]-right[i-1]))
          peak=Math.max(peak,Math.abs(x),Math.abs(y))
        }
        return {rms:db(Math.sqrt((l+r)/(count*2))),peak:db(peak),corr:cross/Math.max(1.e-9,Math.sqrt(l*r)),
          lr:db(Math.sqrt(l/count))-db(Math.sqrt(r/count)),step:db(step)}
      }
      const rms=[]
      for(let i=0;i<seconds*4;i++)rms.push(levels(i*.25,(i+1)*.25).rms)
      const stats={...levels(0,seconds),rmsMax:Math.max(...rms),cost:frameCost/(seconds*fps),maxLoops,maxEvents}
      if(test==='pass'){
        stats.incoming=levels(1.59,2.7).lr
        stats.departing=levels(3.41,4.35).lr
        stats.off=levels(4.83,5.25).peak
      }
      if(test==='impulse'){
        stats.silence=levels(0,.499).peak
        stats.pressure=levels(.52,.81).peak
        stats.side=levels(.52,.81).lr
      }
      const raw=[]
      if(keep){
        const a=new Int16Array(left.length*2)
        for(let i=0;i<left.length;i++){a[i*2]=left[i]*32767;a[i*2+1]=right[i]*32767}
        const b=new Uint8Array(a.buffer)
        for(let i=0;i<b.length;i+=0x6000)raw.push(btoa(String.fromCharCode(...b.subarray(i,i+0x6000))))
      }
      return {stats,raw}
    }
  })
  await page.click('button')
  await page.waitForFunction(()=>window.flying)
  await page.waitForFunction(async()=>await window.live())
  const results={}
  for(const [test,seconds,rate=48000,fps=60] of [
    ['impulse',2],['pass',6,32000,30],['pass',6,44100,120],['pass',6],
    ['battle',19],['cockpit',19],['car',19],['mix',19],['sentry',12],['parked',12],['airfield',12],
  ]){
    const {stats,raw}=await page.evaluate(opts=>window.renderFlight(opts),{test,seconds,rate,fps,keep})
    if(keep){
      const samples=Buffer.from(raw.join(''),'base64'),header=Buffer.alloc(44)
      header.write('RIFF');header.writeUInt32LE(samples.length+36,4);header.write('WAVEfmt ',8)
      header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22)
      header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*4,28);header.writeUInt16LE(4,32)
      header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(samples.length,40)
      await writeFile(out+'/'+test+'-'+rate+'.wav',Buffer.concat([header,samples]))
    }
    results[test]=stats
    console.log(test,rate,fps,JSON.stringify(stats,(_,v)=>typeof v==='number'?+v.toFixed(3):v))
    assert.ok(stats.peak<-.8&&stats.peak>-50&&Number.isFinite(stats.rms))
    assert.ok(stats.maxLoops<=5&&stats.maxEvents<=16)
    if(test==='impulse')assert.ok(stats.silence<-100&&stats.pressure>-40&&stats.side< -8)
    if(test==='pass')assert.ok(stats.incoming>6&&stats.departing< -6&&stats.off< -75)
  }
  assert.ok(results.cockpit.rms+4<results.battle.rms)
  assert.ok(results.battle.rms<results.car.rms-5&&results.battle.rms>results.car.rms-23)
  assert.ok(results.mix.rms-results.car.rms<1.6)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
