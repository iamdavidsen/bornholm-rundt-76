/** CPU-only Web Audio regression and listening bench for the film engines.
 * Run from game/ with node tests/paddock-audio.mjs. --listen prints the
 * temporary directory containing the private, uncompressed stereo renders.
 * --course adds two complete launches on the local race network.
 * --handling adds dry, wet and mixed grip manoeuvres with all ten cars. */
import assert from 'node:assert/strict'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'

const server=await createServer({configFile:false,logLevel:'error',optimizeDeps:{noDiscovery:true},
  server:{hmr:false,watch:null,host:'127.0.0.1',port:0}})
await server.listen()
let browser
try{
  const out=process.argv.includes('--listen')?await mkdtemp(join(tmpdir(),'bornholm-mix-')):undefined
  if(out)console.log(out)
  browser=await chromium.launch({channel:'chromium',headless:true,
    args:['--disable-gpu','--mute-audio','--disable-background-networking']})
  const page=await browser.newPage()
  const faults=[]
  page.on('pageerror',err=>faults.push(err.message))
  page.on('console',m=>{if(m.type()==='error')faults.push(m.text())})
  const url=server.resolvedUrls.local[0]+'power'
  await page.route(url,r=>r.fulfill({contentType:'text/html',
    body:'<!doctype html><link rel="icon" href="data:,"><base href="/"><button>Listen</button>' }))
  await page.goto(url)
  await page.evaluate(async()=>{
    const {DrivingMix,Road}=await import('/src/audio/driving.ts')
    const {Stage,decode,loadFiles,playCue}=await import('/src/audio/voices.ts')
    const {VenueMix,loadVenues}=await import('/src/audio/venues.ts')
    const {GameAudio}=await import('/src/audio/index.ts')
    const {Car}=await import('/src/drive/physics.ts')
    const hz=48000
    const bank=await decode(new OfflineAudioContext(2,128,hz),await loadFiles())
    const site=await loadVenues(new OfflineAudioContext(2,128,hz))
    const models=['gt','rs','rally','wedge','dune','pickup','sprint','muscle','arrow','estate']
    // At 160 km/h the wedge used to ring nearly 11 dB louder on the
    // second harmonic than at its V8 firing rate. Check the actual PCM
    // in both bands, with the road and reflections disconnected.
    const {Motor}=await import('/src/audio/motor.ts')
    const car=new Car('wedge').reset(0,0,0,undefined,160/3.6)
    car.throttle=1
    const ctx=new OfflineAudioContext(2,hz*2,hz)
    const pipe=ctx.createGain(),pair=ctx.createChannelMerger(2)
    const motor=new Motor(car,pipe,bank,0,0,true)
    for(let i=0;i<2;i++){
      const tone=ctx.createBiquadFilter()
      tone.type='bandpass'
      tone.Q.value=24
      tone.frequency.value=car.rpm*8*(i+1)/120
      pipe.connect(tone).connect(pair,0,i)
    }
    pair.connect(ctx.destination)
    for(let frame=0;frame<120;frame++)motor.update(frame/60,car,0,false)
    const pcm=await ctx.startRendering()
    const power=ch=>pcm.getChannelData(ch).subarray(hz/2).reduce((sum,x)=>sum+x*x,0)
    const octave=10*Math.log10(power(1)/power(0))
    if(!(octave> -4&&octave<4))throw Error('Wedge octave imbalance '+octave+' dB')

    // Same crank phases on both sides of the bulkhead. Separate the body
    // vibration from the sustained upper orders, then open the throttle
    // to check the brief induction bite still reaches the driver's seat.
    for(const model of models){
      const ctx=new OfflineAudioContext(6,hz*1.5,hz),pair=ctx.createChannelMerger(6)
      const car=new Car(model).reset(0,0,0,undefined,160/3.6)
      car.rpm=car.spec.redline*.84
      pair.connect(ctx.destination)
      const engines=[0,1].map(i=>{
        const bus=ctx.createGain()
        const low=ctx.createBiquadFilter(),mid=ctx.createBiquadFilter(),top=ctx.createBiquadFilter()
        low.frequency.value=140
        low.Q.value=-3
        mid.type='bandpass'
        mid.frequency.value=920
        mid.Q.value=3
        top.type='highpass'
        top.frequency.value=3450
        top.Q.value=-3
        bus.connect(low).connect(pair,0,i)
        bus.connect(mid).connect(pair,0,2+i)
        bus.connect(top).connect(pair,0,4+i)
        return new Motor(car,bus,bank,0,0,true)
      })
      for(let frame=0;frame<90;frame++){
        car.throttle=frame<18?0:1
        engines[0].update(frame/60,car,0,false)
        engines[1].update(frame/60,car,0,true)
      }
      const data=await ctx.startRendering()
      function difference(channel,from,to){
        const energy=i=>data.getChannelData(i).subarray(hz*from,hz*to).reduce((sum,x)=>sum+x*x,0)
        return 10*Math.log10(energy(channel+1)/energy(channel))
      }
      const low=difference(0,.8,1.5),mid=difference(2,.8,1.5),top=difference(4,.8,1.5)
      const attack=difference(2,.34,.43)
      if(!(low> -2 && low<2 && mid<low-.75 && mid> -8 && top> -8 && attack>mid))
        throw Error(model+' cockpit dB '+JSON.stringify({low,mid,top,attack}))
    }

    // Keep the town flag, car and asphalt identical. Listen first across
    // an apron, then beside one wall and between a pair of houses.
    const {Obstacles}=await import('/src/world/obstacles.ts')
    window.street=async view=>{
      async function pass(walls,heading=0,channels=2,tripod=false){
        const ctx=new OfflineAudioContext(channels,hz*1.6,hz)
        const mix=new DrivingMix(new Stage(ctx,.84,false),bank)
        const solids=new Obstacles()
        if(walls)solids.add('building',106,0,100,2,80,0,5)
        if(walls===2)solids.add('building',94,0,100,2,80,0,5)
        mix.roadside.set({boards:[],posts:[]},solids)
        const speed=100/3.6,car=new Car().reset(100,122,0,undefined,speed)
        car.throttle=1
        for(let i=0;i<96;i++){
          const at=i/60
          car.z=122-at*speed
          if(view==='trackside')mix.replay(at,car,[],{
            x:car.x,y:1,z:car.z,vx:0,vz:-speed,heading,tripod,tripodHeading:0
          },1,i===0)
          else mix.frame(at,car,[],{view,town:.9,heading})
        }
        const data=await ctx.startRendering()
        const l=data.getChannelData(0),r=channels===2?data.getChannelData(1):l
        let mid=0,side=0,left=0,right=0
        for(let i=hz*.4;i<l.length;i++){
          mid+=(l[i]+r[i])**2
          side+=(l[i]-r[i])**2
          left+=l[i]**2
          right+=r[i]**2
        }
        return {mid,side,pan:10*Math.log10(right/left)}
      }
      const open=await pass(0),street=await pass(2),mono=await pass(2,0,1)
      const front=await pass(1),rear=await pass(1,Math.PI)
      const fixed=view==='trackside'?await pass(1,Math.PI,2,true):front
      return {width:10*Math.log10(street.side/street.mid*open.mid/open.side),
        fold:10*Math.log10(mono.mid/street.mid),balance:front.pan-rear.pan,
        locked:fixed.pan-front.pan,correlation:(street.mid-street.side)/(street.mid+street.side)}
    }
    document.querySelector('button').onclick=()=>{
      window.unlocked=(async()=>{
        const request=window.fetch,files=[]
        const game=new GameAudio(),fallback=new GameAudio()
        const car=new Car().reset(1200,8000,0)
        const mic={x:car.x,y:2,z:car.z,vx:0,vz:0,heading:0}
        let pcmOnly=false
        window.fetch=(url,...options)=>{
          const name=String(url).split('/').pop()
          files.push(name)
          if(pcmOnly){
            if(name.endsWith('.ogg'))return Promise.reject(Error('Opus unavailable'))
            if(name==='island.flac')return Promise.resolve(new Response(null,{status:404}))
            // Successful fetch but unreadable data exercises the decoder fallback.
            if(name==='paddock.flac')return Promise.resolve(new Response('unreadable'))
          }
          return request(url,...options)
        }
        try {
          game.setMuted(true)
          await game.resume()
          await game.preload()
          game.cue('rewind')
          game.setVolume(0)
          game.setMuted(false)
          await game.resume()
          if(files.length)throw Error('Muted startup fetched audio')
          game.setVolume(.55)
          await game.resume()
          game.update(car)
          game.replay(car,[],mic,1,true)
          if(!game.mix?.driver||files.includes('venues.ogg'))throw Error('Unexpected field during replay')
          car.reset(429,5590,0)
          game.venuesAfter=0
          for(let i=0;i<20;i++)game.update(car)
          for(let i=0;i<200&&!game.venues;i++)await new Promise(r=>setTimeout(r,15))
          game.update(car)
          if(!game.venues?.active.length)throw Error('Harbour did not start')
          game.replay(car,[],mic,1,true)
          if(game.venues.busy||game.venues.active.length)throw Error('Stale harbour during replay')
          game.dispose()
          pcmOnly=true
          await fallback.resume()
          fallback.update(car)
          if(!fallback.mix?.driver||fallback.venues)throw Error('PCM-only playback failed')
          return files
        } finally {
          window.fetch=request
          game.dispose()
          fallback.dispose()
        }
      })()
    }
    const bytes=buffer=>{
      const pcm=new Uint8Array(buffer.length*4+44)
      const view=new DataView(pcm.buffer)
      const code=(i,s)=>pcm.set(new TextEncoder().encode(s),i)
      const short=(i,v)=>view.setUint16(i,v,true),word=(i,v)=>view.setUint32(i,v,true)
      code(0,'RIFF');word(4,pcm.length-8);code(8,'WAVEfmt ')
      word(16,16);short(20,1);short(22,2);word(24,hz);word(28,hz*4)
      short(32,4);short(34,16);code(36,'data');word(40,pcm.length-44)
      for(let k=0;k<2;k++){
        const x=buffer.getChannelData(k)
        for(let i=0;i<buffer.length;i++)view.setInt16(44+4*i+2*k,Math.round(32767*x[i]),true)
      }
      let raw=''
      for(let i=0;i<pcm.length;i+=0x6000)raw+=btoa(String.fromCharCode(...pcm.subarray(i,i+0x6000)))
      return raw
    }

    window.visit=async({test,save})=>{
      const reel=test.startsWith('cue'),race=['race','solo','restart'].includes(test)
      const ctx=new OfflineAudioContext(2,Math.round(hz*(reel?.85:8)),hz)
      const stage=new Stage(ctx,1,reel),mix=new VenueMix(stage,site)
      const car=new Car('gt')
      const start={x:1200,z:8000,width:9,s:0},gate={...start,z:7880,s:120,lap:1,finish:true,heading:0}
      const session={event:{field:test==='solo'?1:6,line:[start,gate],lapLength:120},
        player:{s:10,next:0},gate,grid:true,elapsed:-2.7}
      const triggered=[]
      const play=mix.play.bind(mix)
      mix.play=(at,place,...rest)=>{triggered.push(place.clip);play(at,place,...rest)}
      if(reel){
        if(test==='cue-muted')stage.output.gain.value=0
        playCue(stage.ui,test==='cue-fallback'?undefined:bank,'rewind',.04)
      }else if(test==='restart'){
        car.reset(start.x,start.z-10,0)
        // Repeated paused frames, frequent recoveries and a restart into
        // a new Session cannot retrigger the same camera wind.
        for(let i=0;i<60;i++){
          if(i%6===3)mix.clear(i/60)
          mix.frame(i/60,car,{race:session})
        }
        mix.frame(1.1,car,{race:{...session}})
      }else for(let i=0;i<8*60;i++){
        const t=i/60
        if(race){
          const v=28,s=10+v*Math.max(0,t-3)
          car.reset(start.x,start.z-s,0,undefined,t<3?0:v)
          session.elapsed=t-3;session.grid=t<3;session.player.s=s
          mix.frame(t,car,{race:session})
        }else{
          const [x,z]=test==='mast'?[7928,4990]:test==='bell'||test==='dark'?[4934,3781]:
            test==='empty'?[1000,7890]:[429,5590]
          car.reset(x,z,test==='left'?Math.PI:0)
          mix.frame(t,car,{view:test==='cockpit'?'cockpit':'chase',night:test==='dark'?1:0})
        }
      }
      const pcm=await ctx.startRendering()
      const avg=(ch,from=0,to=pcm.duration)=>{
        const x=pcm.getChannelData(ch)
        let energy=0
        for(let i=Math.round(from*hz);i<Math.round(to*hz);i++)energy+=x[i]*x[i]
        return energy/((to-from)*hz)
      }
      const db=v=>+(10*Math.log10(v+1e-14)).toFixed(2)
      let peak=0
      for(let ch=0;ch<2;ch++)for(const a of pcm.getChannelData(ch))peak=Math.max(peak,Math.abs(a))
      const l=avg(0),r=avg(1)
      return {audio:save?bytes(pcm):null,events:triggered.join(' '),
        db:db((l+r)*.5),peak:db(peak*peak),left:+(db(l)-db(r)).toFixed(2),
        head:db(avg(0,0,.105)),end:db(avg(1,pcm.duration-.20))}
    }

    let circuit
    window.course=async({id,save})=>{
      // Only race and terrain data. No scene, canvas or rendering backend.
      const {Session}=await import('/src/race/session.ts')
      const {makeEvents}=await import('/src/race/events.ts')
      const {Driver}=await import('/src/race/ai.ts')
      const {Island}=await import('/src/world/terrain.ts')
      const {Network}=await import('/src/world/network.ts')
      const {Career}=await import('/src/profile.ts')
      const {Obstacles}=await import('/src/world/obstacles.ts')
      const {Airspace}=await import('/src/race/airspace.ts')
      const {FlightMix,loadFlight}=await import('/src/audio/flight.ts')
      const duration=16
      const ctx=new OfflineAudioContext(2,hz*duration,hz)
      const [island,roads,sky]=circuit??=await Promise.all([Island.load(),Network.load(),loadFlight(ctx)])
      const event=makeEvents(roads).find(e=>e.id===id)
      const career=new Career({getItem:()=>null,setItem:()=>{}})
      const track=new Session(event,career,island,new Obstacles())
      const player=track.player,car=player.car
      const ai=new Driver(event.line,track.entrants.indexOf(player),.79,island.ground)
      const stage=new Stage(ctx,1,false),mix=new DrivingMix(stage,bank)
      const places=new VenueMix(stage,site),wing=new FlightMix(stage,sky),air=new Airspace(island)
      air.reset(car,2)
      const cues=[],signals=[]
      const start=places.play.bind(places)
      places.play=(t,p,...args)=>{cues.push(p.clip);start(t,p,...args)}
      for(let i=0;i<120*duration;i++){
        const t=i/120
        track.tick(track.grid?{throttle:t>1.82?.94:.12,brake:0,steer:0,handbrake:0}
          :ai.update(car,player.s,track.cars,player.s,1/120))
        for(const kind of track.signals.splice(0)){
          signals.push(kind)
          playCue(stage.ui,bank,kind,t)
        }
        if(i%2)continue
        const o={race:track,view:t>10?'cockpit':'chase',town:island.land(car.x,car.z)==='town'}
        mix.frame(t,car,track.cars,o)
        places.frame(t,car,o)
        air.cues.length=0
        air.advance(1/60,car,2)
        wing.frame(t,air,car,car.heading,o.view==='cockpit')
      }
      const data=await ctx.startRendering()
      let total=0,peak=0
      for(let i=0;i<2;i++)for(const a of data.getChannelData(i)){
        total+=a*a
        peak=Math.max(peak,Math.abs(a))
      }
      return {audio:save?bytes(data):null,field:event.field,metres:Math.round(player.s),
        db:+(10*Math.log10(total/(duration*hz*2))).toFixed(2),peak:+(20*Math.log10(peak)).toFixed(2),
        cues,signals}
    }

    window.measure=async({test,model,fps,save})=>{
      const pull=test==='pull',pack=test==='pack',wind=test==='wind',hold=test==='hold'
      const slide=test==='slide'||test==='rain'||test==='grip'
      const seconds=pull?16:slide?8:6
      const ctx=new OfflineAudioContext(2,seconds*hz,hz)
      const stage=new Stage(ctx,1,false)
      const loops=[]
      let shots=0,commands=0
      const move=AudioParam.prototype.setTargetAtTime
      AudioParam.prototype.setTargetAtTime=function(...args){commands++;return move.apply(this,args)}
      const source=ctx.createBufferSource.bind(ctx)
      ctx.createBufferSource=()=>{
        const node=source(),entry={first:0,end:Infinity}
        const start=node.start.bind(node),stop=node.stop.bind(node)
        node.start=(at,...args)=>{
          if(node.loop){entry.first=at;loops.push(entry)}
          else shots++
          return start(at,...args)
        }
        node.stop=at=>{entry.end=at;return stop(at)}
        return node
      }
      const road=wind||test==='grip'?new Road(stage,bank,0):undefined
      const mix=new DrivingMix(stage,bank)
      const flat=()=>({height:0,surface:'asphalt'})
      const ground=test==='rain'?()=>({height:0,surface:'asphalt',damp:1,rain:.45}):flat
      const player=new Car(model).reset(0,0,0,ground,pull?0:slide?29:54)
      const others=pack||hold?Array.from({length:19},(_,i)=>
        new Car(models[(i+1)%models.length]).reset(i%2?-1.9:1.9,(i-1)*3.94,0,flat,54)):[]
      const values=[],dt=1/fps
      const before=performance.now()
      for(let n=0;n<fps*seconds;n++){
        const at=n/fps
        if(slide){
          const steer=at<.65?0:at<1.6?.46:at<2.8?.94:at<4.2?-.67:at<6?.93:0
          const throttle=at<1.3?.5:at<2.5?.24:at<6.87?1:0
          const handbrake=at>1.92&&at<2.7
          for(let i=0;i<120/fps;i++)player.step({steer,throttle,brake:at>7.23?.93:0,handbrake},ground,1/120)
        }else if(pull){
          const throttle=at<.6||at>8.3&&at<9.5||at>11.1?0:1
          for(let i=0;i<120/fps;i++)player.step({steer:0,throttle,brake:at<11.85?0:.89,handbrake:0},flat,1/120)
        }else{
          let i=0
          for(const car of [player,...others]){
            car.rpm=car.spec.redline*(hold?.725:.665+.23*Math.sin(at*(5+i*.06)+i))
            car.throttle=hold||wind?1:Math.sin(4*at+i)<-.43?0:1
            car.z-=dt*car.speed;car.gear=4;i++
          }
          player.tow=at>2&&at<4?.9:0
        }
        const then=performance.now()
        if(road)road.update(at,player,'chase',0,0,0,0)
        else mix.frame(at,player,others,test==='rain'?{wet:1,rain:.45}:undefined)
        values.push(performance.now()-then)
      }
      const mixMs=performance.now()-before
      AudioParam.prototype.setTargetAtTime=move
      const start=performance.now()
      const data=await ctx.startRendering()
      const renderMs=performance.now()-start
      let total=0,peak=0,jump=0
      const energy=[0,0,0]
      for(let ch=0;ch<2;ch++){
        const x=data.getChannelData(ch)
        for(let i=0;i<x.length;i++){
          if(!Number.isFinite(x[i]))throw Error('Non-finite PCM')
          total+=x[i]*x[i]
          peak=Math.max(peak,Math.abs(x[i]))
          if(i)jump=Math.max(jump,Math.abs(x[i]-x[i-1]))
          const t=i/hz
          if(t<6&&t%2>.65&&t%2<1.95)energy[Math.floor(t/2)]+=x[i]*x[i]
        }
      }
      const db=v=>+(10*Math.log10(v+1e-14)).toFixed(2)
      const life=loops.reduce((a,b)=>a+Math.max(0,Math.min(seconds,b.end)-b.first),0)
      return {audio:save?bytes(data):null,voices:+(life/seconds).toFixed(1),starts:loops.length,shots,
        commands:Math.round(commands/(seconds*fps)),p95:+values.sort((a,b)=>a-b)[Math.floor(values.length*.95)].toFixed(2),
        mixMs:Math.round(mixMs),renderMs:Math.round(renderMs),db:db(total/(seconds*hz*2)),
        peak:db(peak*peak),jump:db(jump*jump),tow:db(energy[1]/Math.sqrt(energy[0]*energy[2]))}
    }
  })
  await page.click('button')
  const files=await page.evaluate(()=>window.unlocked)
  assert.deepEqual(files,['paddock.flac','island.flac','rain.ogg','venues.ogg',
    'paddock.flac','island.flac','rain.ogg','island.wav','paddock.wav'])
  for(const view of ['chase','cockpit','trackside']){
    const result=await page.evaluate(name=>window.street(name),view)
    assert.ok(result.width>3&&result.correlation>.25,view)
    assert.ok(Math.abs(result.fold)<.1,view)
    assert.ok(result.balance>.65&&Math.abs(result.locked)<.05,view)
  }
  if(process.argv.includes('--course'))for(const id of ['harbour','rundt']){
    const {audio,...r}=await page.evaluate(opts=>window.course(opts),{id,save:!!out})
    if(audio)await writeFile(join(out,id+'.wav'),Buffer.from(audio,'base64'))
    console.log(id,JSON.stringify(r))
    assert.ok(r.metres>150&&r.db> -32&&r.peak< -1.05)
    assert.deepEqual(r.signals.slice(0,4),['count','count','count','go'])
    for(const cue of ['pennant','winder','banner'])assert.equal(r.cues.filter(c=>c===cue).length,1)
  }
  const places={}
  for(const test of ['right','left','cockpit','bell','dark','empty','mast','race','solo','restart',
      'cue','cue-muted','cue-fallback']){
    const {audio,...stat}=await page.evaluate(opts=>window.visit(opts),{test,save:!!out})
    if(audio)await writeFile(join(out,test+'.wav'),Buffer.from(audio,'base64'))
    places[test]=stat
  }
  console.table(places)
  assert.ok(places.right.left< -9&&places.left.left>9)
  assert.ok(places.right.db-places.cockpit.db>4.5)
  assert.ok(places.bell.head< -90&&places.bell.peak> -30)
  assert.equal(places.mast.events,'mast')
  assert.equal(places.race.events,'pennant winder banner stripe reflex')
  assert.equal(places.restart.events,'pennant winder')
  for(const test of ['dark','empty','solo','cue-muted'])assert.ok(places[test].peak< -95,test)
  for(const test of ['cue','cue-fallback']){
    assert.ok(places[test].peak> -35&&places[test].peak< -4,test)
    assert.ok(places[test].end< -90,test)
  }
  const results={},models=['gt','rs','rally','wedge','dune','pickup','sprint','muscle','arrow','estate']
  const runs=['hold-gt','pack-gt','wind-gt',...models.map(n=>'pull-'+n),'pull-gt-30','pull-gt-120']
  if(process.argv.includes('--handling'))runs.push(...models.map(n=>'slide-'+n),
    'grip-gt','grip-pickup','grip-arrow','grip-sprint','slide-gt-30','slide-gt-120','rain-estate','rain-gt')
  for(const name of runs){
    const [test,model,fps]=name.split('-')
    const {audio,...stat}=await page.evaluate(opts=>window.measure(opts),{test,model,fps:+fps||60,save:!!out})
    if(audio)await writeFile(join(out,name+'.wav'),Buffer.from(audio,'base64'))
    results[name]=stat
  }
  console.table(results)
  assert.deepEqual(faults,[])
  for(const [name,r] of Object.entries(results)){
    assert.ok(r.db> -38&&r.db< -11,name)
    assert.ok(r.peak< -1.05,name)
  }
  assert.ok(Math.abs(results['pull-gt-30'].db-results['pull-gt-120'].db)<1.2)
  if(results['slide-gt'])assert.ok(Math.abs(results['slide-gt-30'].db-results['slide-gt-120'].db)<1.2)
  assert.ok(results['hold-gt'].voices<=24&&results['pack-gt'].voices<34)
  assert.ok(results['wind-gt'].tow< -2&&results['wind-gt'].tow> -5)
} finally {
  await browser?.close()
  await server.close()
}
