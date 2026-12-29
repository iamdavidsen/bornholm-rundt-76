import type * as T from 'three/webgpu'
import type {RenderPoses} from './poses'
import type {Car} from '../drive/physics'
import type {Island} from '../world/terrain'
import type {Network} from '../world/network'
import {Runout,type Timing} from './runout'
import {distance} from '../math'
import {loadVehicle,type VehicleVisual} from './vehicles'

export type Entry={id:number,car:Car,hiddenFor?:number,finish?:number}
export class Fleet {
  readonly visible:{car:Car,rig:VehicleVisual}[]=[]
  readonly cars:Car[]=[]
  /** The picture flashes a recovering rival. Its engine keeps running. */
  readonly audible:Car[]=[]
  private rivals=new Map<number,VehicleVisual>()
  private loading=new Map<number,Promise<void>>()
  private wanted=new Set<number>()
  private parked?:VehicleVisual
  private presented?:VehicleVisual
  private retiring?:VehicleVisual
  private change=0
  private era=0
  lights=true
  private readonly runout?:Runout
  constructor(readonly scene:T.Scene,public hero:VehicleVisual,island?:Island,net?:Network){
    if(island&&net)this.runout=new Runout(island,net)
    scene.add(hero.root)
  }
  // A visit may include several previews and a test drive. Detach the
  // owned car while browsing so Esc always restores it without a decode.
  visit(){
    this.parked??=this.hero
  }
  depart(){
    const parked=this.parked
    this.parked=undefined
    if(parked&&parked!==this.hero)this.retire(parked)
  }
  private retire(rig:VehicleVisual){
    if(this.presented===rig){
      this.retiring?.dispose()
      this.retiring=rig
    }else rig.dispose()
  }
  async use(id:number){
    const stamp=++this.change
    if(this.hero.spec.id===id)return true
    const next=this.parked?.spec.id===id?this.parked:await loadVehicle(id)
    if(this.change!==stamp){next.dispose();return false}
    const previous=this.hero
    this.hero=next
    this.scene.add(next.root)
    // Detach immediately. Keep the last displayed material alive until
    // its replacement has drawn once, so Three can reuse the program.
    // Skipped selections never reach the renderer and can go at once.
    previous.root.removeFromParent()
    if(this.parked!==previous)this.retire(previous)
    return true
  }
  clear(){
    this.era++
    this.loading.clear()
    this.wanted.clear()
    for(const rig of this.rivals.values())rig.dispose()
    this.rivals.clear()
    this.cars.length=this.visible.length=this.audible.length=0
  }
  async prepare(ids:number[]){
    const era=this.era
    this.wanted=new Set(ids)
    for(const [id,rig] of this.rivals)if(!this.wanted.has(id)){rig.dispose();this.rivals.delete(id)}
    const pending:Promise<void>[]=[]
    for(const id of this.wanted){
      if(this.rivals.has(id))continue
      let task=this.loading.get(id)
      if(!task){
        task=loadVehicle(id,'rival').then(rig=>{
          // A fast travel or grid change can overtake a download. Retain
          // only entries still needed by the most recent request.
          if(this.era!==era||!this.wanted.has(id)){rig.dispose();return}
          this.rivals.set(id,rig)
          rig.root.visible=false
          this.scene.add(rig.root)
        }).finally(()=>{if(this.loading.get(id)===task)this.loading.delete(id)})
        this.loading.set(id,task)
      }
      pending.push(task)
    }
    await Promise.all(pending)
  }
  private pose(c:Car,rig:VehicleVisual,d:number,lights:boolean,time:number){
    rig.root.visible=true
    rig.root.position.set(c.x,c.y,c.z)
    rig.root.rotation.y=-c.heading
    rig.update({steer:c.steer,wheels:c.wheels,pitch:c.pitch,roll:c.roll,brake:c.brake,lights,time,
      speed:c.speed,rpm:c.rpm,soil:c.soil,dust:c.dust,cameraDistance:d})
    this.cars.push(c)
    this.visible.push({car:c,rig})
  }
  update(player:Car,runners:readonly Entry[],t:number,show=false,poses?:RenderPoses,run?:Timing){
    if(this.retiring&&this.presented===this.hero){
      this.retiring.dispose()
      this.retiring=undefined
    }
    this.presented=this.hero
    this.visible.length=this.cars.length=this.audible.length=0
    const hero=poses?poses.view(player,this.hero.spec):player
    this.audible.push(hero)
    this.pose(hero,this.hero,5,show||this.lights,t)
    for(const rig of this.rivals.values())rig.root.visible=false
    for(const ent of runners){
      const car=ent.car
      if(car===player)continue
      let d=distance(car,player)
      if(d>470)continue
      const rig=this.rivals.get(ent.id)
      if(!rig)continue
      let runner:Car,opacity=1
      if(ent.finish){
        if(!run)continue
        const after=this.runout?.sample(car,rig.spec,run,ent.finish)
        if(!after)continue
        runner=after.car
        opacity=after.opacity
        d=distance(runner,player)
      }else runner=poses?poses.view(car,rig.spec):car
      this.audible.push(runner)
      if((ent.hiddenFor??0)>0&&Math.floor(t*13)%2===0)continue
      rig.fraction(opacity)
      this.pose(runner,rig,d,true,t)
    }
  }
}
