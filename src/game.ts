import type {FrontMode} from './front/director'
import {PaintShop} from './ui/paintShop'
import {paintFor,type Paint} from './paint'
import {setups,type Setup} from './drive/setups'
import {setupName,suggestedSetup,workshop} from './ui/workshop'
import {broadcast} from './audio/radio'
import type {Stage} from './render/stage'
import {Quality} from './render/quality'
import {Rumble} from './rumble'
import {Navigator,canCall} from './race/navigator'
import {FinishCamera} from './render/finishCamera'
import {Director} from './render/camera'
import {Attract} from './render/attract'
import {RenderPoses} from './render/poses'
import {Retakes} from './race/retake'
import {RetakePanel} from './ui/retake'
import {RaceTape} from './race/replay'
import {MakoFlight} from './race/makoFlight'
import {MakoFrame} from './render/makoFrame'
import {MakoFinish} from './render/makoFinish'
import {exhibitionBrief,flightResult,isExhibition} from './ui/exhibition'
import {SkyReplay} from './race/skyReplay'
import {Telecast} from './render/telecast'
import {SkyDirector,type SkyPhoto} from './render/skyDirector'
import {Playback} from './ui/replay'
import {advance,skyAt,type SkyPlan} from './world/conditions'
import {FramePacer} from './render/pacing'
import {Fleet} from './render/fleet'
import {ChallengeGates} from './render/challenges'
import {Course} from './render/course'
import {AirShow} from './render/airshow'
import {TyreEffects} from './render/tyres'
import {finishLink,type FinishLink} from './race/rivalOffer'
import {finishButton,invite} from './ui/rematch'
import {entryList} from './race/session'
import {VEHICLES,prepareGrid,type VehicleVisual} from './render/vehicles'
import {Drive,testAreas} from './race/drive'
import {Cruise} from './race/cruise'
import {duelEvent,duelRival} from './race/duel'
import {sample} from './race/line'
import type {Event as RaceEvent} from './race/events'
import {Car,FIXED_DT,type DriveInput} from './drive/physics'
import type {Body} from './drive/spec'
import {Controls,type Action} from './input'
import {Career,catalog,showroom,difficulty,cameraNames,handlingModes,steeringModes,qualityNames,scaleNames,padFeedback,noteLevels} from './profile'
import {roadShutter} from './render/film'
import {championships,currentCup,register,finished,roundEvent} from './race/championship'
import {cupHub,cupResult} from './ui/championship'
import {Trials} from './ui/trials'
import {soloEvent} from './race/ghost'
import {GhostCar} from './render/ghost'
import {GameAudio} from './audio'
import {Hud} from './ui/hud'
import {SavePanel} from './ui/saves'
import {destination} from './race/sights'
import {Atlas} from './ui/atlas'
import {pinLegend} from './ui/pin'
import {copyExhibition,copyRace,linkNotice} from './ui/shareRace'
import {PinPlanner} from './race/pinCourse'
import {readExhibition} from './race/exhibitions'
import {accept,readRace,raceFragment} from './race/invitation'
import {airfield} from './world/airfield'
import {type Screen,$,el} from './ui/elements'
import * as panels from './ui/panels'
import {angle,mod,clamp,sat,distance} from './math'
import type {Network} from './world/network'
import type {Island} from './world/terrain'
import {updateWind,windPhase} from './render/wind'
import {IslandClock} from './race/sky'
import {conditionsSheet,clockFace} from './ui/forecast'
import {modes, timeText, type Weather} from './world/conditions'

type Menu=Screen|'controls'|'saves'|'front'
const noInput:DriveInput={steer:0,throttle:0,brake:0,handbrake:0}
export class Game {
  front?:FrontMode
  readonly drive:Drive
  readonly clock:IslandClock
  readonly cruise:Cruise
  readonly controls:Controls
  private readonly rumble=new Rumble()
  private readonly navigator=new Navigator()
  private noteLevel=2
  readonly camera:Director
  readonly fleet:Fleet
  readonly quality:Quality
  readonly effects:TyreEffects
  readonly course:Course
  readonly airshow:AirShow
  readonly gates:ChallengeGates
  readonly atlas:Atlas
  readonly hud:Hud
  private readonly saves:SavePanel
  readonly root=el('menu')
  screen:Menu='wait'
  event:RaceEvent
  mode:Menu[]=[]
  private trialBack:Menu[]=[]
  private preview:Car
  private shopping=0
  private tune?:Setup
  private booth?:PaintShop
  private painted?:VehicleVisual
  private applied?:Paint
  private fitting=false
  private readonly trials:Trials
  private readonly ghost:GhostCar
  private cupIndex=0
  private cupScores=false
  private cupRestart=false
  private buying=false
  private garagePose=-1
  private time=0
  private showroomTime=0
  private readonly attract:Attract
  private lastTime=0
  private readonly pacer=new FramePacer()
  private accumulator=0
  private focused=-1
  private effectStamp=0
  private capturing=false
  private inProgress=false
  private loadingJet?:object
  private onError:(e:unknown)=>void
  private readonly poses:RenderPoses
  private retake?:RetakePanel
  private fromPause=false
  private recording?:{tape:RaceTape,air?:SkyReplay,mako?:MakoFrame,plan:SkyPlan,base:number,start:number,states?:Retakes}
  private makoFinish?:MakoFinish
  private onward?:FinishLink
  private inspecting=false
  private playback?:Playback
  private broadcast?:Telecast
  private readonly finishCam:FinishCamera
  private readonly skyCam:SkyDirector
  private airborne=false
  private replayRunning=false
  private readonly lens={orbit:0,pitch:0,zoom:1}
  private subjects:SkyPhoto[]=[]
  private subject?:SkyPhoto
  private reviewGeneration=-1
  private frameCounter=0
  private inputOverride:((d:Drive)=>DriveInput)|null=null
  constructor(readonly stage:Stage,readonly island:Island,readonly net:Network,readonly career:Career,
    readonly audio:GameAudio,hero:VehicleVisual,fail:(e:unknown)=>void){
    this.onError=error=>{this.rumble.stop();fail(error)}
    this.poses=new RenderPoses(island)
    this.clock=new IslandClock(career)
    island.setConditions(this.clock.frame)
    this.drive=new Drive(island,net,stage.obstacles,career)
    this.cruise=new Cruise(island,net,stage.obstacles)
    this.quality=new Quality(stage,career)
    this.camera=new Director(stage.camera,island,stage.obstacles)
    this.controls=new Controls(stage.renderer.domElement)
    this.attract=new Attract(stage.renderer.domElement)
    this.fleet=new Fleet(stage.scene,hero,island,net)
    this.course=new Course(stage.scene,island)
    this.airshow=new AirShow(stage,this.drive)
    this.finishCam=new FinishCamera(stage.camera,island,stage.obstacles,stage.roadside.survey)
    this.skyCam=new SkyDirector(stage.camera,island)
    this.gates=new ChallengeGates(stage.scene,island,this.drive.challenges)
    this.effects=new TyreEffects(stage.scene,island)
    this.atlas=new Atlas(this.drive)
    this.hud=new Hud(this.drive,this.atlas,this.controls)
    this.ghost=new GhostCar(stage.scene)
    this.trials=new Trials(this.drive,()=>{
      if(this.screen==='trials'||this.screen==='results'&&this.drive.watch)this.paint()
    })
    this.saves=new SavePanel(this.drive,()=>this.paint())
    this.event=this.drive.nearby??this.drive.closest
    this.preview=new Car()
    this.audio.setRoadside(stage.roadside.survey,stage.obstacles)
    this.audio.setHarbours(stage.towns,stage.obstacles)
    this.audio.radio.onChange=id=>{
      career.options.radio=id
      if(this.screen==='options'||this.screen==='home')panels.trackLabel(id,this.audio.radio.failed)
    }
    document.addEventListener('visibilitychange',()=>this.syncAudio())
    this.syncAudio()
    this.controls.onPadStop=()=>this.rumble.stop()
    this.controls.onAction=(key,pad)=>this.action(key,pad)
    this.controls.onTouch=()=>document.documentElement.classList.add('touch')
    if(this.controls.touch)this.controls.onTouch()
    this.controls.onWake=()=>{
      if(this.screen==='home')this.attract.wake()
      void this.audio.resume()
    }
    this.controls.onBlur=()=>{
      this.rumble.stop()
      if(this.front?.active)return
      if(this.screen==='play')this.action('pause',false)
      if(this.screen==='replay'){this.playback?.blur();this.syncAudio()}
      this.drive.save()
    }
    document.addEventListener('click',e=>{
      const b=(e.target as Element).closest<HTMLElement>('[data-action]')
      if(!b||b.hidden||b.closest('[hidden]'))return
      this.focused=-1
      this.action(b.dataset.action!,false,true)
      b.blur()
    })
    document.addEventListener('input',e=>{
      const b=e.target as HTMLInputElement
      if(b.id==='sky-hour'){
        this.clock.changeTime(b.valueAsNumber/60)
        b.setAttribute('aria-valuetext',timeText(this.clock.shown.hour))
        el('clock-face').innerHTML=clockFace(this.clock.shown)
        return
      }
      const key=b.dataset.slider as 'motion'|'volume'|'music'|'bloom'|undefined
      if(!key)return
      career.options[key]=b.valueAsNumber/100
      if(b.previousElementSibling)b.previousElementSibling.textContent=b.value+'%'
      this.syncAudio()
      career.save()
    })
    window.addEventListener('wheel',e=>{
      if(this.screen==='home')this.attract.wake()
      if(this.screen==='photo'){
        e.preventDefault()
        this.zoomPhoto(Math.exp(e.deltaY*.0012))
      }
    },{passive:false})
    window.addEventListener('resize',()=>{
      if(this.screen==='map')this.drawMap()
      if(this.screen==='garage')this.centreCar()
      if(this.screen==='results'&&this.inspecting)this.drawDuel()
    })
    window.addEventListener('pagehide',()=>{this.rumble.stop();if(!this.front?.active)this.drive.save()})
    window.addEventListener('pointermove',()=>{
      if(this.screen==='home')this.attract.wake()
      if(this.focused>=0){this.root.querySelector('.focus-ring')?.classList.remove('focus-ring');this.focused=-1}
    })
    const test=import.meta.env.DEV&&new URLSearchParams(location.search).has('test')
    if(test)Object.assign(window,{game:this})
  }
  private syncRadio(){
    const o=this.career.options,s=this.screen
    this.replayRunning=s==='replay'&&!!this.playback?.rate
    const active=!document.hidden&&!o.muted&&!!o.volume&&s!=='pause'&&s!=='retake'&&
      (s!=='replay'||this.replayRunning)
    this.audio.radio.configure(o.radio,o.music,active,s==='play'||s==='replay')
  }
  private syncAudio(){
    if(this.front?.active){this.front.sound();return}
    this.syncRadio()
    const o=this.career.options
    this.audio.setVolume(o.volume)
    this.audio.setMuted(o.muted)
    const running=this.screen==='play'||this.screen==='replay'&&this.playback?.rate||this.makoFinish
    this.audio.setPaused(document.hidden||!running)
    this.syncPace()
  }
  /** The radio bank is local and optional. Loading or decoding cannot
   * delay the start or enqueue an instruction for a turn already passed. */
  private syncPace(){
    const o=this.career.options,r=this.drive.session
    const event=this.screen==='brief'?this.event:r?.event
    const enabled=!!(o.notes&&event&&canCall(event)&&!o.muted&&o.volume&&!document.hidden)
    if(!enabled||this.screen!=='play'){
      this.navigator.update(r,false)
      this.audio.stopPace()
    }
    if(enabled&&['brief','wait','play'].includes(this.screen))void this.audio.preloadPace()
  }
  private get display(){return this.screen==='home'||this.screen==='garage'||this.mode.includes('home')||this.mode.includes('garage')}
  private get showId(){return this.screen==='garage'||this.mode.includes('garage')?this.shopping:this.career.data.current}
  private setPreview(){
    const id=this.showId
    if(this.garagePose===id)return
    this.garagePose=id
    const location=sample(this.drive.events[0].line,135)
    this.preview=new Car(VEHICLES[id].body).reset(location.x,location.z,location.heading,this.island.ground)
    this.preview.wheels[0].steer=this.preview.wheels[1].steer=-.19
  }
  private drawMap(){
    if(this.screen!=='map')return
    const canvas=$<HTMLCanvasElement>('#island-map')
    this.atlas.render(canvas)
  }
  private selectEvent(){
    el('map-event').innerHTML=panels.mapCard(this.drive,this.atlas)
    const sight=this.atlas.exploring
    const action=$<HTMLButtonElement>('[data-action="explore"]')
    action.setAttribute('aria-pressed',String(sight))
    const travel=this.atlas.travel
    action.querySelector('span')!.textContent=travel?'Landmarks':sight?'Races':'Explore'
    const trying=this.atlas.challenging
    const challenge=$<HTMLButtonElement>('[data-action="challenges"]')
    challenge.setAttribute('aria-pressed',String(trying))
    challenge.querySelector('span')!.textContent=trying?'Races':'Challenges'
    $('[data-action="practice"]').setAttribute('aria-pressed',String(this.atlas.practice))
    const pin=this.atlas.pin,link=$<HTMLButtonElement>('.pin-link')
    link.setAttribute('aria-pressed',String(pin.active))
    link.querySelector('span')!.textContent=pin.active?'Races':'Quick race'
    $('.map-hint').textContent=travel?'Select a number to preview a stop':pin.active?pin.via.length?'Select a blue number to remove that stop':pin.loop?'Click to move the turning point':'Drag to pan   ·   Click to move the finish':'Drag to pan   ·   Click to set a waypoint'
    el('map-legend').innerHTML=travel?travel.legend():pin.active?pinLegend(pin):panels.legend(sight,trying)
    this.drawMap()
    this.focused=-1
  }
  /** Load the battle bundle only on request. The unmodified road game
   * stays in memory so returning to the garage needs no page reload. */
  private async openBattle(pad=false){
    if(this.front?.active||this.screen!=='home'||this.root.hasAttribute('aria-busy'))return
    this.root.setAttribute('aria-busy','true')
    this.audio.cue('confirm')
    try{
      const {FrontMode}=await import('./front/director')
      if(this.screen!=='home')return
      this.front??=new FrontMode(this,()=>{
        if(location.hash==='#invasion')history.replaceState(null,'',location.pathname+location.search)
        this.controls.fromBattle()
        this.island.setConditions(this.clock.sample())
        this.screenTo('home',true)
      })
      this.screenTo('front',true)
      this.controls.clear()
      await this.front.enter(pad)
    }catch(error){
      if(this.front?.active){this.onError(error);return}
      console.warn('Island War unavailable',error)
      linkNotice('Could not load Island War. Check your connection and try again.')
    }finally{this.root.removeAttribute('aria-busy')}
  }
  private openLink(){
    if(!['home','map'].includes(this.screen)||this.drive.session||this.drive.trial)return
    if(this.screen==='home'&&location.hash==='#invasion')return this.openBattle()
    const event=readExhibition(location.hash)
    if(event){
      this.event=this.drive[event]
      this.screenTo('brief')
      return
    }
    if(!location.hash.startsWith(raceFragment))return
    const plan=readRace(location.hash),p=new PinPlanner()
    if(!plan||!accept(plan,this.drive,p)){
      linkNotice('This race link is incomplete or the roads have changed.')
      return
    }
    if(this.screen!=='map')this.screenTo('map')
    this.atlas.shared(p)
    this.selectEvent()
  }
  private initMap(){
    const canvas=$<HTMLCanvasElement>('#island-map')
    let finger=-1,startX=0,startY=0,lastX=0,lastY=0,moved=false
    const coords=(e:PointerEvent|WheelEvent)=>{
      const r=canvas.getBoundingClientRect()
      return [e.clientX-r.left,e.clientY-r.top]
    }
    canvas.onwheel=e=>{
      e.preventDefault()
      const [x,y]=coords(e)
      this.atlas.scale(Math.exp(-e.deltaY*.0015),x,y)
      this.drawMap()
    }
    canvas.onpointerdown=e=>{
      finger=e.pointerId
      startX=lastX=e.clientX;startY=lastY=e.clientY
      moved=false;canvas.setPointerCapture(finger)
    }
    canvas.onpointermove=e=>{
      if(finger!==e.pointerId){
        const [x,y]=coords(e)
        const i=this.atlas.hit(x,y)
        canvas.style.cursor=i===undefined?'crosshair':'pointer'
        canvas.title=i===undefined?'':this.atlas.label(i)
        return
      }
      if(Math.hypot(e.clientX-startX,e.clientY-startY)>5)moved=true
      if(moved){
        canvas.style.cursor='grabbing'
        this.atlas.move(e.clientX-lastX,e.clientY-lastY)
        lastX=e.clientX;lastY=e.clientY
        this.drawMap()
      }
    }
    canvas.onpointerup=e=>{
      if(e.pointerId===finger&&!moved){
        const [x,y]=coords(e)
        if(this.atlas.choose(x,y)){
          this.audio.cue('click')
          this.selectEvent()
        }
      }
      finger=-1;canvas.style.cursor='crosshair'
    }
    this.selectEvent()
  }
  private paint(){
    let html=''
    const c=this.career,d=this.drive
    switch(this.screen){
      case 'trials':html=this.trials.view();break
      case 'season':html=cupHub(d,this.cupIndex,this.cupScores,this.cupRestart);break
      case 'home':html=panels.home(c);break
      case 'garage':
        html=this.booth?this.booth.view(this.controls.gamepad):
          this.tune?workshop(c,this.shopping,this.tune,this.buying,this.fitting):
          panels.garage(c,this.shopping,this.buying,this.controls.gamepad)
        break
      case 'brief':html=isExhibition(this.event)?exhibitionBrief(d,this.event):panels.brief(d,this.event);break
      case 'map':html=panels.mapView(d);break
      case 'photo':html=panels.photo(this.clock,this.subjects.length?this.skyCam.title(this.subject):undefined);break
      case 'forecast':html=conditionsSheet(this.clock,this.clock.editing?this.event.name:d.session?.event.name??d.town);break
      case 'options':html=panels.settings(d,this.stage.backend,this.quality.label,this.clock,this.audio.radio.failed);break
      case 'controls':html=panels.pause(d,this.controls.gamepad,true);break
      case 'pause':html=panels.pause(d,this.controls.gamepad);break
      case 'credits':html=panels.creditsView();break
      case 'saves':html=this.saves.view();break
      case 'retake':html=this.retake!.view();break
      case 'replay':html=this.playback!.view();break
      case 'results':{
        const link=this.onward
        if(this.inspecting&&link&&'rival' in link)html=invite(d,link,this.clock.live,this.controls.gamepad)
        else{
          const button=link?finishButton(d,link,this.controls.gamepad):''
          html=d.session?.mako?flightResult(d,!!this.makoFinish,button):d.watch?this.trials.result():
            d.session!.event.special?.kind==='cup'?cupResult(d):panels.finish(d,button)
        }
        break
      }
      case 'wait':html=panels.liningUp(d,this.event);break
    }
    this.root.innerHTML=html
    this.focused=-1
    if(this.screen==='garage')this.centreCar()
    if(this.screen==='retake')this.retake!.bind()
    if(this.screen==='replay')this.playback!.bind(this.root)
    if(this.screen==='map')this.initMap()
    if(this.screen==='results'){
      if(this.inspecting)this.drawDuel()
      if(!this.recording?.tape.ready)this.root.querySelector('[data-action="watch"]')?.remove()
      const you=$('.result-row.you',this.root)
      if(you)you.scrollIntoView({block:'nearest'})
    }
  }
  private drawDuel(){
    const link=this.onward,canvas=this.root.querySelector<HTMLCanvasElement>('#duel-map')
    if(canvas&&link&&'rival' in link)this.atlas.sprint(canvas,link.event)
  }
  private centreCar(){
    const row=this.root.querySelector<HTMLElement>('.model-track')
    const card=row?.querySelector<HTMLElement>('.chosen')
    if(row&&card)row.scrollLeft=card.offsetLeft-(row.clientWidth-card.offsetWidth)/2
  }
  private screenTo(screen:Menu,root=false,push=true,fitting=false){
    this.attract.reset()
    if(root){
      this.mode=[]
      if(this.clock.draft)this.clock.cancel()
      if(this.clock.photography)this.clock.photograph(false)
    }
    else if(push&&this.screen!==screen)this.mode.push(this.screen)
    const keepPose=(this.screen==='photo'&&screen==='forecast'||this.screen==='forecast'&&screen==='photo')
    if(this.screen==='trials'&&screen!=='trials'&&screen!=='garage')this.trials.invalidate()
    if(this.screen==='saves'&&screen!=='saves')this.saves.clear()
    if(this.screen==='photo'&&!keepPose)this.clock.photograph(false)
    if(screen==='photo'&&!keepPose)this.clock.photograph(true)
    if(this.screen==='retake'&&screen!=='retake'){
      this.retake=undefined
      this.effects.clear()
      this.island.setConditions(this.clock.sample())
    }
    if(this.screen==='replay'&&screen!=='replay'){
      this.playback?.clips.dispose()
      this.playback=undefined;this.broadcast=undefined
      this.effects.clear()
      this.island.setConditions(this.clock.sample())
    }
    if(screen!=='results'){this.makoFinish=undefined;this.inspecting=false}
    else if(this.screen==='play'&&this.recording?.mako&&this.recording.tape.ready&&
      this.career.options.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      this.makoFinish=new MakoFinish(this.drive.session!.event,this.recording.mako.route.finish,this.island,this.net)
    }
    if(screen!=='play')this.rumble.stop()
    if(this.screen!==screen)this.capturing=false
    if(this.screen!==screen&&(screen==='front'||this.screen==='front')){
      document.title=screen==='front'?'Island War · Bornholm Rundt ’76':'Bornholm Rundt ’76'
      this.stage.renderer.domElement.setAttribute('aria-label',screen==='front'?
        'Island War · Solo battle for Bornholm':'Bornholm Rundt ’76 driving game')
    }
    this.screen=screen
    this.controls.setPointer(['garage','photo','play'].includes(screen))
    this.controls.lookX=this.controls.lookY=0
    if(!keepPose)this.camera.reset()
    this.accumulator=0
    this.lastTime=0
    this.pacer.reset()
    document.body.dataset.screen=screen
    this.syncAudio()
    if(screen==='brief'&&(this.event.special?.kind==='mako'||this.event.special?.kind==='eclipse'&&this.career.options.air))void this.audio.preloadFlight(this.event===this.drive.eclipse&&this.career.options.air===2)
    if(screen==='play'){
      this.hud.enter()
      if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
    }else{
      this.hud.leave()
      if(screen==='brief'&&!this.drive.session)prepareGrid(entryList(this.event,this.career.data.current),this.career.data.current)
      if(screen==='garage'&&push){
        this.fleet.visit()
        this.booth=undefined
        this.shopping=this.career.data.current
        this.fitting=fitting
        this.tune=fitting?suggestedSetup(this.event,this.career):undefined
        this.buying=false
      }
      // Only initialise a fresh map visit. Back from a briefing or
      // workshop must keep the selected race, airfield or custom route.
      if(screen==='map'&&push){
        this.atlas.centre()
        const i=this.drive.starts.findIndex(e=>this.drive.guide?.target.id===e.id)
        this.atlas.select(i>=0?i:this.drive.starts.indexOf(this.drive.closest))
        const target=this.drive.guide?.target
        if(target?.trip&&this.drive.trip)this.atlas.selectTrip(this.drive.trip)
        else if(target?.name===airfield.name||(!target&&this.drive.atAirfield))this.atlas.selectPractice()
        else if(target?.challenge)this.atlas.selectChallenge(this.drive.challenges.sites.findIndex(s=>s.id===target.challenge))
        else if(target?.spot)this.atlas.selectSpot(this.drive.places.findIndex(s=>s.id===target.spot))
        else if(target&&!target.id)this.atlas.custom=target
      }
      if(screen==='photo'&&!keepPose){
        this.camera.orbit=-.67
        this.subject=undefined
        const jet=this.recording?.mako
        this.subjects=jet||this.airshow.hangar?this.skyCam.subjects(jet??this.airshow.air):[]
      }
    }
    if(this.display&&this.fleet.hero.spec.id===this.showId)this.setPreview()
    this.paint()
  }
  private closePanel(){
    if(this.screen==='home')return
    if(this.screen==='results'){this.leave();return}
    if(this.screen==='season'&&this.cupRestart){this.cupRestart=false;this.paint();return}
    if(this.screen==='forecast'&&this.clock.draft)this.clock.cancel()
    if(this.screen==='garage'&&this.booth){this.booth=undefined;this.paint();return}
    if(this.screen==='garage'&&this.buying){this.buying=false;this.paint();return}
    if(this.screen==='garage'&&this.tune){
      this.tune=undefined
      if(!this.fitting){this.paint();return}
    }
    const back=()=>this.screenTo(this.mode.pop()??'play',false,false)
    if(this.screen==='garage')void this.withCar(this.career.data.current,()=>{this.fleet.depart();back()})
    else back()
  }
  private traffic(){
    this.cruise.reset(this.drive.car,this.drive.trial?.id??this.career.data.current)
    void this.fleet.prepare(this.cruise.entrants.map(e=>e.id)).catch(this.onError)
  }
  private play(){
    if(this.drive.session===null&&!this.cruise.entrants.length)this.traffic()
    this.screenTo('play',true)
  }
  private openSeason(index=-1){
    const c=this.career
    if(index<0)index=currentCup(c.data.season)
    if(index>=0)this.cupIndex=index
    this.cupScores=this.cupRestart=false
    this.screenTo('season')
  }
  private enterRound(){
    const d=this.drive,c=this.career,cup=championships[this.cupIndex]
    if(d.session||d.trial||!cup)return
    let entry=c.data.season[cup.id]?.entry
    if(!entry||finished(cup,entry)||this.cupRestart){
      entry=register(c.data.season,cup,c.data.current,c.options.difficulty)
      c.save()
    }
    if(entry.driver!==c.data.current&&!d.switchVehicle(entry.driver))return
    this.event=roundEvent(cup,entry,d.events)
    void this.begin().catch(this.onError)
  }
  private async begin(){
    if(this.inProgress)return
    const solo=this.event.special?.kind==='solo'
    if(solo){this.inProgress=true;await this.trials.ready}
    if(this.event.special?.kind==='mako'){
      const message=this.root.querySelector<HTMLElement>('[data-flight-status]')
      const request=this.loadingJet={}
      if(message)message.textContent='Preparing the Mako…'
      try{await this.airshow.exhibit()}
      catch{
        if(this.loadingJet!==request)return
        this.loadingJet=undefined
        if(message)message.textContent='Couldn’t load the jet. Check your connection and try again.'
        this.audio.cue('error')
        return
      }
      if(this.loadingJet!==request)return
      this.loadingJet=undefined
    }
    this.island.setConditions(this.clock.start(this.event.id,solo||this.event.special?.kind==='cup'))
    if(!this.drive.begin(this.event,solo?this.trials.opponent:null,solo&&this.trials.guestActive)){
      this.inProgress=false
      this.island.setConditions(this.clock.finish())
      return
    }
    const session=this.drive.session!
    const mako=session.mako?new MakoFrame(new MakoFlight(session.event.line,this.island,session.mako),this.island):undefined
    this.recording={tape:new RaceTape(session,this.island),mako,air:mako?undefined:new SkyReplay(this.island),
      plan:{...this.clock.live},base:this.time,start:session.elapsed,
      states:solo?undefined:new Retakes(this.drive,this.clock,mako?undefined:this.airshow.air)}
    this.inProgress=true
    this.screenTo('wait',true)
    this.effects.clear()
    await Promise.all([new Promise(requestAnimationFrame),this.fleet.use(this.career.data.current),this.ghost.prepare(this.drive.watch?.opponent),
      this.fleet.prepare(this.drive.session!.ids.filter(id=>id!==this.career.data.current))])
    // Submit the real grid (including cold shader variants) while the slate is
    // visible. The 120 Hz clock, launch lights and audio all stay at rest.
    this.render(0)
    await new Promise(requestAnimationFrame)
    this.inProgress=false
    this.play()
  }
  private endRace(backToStart=false){
    this.onward=undefined
    this.inspecting=false
    this.island.setConditions(this.clock.finish())
    this.drive.end(backToStart)
    this.recording=undefined
    this.ghost.clear()
    this.effects.clear()
  }
  private leave(garage=false){
    this.endRace()
    this.traffic()
    this.play()
    if(garage)this.screenTo('garage')
  }
  /** Inspection must not advance the grid, close the previous tape or
   * change the clock. Commit only after the driver confirms the duel. */
  private follow(key:string){
    const link=this.onward
    if(!link)return false
    if(!this.inspecting){
      if(key!=='invite'&&key!=='gearUp')return false
      this.audio.cue('click')
      if('rival' in link){
        this.makoFinish=undefined
        this.syncAudio()
        this.inspecting=true
        this.paint()
      }else{
        this.leave()
        this.event=link.destination
        this.screenTo('brief')
      }
      return true
    }
    if(key==='fullscreen'||key==='mute')return false
    if(key==='confirm'&&this.focused>=0)key=this.focusables()[this.focused]?.dataset.action??key
    if(['up','down','next','previous'].includes(key)){
      const delta=key==='up'||key==='previous'?-1:1
      this.focus(Math.max(this.focused,0)+delta)
      this.audio.cue('click')
    }else if(['decline','back','cancel','pause'].includes(key)){
      this.inspecting=false
      this.audio.cue('back')
      this.paint()
    }else if((key==='confirm'||key==='rematch')&&'rival' in link){
      const plan={...this.clock.live}
      this.endRace()
      this.event=link.event
      this.career.pinForecast={id:this.event.id,plan}
      this.audio.cue('confirm')
      void this.begin().catch(this.onError)
    }
    return true
  }
  private shop(id:number){
    this.buying=false;this.shopping=id
    this.paint()
    void this.fleet.use(id).then(used=>{if(used&&this.display)this.setPreview()}).catch(this.onError)
  }
  // A fast confirm or cancel can beat a pending livery decode. Keep
  // the garage open until the visual and the physical car can swap together.
  private async withCar(id:number,ready:()=>void){
    this.inProgress=true
    try{
      if(await this.fleet.use(id))ready()
    }catch(e){this.onError(e)}
    finally{this.inProgress=false}
  }
  /** A locked colour links to a preview. Leave the parked street car,
   * guidance and the current race entry intact until the driver commits. */
  private findPaint(earn:string){
    void this.withCar(this.career.data.current,()=>{
      this.booth=undefined
      this.fleet.depart()
      this.screenTo(this.mode.pop()??'play',false,false)
      if(earn==='cup')this.openSeason()
      else if(earn==='eclipse'||earn==='mako'){
        this.event=earn==='mako'?this.drive.exhibition:this.drive.eclipse
        this.screenTo('brief')
      }else{
        this.screenTo('map')
        this.atlas.selectTrip(this.drive.trips.find(t=>t.id===earn)!)
        this.selectEvent()
      }
    })
  }
  private enamel(key:string,pad:boolean){
    const booth=this.booth!
    if(key==='confirm')key=booth.locked&&booth.canVisit?'findPaint':
      !booth.owned||booth.locked?'tryCar':'applyPaint'
    if(key==='back'||key==='cancel'||key==='pause'){
      this.audio.cue('back')
      this.closePanel()
    }else if(key==='tryCar'||pad&&key==='reset')this.tryCar()
    else if(key==='applyPaint'){
      if(!this.career.respray(booth.id,booth.choice))return
      this.audio.cue('confirm')
      this.closePanel()
    }else if(key==='findPaint'&&booth.locked&&booth.canVisit){
      this.audio.cue('click')
      this.findPaint(booth.locked)
    }else if(booth.change(key==='camera'||key==='paint'?'sheen':key==='reset'||key==='garage'&&pad?'stock':key)){
      this.audio.cue('click')
      this.paint()
    }
  }
  private tryCar(){
    if(this.screen!=='garage'||this.inProgress)return
    const id=this.shopping
    void this.withCar(id,()=>{
      if(!this.drive.tryVehicle(id,undefined,this.tune))return
      this.traffic()
      this.buying=false
      this.trialBack=this.mode
      this.mode=[]
      this.screenTo('play',false,false)
    })
  }
  private returnCar(){
    const id=this.drive.returnVehicle()
    if(id===undefined)return
    this.traffic()
    this.mode=this.trialBack
    this.trialBack=[]
    this.screenTo('garage',false,false)
    this.shop(id)
  }
  private selectCar(){
    const id=this.shopping,v=VEHICLES[id],c=this.career
    if(!c.data.owned.includes(v.body)){
      if(c.data.cash<catalog[v.body].price){this.audio.cue('error');return}
      if(!this.buying){this.buying=true;this.paint();return}
    }
    void this.withCar(id,()=>{
      if(!this.drive.switchVehicle(id,this.tune))return
      this.fleet.depart()
      this.tune=undefined
      this.buying=false
      this.audio.cue('confirm')
      this.traffic()
      this.drive.message(v.model,v.team+'  /  Nº '+v.number+(c.tune()==='factory'?'':'  ·  '+setupName[c.tune()]),2.1)
      if(this.mode.at(-1)==='brief'||this.mode.at(-1)==='season'||this.mode.at(-1)==='trials')this.screenTo(this.mode.pop()!,false,false)
      else this.play()
    })
  }
  private route(){
    const a=this.atlas,d=this.drive
    if(a.challenging)d.setDestination(d.challengeTarget(d.challenges.sites[a.selectedChallenge]))
    else if(a.custom){
      const name=a.practice?airfield.name:a.selectedSpot<0?'Waypoint':d.places[a.selectedSpot].name
      d.setDestination(a.exploring?destination(d.places[a.selectedSpot]):{x:a.custom.x,z:a.custom.z,name})
    }else d.routeTo(d.starts[a.selected])
    this.play()
  }
  private cycleOption(key:string){
    const c=this.career,o=c.options
    const delta=key.endsWith('Next')?1:-1
    const kind=key.replace(/(Prev|Next)$/,'')
    switch(kind){
      case 'radio':o.radio=mod(o.radio+delta,broadcast.length);this.syncRadio();break
      case 'notes':
        o.notes=mod(o.notes+delta,noteLevels.length)
        if(o.notes)this.noteLevel=o.notes
        this.syncPace()
        break
      case 'sound':o.muted=!o.muted;this.syncAudio();break
      case 'guide':o.racingLine=!o.racingLine;break
      case 'spotter':o.spotter=!o.spotter;break
      case 'skills':o.skills=!o.skills;if(!o.skills)this.drive.chain.clear();break
      case 'gearbox':o.manual=!o.manual;break
      case 'rumble':o.rumble=mod(o.rumble+delta,padFeedback.length);this.rumble.stop();break
      case 'air':o.air=mod(o.air+delta,3) as 0|1|2;break
      case 'assist':o.handling=mod(o.handling+delta,handlingModes.length);break
      case 'steering':o.steering=mod(o.steering+delta,steeringModes.length);break
      case 'view':o.view=mod(o.view+delta,cameraNames.length);break
      case 'units':o.units=o.units==='km/h'?'mph':'km/h';break
      case 'quality':o.quality=mod(o.quality+delta,qualityNames.length);this.quality.apply();break
      case 'resolution':o.resolution=mod(o.resolution+delta,scaleNames.length);this.quality.apply();break
      default:return false
    }
    this.career.save()
    const old=this.focused,y=this.root.firstElementChild?.nextElementSibling?.scrollTop??0
    this.paint()
    if(old>=0)this.focus(old)
    if(y)$('.dialog',this.root).scrollTop=y
    return true
  }
  private adjustForecast(key:string,pad=false){
    const c=this.clock
    if(key==='weatherApply'){
      this.island.setConditions(c.apply())
      this.closePanel();this.audio.cue('confirm');return true
    }
    const plan=c.draft
    if(!plan||c.locked)return false
    const list=this.focusables(),old=this.focused,y=$('.forecast-pane').scrollTop
    if(key==='earlier'||key==='later')c.changeTime(plan.hour+(key==='earlier'?-.5:.5))
    else if(key==='originalWeather')c.reset()
    else if(key==='islandWeather')c.reset(false)
    else if(key.startsWith('sky-'))c.changeWeather(key.slice(4) as Weather)
    else if(key.startsWith('cycle-'))c.changeCycle(+key.slice(6))
    else if(key==='sun')c.step()
    else if(!pad&&old===-1&&(key==='next'||key==='previous'))c.changeTime(plan.hour+(key==='next'?.5:-.5))
    else if(!pad&&old===-1&&(key==='up'||key==='down'))c.changeWeather(modes[mod(modes.indexOf(plan.weather)+(key==='up'?-1:1),modes.length)])
    else return false
    this.paint();this.audio.cue('click')
    if(old>=0&&old<list.length)this.focus(old)
    if(y)$('.forecast-pane').scrollTop=y
    return true
  }
  private zoomPhoto(scale:number){
    if(this.subject)this.lens.zoom=clamp(this.lens.zoom/scale,.34,4)
    else this.camera.radius=clamp(this.camera.radius*scale,2.4,34)
  }
  private fullscreen(){
    if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{})
    else if(document.documentElement.requestFullscreen)void document.documentElement.requestFullscreen().catch(()=>{this.drive.message('Full screen unavailable')})
  }
  private focusables(){
    return Array.from(this.root.querySelectorAll<HTMLButtonElement>('button:not(:disabled),input[type=range]')).filter(n=>n.offsetWidth>0)
  }
  private focus(i:number){
    const list=this.focusables()
    if(!list.length)return
    for(const n of list)n.classList.remove('focus-ring')
    this.focused=mod(i,list.length)
    const b=list[this.focused]
    b.classList.add('focus-ring')
    b.scrollIntoView({block:'nearest'})
  }
  action(key:string,pad=false,clicked=false){
    if(this.screen==='wait'||this.inProgress||this.front?.active)return
    const modal=document.querySelector<HTMLDialogElement>('.race-link-box[open]')
    if(modal){
      if(key==='cancel'||key==='confirm'||key==='pause')modal.close()
      return
    }
    if(this.screen==='map'&&this.atlas.pin.active){
      if(key==='photo'||pad&&key==='camera')key='pinAdd'
      else if(key==='reset'&&!pad||key==='rightBumper')key='pinLoop'
      else if(key==='rewind'||pad&&key==='garage')key='pinUndo'
      else if(key==='camera')key='shareRace'
    }
    if(this.screen==='home'&&(key==='invasion'||key==='sun'||pad&&key==='rightBumper')){
      void this.openBattle(pad)
      return
    }
    if(key==='rightBumper'){
      if(this.screen==='garage')key='paint'
      else if(this.screen==='results'&&this.onward)key='invite'
      else return
    }
    if(this.loadingJet){
      // A slow airplane download must not lock the player in the briefing.
      if(key!=='back'&&key!=='cancel'&&key!=='pause')return
      this.loadingJet=undefined
    }
    const d=this.drive,c=this.career,r=d.session,sc=this.screen
    const play=sc==='play',prev=key==='previous',next=key==='next'
    const dir=prev?-1:1
    if(sc==='brief'&&isExhibition(this.event)&&(key==='shareVenue'||key==='camera'&&!pad)){
      this.audio.cue('click')
      void copyExhibition(d,this.event)
      return
    }
    if(sc==='results'&&r&&r.event===this.atlas.pin.event&&(key==='shareTime'||key==='camera'&&!pad)){
      this.audio.cue('click')
      void copyRace(this.atlas.pin,d,this.recording?.plan)
      return
    }
    if(key==='notes'){
      const o=c.options,event=sc==='brief'?this.event:play?r?.event:undefined
      if(sc!=='options'&&(!event||!canCall(event))){
        if(play)d.message('Pace notes','Available on marked road and gravel races',1.8)
        return
      }
      if(o.notes)this.noteLevel=o.notes
      o.notes=o.notes?0:this.noteLevel
      this.syncPace()
      c.save()
      if(play)d.message('Pace notes',o.notes&&(o.muted||!o.volume)?'Sound muted':noteLevels[o.notes],1.2)
      else this.paint()
      return
    }
    if(key==='radio'){
      if(sc==='options'){this.cycleOption('radioNext');return}
      if(play||sc==='home'||sc==='garage'){
        const o=c.options
        o.radio=mod(o.radio+1,broadcast.length)
        this.syncRadio();c.save()
        const song=broadcast[o.radio]
        if(sc==='home')panels.trackLabel(o.radio,this.audio.radio.failed)
        if(play)d.message(o.radio?song.name:'Radio off',o.radio?(o.muted?'Sound muted':song.film):'',2.25)
      }
      return
    }
    if(sc==='retake'){
      if(key==='fullscreen'){this.fullscreen();return}
      if(key==='confirm'){
        const rec=this.recording!
        const time=rec.states!.resume(this.retake!.index,rec.tape,rec.air)
        if(time!==undefined)this.time=time
        this.play()
        this.audio.cue('confirm')
      }else if(key==='back'||key==='cancel'||key==='pause'){
        this.play()
        if(this.fromPause)this.screenTo('pause')
        this.audio.cue('back')
      }else this.retake!.action(pad&&key==='garage'?'rewind':key)
      return
    }
    if(key==='rewind'||pad&&key==='garage'&&r&&(play||sc==='pause')){
      if(!r||!play&&sc!=='pause')return
      const rec=this.recording
      if(!rec?.states?.ready){
        if(play&&!r.grid)d.message(d.watch?'Time trial':'Rewind',d.watch?'Rewind is off for timed runs':'Drive a little further',1.45)
        return
      }
      this.fromPause=!play
      this.retake=new RetakePanel(rec.states,rec.tape,c,this.controls.gamepad)
      this.effects.clear()
      this.screenTo('retake',true)
      this.audio.cue('rewind')
      return
    }
    if(play&&d.trial){
      if(['cancel','pause','garage','tryCar'].includes(key)){this.returnCar();return}
      if(['practice','map','nextZone','confirm'].includes(key)){
        this.rumble.stop()
        d.testStart((d.trial.area+1)%testAreas.length)
        this.traffic()
        return
      }
      if(key==='explore'||key==='race')return
    }
    if(play&&c.options.manual){
      const increase=key==='gearUp'||(pad&&key==='up')
      const decrease=key==='gearDown'||(pad&&key==='down')
      if(increase||decrease){
        if(!r?.grid&&!d.car.transmission.shift(increase?1:-1,d.car.forwardSpeed))this.audio.cue('error')
        return
      }
    }
    if(sc==='results'&&this.follow(key))return
    if(sc==='results'&&r?.result&&(!r.event.special||isExhibition(r.event))){
      if(key==='reset'&&!pad)key='replay'
      else if(key==='raceSetup'||key==='telemetry'){
        // Keep the payout and the player's trip. Rejoin this start with
        // the car parked so Garage and the forecast behave as usual.
        this.event=r.event
        this.endRace(true)
        this.traffic()
        this.audio.cue('click')
        this.screenTo('brief',true)
        return
      }
    }
    if(key==='gearUp')key=sc==='map'&&this.atlas.practice?'circuit':'confirm'
    if(key==='fullscreen'){this.fullscreen();return}
    if(sc==='garage'&&this.booth&&key!=='mute'){this.enamel(key,pad);return}
    if(sc==='garage'&&!this.tune&&(key==='paint'||!pad&&key==='camera')){
      this.buying=false
      const canVisit=!r&&['home','play','pause'].includes(this.mode.at(-1)??'play')
      this.booth=new PaintShop(d,this.shopping,canVisit)
      this.audio.cue('click');this.paint();return
    }
    if(sc==='replay'){
      if(this.playback!.clips.action(pad&&key==='map'?'clip':key)){this.syncAudio();return}
      if(key==='cancel'||key==='back'){this.screenTo('results',true);return}
      if(key==='mute'){c.options.muted=!c.options.muted;c.save()}
      else this.playback!.action(key)
      this.syncAudio()
      return
    }
    if(key==='space')return
    if(sc==='results'&&r&&(key==='tryCar'||pad&&key==='reset'||key==='capture')){
      this.capturing=true
      return
    }
    if(sc==='results'&&r&&(key==='watch'||key==='photo'||pad&&key==='camera')){
      const tape=this.recording?.tape
      if(!tape?.ready)return
      this.playback=new Playback(tape,r.event,c,{
        canvas:this.stage.renderer.domElement,
        limit:side=>this.quality.limitReplay(side),
        smooth:()=>this.quality.tier>=3&&this.quality.scale>=.64,
        sound:()=>this.audio.capture()
      })
      this.broadcast=new Telecast(this.stage.camera,this.island,d.obstacles,tape,r.event)
      this.screenTo('replay',true)
      return
    }
    if(key==='trials'){
      if(sc==='brief'&&(this.event.special?.kind==='pin'||isExhibition(this.event)))return
      if(sc==='trials')this.closePanel()
      else if(!d.trial&&!r&&(play||sc==='pause'||sc==='home'||sc==='season'||sc==='brief')){
        const target=sc==='brief'?this.event:d.closest
        this.trials.select(isExhibition(target)?d.events.reduce((a,b)=>
          distance(d.car,a.marker)<=distance(d.car,b.marker)?a:b):target)
        this.screenTo('trials')
        this.audio.cue('click')
      }
      return
    }
    if(sc==='trials'||sc==='results'&&d.watch){
      if(this.trials.action(key))return
      if(sc==='trials'){
        if(prev||next){this.trials.navigate(dir);this.audio.cue('click');return}
        if(key==='startTrial'||key==='confirm'&&this.focused<0){
          this.event=soloEvent(this.trials.event)
          void this.begin().catch(this.onError)
          return
        }
        if(key==='sun'||key==='forecast'||key==='settings'||key==='map')return
      }else if(key==='trialSetup'){
        const guest=this.trials.guestActive
        this.leave()
        this.trials.select(this.event,guest)
        this.screenTo('trials')
        return
      }else if(key==='confirm'&&this.focused<0)key='replay'
    }
    if(key==='season'){
      if(sc==='season')this.closePanel()
      else if(!r&&!d.trial&&(play||sc==='pause'||sc==='home')){this.openSeason();this.audio.cue('click')}
      return
    }
    if(sc==='results'&&r?.event.special?.kind==='cup'){
      if(key==='nextRound'||key==='confirm'&&this.focused<0){
        this.leave()
        this.openSeason(this.cupIndex)
        return
      }
      if(key==='replay')return
    }
    if(sc==='season'){
      if(prev||next||key.startsWith('cup-')){
        this.cupIndex=prev||next?mod(this.cupIndex+dir,championships.length):+key.slice(4)
        this.cupScores=this.cupRestart=false
        this.paint();this.audio.cue('click');return
      }
      if(key==='cupTable'){this.cupScores=!this.cupScores;this.paint();return}
      if(key==='cupReplace'){this.cupRestart=!this.cupRestart;this.paint();return}
      if(key==='cupStart'||key==='confirm'&&this.focused<0){this.enterRound();return}
      if(key==='sun'||key==='forecast')return
    }
    if(sc==='options'&&key==='saves'&&!r&&!d.trial){
      d.save()
      this.screenTo('saves')
      return
    }
    if(sc==='saves'){
      if(key.startsWith('save')){this.saves.action(key);return}
      if(!['confirm','cancel','pause','back','up','down','previous','next'].includes(key))return
    }
    if(key==='forecast'){
      if(sc==='forecast'){this.closePanel();return}
      if(sc==='results'||sc==='map'||sc==='credits'||sc==='controls')return
      this.clock.edit(sc==='brief'?this.event.id:undefined)
      this.screenTo('forecast');this.audio.cue('click');return
    }
    if(sc==='forecast'){
      if(this.adjustForecast(key,pad))return
      if(!['confirm','back','cancel','pause','mute','up','down','next','previous'].includes(key))return
    }
    if(key==='mute'){
      c.options.muted=!c.options.muted
      c.save();this.syncAudio()
      if(play)d.message(c.options.muted?'Sound off':'Sound on','',1.1)
      else this.paint()
      return
    }
    if(key==='sun'){
      const label=this.clock.step(1,sc==='brief'?this.event.id:undefined)
      if(play)d.message(label??'Event forecast','',1.2)
      if(sc==='options'||sc==='photo'||sc==='brief')this.paint()
      return
    }
    if(!r&&!d.trial&&(
      sc==='home'&&(key==='circuit'||!pad&&key==='camera')||
      sc==='map'&&this.atlas.practice&&key==='circuit'||
      play&&d.atCrossring&&(key==='race'||key==='confirm'))){
      this.event=d.crossring
      this.screenTo('brief')
      this.audio.cue('click')
      return
    }
    if(!r&&!d.trial&&sc==='home'&&(key==='eclipse'||key==='split'||key==='gearDown')){
      this.event=key==='eclipse'?d.eclipse:d.split
      this.screenTo('brief')
      this.audio.cue('click')
      return
    }
    if(!r&&!d.trial&&(
      sc==='home'&&(key==='exhibit'||key==='tryCar'||pad&&key==='reset')||
      sc==='map'&&this.atlas.practice&&key==='exhibit'||
      play&&d.atExhibition&&(key==='race'||key==='confirm'))){
      this.event=d.exhibition
      this.screenTo('brief')
      this.audio.cue('click')
      return
    }
    if(sc==='map'&&!r&&!d.trial&&(key==='pin'||key==='tryCar'||pad&&key==='reset')){
      this.atlas.togglePin()
      this.career.pinForecast=undefined
      this.selectEvent();this.audio.cue('click');return
    }
    if(key==='challenges'&&!r&&!d.trial&&(sc==='map'||play||sc==='home')){
      if(sc!=='map'){
        this.screenTo('map')
        if(!this.atlas.challenging)this.atlas.challenges()
      }else this.atlas.challenges()
      this.selectEvent();return
    }
    if(sc==='map'&&this.atlas.exploring){
      const a=this.atlas,t=a.travel
      if(key==='trips'||key==='telemetry'||pad&&key==='camera'){
        if(t)a.selectSpot(a.selectedSpot)
        else a.selectTrip(d.tripFor(d.places[a.selectedSpot]))
        this.selectEvent();this.audio.cue('click');return
      }
      if(t){
        if(key==='depart'||key==='confirm'&&this.focused<0){
          if(t.trip===d.trip||d.startTrip(t.trip)){this.audio.cue('confirm');this.play()}
          return
        }
        if(key==='parkTrip'){
          d.pauseTrip()
          this.audio.cue('back')
          this.play()
          return
        }
        if(key.startsWith('stop-')||prev||next){
          if(prev||next)a.selectTrip(d.trips[mod(d.trips.indexOf(t.trip)+dir,d.trips.length)])
          else a.inspectStop(+key.slice(5))
          this.selectEvent();this.audio.cue('click');return
        }
      }
    }
    if(key==='explore'&&!r&&(sc==='map'||play||sc==='home')){
      if(sc!=='map'){
        this.screenTo('map')
        if(!this.atlas.exploring)this.atlas.browse()
      }else this.atlas.browse()
      this.selectEvent();this.audio.cue('click');return
    }
    if(key==='practice'&&!r&&(sc==='map'||play||sc==='home')){
      if(sc!=='map')this.screenTo('map')
      this.atlas.selectPractice();this.selectEvent()
      return
    }
    if(play){
      switch(key){
        case 'telemetry':this.hud.dynamics.toggle();break
        case 'statistics':this.hud.toggleStats();break
        case 'camera':
          c.options.view=mod(c.options.view+1,cameraNames.length)
          c.save()
          d.message(cameraNames[c.options.view],'',1.35);break
        case 'reset':this.rumble.stop();this.audio.stopPace();d.reset();this.camera.reset();this.effects.clear();break
        case 'pause':case 'cancel':this.screenTo('pause');break
        case 'settings':this.screenTo('options');break
        case 'map':case 'garage':if(!r)this.screenTo(key);break
        case 'lights':this.fleet.lights=!this.fleet.lights;d.message('Headlights '+(this.fleet.lights?'on':'off'),'',1.28);break
        case 'photo':this.screenTo('photo');break
        case 'race':case 'confirm':
          if(!r&&d.nearby){this.event=d.nearby;this.screenTo('brief')}
          else if(!r&&this.hud.rival!==undefined){
            const event=duelEvent(d,this.cruise,this.hud.rival)
            if(event){
              c.pinForecast=undefined
              this.event=event
              this.screenTo('brief')
            }else d.message('No clear start','Follow the driver onto a straight',1.8)
          }
          else if(!r&&key==='confirm')d.message('Drive to the flags',pad?'View opens the map':'M opens the island map',2.4)
          break
      }
      return
    }
    if(sc==='photo'&&(key==='camera'||prev||next)&&this.subjects.length){
      const index=this.subject?this.subjects.indexOf(this.subject)+1:0
      this.subject=this.subjects[mod(index+dir,this.subjects.length+1)-1]
      this.lens.orbit=this.lens.pitch=this.controls.lookX=this.controls.lookY=0
      this.lens.zoom=1
      this.audio.cue('click');this.paint();return
    }
    if(sc==='brief'){
      if(key==='invasion'&&this.event.special?.kind==='eclipse'){
        c.options.air=2
        c.save();this.airshow.preload(2);void this.audio.preloadFlight(true)
        this.audio.cue('click');this.paint();return
      }
      const fit=key==='fitSetup'||key==='telemetry'||pad&&key==='camera'
      if(this.event.special?.kind==='pin'&&this.event.rival!==undefined&&(key==='garage'||fit))return
      if(fit){
        this.screenTo('garage',false,true,true)
        this.audio.cue('click')
        return
      }
    }
    if(sc==='garage'&&(key==='workshop'||key==='telemetry'||pad&&key==='camera')){
      this.buying=false
      if(this.fitting&&this.tune){this.closePanel();return}
      this.tune=this.tune?undefined:c.tune(VEHICLES[this.shopping].body)
      this.audio.cue('click');this.paint();return
    }
    if(key==='back'||key==='cancel'||key==='pause'||key==='map'&&sc==='map'||key==='garage'&&sc==='garage'||
        key==='photo'&&sc==='photo'||key==='settings'&&sc==='options'){
      this.audio.cue('back')
      this.closePanel()
      return
    }
    if((key==='drive'||key==='up')&&sc==='home'&&!pad){this.play();return}
    if(key==='confirm'){
      if(this.focused>=0){
        const selected=this.focusables()[this.focused]
        if(selected){selected.click();return}
      }
      if(sc==='home'){this.play();return}
      if(sc==='pause'||sc==='options'||sc==='controls'||sc==='credits'||sc==='saves'){this.closePanel();return}
      if(sc==='map')key=this.atlas.pin.active?'pinStart':this.atlas.practice?'skidpad':!this.atlas.custom&&distance(d.car,d.starts[this.atlas.selected].marker)<39?'race':'route'
      if(sc==='forecast'){this.adjustForecast('weatherApply');return}
      if(sc==='brief')key='start'
      if(sc==='garage')key=this.tune&&!this.root.querySelector('[data-action=selectCar]')?'tryCar':'selectCar'
      if(sc==='results')key='finish'
      if(sc==='photo')key='capture'
    }
    if(!clicked&&(prev||next||key==='up'||key==='down')){
      const list=this.focusables()
      if(sc==='garage'&&!this.tune&&(key==='up'||key==='down')&&!pad){
        const colours=VEHICLES.filter(v=>v.body===VEHICLES[this.shopping].body)
        const n=colours.findIndex(v=>v.id===this.shopping)
        this.shop(colours[mod(n+(key==='up'?-1:1),colours.length)].id)
        return
      }
      if((prev||next)&&(sc==='options'||sc==='forecast')&&list[this.focused] instanceof HTMLInputElement){
        const input=list[this.focused] as unknown as HTMLInputElement
        input.valueAsNumber+=dir*(sc==='forecast'?15:5)
        input.dispatchEvent(new Event('input',{bubbles:true}))
        return
      }
      if(!((sc==='map'||sc==='garage'||sc==='brief')&&(prev||next))){
        const primary=list.findIndex(n=>n.classList.contains('primary'))
        const i=this.focused<0?(primary<0?-1:primary):this.focused
        this.focus(i+(prev||key==='up'?-1:1));this.audio.cue('click');return
      }
    }
    if(key==='drive'||key==='lights'||key==='reset'||key==='camera')return
    this.audio.cue('click')
    if(this.cycleOption(key))return
    if(key.startsWith('difficulty-')||sc==='brief'&&(prev||next)){
      if(!r)c.options.difficulty=key.startsWith('difficulty-')?+key.slice(11):mod(c.options.difficulty+dir,difficulty.length)
      c.save();this.paint();return
    }
    if(sc==='garage'){
      if(key==='tryCar'){void this.tryCar();return}
      if(this.tune&&(prev||next||key.startsWith('tune-'))){
        const choice=key.startsWith('tune-')?setups.find(t=>t===key.slice(5)):setups[mod(setups.indexOf(this.tune)+dir,setups.length)]
        if(choice){this.tune=choice;this.buying=false;this.paint()}
        return
      }
      if(key.startsWith('colour-')){this.shop(+key.slice(7));return}
      if(prev||next||key.startsWith('model-')){
        const cur=VEHICLES[this.shopping].body
        const body=key.startsWith('model-')?key.slice(6) as Body:showroom[mod(showroom.indexOf(cur)+dir,showroom.length)]
        this.shop(body===c.car.body?c.data.current:VEHICLES.find(v=>v.body===body)!.id)
        return
      }
    }
    if(sc==='map'){
      const pin=this.atlas.pin
      if(pin.active){
        if(key==='shareRace'){void copyRace(pin,d);return}
        if(key==='pinAdd'||key==='pinUndo'||key==='pinLoop'){
          if(key==='pinAdd'&&pin.route)pin.add(d)
          if(key==='pinUndo')pin.remove(d)
          if(key==='pinLoop')pin.toggleLoop(d)
          this.selectEvent()
          return
        }
        if(key==='pinStart'){
          if(pin.event){this.event=pin.event;this.screenTo('brief')}
          return
        }
        if(key.startsWith('pin-')){pin.adjust(key);this.selectEvent();return}
        if(prev||next){
          pin.cycle(d,dir)
          if(this.atlas.zoom>1.1)this.atlas.centre()
          this.selectEvent();return
        }
      }
      switch(key){
        case 'previous':case 'next':
          if(this.atlas.challenging)this.atlas.selectChallenge(this.atlas.selectedChallenge+dir)
          else if(this.atlas.exploring)this.atlas.selectSpot(this.atlas.selectedSpot+dir)
          else this.atlas.select(this.atlas.selected+dir)
          this.selectEvent();return
        case 'zoomIn':case 'zoomOut':this.atlas.scale(key==='zoomIn'?1.5:1/1.5);this.drawMap();return
        case 'locate':case 'fit':this.atlas.centre(key==='locate');this.drawMap();return
        case 'route':this.route();return
        case 'clear':d.setDestination(null);this.play();return
        case 'skidpad':case 'runway':case 'jumps':if(d.practice(key==='jumps'?'jumps':key==='runway')){this.traffic();this.play()}return
        case 'retryChallenge':if(d.retryChallenge(d.challenges.sites[this.atlas.selectedChallenge])){this.traffic();this.play()}return
        case 'visit':if(d.visit(d.places[this.atlas.selectedSpot])){this.traffic();this.play()}return
        case 'travel':if(d.travel(d.starts[this.atlas.selected])){this.traffic();this.play()}return
        case 'race':this.event=d.starts[this.atlas.selected];this.screenTo('brief');return
      }
    }
    switch(key){
      case 'home':d.save();this.screenTo('home',true);break
      case 'play':this.play();break
      case 'map':if(!r&&sc!=='garage'&&sc!=='brief')this.screenTo('map');break
      case 'garage':if(sc==='results')this.leave(true);else if(!r)this.screenTo('garage');break
      case 'settings':this.screenTo('options');break
      case 'controls':case 'credits':this.screenTo(key);break
      case 'photo':if(sc==='pause')this.screenTo('photo');break
      case 'selectCar':this.selectCar();break
      case 'finish':case 'leave':this.leave();break
      case 'replay':case 'start':void this.begin().catch(this.onError);break
      case 'capture':this.capturing=true;break
      case 'photoOut':case 'photoIn':this.zoomPhoto(key==='photoIn'?.84:1.18);break
    }
  }
  private saveImage(){
    this.capturing=false
    this.audio.cue('photo')
    const shot=this.screen==='results'?'Finish-'+this.drive.session!.event.name:
      (this.subject?this.skyCam.title(this.subject)+'-':'')+this.drive.town
    const name=`Bornholm-76-${shot.replace(/[^\p{L}\p{N}-]+/gu,'-')}-${Date.now()}.png`
    this.stage.renderer.domElement.toBlob(blob=>{
      if(!blob)return
      const link=document.createElement('a')
      link.download=name
      link.href=URL.createObjectURL(blob)
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),2000)
    },'image/png')
  }
  private simulation(dt:number,command:DriveInput){
    this.accumulator+=Math.min(.167,dt)
    const aids=handlingModes[this.career.options.handling]
    command.cornerHelp=aids.cornerHelp
    command.stability=aids.stability
    command.steerResponse=steeringModes[this.career.options.steering].response
    command.manual=this.career.options.manual
    const d=this.drive
    for(;this.accumulator>=FIXED_DT;this.accumulator-=FIXED_DT){
      if(this.accumulator<2*FIXED_DT)this.poses.remember(d.car,d.session?.entrants??this.cruise.entrants,d.playerChanged)
      this.island.setConditions(this.clock.tick(FIXED_DT))
      const before=d.playerChanged,motion=this.inputOverride?.(d)??command
      const prize=d.jumps.bonus||d.challenges.bonus,notice=d.notice
      d.tick(motion)
      if(d.notice!==notice&&d.notice?.visit)this.audio.cue(d.trip?'gate':'record')
      if(d.session)this.recording?.tape.record()
      if(!d.session){
        this.cruise.tick(d.car,FIXED_DT)
        if(d.tickChain(this.cruise.entrants))this.audio.cue('record')
        else if(!prize&&(d.jumps.bonus||d.challenges.bonus))this.audio.cue('gate')
      }else for(const event of d.session.signals.splice(0)){
        this.audio.cue(event==='finish'&&d.session.result?.place===1&&(d.session.event.field>1||d.session.mako)?'victory':event,d.session)
        if(event==='return'){this.rumble.stop();this.audio.stopPace();this.effects.clear();this.camera.reset()}
      }
      if(before!==d.playerChanged)this.rumble.stop()
      else if(this.career.options.rumble&&this.controls.drivingPad&&!this.inputOverride)this.rumble.sample(d.car)
      if(d.trial?.time===0){this.returnCar();break}
      if(d.session?.result){
        // Seal both recordings once at the official finish time. Results and
        // subsequent camera switches are readers, never recording ticks.
        this.recording?.air?.record(d.session.result.time,this.airshow.air)
        if(d.watch)this.trials.finish()
        this.onward=finishLink(d)
        this.screenTo('results',true);break
      }
    }
    const race=d.session,o=this.career.options
    if(race&&o.notes&&this.screen==='play'){
      const active=!document.hidden&&!o.muted&&o.volume>0&&!race.missed&&!race.wrongWay&&
        !race.offCourse&&!race.player.hiddenFor&&!d.car.controls.reverse
      const call=this.navigator.update(race,active)
      if(!active)this.audio.stopPace()
      else if(call)this.audio.pace(call.phrase,call.next,o.notes)
    }
  }
  private render(dt:number){
    const opt=this.career.options,d=this.drive
    const show=this.display,playing=this.screen==='play',photo=this.clock.photography
    const playback=this.screen==='replay'?this.playback:undefined
    const finish=this.screen==='results'&&this.recording?.tape.ready?this.recording.tape:undefined
    const review=playback?.advance(dt)??this.retake?.advance(dt)
    if(this.makoFinish&&(this.capturing||!this.makoFinish.advance(dt))){
      this.makoFinish=undefined
      this.root.querySelector('.mako-caption')?.remove()
      this.syncAudio()
    }
    const finale=this.makoFinish
    const frame=review?.frame??finish?.sample(finale?.elapsed??finish.end)
    const sceneDt=review?.dt??(playing||finale?dt:0)
    if(show||playing)this.time+=dt
    let time=this.time,sky=this.clock.sample()
    if(frame){
      const recorded=this.recording!,plan={...recorded.plan}
      const elapsed=(finale?.elapsed??frame.elapsed)-recorded.start
      advance(plan,elapsed)
      time=recorded.base+elapsed
      sky=skyAt(plan,undefined,time)
      if(review?.cut)this.reviewGeneration--
    }
    // Menus can show real wind and rain without advancing a race or forecast.
    sky.time=time
    this.stage.sky.setConditions(sky)
    this.stage.film.setWet(sky.damp)
    this.stage.film.setBloom(opt.bloom)
    this.island.setConditions(sky)
    const hero=this.fleet.hero,id=hero.spec.id
    if(show&&id===this.showId)this.setPreview()
    const preview=this.booth?.id===id&&(show||d.trial?.id===id)
    const coat=preview?(show&&this.controls.rear?undefined:this.booth!.choice):this.career.data.paint[id]
    if(hero!==this.painted||coat!==this.applied){
      // A hard paint change at the same camera pose must not carry a dark
      // outline from the previous shade through temporal reconstruction.
      const changed=hero!==this.painted||coat?.colour!==this.applied?.colour||coat?.finish!==this.applied?.finish
      this.painted=hero
      this.applied=coat
      if(changed){
        hero.setEnamel(paintFor(coat)?.hex,coat?.finish)
        this.stage.film.cut()
      }
    }
    const runs=show?[]:frame?.entrants??d.session?.entrants??this.cruise.entrants
    const {film,camera,shadows,probe}=this.stage
    if(show)this.showroomTime+=dt
    if(playing)this.poses.present(this.accumulator/FIXED_DT,d.playerChanged)
    if(finale&&finish&&frame)this.fleet.update(finale.car(frame.car,this.fleet.hero.spec,finish.end),[],time)
    else if(frame)this.fleet.update(frame.car,runs,time,false,undefined,{event:d.session!.event,elapsed:frame.elapsed})
    else this.fleet.update(show?this.preview:d.car,runs,time,show,this.poses,d.session??undefined)
    const car=this.fleet.cars[0]
    if(d.watch&&d.session)this.ghost.show(frame?.elapsed??(d.session.elapsed+this.accumulator-FIXED_DT),car)
    const star=this.recording?.mako?.sample(finale?.elapsed??frame?.elapsed??d.session!.elapsed,car)
    const battle=star??(review?this.recording?.air?.sample(review.frame.elapsed,review.cut)??null:undefined)
    const wing=!!(star||this.airshow.hangar&&battle?.mode)
    const previous=this.airborne
    const airborne=this.airborne=!!(photo&&this.subject||playback?.wing&&wing)
    let cut=false
    if(airborne){
      hero.setCockpit(false)
      if(photo){
        const c=this.controls,l=this.lens
        l.orbit=angle(l.orbit-c.lookX*.005+c.stickX*dt*2.7)
        l.pitch=clamp(l.pitch+c.lookY*.0037-c.stickY*dt*1.6,-1.55,1.51)
        c.lookX=c.lookY=0
        cut=this.skyCam.shoot(star??this.airshow.air,0,!previous,this.subject!,l.orbit,l.pitch,l.zoom)
      }else cut=this.skyCam.shoot(battle!,sceneDt,!previous||!!review?.edit,'director')
    }else if(finale&&star){
      hero.setCockpit(false)
      finale.shoot(camera,star.aircraft[0])
      cut=true
    }else if(finish){
      hero.setCockpit(false)
      this.finishCam.shoot(d.session!.event,finish,car,this.fleet.cars,sky)
      cut=true
    }else if(this.retake&&review){
      cut=review.cut
      if(cut)this.camera.reset()
      this.camera.drive(car,hero,opt.view,this.controls,dt,0,this.reviewGeneration)
    }else if(review)cut=this.broadcast!.shoot(review.frame,hero,playback!.mode,sceneDt,previous||review.edit,this.controls,opt.motion)
    else if(show){
      hero.setCockpit(false)
      if(this.screen==='home')this.attract.show(this.camera,car,hero.spec,this.showroomTime,dt,this.controls,opt.motion)
      else this.camera.showroom(car,this.showroomTime,dt,this.controls,this.screen==='garage')
    }else if(photo)this.camera.photo(car,hero,dt,this.controls)
    else this.camera.drive(car,hero,opt.view,this.controls,playing?dt:0,opt.motion,d.playerChanged,
      d.session?.light&&opt.air===2?d.session.elapsed:0)
    playback?.flight(wing,this.skyCam.label)
    this.stage.grove.sightline(camera,!show&&!photo&&!airborne&&!finale&&(frame?!hero.cockpit:opt.view<2||this.controls.rear)?car:undefined)
    updateWind(time,sky.wind)
    this.course.update(d,windPhase.value,!show&&!photo,frame,!!finish&&!finale)
    this.gates.update(car,!show&&!d.session&&!d.trial,sky.night)
    if(this.effectStamp!==d.playerChanged||review?.cut){this.effects.clear();this.effectStamp=d.playerChanged}
    this.effects.setConditions(sky,hero.cockpit,show?{rig:hero,car}:undefined)
    this.effects.update(sceneDt,camera,show?[]:this.fleet.visible,film.distance,review?undefined:d.obstacles.breakables.active)
    if(playing||review)this.stage.wake.update(this.fleet.cars,time,review?this.reviewGeneration:d.playerChanged)
    this.airshow.update(sceneDt,car,sky,camera,opt.air,show,this.quality.tier,battle)
    if(this.screen==='photo'&&!this.subjects.length&&this.airshow.hangar&&this.airshow.air.mode){
      this.subjects=this.skyCam.subjects(this.airshow.air)
      if(this.subjects.length)this.paint()
    }
    if(d.session&&this.recording&&playing){
      this.recording.air?.record(d.session.elapsed,this.airshow.air)
      this.recording.states?.capture(this.time)
    }
    shadows.update(this.fleet.cars,camera)
    probe.update(hero,this.fleet.visible,time,film.distance)
    this.stage.headlights.update(camera,this.fleet.visible,show||this.fleet.lights,opt.light,film.distance,sky)
    this.stage.mirror.watch(hero,this.fleet.visible,time,this.quality.tier,playing||this.screen==='wait'||!!review,review?this.reviewGeneration:d.playerChanged)
    const shutter=!cut&&!airborne&&sceneDt>0?roadShutter(car.speed,opt.motion,dt):0
    if(finish&&!finale){
      const lamp=this.stage.headlights.unusedStreetLight??this.airshow.spill
      this.finishCam.expose(lamp,car,sky,()=>this.stage.render(time,film.distance,shutter))
    }
    else this.stage.render(time,film.distance,shutter)
    if(playback){
      const mic=airborne?this.skyCam.mic:this.broadcast!.mic
      if(this.replayRunning!==!!playback.rate)this.syncRadio()
      this.audio.setPaused(!playback.rate)
      this.audio.replay(car,this.fleet.audible,mic,playback.rate,cut,airborne)
      this.audio.flight(battle,mic,mic.heading,hero.cockpit)
      playback.clips.tick(!!playback.rate)
    }
    if(finale)this.audio.flight(star,finale.mic,finale.mic.heading,false,finale.age)
    if(this.capturing)this.saveImage()
    if(playing){
      const land=this.island.land(car.x,car.z)
      this.audio.update(car,this.fleet.audible,{race:d.session,sceneTime:time,view:cameraNames[opt.view],heading:this.camera.heading,
        strikes:d.obstacles.breakables.active,wet:sky.damp,rain:sky.rain,wind:sky.wind,night:sky.night,wiperPhase:this.effects.wiperPhase,town:land==='town'?.9:.05,coast:sat((8-car.y)/6)})
      this.audio.flight(star??this.airshow.air,car,this.camera.heading,hero.cockpit)
      const rival=d.challenges.phase==='idle'?duelRival(d,this.cruise,this.hud.rival):undefined
      // Only offer a duel once the opponent's model has finished loading.
      this.hud.update(dt,camera,runs,rival!==undefined&&this.fleet.visible.some(e=>e.rig.spec.id===rival)?rival:undefined)
      this.hud.readout(this.clock.live)
      if(this.hud.showStats)this.hud.stats(this.stage.backend,this.quality.fps,this.quality.label)
    }
  }
  async run(ready:()=>void){
    this.traffic()
    // Warm the actual saved driving view under the loading photograph.
    // The title camera looks the other way and hides the traffic, flight
    // and course materials. 'wait' leaves clocks and controls untouched.
    this.render(0)
    ready()
    this.hud.warm()
    await new Promise(requestAnimationFrame)
    this.render(0)
    this.screenTo('home',true)
    this.render(0)
    const battle=this.openLink()
    window.addEventListener('hashchange',()=>this.openLink())
    requestAnimationFrame(this.frame)
    // Keep the campaign cover up through the first briefing. On a
    // slow connection reveal the cancellable equipment screen instead.
    if(battle)await Promise.race([battle,new Promise(resolve=>setTimeout(resolve,1500))])
  }
  private frame=(now:number)=>{
    try{
      if(this.front?.active){
        if(document.hidden){this.lastTime=0;this.pacer.reset()}
        else if(this.pacer.draw(now,this.front.moving)){
          const real=this.lastTime?(now-this.lastTime)*.001:1/60
          this.lastTime=now
          this.front.frame(clamp(real,0,.17))
          this.quality.check(real,this.front.playing)
          this.frameCounter++
        }
        requestAnimationFrame(this.frame)
        return
      }
      const input=this.controls.sample()
      const pad=this.controls.drivingPad,gain=padFeedback[this.career.options.rumble].gain
      if(!pad||!gain||this.inputOverride||document.hidden)this.rumble.stop()
      if(document.hidden){this.lastTime=0;this.pacer.reset();requestAnimationFrame(this.frame);return}
      const real=this.lastTime?(now-this.lastTime)*.001:1/60
      const playing=this.screen==='play'
      const live=playing||!!this.makoFinish||!!this.retake?.moving||this.screen==='replay'&&!!this.playback?.rate||this.screen==='forecast'||this.screen==='photo'||this.screen==='garage'||this.screen==='home'
      if(!this.pacer.draw(now,live)){requestAnimationFrame(this.frame);return}
      this.lastTime=now
      const dt=clamp(real,0,.17)
      if(playing){
        this.simulation(dt,input)
        if(this.screen==='play'&&pad&&gain&&!this.inputOverride){
          this.rumble.flush(pad,gain,now,!!(input.throttle||input.brake||input.steer||input.handbrake))
        }
      }
      if(this.screen!=='map'&&this.screen!=='wait')this.render(dt)
      this.quality.check(real,playing)
      this.frameCounter++
      requestAnimationFrame(this.frame)
    }catch(error){this.onError(error)}
  }
}
