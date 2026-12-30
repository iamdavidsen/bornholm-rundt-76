import * as T from 'three/webgpu'
import type {Drive} from '../race/drive'
import {Airspace,flightLead,service,type AirMode,type Listener} from '../race/airspace'
import {Hangar,loadSquadron} from './hangar'
import {Defence} from './defence'
import {Flotilla} from './flotilla'
import {SkyFire} from './skyfire'
import {MakoVisual} from './makoVisual'
import type {MakoFrame} from './makoFrame'
import {eclipse} from './lighting'
import {foldShield,liftHeight,openDoors} from '../world/taxi'
import type {SkyFrame} from '../world/conditions'
import type {Stage} from './stage'

let wingAssets:ReturnType<typeof loadSquadron>|undefined
export function aircraft(){
  if(!wingAssets)wingAssets=loadSquadron().catch(error=>{wingAssets=undefined;throw error})
  return wingAssets
}
/** Start optional downloads alongside the island, after the map and the
 * selected car are in flight. Bad optional files must not block startup. */
export function prepareAir(mode:AirMode){
  if(mode)void aircraft().catch(()=>{})
  if(mode===2)void Defence.assets().catch(()=>{})
}

/** These assets can finish in any order. A lost optional download
 * must never interrupt a race or load a bare island in its place. */
export class AirShow{
  readonly air:Airspace
  readonly flotilla:Flotilla
  hangar?:Hangar
  defence?:Defence
  private playback?:Defence
  private effects?:SkyFire
  private mako?:MakoVisual
  readonly spill=new T.PointLight(0xffcd86,0,85,2)
  private loading?:Promise<void>
  private patrols?:Promise<void>
  private retry=0
  private time=0
  constructor(private stage:Stage,private drive:Drive){
    // A late squadron download must not change the island's light layout
    // and invalidate its already compiled rendering pipelines.
    this.spill.name='Ground spill • Third Light'
    stage.scene.add(this.spill)
    this.air=new Airspace(drive.island)
    this.flotilla=new Flotilla(stage.scene)
    this.preload(drive.career.options.air)
  }
  preload(mode:AirMode){
    if(mode&&!this.loading){
      this.loading=aircraft().then(data=>{
        const wing=this.hangar=new Hangar(data,this.air)
        wing.group.visible=false
        this.stage.scene.add(wing.group)
        this.effects??=new SkyFire(this.stage.scene,this.spill)
      }).catch(e=>{this.retry=this.time+10;this.loading=undefined;console.warn('Flight assets',e)})
    }
    if(mode===2&&!this.patrols){
      this.patrols=Defence.create(this.drive).then(ground=>{
        this.defence=ground
        ground.group.visible=false
        this.stage.scene.add(ground.group)
      }).catch(e=>{this.retry=this.time+15;this.patrols=undefined;console.warn('Island patrols',e)})
    }
  }
  /** Await before entering the exhibition. The featured aircraft is required,
   * so unavailable flight assets reject here, even with ambient flights off.
   * Preparing a model does not make it visible or start the island battle. */
  async exhibit(){
    const data=await aircraft()
    if(this.mako)return
    this.effects??=new SkyFire(this.stage.scene,this.spill)
    this.mako=new MakoVisual(data)
    this.stage.scene.add(this.mako.jet)
  }
  /** Pass the same sampled Mako frame to camera, renderer and audio during
   * the exhibition. The first ordinary frame restores the ambient flight. */
  update(dt:number,car:Listener,sky:SkyFrame,camera:T.PerspectiveCamera,mode:AirMode,show:boolean,tier:number,recorded?:Airspace|MakoFrame|null,battle=false,pilot?:import('../race/airspace').Craft,deckReserved=false){
    this.time+=dt
    eclipse.value.w=0
    if(recorded&&'route' in recorded){
      if(this.hangar)this.hangar.group.visible=false
      if(this.defence)this.defence.group.visible=false
      if(this.playback)this.playback.group.visible=false
      this.flotilla.hide()
      this.stage.field.doors(0)
      if(!show&&this.mako){
        const range=this.stage.sky.visibility
        this.mako.update(recorded,camera,range)
        this.effects?.update(recorded,camera,sky,range,tier)
      }else{
        if(this.mako)this.mako.jet.visible=false
        this.effects?.hide()
      }
      return
    }
    if(this.mako)this.mako.jet.visible=false
    if(recorded!==undefined)mode=recorded?.mode??0
    if(mode&&this.time>=this.retry)this.preload(mode)
    const active=!!mode&&!show
    if(this.hangar)this.hangar.group.visible=active
    if(!battle&&active&&mode===2&&recorded&&this.defence&&!this.playback){
      this.playback=this.defence.replayCopy()
      this.stage.scene.add(this.playback.group)
    }
    const units=battle?undefined:recorded?this.playback:this.defence
    if(this.defence)this.defence.group.visible=active&&mode===2&&!recorded
    if(this.playback)this.playback.group.visible=!battle&&active&&mode===2&&!!recorded
    if(!active||!this.hangar){
      this.effects?.hide()
      this.flotilla.hide()
      this.stage.field.doors(0)
      if(recorded===undefined&&!mode&&this.air.mode)this.air.reset(car,0)
      return
    }
    const a=recorded??this.air
    if(!recorded){
      a.cues.length=0
      const {session,guide,snap}=this.drive
      const lead=mode!==2?car:session?flightLead(car,session.guidance,session.player.s):
        guide?flightLead(car,guide.line,guide.s):
        snap.distance<snap.road.width?flightLead(car,snap.road.line,snap.s,Math.cos(car.heading-snap.heading)<0):car
      a.advance(dt,lead,mode,session?.light,session?Math.min(session.player.s,session.gate?.s??session.event.length):0)
    }
    if(mode===2){
      const g=a.gate
      eclipse.value.set(g.x,g.y,g.z,g.radius*49*(g.showcase||1))
    }
    const range=this.stage.sky.visibility
    // Stow the safety barrier with the starboard elevator level while
    // a pilot is recovering, on foot or collecting a serviced aircraft.
    const deckTime=deckReserved?7:a.time-a.ready.deck+service.deck
    const ships=this.flotilla.update(camera,sky,this.stage.film.distance,range,liftHeight(deckTime),foldShield(deckTime))
    this.hangar.update(a,camera,ships,range+120)
    this.hangar.rift.opening.value=battle?Math.min(.744,Math.max(0,(103-camera.position.distanceTo(a.gate))/91)):0
    this.stage.field.doors(openDoors(a.time-a.ready.ronne+service.ronne))
    if(mode===2)units?.update(a.time,camera.position,a.targets,recorded||!dt?undefined:a.fire,dt?this.stage.wake:undefined,car)
    this.effects?.update(a,camera,sky,range,tier,pilot,battle)
  }
}
