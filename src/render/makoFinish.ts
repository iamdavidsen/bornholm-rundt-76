import type {PerspectiveCamera} from 'three/webgpu'
import type {Car} from '../drive/physics'
import type {Event as Race} from '../race/events'
import type {MakoPose} from '../race/makoFlight'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {VehicleSpec} from './vehicles'
import {ease,mix} from '../math'
import {Runout} from './runout'

/** One continuous shot from the left wing to the nose, centred on the
 * jet's own finish. This clock never advances the race or touches its tape. */
export class MakoFinish {
  private readonly runout:Runout
  readonly mic
  age=0
  get elapsed(){return this.finish-1.85+this.age}
  constructor(private event:Race,private finish:number,island:Island,net:Network){
    this.runout=new Runout(island,net)
    const g=event.gates.at(-1)!
    const x=g.x+Math.cos(g.heading)*14,z=g.z+Math.sin(g.heading)*14
    this.mic={x,y:island.height(x,z)+3,z,heading:g.heading-Math.PI/2,vx:0,vz:0,tripod:true}
  }
  advance(dt:number){
    this.age+=Math.min(.1,Math.max(0,dt))
    return this.age<3
  }
  car(recorded:Car,spec:VehicleSpec,end:number){
    if(this.elapsed<=end)return recorded
    // Carry a winning car clear of the arch, then park it beyond the shot.
    const run={elapsed:Math.min(end+4.19,this.elapsed),event:this.event}
    return this.runout.sample(recorded,spec,run,end)!.car
  }
  shoot(c:PerspectiveCamera,f:Pick<MakoPose,'x'|'y'|'z'|'heading'>,w=innerWidth,h=innerHeight){
    const aspect=w/h,tall=aspect<1.09
    const a=this.age/3,p=mix(a,ease(a),.62)
    const theta=f.heading+mix(-1.38,-.37,p)
    const radius=mix(23.4,18.3,p),height=mix(10.3,18.8,p)
    const width=tall?Math.max(20.8,aspect*46):mix(37.8,32.7,p)*Math.max(1,aspect/2.03)
    c.position.set(f.x+radius*Math.sin(theta),f.y+height,f.z-radius*Math.cos(theta))
    c.lookAt(f.x,f.y,f.z)
    c.near=.086
    c.zoom=1
    c.fov=Math.atan(width/(2*Math.hypot(radius,height)*aspect))*360/Math.PI
    c.setViewOffset(w,h,tall?0:-w*.213,h*(tall?.257:.052),w,h)
    c.updateMatrixWorld()
  }
}
