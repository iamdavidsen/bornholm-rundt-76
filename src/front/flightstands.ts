import * as T from 'three/webgpu'
import {model,type Squad} from '../render/hangar'
import {MakoWheels} from '../render/undercarriage'
import {dressMako} from './airframe'
import type {Apron} from './apron'

/** One shared squadron geometry per stand. The simulation owns visibility
 * so the same airframe never appears twice during an E handover. */
export class FlightStands {
  readonly group=new T.Group()
  private readonly models:T.Mesh[]
  private readonly wheels:MakoWheels
  constructor(wing:Squad){
    this.wheels=new MakoWheels(wing.material)
    const ronne=model(wing,'mako',1),deck=model(wing,'mako',2)
    dressMako(ronne,1);dressMako(deck,2)
    this.models=[ronne,deck,model(wing,'talon',1)]
    this.group.name='Island War • flight stands'
    this.group.visible=false
    for(const o of this.models){
      o.visible=false
      o.traverse(child=>child.receiveShadow=child.castShadow=true)
      this.group.add(o)
    }
  }
  update(apron:Apron,camera:T.Camera,mako?:T.Mesh){
    this.group.visible=false
    for(let i=0;i<this.models.length;i++){
      const o=this.models[i],f=apron.stands[i]
      o.visible=f.active
      if(!o.visible)continue
      this.group.visible=true
      o.position.set(f.x,f.y,f.z)
      o.rotation.y=-f.heading
      if(i<2)mako=o
    }
    this.wheels.update(camera,mako)
  }
}
