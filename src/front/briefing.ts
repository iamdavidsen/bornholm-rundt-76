import * as T from 'three/webgpu'
import type {Game} from '../game'
import type {Theatre} from './theatre'
import {worldPlan,skyAt} from '../world/conditions'
import {airfield} from '../world/airfield'
import type {BattleUnit,Side,UnitKind} from './battleTypes'
import {Car} from '../drive/physics'
import type {Cargo} from './delivery'

const {sin,cos}=Math
const make=(id:number,side:Side,kind:UnitKind,x:number,y:number,z:number,heading:number):BattleUnit=>({
  id,epoch:1,kind,side,x,y,z,squad:0,vehicle:kind==='tank'||kind==='aa'||kind==='skimmer',
  state:'idle',hp:100,maxHp:100,heading,aimHeading:heading,pitch:0,roll:0,aimPitch:-.09,
  vx:0,vy:0,vz:0,crouch:0,gait:id*.73,born:-4,died:-6,hitAt:-4,lastShot:-5,
  reloadAt:-2,reloadEnd:-2,target:-2,carrier:-2
})

/** A live close-up of the actual units in the game. This cast has no
 * connection to the state of a running battle or a checkpoint. */
export class Briefing {
  private side?:Side
  private spare?:Car
  private model?:Cargo
  private cast={time:0,units:[] as BattleUnit[]}
  private drone?:BattleUnit
  private place=airfield.pos(-124,-42)
  private bottom:number
  private bearing=airfield.strip.heading-.38
  private time=0
  private plan=worldPlan(18.63,'damp',0)
  private skies=skyAt(this.plan)
  private head=new T.Vector3()
  private key?:T.PointLight
  private fill=new T.Vector3()
  constructor(private g:Pick<Game,'stage'|'island'|'career'|'quality'|'airshow'|'fleet'|'effects'>,private art:Theatre){
    this.bottom=g.island.height(this.place.x,this.place.z)
  }
  clear(){
    this.side=this.model=this.spare=undefined
    const a=this.art
    a.armoured.clear()
    a.squad.clear()
    a.choir.visible=a.human[0].visible=false
    a.relays.group.visible=true
    a.airlift.clear()
    a.fire.clear()
    if(this.key)this.key.intensity=0
    this.g.stage.film.cut()
  }
  private castSide(side:Side){
    const g=this.g,a=this.art,stage=g.stage
    const crew=this.cast.units
    this.side=side
    this.model=this.spare=undefined
    const alien=side==='alien'
    this.plan=worldPlan(alien?20.41:18.87,'damp',0)
    const {x,z}=this.place,y=this.bottom,h=this.bearing
    const put=(kind:UnitKind,right:number,back:number,heading:number)=>{
      const r=h-Math.PI*.5
      const u=x+right*sin(r)-back*sin(h),v=z-right*cos(r)+back*cos(h)
      const unit=make(crew.length,side,kind,u,g.island.height(u,v),v,heading)
      crew.push(unit)
      return unit
    }
    crew.length=0
    const lead=put(alien?'hunter':'rifle',0,0,h+(alien?.799:.665))
    lead.aimPitch=alien?-.027:-.105
    lead.aimHeading=lead.heading-.182
    const escort=put(alien?'brute':'heavy',-2.59,3.54,h-.55)
    escort.aimPitch=-.08
    const hull=put(alien?'skimmer':'tank',2.97,7.46,h-.27)
    hull.aimPitch=.107
    this.drone=alien?put('drone',2.46,4.27,h-.96):undefined
    a.gun.clear()
    a.cockpits.clear()
    a.optics.clear()
    a.range.clear()
    a.airlift.clear()
    a.fire.clear()
    a.relays.group.visible=false
    a.human[1].visible=false
    a.human[0].visible=!alien
    a.choir.visible=alien
    const wing=alien?a.choir:a.human[0]
    const right=-10.89,back=alien?21:17
    wing.position.set(x+right*cos(h)-back*sin(h),y+(alien?5.39:1.946),z+right*sin(h)+back*cos(h))
    wing.rotation.set(alien?.088:0,-h-.684,alien?.103:0,'YXZ')
    if(!alien&&wing.children[0]){
      const gear=wing.children[0]
      gear.scale.setScalar(1)
      gear.visible=true;gear.position.y=0
    }
    this.head.set(x,y+(alien?1.542:1.365),z)
    this.fill.set(x+.919*cos(h)+.46*sin(h),y+1.88,z+.919*sin(h)-.46*cos(h))
    this.key=g.airshow.spill
    this.key.color.set(alien?0xff589b:0x9beaff)
    this.key.distance=5.8
    this.key.position.copy(this.fill)
    stage.film.cut()
  }
  /** The dispatch panel borrows the hangar camera. Use a display body
   * and crew, never the active garage car or the units on the front. */
  vehicle(side:Side,model:Cargo,dt:number){
    const g=this.g,a=this.art,s=g.stage,{camera,film}=s,{x,z}=this.place,y=this.bottom
    const car=model==='car',alien=side==='alien',crew=this.cast.units
    const h=this.bearing-.59
    if(model!==this.model||this.side!==side){
      this.castSide(side)
      this.model=model
      a.squad.clear()
      a.armoured.clear()
      a.choir.visible=a.human[0].visible=false
      this.drone=undefined
      crew.length=0
      if(car){
        this.spare=new Car(g.career.car.body)
        this.spare.reset(x,z,h,g.island.ground)
      }else{
        const rig=make(0,side,model,x,y,z,h)
        rig.aimHeading=h+(model==='tank'?.37:.18)
        rig.aimPitch=model==='aa'?.39:.085
        crew.push(rig)
      }
      const reach=car?1.55:2.42, back=car?1.77:model==='skimmer'?1.68:2.62
      const u=x+reach*cos(h)-back*sin(h),v=z+reach*sin(h)+back*cos(h)
      const guard=make(crew.length,side,alien?'hunter':'rifle',u,g.island.height(u,v),v,h+.52)
      guard.aimPitch=-.58
      crew.push(guard)
      this.plan=worldPlan(alien?19.81:18.25,'damp',0)
      if(this.key){
        this.key.position.set(x+2.6*cos(h)+1.9*sin(h),y+3.68,z+2.6*sin(h)-1.9*cos(h))
        this.key.distance=10
      }
    }
    const t=this.time+=dt
    const sky=skyAt(this.plan,this.skies,30+t)
    a.conditions(sky)
    const motion=g.career.options.motion
    const bearing=h+.73+motion*.255*sin(.253*t)
    const base=car?9.03:model==='skimmer'?12.61:model==='aa'?14.8:16.87
    const distance=base*Math.max(.97,1.83/camera.aspect)
    const lift=car?.785:model==='skimmer'?1.36:1.55
    const height=lift+distance*(.177+.065*motion*sin(.307*t))
    this.head.set(x,y+lift,z)
    camera.position.set(x+sin(bearing)*distance,y+height,z-cos(bearing)*distance)
    camera.rotation.order='YXZ'
    camera.lookAt(this.head)
    camera.fov=35;camera.near=.086
    camera.setViewOffset(innerWidth,innerHeight,-.2*innerWidth,-.048*innerHeight,innerWidth,innerHeight)
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
    if(this.key)this.key.intensity=alien?6.14:4.08
    this.cast.time=4+t
    if(car&&this.spare){
      g.fleet.update(this.spare,[],sky.time,true)
      s.probe.update(g.fleet.hero,g.fleet.visible,sky.time,film.distance)
    }else g.fleet.hero.root.visible=false
    s.grove.sightline(camera)
    s.shadows.update(car?g.fleet.cars:[],camera)
    s.headlights.update(camera,car?g.fleet.visible:[],car,g.career.options.light,film.distance,sky)
    a.armoured.update(this.cast.time,crew,camera)
    a.squad.update(this.cast,camera,g.quality.tier)
    s.render(sky.time,film.distance,0)
  }
  draw(side:Side,dt:number){
    const g=this.g,a=this.art,s=g.stage,{camera,film}=s
    if(this.model||this.side!==side)this.castSide(side)
    if(g.airshow.hangar)g.airshow.hangar.group.visible=false
    if(g.airshow.defence)g.airshow.defence.group.visible=false
    g.fleet.hero.root.visible=false
    this.time+=dt
    const t=this.time
    const alien=side==='alien'
    const motion=g.career.options.motion
    const sky=skyAt(this.plan,this.skies,30+t)
    a.conditions(sky)
    if(this.key)this.key.intensity=(alien?2.36:2.08)*(1+.052*sin(t*2.7)*motion)
    const lead=this.cast.units[0]
    lead.aimHeading=lead.heading-.186+motion*.073*sin(t*.463)
    lead.aimPitch=(alien?-.031:-.089)+.036*motion*cos(t*.76)
    if(this.drone)this.drone.y=this.bottom+1.28+.31*motion*sin(t*.763)
    const wide=camera.aspect>1.17
    const tall=camera.aspect<.94
    const h=this.bearing+motion*.104*sin(.32*t)
    const distance=((alien?1.887:1.599)+.065*motion*cos(.348*t))*(tall?1.26:wide?1:1.14)
    const tp=tall?.144:wide?0:.035
    const y=this.bottom+(alien?1.73:1.55)
    camera.position.set(this.place.x+sin(h)*distance,y+motion*.027*sin(t*.648),this.place.z-cos(h)*distance)
    camera.rotation.order='YXZ'
    camera.lookAt(this.head)
    camera.fov=tall?47:38;camera.near=.042
    camera.setViewOffset(innerWidth,innerHeight,-(wide?.206:tall?0:.21)*innerWidth,tp*innerHeight,innerWidth,innerHeight)
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
    this.cast.time=4+t
    if(alien)a.choir.position.y=this.bottom+5.33+.47*motion*sin(t*.82)
    s.grove.sightline(camera)
    s.shadows.update([],camera)
    s.headlights.update(camera,[],false,g.career.options.light,film.distance,sky)
    a.armoured.update(this.cast.time,this.cast.units,camera)
    a.squad.update(this.cast,camera,g.quality.tier)
    s.render(sky.time,film.distance,0)
  }
}
