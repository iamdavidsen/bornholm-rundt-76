import {Game} from './game'
import {Cruise} from './race/cruise'
import {readExhibition} from './race/exhibitions'
import {readRace} from './race/invitation'
import {prepareAir} from './render/airshow'
import {Island} from './world/terrain'
import {Network} from './world/network'
import {Career} from './profile'
import {GameAudio} from './audio'
import {loadVehicle,prepareArrival} from './render/vehicles'
import {createStage} from './render/stage'
import {el} from './ui/elements'

let fail=false
let loaded=0
function failed(error:unknown){
  if(fail)return
  fail=true
  console.error(error)
  const splash=el('loading')
  splash.hidden=false
  splash.classList.remove('ready')
  el('bootissue').hidden=false
  el('status').textContent='Unable to start'
  el('percent').hidden=true
  const reason=error instanceof Error?error.message:String(error)
  const webgl=new URLSearchParams(location.search).has('webgl')
  el('issue').textContent='The island could not be drawn. Check that hardware acceleration is enabled. '+reason.slice(0,188)
  const compat=el('compat') as HTMLAnchorElement
  // A change of renderer should reopen the same race invitation. Retrying
  // a URL with an unchanged fragment also needs a full document reload.
  const hash=location.hash==='#invasion'||readExhibition(location.hash)||readRace(location.hash)?location.hash:''
  const retry=el('retry') as HTMLAnchorElement
  retry.href=(webgl?'?webgl':'./')+hash
  retry.onclick=e=>{
    if(retry.pathname===location.pathname&&retry.search===location.search){e.preventDefault();location.reload()}
  }
  compat.href=(webgl?'./':'?webgl')+hash
  if(webgl)compat.textContent='Try WebGPU'
}
const frame=()=>new Promise(requestAnimationFrame)
async function boot(){
  const battle=location.hash==='#invasion'
  // Load the extra module alongside the island only for a direct battle
  // link. OpenBattle will surface a failed import through the usual UI.
  if(battle)void import('./front/director').catch(()=>{})
  let observer:PerformanceObserver|undefined
  let phase=0
  let last=-1
  const report=(title:string,n:number)=>{
    if(fail)return
    phase=n
    const pct=n>=85?n:Math.min(83,Math.max(last,n,Math.floor(loaded/1e6)))
    if(n>=85)observer?.disconnect()
    const label=loaded>2000000&&n<85?title+'  ·  '+Math.floor(loaded/1e6)+' MB':title
    el('status').textContent=label
    if(pct!==last){
      el('meter').style.strokeDashoffset=String(100-pct)
      el('percent').textContent=pct+'%'
      last=pct
    }
  }
  // HTTP length, disk cache and compression differ by host. Show completed
  // resource bytes on slow first visits. Only the game can mark itself ready.
  if(typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes?.includes('resource')){
    observer=new PerformanceObserver(entries=>{
      if(fail||phase>=85){observer?.disconnect();return}
      for(const row of entries.getEntries() as PerformanceResourceTiming[]){
        if(row.name.startsWith(location.origin+'/'))loaded+=row.decodedBodySize||row.encodedBodySize||0
      }
      report(phase<34?'Preparing Bornholm':phase<57?'Laying out the roads':'Loading the scenery',phase)
    })
    observer.observe({entryTypes:['resource']})
  }
  report('Preparing Bornholm',8)
  const career=new Career()
  if(!battle&&career.data.mileage>300){
    const tips=[
      'Catch another driver to challenge them to a sprint.',
      'Choose a finish on the map to set up a Quick race.',
      'Try Gravel in the workshop before racing White Sands.',
      'Save a clean photo at the finish, then watch the replay.',
      'Use Photo mode to follow the aircraft above you.',
      'Test any car for free at Rønne Airfield.',
      'Press K then E for two laps of the Dirt Circuit.',
      'Try Split Second. Pick the gravel shortcut or tarmac as you drive.',
      'Finish Granite Coast to unlock Hammer Granite in the paint shop.',
      'Explore all 23 landmarks on five road trips. Open the map and choose Explore.',
      'Mix slides, passes and jumps to build a skill chain.',
      'Race your best time or load a friend’s ghost in Time trials.',
      'Change the time and weather from a race briefing.'
    ]
    el('tip').textContent=tips[Math.floor(career.data.mileage/700)%tips.length]
  }
  const audio=new GameAudio()
  const early=()=>{void audio.resume()}
  window.addEventListener('keydown',early,{once:true})
  window.addEventListener('pointerdown',early,{once:true})
  audio.setVolume(career.options.volume)
  audio.setMuted(career.options.muted)
  audio.setPaused(true)
  void audio.preload()
  const driver=loadVehicle(career.data.current)
  const faces=Promise.all(['italic 900','800','700','500'].map(weight=>document.fonts.load(weight+' 16px Montserrat')))
  const [island,net]=await Promise.all([Island.load(),Network.load()])
  report('Laying out the roads',34)
  await frame()
  const world=el('world') as HTMLCanvasElement
  const output=createStage(world,island,net)
  // Give the map and the player’s car priority over the air show.
  prepareAir(career.options.air)
  const release=prepareArrival(Cruise.firstRival(career.data.current))
  report('Loading the scenery',57)
  const [stage,hero]=await Promise.all([output,driver,faces])
  stage.renderer.onDeviceLost=(info)=>failed(new Error('Graphics connection lost. '+info.message))
  report(battle?'Gathering squads':'Starting the engine',86)
  const game=new Game(stage,island,net,career,audio,hero,failed)
  await frame()
  await game.run(()=>report(battle?'Preparing equipment':'Opening the island',95)).finally(release)
  await frame()
  await frame()
  report(battle?'Island War  ·  Bornholm':'Svaneke  ·  Danmark',100)
  if(fail)return
  el('loading').classList.add('ready')
  setTimeout(()=>{if(!fail)el('loading').hidden=true},540)
  console.info('Bornholm Rundt ’76 · '+stage.backend+' · '+game.quality.label)
}
boot().catch(failed)
