import * as T from 'three/webgpu'
import {Afterglow} from './afterglow'
import {Airlift} from './airlift'
import type {Game} from '../game'
import type {Campaign} from './gameplay'
import {distSq} from '../math'
import {dressMako} from './airframe'
import {aircraft} from '../render/airshow'
import {FlightStands} from './flightstands'
import {model,type Squad} from '../render/hangar'
import {Defence,type MotorPool} from '../render/defence'
import {updateWind} from '../render/wind'
import type {SkyFrame} from '../world/conditions'
import {Infantry} from './infantry'
import {Overlook} from './overlook'
import {Cockpits} from './cockpits'
import {Periscopes} from './periscope'
import {flightPrint} from './flightPrint'
import {BattleLens} from './lens'
import {Crossfire} from './effects'
import {Relays} from './relay'
import {FieldPosts} from './standards'
import {Recognition} from './recognition'
import {Blackout} from './blackout'
import {Aftermath} from './aftermath'
import {masonry} from './scorch'
import {Cradle} from './cradle'
import {coverFestoons} from '../render/festoons'
import {ForwardRelays} from './forward'
import {PlumeBatch,plumeSheet} from '../render/skyfire'
import {GunRig} from './gunrig'
import {ArmourArt} from './armour'
import {finishField,finishMaterial} from './workshop'
import {armour,flying} from './sides'

type Source=Pick<Game,'stage'|'island'|'airshow'|'fleet'|'effects'|'career'|'quality'>

export class Theatre {
  private readonly horizon=new Afterglow()
  readonly group=new T.Group()
  readonly lens:BattleLens
  readonly finish=finishField()
  readonly cockpits=new Cockpits(flightPrint(),this.finish)
  readonly optics=new Periscopes(this.finish)
  readonly gun=new GunRig(this.finish)
  readonly relays:Relays
  readonly posts:FieldPosts
  readonly recognition:Recognition
  readonly cradle:Cradle
  private readonly blackout:Blackout
  private readonly aftermath:Aftermath
  private uncover?:()=>void
  readonly forward:ForwardRelays
  private signals=new PlumeBatch(this.group,plumeSheet(),true)
  readonly airlift:Airlift
  readonly stands:FlightStands
  readonly fire:Crossfire
  readonly armoured:ArmourArt
  readonly human:T.Mesh[]
  readonly choir:T.Mesh
  private last=-1
  private take?:Campaign
  private oldLights=false
  private stamp=100000
  static async load(g:Source){
    g.airshow.preload(2)
    const [wing,pool,squad,range]=await Promise.all([aircraft(),Defence.assets(),Infantry.load(g.island,g.stage.film.cinematic),Overlook.load(g.stage,g.island)])
    return new Theatre(g,wing,pool,squad,range)
  }
  private constructor(private g:Source,wing:Squad,pool:MotorPool,readonly squad:Infantry,readonly range:Overlook){
    const {stage}=g
    const material=finishMaterial(this.finish)
    this.relays=new Relays(material)
    this.posts=new FieldPosts(material)
    this.recognition=new Recognition(stage.roadside.survey,material)
    this.cradle=new Cradle(material)
    this.blackout=new Blackout(stage.architecture,stage.towns.placements)
    this.aftermath=new Aftermath(stage.architecture,stage.towns.placements,masonry())
    this.group.add(this.recognition.group,this.cradle.mesh)
    this.forward=new ForwardRelays(material)
    this.group.add(this.posts.group,this.forward.group)
    this.airlift=new Airlift(material)
    this.stands=new FlightStands(wing)
    this.group.add(this.relays.group,this.airlift.group,this.stands.group,range.group)
    this.armoured=new ArmourArt(g.island,pool,material)
    this.lens=new BattleLens(stage.camera)
    this.fire=new Crossfire(squad,this.gun,material)
    this.group.add(this.fire.group)
    this.group.name='Island War • deployment'
    this.human=[model(wing,'mako',1),model(wing,'mako',2)]
    dressMako(this.human[0],1);dressMako(this.human[1],2)
    this.choir=model(wing,'talon',1)
    this.group.add(this.cockpits.group,this.optics.group,this.gun.group,this.squad.group,this.armoured.group,...this.human,this.choir)
    this.group.visible=false
    stage.scene.add(this.group)
    for(const o of [...this.human,this.choir]){
      o.visible=false
      o.traverse(child=>child.receiveShadow=child.castShadow=true)
    }
  }
  enter(){
    const {fleet,effects,stage}=this.g
    this.uncover??=coverFestoons(stage.scene)
    this.oldLights=fleet.lights
    fleet.clear()
    fleet.hero.setCockpit(false)
    fleet.hero.root.visible=false
    effects.clear()
    stage.film.cut()
    this.last=-1
    this.lens.clear();this.fire.clear()
    this.group.visible=true
  }
  /** After the hidden deployment draw the real film target has its
   * final format, including motion and normals on cinematic WebGPU.
   * As in PassNode.compileAsync, restore state before yielding. */
  primeStreets(){
    const {stage:{renderer,scene,camera,film}}=this.g
    // A separate compile on WebGL still left an expensive first draw.
    // Keep that fallback lazy and only warm the cinematic pipeline.
    if(!film.cinematic)return
    this.aftermath.prime(street=>{
      const target=renderer.getRenderTarget(),mrt=renderer.getMRT()
      const face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
      try{
        renderer.setRenderTarget(film.beauty.renderTarget)
        renderer.setMRT(film.beauty.getMRT())
        void renderer.compileAsync(street,camera,scene).catch(error=>console.warn('Street shader preparation failed',error))
      }finally{
        renderer.setRenderTarget(target,face,mip)
        renderer.setMRT(mrt)
      }
    })
  }
  leave(){
    const {fleet,effects,stage}=this.g
    this.blackout.clear()
    this.aftermath.clear()
    this.cradle.clear()
    this.uncover?.()
    this.uncover=undefined
    this.group.visible=false
    stage.film.fieldPrint.value=0
    this.take=undefined
    fleet.lights=this.oldLights
    fleet.hero.setCockpit(false)
    fleet.hero.root.visible=true
    stage.mirror.watch(fleet.hero,[],0,0,false,-1)
    this.squad.clear()
    this.armoured.clear()
    this.airlift.clear()
    this.gun.clear()
    this.cockpits.clear()
    this.optics.clear()
    this.range.clear()
    effects.clear()
    stage.grove.sightline(stage.camera)
    stage.film.cut()
    this.lens.clear()
  }
  private pilot(c:Campaign){
    const f=c.air.pilot??c.air.parked
    const o=f&&(!this.lens.mountHidden||c.air.parked)&&c.alive?f.alien?this.choir:this.human[f.number-1]:undefined
    this.human[0].visible=this.human[0]===o
    this.human[1].visible=this.human[1]===o
    this.choir.visible=this.choir===o
    if(!o||!f)return
    o.position.set(f.x,f.y,f.z)
    o.rotation.set(f.pitch,-f.heading,-f.bank,'YXZ')
    if(o.children[0]){
      const gear=o.children[0]
      gear.visible=f.gear>.02
      gear.scale.y=f.gear
      gear.position.y=(1-f.gear)*.16
    }
    if(!f.alien)return o
  }
  conditions(sky:SkyFrame){
    const {stage,career,island}=this.g
    stage.sky.setConditions(sky)
    stage.film.setWet(sky.damp)
    stage.film.setBloom(career.options.bloom)
    island.setConditions(sky)
    updateWind(sky.time,sky.wind)
  }
  draw(c:Campaign,sky:SkyFrame,dt:number,motion=this.g.career.options.motion){
    const g=this.g,{p,war,air}=c,{stage,effects,fleet}=g,{camera,film}=stage
    const tier=g.quality.tier,opt=g.career.options
    const driver=p.ride==='car'&&c.alive,seat=armour(p.ride)&&c.alive
    const wreck=!c.alive&&c.died>=0&&(p.ride==='car'||armour(p.ride))
    const showCar=driver||wreck&&p.ride==='car'||c.road.hasCar&&distSq(c.car,p)<280**2
    const time=sky.time
    if(this.take!==c){
      this.take=c
      this.last=-1
      this.lens.clear();this.gun.clear();this.fire.clear()
    }
    if(c.cut!==this.last){
      this.last=c.cut
      this.stamp++
      film.cut();effects.clear()
    }
    this.conditions(sky)
    fleet.lights=driver&&c.road.lamps
    if(showCar)fleet.update(c.car,[],time)
    else{
      fleet.hero.root.visible=false
      fleet.visible.length=fleet.cars.length=fleet.audible.length=0
    }
    if(!driver)fleet.hero.setCockpit(false)
    this.lens.update(c,fleet.hero,dt,motion)
    this.horizon.update(war,camera.position,sky)
    stage.sky.smoke(this.horizon,sky.night)
    film.fieldPrint.value=.58+this.horizon.local*.42
    this.range.update()
    this.cockpits.update(c,camera,dt,tier)
    this.optics.update(c,camera,dt,tier)
    const mako=this.pilot(c)
    const riding=(seat&&!this.lens.mountHidden)||(driver&&!c.firstPerson)
    stage.grove.sightline(camera,riding||wreck&&!this.lens.threatVisible?p:undefined,c.alive&&!riding&&!flying(p.ride))
    stage.wake.update(fleet.cars,time,this.stamp)
    g.airshow.update(dt,p,sky,camera,2,false,tier,air,true,this.lens.mountHidden?undefined:air.pilot,
      air.recovery.site==='deck'&&(air.recovery.grounded||air.recovery.phase==='final')||c.apron.stands[1].active)
    stage.shadows.update(fleet.cars,camera)
    if(showCar)stage.probe.update(fleet.hero,fleet.visible,time,film.distance)
    stage.headlights.update(camera,fleet.visible,fleet.lights,opt.light,film.distance,sky)
    stage.mirror.watch(fleet.hero,fleet.visible,time,tier,driver,this.stamp)
    effects.setConditions(sky,fleet.hero.cockpit)
    effects.update(dt,camera,fleet.visible,film.distance,g.stage.obstacles.breakables.active)
    this.armoured.update(c.time,war.units,camera,this.lens.mountHidden?war.mounted?.id:undefined,dt?stage.wake:undefined,riding?p:undefined)
    this.squad.update(war,camera,tier,c.alive?undefined:c)
    this.relays.update(c,camera,sky.night)
    this.blackout.update(war.points,c.time)
    this.aftermath.update(c)
    this.recognition.update(c,camera)
    this.signals.clear()
    this.cradle.update(c,camera,this.signals)
    this.forward.update(c,camera,sky.night,this.signals)
    this.posts.update(c,camera,tier,sky,this.signals)
    this.signals.draw()
    this.airlift.update(c,camera,sky.night)
    this.stands.update(c.apron,camera,mako)
    this.gun.update(c,camera,dt,tier,motion)
    this.fire.update(c,camera,sky,stage.sky.aerialVisibility,tier,g.airshow.spill)
    const speed=flying(p.ride)?air.speed*.39:p.speed
    const exposure=dt?Math.min(.6,Math.max(0,(speed-13)*.009))*motion:0
    stage.render(time,film.distance,exposure)
  }
}
