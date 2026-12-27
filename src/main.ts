import {Game} from './game'
import {Island} from './world/terrain'
import {Network} from './world/network'
import {Career} from './profile'
import {GameAudio} from './audio'
import {loadVehicle} from './render/vehicles'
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
  if(webgl){compat.textContent='Try WebGPU';compat.href='./'}
}
const frame=()=>new Promise(requestAnimationFrame)
async function boot(){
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
      el('meter').style.width=pct+'%'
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
  await driver
  report('Loading the scenery',57)
  const [stage,hero]=await Promise.all([output,driver,faces])
  stage.renderer.onDeviceLost=(info)=>failed(new Error('Graphics connection lost. '+info.message))
  report('Starting the engine',86)
  const game=new Game(stage,island,net,career,audio,hero,failed)
  await frame()
  game.run()
  await frame()
  await frame()
  report('Svaneke  ·  Danmark',100)
  if(fail)return
  el('loading').classList.add('ready')
  setTimeout(()=>{if(!fail)el('loading').hidden=true},540)
  console.info('Bornholm Rundt ’76 · '+stage.backend+' · '+game.quality.label)
}
boot().catch(failed)
