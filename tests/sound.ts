import { WiperClock } from '../src/render/wipers'
import { GameAudio } from '../src/audio'
import { decode, loadFiles, Stage, playCue, type Cue } from '../src/audio/voices'
import { DrivingMix } from '../src/audio/driving'
import { Car, type Body, type Ground, type Surface } from '../src/drive/physics'
import { makeEvents } from '../src/race/events'
import { Driver } from '../src/race/ai'
import { Session } from '../src/race/session'
import { Career, cameraNames } from '../src/profile'
import { Island } from '../src/world/terrain'
import { Network } from '../src/world/network'
import { Obstacles } from '../src/world/obstacles'

const game = new GameAudio()
const ready = game.preload()
const liveDriver = new Car()
const flat: Ground = () => ({ height: 0, surface: 'asphalt' })
const types: Body[] = ['gt','rs','rally','wedge']

function grid() {
  const others: Car[] = []
  for (let i=0;i<19;i++) {
    others.push(new Car(types[(i+1)%4]).reset(i%2 ? -2.17 : 2.17, (i-8)*4.66, 0, flat, 17.5))
  }
  return others
}

const traffic = grid()
let unlocked = false
document.querySelector('button')!.addEventListener('click', async () => {
  await game.resume()
  game.cue('confirm')
  unlocked = true
})

async function live() {
  await ready
  if (!unlocked) throw Error('Unlock first')
  const times = []
  for (let i=0; i<114; i++) {
    if (i===36) game.setMuted(true)
    if (i===42) game.setMuted(false)
    if (i===51) game.setPaused(true)
    if (i===57) { game.cue('count'); game.setPaused(false) }
    if (i===76) game.setVolume(.38)
    if (i===91) {
      await game.resume()
      game.setVolume(.94)
    }
    for (const car of [liveDriver,...traffic]) {
      car.step({throttle:1,brake:0,steer:0,handbrake:false},flat,1/60)
    }
    const start = performance.now()
    game.update(liveDriver,traffic,{view:i<82?'chase':'cockpit', wet:.12, coast:.8})
    times.push(performance.now()-start)
    await new Promise(requestAnimationFrame)
  }
  game.dispose()
  const sorted = times.sort((a,b)=>a-b)
  return [sorted[57],sorted[108],sorted[113]]
}

async function controls() {
  const rate=48000, ctx=new OfflineAudioContext(2,rate*2.7,rate)
  const stage=new Stage(ctx,1,false)
  const motor=ctx.createOscillator(),quiet=ctx.createGain()
  quiet.gain.value=.066
  motor.connect(quiet); quiet.connect(stage.world)
  motor.start(0)
  const events:[number,()=>void][]=[
    [.31,()=>stage.pause(true)],
    [.63,()=>playCue(stage.ui,undefined,'count',ctx.currentTime)],
    [.94,()=>stage.pause(false)],
    [1.32,()=>stage.volume(0)],
    [1.53,()=>playCue(stage.ui,undefined,'count',ctx.currentTime)],
    [1.87,()=>stage.volume(.5)],
    [2.26,()=>stage.volume(1)]
  ]
  const stops=events.map(([at,apply])=>ctx.suspend(at).then(async()=>{apply(); await ctx.resume()}))
  const data=(await ctx.startRendering()).getChannelData(0)
  await Promise.all(stops)
  const rms=(a:number,b:number)=>{
    const x=data.subarray(Math.round(a*rate),Math.round(b*rate))
    return Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)
  }
  const paused=rms(.50,.59),ui=rms(.644,.694),muted=rms(1.47,1.72)
  const back=rms(1.21,1.29), full=rms(2.42,2.61), half=rms(2.02,2.19)
  if(paused>.00001 || muted>.00001 || ui<.01 || back<.01 || Math.abs(half/full-.5)>.02)
    throw Error('Gain automation did not produce the expected levels')
  return {paused,ui,muted,back,half,full}
}

function asWav(buf: AudioBuffer) {
  const raw = new Uint8Array(44 + buf.length*4)
  const view = new DataView(raw.buffer)
  const code = (i: number,s:string) => raw.set(new TextEncoder().encode(s),i)
  const word = (i:number,v:number) => view.setUint16(i,v,true)
  const uint = (i:number,v:number) => view.setUint32(i,v,true)
  code(0,'RIFF')
  uint(4,raw.byteLength-8)
  code(8,'WAVEfmt ')
  uint(16,16); word(20,1); word(22,2); uint(24,buf.sampleRate)
  uint(28,buf.sampleRate*4); word(32,4); word(34,16)
  code(36,'data')
  uint(40,buf.length*4)
  let peak=0
  for(let ch=0;ch<2;ch++) {
    const data=buf.getChannelData(ch)
    for(let i=0;i<data.length;i++) {
      if(!Number.isFinite(data[i])) throw Error('Non-finite audio at '+i)
      peak=Math.max(peak,Math.abs(data[i]))
      view.setInt16(44+i*4+2*ch,Math.round(data[i]*32767),true)
    }
  }
  if(peak < .05 || peak > .94) throw Error('Master peak '+peak)
  let result=''
  for(let i=0;i<raw.length;i+=0x6000) result+=btoa(String.fromCharCode(...raw.subarray(i,i+0x6000)))
  return result
}

async function render(model: Body, test: string, rate=48000, fps=60) {
  const length: Record<string,number> = {drive:24,road:18,pass:11,field:11,idle:9,cues:8,hold:13,grip:16,rain:24,shower:26,timber:6,boulder:6}
  const seconds=length[test] ?? 12
  const ctx = new OfflineAudioContext(2,rate*seconds,rate)
  const banks = await decode(ctx,await loadFiles())
  const stage = new Stage(ctx,1,false)
  if((test==='rain'||test==='shower') && (!banks[2]||banks[2].duration<54.1||banks[2].numberOfChannels!==2))
    throw Error('Rain bank missing, truncated or mono')
  const mix = new DrivingMix(stage,banks)
  const car = new Car(model)
  const other = new Car('rs').reset(-4,110,0,flat,51)
  const crossing = new Car('wedge').reset(4,342,0,flat,46)
  const rush = [other,crossing]
  const contenders = grid()
  const targets = new Obstacles()
  const wipers = new WiperClock()
  let surface: Surface = 'asphalt'
  let gear=1
  const start = performance.now()
  const log: string[] = []
  for(let frame=0;frame<seconds*fps;frame++) {
    const at = frame/fps
    if(test==='cues') {
      const cues: Cue[] = ['click','back','error','confirm','count','count','count','go','gate','gate','finish','photo','return']
      const k=frame/Math.floor(fps*.638)
      if(Number.isInteger(k) && k<cues.length) playCue(stage.ui,banks,cues[k],at)
      continue
    }
    let cars: Car[] = [], coast = at<6 ? .76 : .27, wet=0, town=0, rain=0, wind=0
    let view='chase'
    if(test==='drive'||test==='field') {
      const v = test==='field'
      const pedal = (at>.89 && (v || at<14.2)) || at>20 ? 1:0
      car.step({steer:0,throttle:pedal,brake:at>15.5&&at<20 ? .91:0,handbrake:false},flat,1/fps)
      if(v) {
        cars=contenders
        for(let i=0;i<cars.length;i++) {
          const rival=cars[i]
          rival.step({steer:0,throttle:(i%4)*.21,brake:0,handbrake:false},flat,1/fps)
        }
      }
      if(at>8&&at<14) view='cockpit'
      if(at>14&&at<18) town=1
    }
    if(test==='rain'||test==='shower') {
      coast=0
      const parked=test==='shower'
      const pedal=!parked && at>=10 && at<16
      wet=at<22?1:0
      rain=at<8?.54:at<18?1:0
      wind=at<8?.57:at<18?1:.22
      view=at>=5 && at<15?'cockpit':at>=15 && at<17?'bonnet':'chase'
      car.step({steer:0,throttle:pedal?1:0,brake:(!parked && at>=17 && car.forwardSpeed>.55)?1:0,handbrake:false},
        ()=>({height:0,surface:'asphalt',damp:wet,rain}),1/fps)
    }
    if(test==='timber'||test==='boulder'){
      const tree=test==='timber'
      if(!frame)car.reset(0,0,0,flat,22)
      // Contact is scheduled by the advancing car, including a second
      // off-centre strike heard from inside the cockpit.
      if(frame===fps||frame===3.5*fps){
        const x=car.x+Math.sin(car.heading)*5+(frame===fps?-.51:.51)
        const z=car.z-Math.cos(car.heading)*5
        const shape=targets.add(tree?'tree':'rock',x,-.15,z,tree?.48:1.04,0,0,tree?6.1:1.18)
        shape.asset=tree?{x,y:-.09,z,index:2,yaw:0,scale:.84,warmth:.4}
                        :{x,y:-.1,z,index:3,yaw:0,w:.42,d:.76,h:.91,tint:0}
      }
      for(let t=0;t<2;t++){
        const step=.5/fps
        car.step({steer:0,brake:0,throttle:.3,handbrake:0},()=>({height:0,surface:'grass'}),step)
        targets.tick(step)
        targets.solve(car)
      }
      if(at>2.9)view='cockpit'
      if(frame===seconds*fps-1&&targets.breakables.down.length!==2)throw Error('Missing contact')
    }
    if(test==='road') {
      if(frame===0)car.reset(0,0,0,flat,27)
      wet=at>3.1&&at<6.2 ? 1 : 0
      surface=at<6.2 ? 'asphalt':at<10 ? 'gravel':at<11.2 ? 'grass':at<12.5?'sand': 'asphalt'
      car.step({steer:.12,throttle:.47,brake:0,handbrake:false},()=>({height:0,surface}),1/fps)
      const slip = Math.max(0,1-Math.abs(at-2)/1.15,1-Math.abs(at-5.3)/.93,1-Math.abs(at-8)/1.1)
      car.skid=slip
      car.wheels.forEach((w,i)=>w.slip=slip*(i<2?.1:1))
      if(at>13.3&&at<14.1) car.grounded=false
      if(frame===Math.round(14.1*fps)) car.landing=7.6
      if(frame===Math.round(15.74*fps))car.impact=16
    }
    if(test==='pass') {
      cars=rush
      for(const driver of cars) driver.step({steer:0,throttle:.72,brake:0,handbrake:false},flat,1/fps)
    }
    if(test==='grip') {
      if(frame===0)car.reset(0,0,0,flat,31)
      const steer = at<1 ? 0 : at<4 ? .88 : at<7 ? -.64 : at<10 ? .05 : -.85
      const handbrake = at>2 && at<3.12 || at>11 && at<12
      car.step({steer,handbrake,throttle:at>13 ? .1 : .98,brake:at>13 ? .89 : 0},flat,1/fps)
      view=at>7?'cockpit':'chase'
    }
    if(test==='idle') {
      if(at>4.5) view='cockpit'
    }
    if(test==='hold') {
      car.rpm = at<6 ? 1230 + 6820*at/6 : at<9 ? car.spec.redline : 5960
      car.rpm = Math.min(car.rpm,car.spec.redline)
      car.throttle = at < 10.1 ? 1 : 0
    }
    if(car.gear!==gear) { gear=car.gear; log.push(at.toFixed(2)+'s '+gear) }
    wipers.update(1/fps,rain,car.speed)
    mix.frame(at,car,cars,{heading:car.heading,view,wet,town,coast,rain,wind,wiperPhase:wipers.phase,strikes:targets.breakables.active})
  }
  mix.clear(seconds-.17)
  const queued = performance.now()
  const result = await ctx.startRendering()
  const rendered = performance.now()
  const peak=Math.max(...[0,1].map(i=>result.getChannelData(i).reduce((a,v)=>Math.max(a,Math.abs(v)),0)))
  console.log(model,test,rate,Math.round(queued-start)+'ms queue',Math.round(rendered-queued)+'ms mix',
              'peak',peak.toFixed(3),'shifts',log.join(','))
  return asWav(result)
}

/** Audition car handling, wheel contact and changing field order on actual courses. */
async function route(model: Body, test: string, rate: number) {
  const [map,island]=await Promise.all([Network.load(),Island.load()])
  const race=makeEvents(map).find(e=>e.id===test)!
  const duration=31
  const ctx=new OfflineAudioContext(2,rate*duration,rate)
  const banks=await decode(ctx,await loadFiles())
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  career.data.current=types.indexOf(model)
  const stage=new Stage(ctx,career.options.volume,false)
  const mix=new DrivingMix(stage,banks)
  const {surveyRoadside}=await import('../src/render/roadside')
  const objects=new Obstacles()
  mix.roadside.set(surveyRoadside(island,map,objects))
  const session=new Session(race,career,island,objects)
  const player=session.player, hero=player.car
  const drive=new Driver(race.line,session.entrants.indexOf(player),.72,island.ground)
  let shifts=0, maxSpeed=0, hit=0, maxSlip=0
  const cues:string[]=[]
  const tic=performance.now()
  for(let n=0;n<duration*120;n++) {
    const clock=n/120
    const old=hero.gear
    const input=session.grid ? {throttle:clock>1.82 ? .94 : .12,brake:0,steer:0,handbrake:0}
      : drive.update(hero,player.s,session.cars,player.s,1/120)
    session.tick(input)
    for (const event of session.signals.splice(0)) {
      playCue(stage.ui,banks,event,clock)
      cues.push(clock.toFixed(2)+' '+event)
    }
    if(hero.gear!==old) shifts++
    maxSpeed=Math.max(hero.speed,maxSpeed)
    hit=Math.max(hero.impact,hit)
    maxSlip=Math.max(hero.skid,maxSlip)
    if(n%2===0) mix.frame(clock,hero,session.cars,{
      coast:test==='harbour' || test==='rundt',
      town:island.land(hero.x,hero.z)==='town',
      view:cameraNames[Math.floor(clock/7.9)]
    })
  }
  mix.clear(duration-.16)
  const queued=performance.now()
  const answer=await ctx.startRendering()
  console.log(test,race.field,'cars',Math.round(player.s)+' m',shifts,'shifts',cues.join(', '),
    Math.round(maxSpeed*3.6)+' km/h','slip',maxSlip.toFixed(2),'hit',hit.toFixed(2),
    Math.round(queued-tic)+'ms sim',Math.round(performance.now()-queued)+'ms mix')
  return asWav(answer)
}

Object.assign(window, {audioTest:{render,route,live,controls,isLive:()=>unlocked}})
