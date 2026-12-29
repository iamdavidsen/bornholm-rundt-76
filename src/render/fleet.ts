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
  private rivals=new Map<number,VehicleVisual>()
  private loading=new Map<number,Promise<VehicleVisual>>()
  private change=0
  private era=0
  lights=true
  private readonly runout?:Runout
  constructor(readonly scene:T.Scene,public hero:VehicleVisual,island?:Island,net?:Network){
    if(island&&net)this.runout=new Runout(island,net)
    scene.add(hero.root)
  }
  async use(id:number){
    const stamp=++this.change
    if(this.hero.spec.id===id)return true
    const next=await loadVehicle(id)
    if(this.change!==stamp){next.dispose();return false}
    const previous=this.hero
    this.hero=next
    this.scene.add(next.root)
    previous.dispose()
    return true
  }
  clear(){
    this.era++
    this.loading.clear()
    for(const rig of this.rivals.values())rig.dispose()
    this.rivals.clear()
    this.cars.length=this.visible.length=0
  }
  async prepare(ids:number[]){
    const era=this.era
    const want=new Set(ids)
    for(const [id,rig] of this.rivals)if(!want.has(id)){rig.dispose();this.rivals.delete(id)}
    await Promise.all(ids.map(async id=>{
      if(this.rivals.has(id))return
      if(this.loading.has(id)){await this.loading.get(id);return}
      const promise=loadVehicle(id,'rival')
      this.loading.set(id,promise)
      const rig=await promise
      if(this.era!==era){rig.dispose();return}
      this.loading.delete(id)
      this.rivals.set(id,rig)
      rig.root.visible=false
      this.scene.add(rig.root)
    }))
  }
  private pose(c:Car,rig:VehicleVisual,d:number,lights:boolean){
    rig.root.visible=true
    rig.root.position.set(c.x,c.y,c.z)
    rig.root.rotation.y=-c.heading
    rig.update({steer:c.steer,wheels:c.wheels,pitch:c.pitch,roll:c.roll,brake:c.brake,lights,
      speed:c.speed,rpm:c.rpm,soil:c.soil,dust:c.dust,cameraDistance:d})
    this.cars.push(c)
    this.visible.push({car:c,rig})
  }
  update(player:Car,runners:readonly Entry[],t:number,show=false,poses?:RenderPoses,run?:Timing){
    this.visible.length=this.cars.length=0
    this.pose(poses?poses.view(player,this.hero.spec):player,this.hero,5,show||this.lights)
    for(const rig of this.rivals.values())rig.root.visible=false
    for(const ent of runners){
      const car=ent.car
      if(car===player)continue
      const d=distance(car,player)
      if(d>470||((ent.hiddenFor??0)>0&&Math.floor(t*13)%2===0))continue
      const rig=this.rivals.get(ent.id)
      if(!rig)continue
      if(ent.finish){
        if(!run)continue
        const after=this.runout?.sample(car,rig.spec,run,ent.finish)
        if(!after)continue
        rig.fraction(after.opacity)
        this.pose(after.car,rig,distance(after.car,player),true)
      }else{
        rig.fraction(1)
        this.pose(poses?poses.view(car,rig.spec):car,rig,d,true)
      }
    }
  }
}
