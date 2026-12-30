import './interface.css'
import type {Game} from '../game'
import {Car,FIXED_DT} from '../drive/physics'
import {setupSpec} from '../drive/setups'
import {handlingModes,steeringModes,qualityNames,scaleNames,padFeedback} from '../profile'
import {mod,sat} from '../math'
import {skyAt,advance,timeText,dayLengths,weatherNames,modes,moments,type SkyPlan} from '../world/conditions'
import {BattleControls,type Phase,type FrontAction} from './controls'
import {Theatre} from './theatre'
import {Briefing} from './briefing'
import {Campaign,initialPlan,onCarrier,planPush,type Deployment,type PushOrder} from './gameplay'
import {Dispatch} from './dispatch'
import {mobilise} from './fieldworks'
import {keepScenery} from './shock'
import {inventory,type Cargo} from './delivery'
import {Journal,startSky,squadModes} from './journal'
import {opposition} from './opposition'
import {enemy,flying,armour,fronts} from './sides'
import type {Side,Ride} from './battleTypes'
import {kits} from './arsenal'
import {Survey,available} from './chart'
import {briefing,strategy,help,breakroom,options,supply,flights,type View} from './panels'
import {act,ticks} from './insignia'
import {Visor} from './hud'
import {BattleReview} from './review'
import {campaignLimit,battleLimit,longWar} from './victory'
import {touchControls} from './touch'

const cycle=<T>(a:readonly T[],v:T,step=1)=>a[mod(a.indexOf(v)+step,a.length)]
const panel={supply,brief:briefing,deploy:strategy,map:strategy,settings:options,help,pause:breakroom,results:breakroom}
const loading=(message:string)=>`<img class="iw-cover" src="./season/island-war.webp" alt=""><div class="iw-plate"></div><div class="iw-loading" role="status">${ticks}<h2>Island War</h2>
  <p>${message||'Preparing the island…'}</p>${act('exit','Back to racing','iw-wide')}</div>`

/** Own the island while deployed, including its clock and rendering.
 * Nothing here advances the road career or charges for a destroyed car. */
export class FrontMode implements View {
  private journal=new Journal()
  readonly prefs=this.journal.prefs
  private survey:Survey
  private review:BattleReview
  private prior:'pause'|'results'='pause'
  private calls:Dispatch
  private screen=document.createElement('section')
  private sheets=document.createElement('div')
  private canvas=document.createElement('canvas')
  private visor:Visor
  readonly controls:BattleControls
  private room?:Briefing
  private art?:Theatre
  private pending?:Promise<Theatre>
  private generation=0
  private deckRequest=0
  private undoScenery?:()=>void
  private standDown?:()=>void
  private desk=false
  private prepareAfter=Infinity
  private showing=false
  private resize=false
  private accumulator=0
  private newFrame=true
  private weather=skyAt(startSky())
  private lastTouch=''
  private notice=''
  private until=0
  private focusItem=''
  private from:Phase='brief'
  private before?:{c:Campaign,sky:SkyPlan}
  private stats=false
  c!:Campaign
  plan=initialPlan()
  sky=startSky()
  phase:Phase='closed'
  help:View['help']='foot'
  expanded=false
  cargo:Cargo='car'
  focus=-1
  pendingPush?:PushOrder
  warning=''
  anew=false

  constructor(readonly g:Game,private leave:()=>void){
    this.screen.id='front'
    this.screen.hidden=true
    this.screen.setAttribute('aria-label','Island War')
    this.sheets.className='iw-sheets'
    this.canvas.setAttribute('aria-hidden','true')
    this.screen.append(this.canvas,this.sheets)
    document.body.append(this.screen)
    this.survey=new Survey(g.atlas)
    this.review=new BattleReview(this.survey)
    this.calls=new Dispatch(g.audio)
    this.visor=new Visor(this.canvas,this.survey)
    this.controls=new BattleControls(g.stage.renderer.domElement,k=>this.key(k),()=>this.wake(),n=>{
      const ride=fronts[this.plan.side][n]
      if(this.phase==='deploy'&&ride)this.action('ride-'+ride)
      if(this.phase==='supply'){
        const kind=inventory[this.c.p.side][n]
        if(kind)this.action('cargo-'+kind)
      }
    })
    this.screen.addEventListener('click',e=>{
      const b=e.target instanceof Element?e.target.closest<HTMLElement>('[data-iw]'):null
      if(!b||!this.active)return
      this.wake()
      this.focusItem=''
      b.blur()
      this.action(b.dataset.iw!)
    })
    this.screen.addEventListener('pointermove',()=>{
      if(this.focusItem){
        this.sheets.querySelector('.focus-ring')?.classList.remove('focus-ring')
        this.focusItem=''
      }
    })
    window.addEventListener('resize',()=>{if(this.active)this.resize=true})
    window.addEventListener('pagehide',()=>{if(this.active)this.save()})
  }

  get active(){return this.phase!=='closed'}
  get subtitle(){return this.calls.text}
  get playing(){return this.phase==='play'||this.phase==='down'}
  get moving(){return this.playing||this.phase==='brief'||this.phase==='supply'&&this.desk}
  get touch(){return this.controls.touch}
  get pad(){return this.controls.pad}
  get saved(){return this.journal.persisted}

  private campaign(seed:number){
    const {island,stage,career,net}=this.g,o=career.options
    const car=new Car(career.car.body,setupSpec(career.car.body,career.tune()))
    const c=new Campaign(island,net,stage.obstacles,car,seed)
    c.difficulty(this.prefs.enemy)
    const {cornerHelp,stability}=handlingModes[o.handling]
    c.road.assists({cornerHelp,stability,steerResponse:steeringModes[o.steering].response})
    return c
  }
  async enter(pad=false){
    const gen=++this.generation
    this.before=undefined
    this.anew=false
    this.warning=this.notice=''
    this.stats=this.g.hud.showStats
    this.controls.pad=pad
    this.screen.hidden=false
    this.plan=initialPlan()
    this.set('loading')
    this.wake()
    this.pending??=Theatre.load(this.g)
    // An airfield deployment should never appear to float over open water
    // while the ship is still downloading. Keep mainland play independent.
    void this.g.airshow.flotilla.prepareDeck().catch(()=>{})
    this.standDown??=mobilise(this.g.island,this.g.net,this.g.stage.obstacles)
    this.c=this.campaign(this.journal.seed??76)
    this.sky=this.journal.resume(this.c)??startSky()
    this.plan=this.c.plan
    this.focus=-1
    try{
      const art=await this.pending
      if(gen!==this.generation)return
      this.art=art
      this.room??=new Briefing(this.g,art)
      this.showing=true
      this.undoScenery=keepScenery(this.g.stage.obstacles)
      art.enter()
      this.set('brief')
    }catch(error){
      this.pending=undefined
      if(gen!==this.generation)return
      console.warn('Island War preparation failed',error)
      this.warning='Couldn’t load the field equipment. Return to racing and try again.'
      this.paint()
    }
  }
  private save(){
    const {c,sky}=this.before??this
    if(c?.started)this.journal.save(c,sky)
  }
  private exit(){
    this.generation++
    this.save()
    this.controls.set('closed')
    this.phase='closed'
    this.before=undefined
    this.screen.hidden=true
    this.sheets.replaceChildren()
    this.review.close()
    this.visor.clear()
    this.calls.clear()
    this.g.audio.combat(null)
    void this.g.audio.frontScore('off',this.plan.side)
    if(this.showing){
      if(this.desk)this.room?.clear()
      this.art?.leave()
      this.g.stage.camera.clearViewOffset()
      this.desk=this.showing=false
    }
    this.undoScenery?.()
    this.undoScenery=undefined
    this.standDown?.();this.standDown=undefined
    this.leave()
  }
  private wake(){
    if(!this.active)return
    const {audio}=this.g
    void audio.resume()
    void audio.preloadFlight(true)
    void audio.preloadCombat()
    this.calls.prepare(this.prefs.radio)
  }
  sound(){
    const {career,audio}=this.g,o=career.options
    const p=this.phase
    const score=document.hidden||!this.active?'off':p==='results'?
      this.c.war.score.winner===this.c.p.side?'win':'loss':this.playing?'field':p==='brief'||p==='loading'?'brief':'map'
    audio.radio.configure(o.radio,o.music,false,false)
    audio.setVolume(o.volume)
    audio.setMuted(o.muted)
    audio.setPaused(!this.playing||document.hidden)
    if(this.active&&!document.hidden)this.calls.prepare(this.prefs.radio)
    void audio.frontScore(score,this.plan.side,this.prefs.score)
  }
  private set(p:Phase){
    const was=this.phase
    this.phase=p
    if(p!=='deploy'&&p!=='settings'&&p!=='help')this.pendingPush=undefined
    if((was==='history'||was==='pause'||was==='results')&&p!=='history')this.review.close()
    this.expanded=false
    this.accumulator=0
    this.newFrame=true
    this.focusItem=this.warning=this.lastTouch=''
    this.screen.dataset.phase=p
    this.controls.set(p)
    this.controls.mouse=this.prefs.mouse
    this.controls.inverted=this.prefs.inverted
    if((p==='brief'||p==='supply'&&innerWidth>=980&&innerHeight>=580)&&!this.desk){
      this.g.effects.clear()
      this.g.airshow.update(0,this.c.p,this.weather,this.g.stage.camera,0,true,this.g.quality.tier,null)
      this.desk=true
    }
    if(this.playing||p==='pause')this.closeDesk()
    if(!this.playing)this.visor.clear()
    if(p==='pause'||p==='down'||p==='results'||was==='play'&&!this.playing)this.save()
    this.sound()
    if(p!=='play'||was==='results')this.calls.clear()
    if(p==='results'&&(was==='play'||was==='down'))this.calls.result(this.c,this.prefs.radio)
    this.paint()
    if(p==='play'){
      if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
      this.controls.capture()
    }
  }
  private map(){
    const node=this.sheets.querySelector<HTMLElement>('.iw-map')
    if(!node)return
    const orders=this.phase==='map'
    const side=orders?this.c.p.side:this.plan.side
    const front=!orders&&this.focus<0&&!onCarrier(this.plan)&&(!flying(this.plan.ride)||this.plan.entry==='front')
    this.survey.map(node,this.c,side,front?this.c.war.front(side).goal.id:this.focus,orders,onCarrier(this.plan),front)
  }
  private paint(){
    this.deckRequest++
    this.screen.dataset.side=this.plan.side
    this.screen.classList.toggle('iw-show-vehicle',this.desk&&this.phase==='supply')
    this.canvas.hidden=!this.playing
    if(this.playing){
      const shape=this.phase==='play'&&this.touch&&!this.pad?this.c.p.ride:''
      if(this.lastTouch!==shape||!shape&&this.sheets.childElementCount){
        this.sheets.innerHTML=shape?touchControls(shape):''
        this.lastTouch=shape
      }
      return
    }
    const p=this.phase
    if(p==='history'){this.review.show(this.sheets);return}
    const scroll=['.iw-intro','.iw-guide','.iw-desk','.iw-detail','.iw-respite'].map(q=>
      ({q,top:this.sheets.querySelector(q)?.scrollTop??0}))
    this.sheets.innerHTML=p==='loading'?loading(this.warning):p in panel?panel[p as keyof typeof panel](this):''
    if(p==='map'||p==='deploy')this.map()
    if(p==='pause'||p==='results')this.review.overview(this.sheets,this.c)
    // Wait until the player stops cycling kits or spawn locations.
    this.prepareAfter=p==='deploy'?performance.now()+147:Infinity
    for(const {q,top}of scroll){
      const node=this.sheets.querySelector(q)
      if(node&&top)node.scrollTop=top
    }
    if(this.focusItem)this.highlight(this.focusItem)
  }

  private highlight(id:string){
    this.sheets.querySelector('.focus-ring')?.classList.remove('focus-ring')
    const entry=this.sheets.querySelector<HTMLElement>('[data-iw="'+id+'"]')
    this.focusItem=entry?id:''
    if(!entry)return
    entry.classList.add('focus-ring')
    entry.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  private key(k:FrontAction){
    const p=this.phase
    if(!this.active)return
    if(p==='loading'){if(k==='back'||k==='cancel')this.exit();return}
    if(k==='accept'){
      const id=this.focusItem||this.sheets.querySelector<HTMLElement>('.iw-main')?.dataset.iw
      if(id)this.action(id)
      return
    }
    const nav=k==='up'||k==='down'||k==='left'||k==='right'
    const delta=k==='left'||k==='up'||k==='previous'?-1:1
    const vertical=k==='up'||k==='down'
    const plan=this.plan
    if(p==='brief'&&nav&&!vertical){this.action('team');return}
    if(p==='supply'&&nav){
      this.action('cargo-'+cycle(inventory[this.c.p.side],this.cargo,delta))
      return
    }
    if((p==='pause'||p==='results')&&nav&&this.review.scrub){
      if(!vertical){
        this.review.scrub(delta)
        this.highlight('timeline')
        return
      }
      this.review.scrub(0)
    }
    if(p==='history'&&(nav&&!vertical||k==='next'||k==='previous')){
      this.action(delta<0?'earlier':'later');return
    }
    if(p==='deploy'||p==='map'){
      if(nav&&!vertical){
        this.focusItem=''
        const posts=[...this.c.war.points,...this.c.war.crossings].map(q=>q.id)
        posts.unshift(-1)
        const id=cycle(posts,this.focus,delta)
        this.action(id<0?'auto':'post-'+id)
        return
      }
      if(p==='deploy'){
        if(k==='mode')return this.action('ride-'+cycle<Ride>(fronts[plan.side],plan.ride))
        if(k==='loadout')return this.action('kit-'+cycle(kits,plan.kit))
        if((k==='previous'||k==='next')&&plan.ride==='foot'){
          const list=plan.side==='human'?['land','drop','ship']:['land','drop']
          this.action(cycle(list,onCarrier(plan)?'ship':plan.airdrop?'drop':'land',delta))
          return
        }
        if((k==='previous'||k==='next')&&flying(plan.ride)){
          const list=flights(plan.side)
          this.action('from-'+cycle(list,plan.entry??list[0],delta))
          return
        }
      }
    }
    if(p==='help'&&nav&&!vertical){
      this.action('help-'+cycle(['front','foot','ground','sky'],this.help,delta))
      return
    }
    if(nav){
      if(!vertical&&p==='settings'&&this.focusItem){
        this.action(this.focusItem,delta);return
      }
      const list=Array.from(this.sheets.querySelectorAll<HTMLElement>('[data-iw]'))
        .filter(el=>el.offsetWidth&&el.offsetHeight&&!el.closest('.iw-head,.iw-dots,.iw-overview'))
        .map(el=>el.dataset.iw!)
      if(!list.length)return
      const origin=list.includes(this.focusItem)?this.focusItem:this.sheets.querySelector<HTMLElement>('.iw-main')?.dataset.iw
      this.highlight(cycle(list,origin??list[0],delta))
      return
    }
    if(p==='pause'){
      if(k==='respawn'||k==='mode')return this.action('redeploy')
      if(k==='team')return this.action('settings')
      if(k==='loadout')return this.action('tips')
    }
    if(k==='menu'&&p==='brief')return this.action('tips')
    this.action(k)
  }
  private back(){
    const p=this.phase
    if(this.expanded){this.action('atlas');return}
    if(p==='deploy'&&this.pendingPush){this.pendingPush=undefined;this.focusItem=this.warning='';this.paint();return}
    if(p==='history'){this.set(this.prior);return}
    if(p==='help'||p==='settings'){this.set(this.from);return}
    if(p==='pause'||p==='map'||p==='supply'){this.set('play');return}
    if(p==='play'){this.set('pause');return}
    if(p==='deploy'){this.set('brief');return}
    if(this.anew){
      this.revert()
      this.set(this.c.result?'results':'brief');return
    }
    if(p==='brief'&&this.c.alive){
      this.plan=this.c.plan
      this.set('pause');return
    }
    if(p==='results')return
    if(p!=='down')this.exit()
  }
  private revert(){
    if(!this.before)return
    this.c=this.before.c
    this.sky=this.before.sky
    this.plan=this.c.plan
    this.focus=-1
    this.anew=false
    this.before=undefined
  }
  private restart(){
    if(this.anew)return this.back()
    this.before={c:this.c,sky:this.sky}
    this.c=this.campaign((this.c.seed+1)%2147483647)
    this.c.war.score.limit=this.before.c.war.score.limit
    this.anew=true
    this.focus=-1
    this.sky=startSky()
    this.plan={...this.plan,point:undefined}
    this.set('brief')
  }
  private side(side:Side){
    const p=this.plan
    if(side===p.side)return
    const ride:Ride=flying(p.ride)?(side==='alien'?'fighter':'jet'):
      armour(p.ride)?(side==='alien'?'skimmer':'tank'):p.ride
    this.pendingPush=undefined
    p.side=side
    p.ride=ride
    p.entry=flights(side)[0]
    this.focus=-1
    this.focusItem=''
    this.sound()
  }
  private deployment(){
    this.focus=-1
    if(!this.anew&&this.c.started&&this.phase!=='brief')this.plan=this.c.plan
    if(!this.plan.entry)this.plan.entry=flights(this.plan.side)[0]
    this.set('deploy')
  }
  private closeDesk(){
    if(!this.desk)return
    this.room?.clear()
    this.desk=false
    this.g.stage.camera.clearViewOffset()
    this.art?.lens.clear()
    this.resize=true
  }
  private selection():Deployment|undefined{
    const p=this.plan
    const remote=onCarrier(p)||flying(p.ride)&&p.entry&&p.entry!=='front'
    const post=remote?undefined:this.c.war.post(this.focus)
    if(this.pendingPush){
      const path=planPush(this.c.war,p.side,post)
      if(!path||path.stamp!==this.pendingPush.stamp)return
      return {...p,point:path.site.id}
    }
    if(post&&!available(this.c,p.side,post))return
    return {...p,point:post?.id}
  }
  /** Let the renderer build the selected kit, terrain and shader pipelines
   * behind the map. A throwaway deployment can't spend a life, move the
   * player's car or dismount a live crew. Never tick the shared scenery. */
  private prepare(art:Theatre,motion:number){
    this.prepareAfter=Infinity
    const p=this.selection()
    if(!p||onCarrier(p)&&!this.g.airshow.flotilla.ready)return
    this.closeDesk()
    const {c}=this
    const sky=skyAt(this.sky,this.weather,c.time)
    this.g.island.setConditions(sky)
    const preview=this.campaign(c.seed)
    if(c.started&&!preview.restore(c.checkpoint()))return
    if(!preview.deploy(p,this.pendingPush))return
    // Prime the cockpit and the sights too. The chase camera goes last,
    // leaving terrain culling and reflections ready at the actual start.
    if(!preview.onFoot){
      preview.firstPerson=true
      art.draw(preview,sky,0,motion)
      preview.firstPerson=false
      preview.cut++
    }
    art.draw(preview,sky,0,motion)
    art.primeStreets()
    art.gun.pack(preview,()=>{
      // Draw the first ejection behind the opaque map. Use the existing
      // view so the extra pass doesn't move the camera or stream terrain.
      const {stage,quality}=this.g
      preview.p.ride='foot'
      preview.p.glide=true
      art.gun.update(preview,stage.camera,0,quality.tier,0)
      stage.film.render(sky.time,0)
      art.gun.clear()
      stage.film.cut()
    })
  }
  private deploy(){
    const p=this.selection()
    if(!p){
      this.pendingPush=undefined
      this.warning='Choose a supplied post or a neutral sector with a squad.'
      this.paint()
      return
    }
    const carrier=this.g.airshow.flotilla
    if(onCarrier(p)&&!carrier.ready){
      this.warning='Preparing the flight deck…'
      this.paint()
      const request=this.deckRequest
      // Changing a selection, backing out or closing the mode invalidates
      // this request. A stale network response must not start a sortie.
      const current=()=>this.phase==='deploy'&&request===this.deckRequest
      void carrier.prepareDeck().then(()=>{
        if(current()&&carrier.ready){this.warning='';this.deploy()}
      },()=>{
        if(!current())return
        this.warning='Carrier unavailable. Retry or select the front line.'
        this.paint()
      })
      return
    }
    this.g.island.setConditions(skyAt(this.sky,this.weather,this.c.time))
    this.c.air.cues.length=0
    if(this.anew)this.undoScenery?.()
    if(!this.c.deploy(p,this.pendingPush)){
      this.pendingPush=undefined
      this.warning='The approach changed. Check the route before deploying.'
      this.paint()
      return
    }
    this.plan=p
    this.before=undefined
    this.anew=false
    this.notice=''
    this.g.audio.combat(null)
    this.set('play')
    this.g.audio.frontCue('deploy')
    this.calls.start(this.c)
    this.save()
  }
  private tell(line:string){
    this.notice=line
    this.until=this.c.time+2.6
  }
  private adjust(id:string,delta:number){
    const {g,sky,prefs}=this,o=g.career.options
    const sensitivity=[.25,.4,.55,.7,.85,1,1.15,1.35,1.6,2,2.4]
    switch(id){
      case 'enemy':
        prefs.enemy=mod(prefs.enemy+delta,opposition.length)
        this.c.difficulty(prefs.enemy)
        break
      case 'sensitivity':prefs.mouse=cycle(sensitivity,prefs.mouse,delta);break
      case 'invert':prefs.inverted=!prefs.inverted;break
      case 'motion':prefs.motion=prefs.motion?0:1;break
      case 'hints':prefs.hints=!prefs.hints;break
      case 'markers':prefs.markers=!prefs.markers;break
      case 'music':prefs.score=!prefs.score;break
      case 'squad':prefs.radio=mod(prefs.radio+delta,squadModes.length);break
      case 'mute':o.muted=!o.muted;this.tell(o.muted?'Sound off':'Sound on');break
      case 'volume':
        o.volume=o.muted?Math.max(.1,o.volume):mod(Math.round(o.volume*10)+delta,11)/10
        o.muted=false
        break
      case 'quality':o.quality=mod(o.quality+delta,qualityNames.length);g.quality.apply();break
      case 'resolution':o.resolution=mod(o.resolution+delta,scaleNames.length);g.quality.apply();break
      case 'sun':{
        const list=moments.map(m=>m.hour).sort((a,b)=>a-b)
        sky.hour=delta>0?(list.find(h=>h>sky.hour+.05)??list[0]):
          (list.reverse().find(h=>h<sky.hour-.05)??list[0])
        this.tell(timeText(sky.hour));g.stage.film.cut();break
      }
      case 'weather':
        sky.weather=cycle(modes,sky.weather,delta)
        this.tell(weatherNames[sky.weather]);g.stage.film.cut()
        break
      case 'cycle':sky.cycle=cycle(dayLengths,sky.cycle,delta);break
      default:return false
    }
    if(['quality','resolution','mute','volume'].includes(id))g.career.save()
    else if(!['sun','cycle','weather'].includes(id))this.journal.preferences()
    this.sound()
    this.resize=true
    if(!this.playing)this.paint()
    return true
  }

  private action(id:string,delta=1){
    const p=this.phase,c=this.c,plan=this.plan
    this.warning=''
    if(id==='exit'){this.exit();return}
    if(!this.active||p==='loading')return
    if(id==='fullscreen'){
      if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{})
      else void document.documentElement.requestFullscreen?.().catch(()=>this.tell('Full screen unavailable'))
      return
    }
    if(id==='stats'){
      this.stats=!this.stats
      if(!this.playing){this.warning=this.stats?this.performanceText():'';this.paint()}
      return
    }
    if(!this.playing)this.g.audio.frontCue(['back','menu','cancel','resume'].includes(id)?'back':'select')
    if((p==='settings'||id==='mute'||id==='sun'||id==='weather')&&this.adjust(id,delta))return
    if(p==='down')return
    if(id==='supply'){
      if(p==='supply'){this.set('play');return}
      if(p!=='play')return
      if(!c.onFoot||c.p.airborne||c.p.swim||c.p.glide){this.tell('Request vehicles while on foot on land');return}
      this.cargo=inventory[c.p.side].find(r=>!c.deliveryIssue(r))??'car'
      this.set('supply')
      return
    }
    if(p==='supply'){
      if(id.startsWith('cargo-')){
        this.cargo=inventory[c.p.side].find(r=>id==='cargo-'+r)??this.cargo
        this.focusItem=''
        this.paint()
        return
      }
      if(id==='request'){
        this.warning=c.deliver(this.cargo)
        if(this.warning){this.paint();return}
        this.set('play')
        this.g.audio.frontCue('deploy')
        return
      }
    }
    if(id==='atlas'&&(p==='deploy'||p==='map')){
      this.expanded=!this.expanded
      this.focusItem=''
      this.paint()
      this.sheets.querySelector('.iw-desk')?.scrollTo(0,0)
      return
    }
    if(id==='menu'||id==='cancel'||id==='back'||id===p&&(id==='settings'||id==='map')||p==='help'&&id==='tips'){
      this.back();return
    }
    if(p==='history'){
      if(id==='history')this.back()
      else this.review.action(id)
      return
    }
    if((id==='history'||id==='highlight'||id==='timeline')&&(p==='pause'||p==='results')){
      this.prior=p
      this.review.open(c,id)
      this.set('history')
      return
    }
    if(id==='settings'||id==='tips'){
      if(p!=='help'&&p!=='settings')this.from=p
      this.help=this.from==='brief'||this.from==='deploy'||this.from==='map'?'front':flying(c.p.ride)?'sky':c.onFoot?'foot':'ground'
      this.set(id==='tips'?'help':'settings')
      return
    }
    if(p==='help'){
      if(id.startsWith('help-'))this.help=id.slice(5) as View['help']
      this.paint()
      return
    }
    if(id==='map'&&(p==='play'||p==='pause')){
      this.focus=c.orderFocus
      this.set('map')
      return
    }
    if((p==='pause'||p==='map')&&id==='resume'){this.set('play');return}
    if(p==='pause'&&id==='redeploy'){this.deployment();return}
    if(p==='results'&&id==='continue'){
      c.victorySeen=true
      this.save()
      if(c.alive)this.set('play')
      else this.deployment()
      return
    }
    if((p==='results'||p==='brief')&&id==='new'){this.restart();return}
    if((p==='map'||p==='deploy')&&(id==='pivot'||id==='duration')){
      const h=c.war.score.control
      if(h&&!c.war.score.winner&&c.war.points[h.point])this.action('post-'+h.point)
      return
    }
    if(p==='map'&&id==='command'){
      if(c.war.post(this.focus)?.base===enemy(c.p.side)){
        this.warning='Headquarters cannot be captured. Choose an approach.'
        this.paint()
        return
      }
      c.command(this.focus<0?undefined:this.focus)
      this.set('play')
      return
    }
    if((p==='map'||p==='deploy')&&(id.startsWith('post-')||id==='auto')){
      const index=id==='auto'?-1:Number(id.slice(5))
      this.pendingPush=undefined
      this.focus=this.c.war.post(index)?index:-1
      if(p==='deploy'&&(flying(plan.ride)||onCarrier(plan)))plan.entry='front'
      this.warning=''
      this.paint()
      return
    }
    if(p==='brief'||p==='deploy'){
      if(id==='duration'&&p==='brief'&&!c.started){
        c.war.score.limit=longWar(c.war.score)?battleLimit:campaignLimit
      }else if(id==='team')this.side(enemy(plan.side))
      else if(id.startsWith('side-'))this.side(id==='side-human'?'human':'alien')
      else if(p==='brief'&&id==='choose'){
        // A saved results screen has already shown its winner. Entering
        // free battle from here must honour the newly selected faction.
        if(c.result)c.victorySeen=true
        this.deployment()
        return
      }else if(p==='deploy'){
        if(id==='cancel-push'){this.pendingPush=undefined;this.warning=this.focusItem='';this.paint();return}
        if(id==='plan-push'){
          const push=planPush(c.war,plan.side,c.war.points[this.focus])
          if(!push)return
          this.pendingPush={goal:this.focus,stamp:push.stamp}
          this.warning=this.focusItem=''
          this.paint()
          return
        }
        if(id==='deploy'&&this.pendingPush){
          this.pendingPush=undefined
          this.paint()
          return
        }
        if(id==='deploy'||id==='start-push'&&this.pendingPush){this.deploy();return}
        if(id==='map-ship'&&plan.side==='human'){
          this.pendingPush=undefined
          this.focus=-1
          plan.entry='deck'
          if(plan.ride!=='jet'){plan.ride='foot';plan.airdrop=false}
          this.warning=''
          this.paint()
          return
        }
        this.expanded=false
        if(id.startsWith('kit-'))plan.kit=kits.find(k=>id==='kit-'+k)??plan.kit
        this.warning=''
        if(plan.ride==='foot'&&(id==='drop'||id==='land'||id==='ship'&&plan.side==='human')){
          plan.airdrop=id==='drop'
          plan.entry=id==='ship'?'deck':'front'
          if(id==='ship'){this.pendingPush=undefined;this.focus=-1}
        }
        if(id.startsWith('ride-')){
          const prior=plan.ride
          plan.ride=fronts[plan.side].find(r=>id==='ride-'+r)??plan.ride
          if(flying(plan.ride)&&this.focus>=0||plan.ride==='foot'&&prior!=='foot')plan.entry='front'
        }
        if(id.startsWith('from-')){
          plan.entry=flights(plan.side).find(e=>id==='from-'+e)
          if(plan.entry!=='front'){this.pendingPush=undefined;this.focus=-1}
        }
      }
      this.paint()
    }
  }
  private performanceText(){
    if(!this.stats)return ''
    const {quality,stage}=this.g
    return stage.backend+'  ·  '+Math.round(quality.fps)+' FPS  ·  '+quality.label
  }
  private mix(){
    const {c,weather:s,g}=this,p=c.p
    g.audio.combat({
      battle:c.war,player:p,island:g.island,weapon:c.armed?c.gun:undefined,power:c.power,
      rideId:c.war.mounted?.id,air:c.air,car:c.car,heading:this.art!.lens.heading,
      view:c.firstPerson?'cockpit':'chase',interior:c.firstPerson||(armour(p.ride)&&p.ads>.85),
      gliding:p.glide,swimming:p.swim,pullUp:c.air.pullUp&&!!c.air.pilot,rolling:c.air.rolling,recovery:c.air.recovery,locked:c.ball.tracker.locked,danger:c.air.danger>0,
      shuttles:this.art!.airlift.audible,cargo:c.dispatch,order:c.order?.id,objective:c.objective,actions:c.weapons.actions,sceneTime:c.time,
      wet:s.damp,rain:s.rain,wind:s.wind,night:s.night,coast:sat((8-p.y)/6),
      town:g.island.land(p.x,p.z)==='town'?.9:.05,strikes:g.stage.obstacles.breakables.active
    })
    c.weapons.actions.length=0
  }
  /** One render follows zero or more 120 Hz physics steps. Edge input
   * stays queued across skipped renders and audio consumes each event once. */
  frame(dt:number){
    const {controls,art,g}=this
    const device=this.pad
    controls.poll(this.c?.p.ride??'foot')
    const {c}=this
    if(!this.active||this.phase==='loading'||!art)return
    if(device!==this.pad&&!this.playing)this.paint()
    const redraw=this.resize
    this.resize=false
    if(this.phase==='history'){this.review.frame(dt,redraw);return}
    if(this.phase==='supply'&&this.desk){
      this.room!.vehicle(c.p.side,this.cargo,dt)
      return
    }
    if(this.phase==='brief'){
      this.room!.draw(this.plan.side,dt)
      return
    }
    const motion=this.prefs.motion*g.career.options.motion
    if(!this.playing){
      if(this.phase==='deploy'){
        if(redraw)this.map()
        if(this.prepareAfter===Infinity)art.gun.prepareNext()
        else if(performance.now()>=this.prepareAfter)this.prepare(art,motion)
        return
      }
      if(redraw){
        if(this.desk&&this.from==='supply')this.room!.vehicle(c.p.side,this.cargo,0)
        else if(this.desk)this.room!.draw(this.plan.side,0)
        else art.draw(c,skyAt(this.sky,this.weather,c.time),0,motion)
        if(this.phase==='map')this.map()
        if(this.phase==='pause'||this.phase==='results')this.review.overview(this.sheets,c)
      }
      return
    }
    if(this.newFrame){
      dt=FIXED_DT
      this.newFrame=false
    }
    this.accumulator+=Math.min(.125,dt)
    const fired=c.weapons.shotCount
    while(this.accumulator>=FIXED_DT){
      this.accumulator-=FIXED_DT
      advance(this.sky,FIXED_DT)
      g.island.setConditions(skyAt(this.sky,this.weather,c.time))
      c.tick(controls.sample(FIXED_DT))
      if(c.result)break
    }
    if(c.alive&&c.onFoot&&c.weapons.shotCount!==fired)
      controls.recoil(c.weapons.mag.profile.recoil,padFeedback[g.career.options.rumble].gain)
    if(!c.alive&&this.phase==='play')this.set('down')
    art.draw(c,this.weather,dt,motion)
    this.mix()
    this.calls.update(c,this.prefs.radio)
    c.air.cues.length=0
    if(c.result){this.set('results');return}
    if(this.phase==='down'&&c.respawnIn<=0){this.deployment();return}
    const shape=this.phase==='play'&&this.touch&&!this.pad?c.p.ride:''
    if(shape!==this.lastTouch)this.paint()
    if(shape&&flying(shape)){
      const button=this.sheets.querySelector<HTMLElement>('[data-combat=use] span')
      const label=c.air.recovery.grounded?'Exit':'Eject'
      if(button&&button.textContent!==label)button.textContent=label
    }
    if(shape&&controls.aimLatched!==this.sheets.classList.contains('iw-aiming'))
      this.sheets.classList.toggle('iw-aiming',controls.aimLatched)
    const warning=controls.fallback&&!controls.locked&&!this.pad&&!this.touch&&this.prefs.hints?
      'Click to capture mouse · Drag or use arrows to aim':''
    this.visor.draw(this,art,dt,c.time<this.until?this.notice:warning,this.performanceText())
  }
}
