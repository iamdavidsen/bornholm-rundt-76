import type {XYZ} from '../math'
import type {MakoFlight} from '../race/makoFlight'
import {Craft,type Airspace,type AirCue,type Shot,type Impact} from '../race/airspace'

/** Shared read-only view for the camera, exhaust and lighting. */
export type FlightFrame=Pick<Airspace,'aircraft'|'shots'|'hits'|'cues'|'gate'|'terrain'|'time'|'mode'> & {
  readonly route?:MakoFlight
  readonly car?:Readonly<XYZ>
  readonly elapsed?:number
}

/** One immutable flight plan, one scratch presentation. No combat slots or
 * simulation tick. Warm the tip vortices analytically after every seek. */
export class MakoFrame implements FlightFrame {
  readonly mode=1
  readonly aircraft=[new Craft(0,'mako')]
  readonly shots:Shot[]=[]
  readonly hits:Impact[]=[]
  readonly cues:AirCue[]=[]
  readonly gate={x:0,y:0,z:0,heading:0,tilt:0,radius:0,pulse:0,age:0,closing:false,serial:0,showcase:0,finale:false}
  readonly ignition:AirCue
  private readonly point={x:0,y:0,z:0}
  car?:Readonly<XYZ>
  time=0
  get elapsed(){return this.time-4}
  constructor(readonly route:MakoFlight,readonly terrain:Airspace['terrain']){
    const f=this.aircraft[0]
    f.origin='ronne'
    f.start('launch',0)
    const {x,y,z}=route.sample(0)
    this.ignition={x,y,z,kind:'takeoff',id:1,size:.51,time:4.08}
    this.sample(-3)
  }
  sample(elapsed:number,car?:Readonly<XYZ>){
    this.car=car
    const t=this.time=elapsed+4,f=this.aircraft[0],age=elapsed-this.route.roll
    f.phase=age<=0?'launch':age<3?'climb':'inbound'
    f.left.clear();f.right.clear()
    // Rebuild rather than integrate across a cut, slow motion or rewind.
    if(age>0)for(let i=f.left.length;i>0;i--){
      const ago=i*.044
      if(ago>age)continue
      Object.assign(f,this.route.sample(elapsed-ago))
      const q=this.point
      f.mark(-5.41,-4.216,-.181,q)
      f.left.add(t-ago,q.x,q.y,q.z,0)
      f.mark(5.41,-4.216,-.181,q)
      f.right.add(t-ago,q.x,q.y,q.z,0)
    }
    Object.assign(f,this.route.sample(elapsed))
    f.turn=9.81*Math.tan(f.bank)/Math.max(1,f.speed)
    this.cues.length=0
    if(t>=this.ignition.time&&t<this.ignition.time+1)this.cues.push(this.ignition)
    return this
  }
}
