import {Car} from '../drive/physics'
import {angle,clamp,distance,ease,mix} from '../math'
import type {Event as RaceEvent} from '../race/events'
import {sample,type RouteSample} from '../race/line'
import {subline,type Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {VehicleSpec} from './vehicles'
import {seatWheels} from './suspension'

/** After the beam, scoring and collisions stop. Carry the visible car down
 * the road for the cameras, slowing it before the next major junction.
 * Every pose is a function of its split time, even when seeking backwards. */
export type Timing={elapsed:number,event:RaceEvent}
const duration=4.2
const {cos,sin,atan2}=Math
function outRoad(event:RaceEvent,net:Network){
  if(event.laps)return subline(event.line,0,350)
  const g=event.gates.at(-1)!,a=net.nearest(g.x,g.z)
  if(a.distance>6){
    // Sand finish on the beach, parallel to the shore.
    return [{...g,s:0},{...g,x:g.x+sin(g.heading)*98,z:g.z-cos(g.heading)*98,s:98}]
  }
  let edge=a.road,fwd=cos(g.heading-a.heading)>0
  const path=subline(edge.line,a.s,fwd?edge.length:0)
  for(let i=0;i<5&&path.at(-1)!.s<335;i++){
    const end=path.at(-1)!,h=sample(path,end.s).heading
    let best=Math.PI*.22
    const links=net.graph.get(fwd?edge.b:edge.a)??[]
    let turn:typeof links[number]|undefined
    for(const link of links){
      if(link.edge===edge)continue
      const heading=sample(link.edge.line,link.forward?0:link.edge.length).heading+(link.forward?0:Math.PI)
      const delta=Math.abs(angle(heading-h))
      if(delta<best){turn=link;best=delta}
    }
    if(!turn)break
    edge=turn.edge;fwd=turn.forward
    const run=subline(edge.line,fwd?0:edge.length,fwd?edge.length:0)
    for(const p of run.slice(1))path.push({...p,s:end.s+p.s})
  }
  return path
}
export class Runout{
  private readonly paths=new WeakMap<RaceEvent,RouteSample[]>()
  private readonly cars=new WeakMap<Car,Car>()
  constructor(private road:Pick<Island,'height'>,private network:Network){}
  sample(c:Car,spec:VehicleSpec,run:Timing,finish:number){
    const t=Math.max(0,run.elapsed-finish)
    if(t>=duration)return
    let line=this.paths.get(run.event)
    if(!line){line=outRoad(run.event,this.network);this.paths.set(run.event,line)}
    let view=this.cars.get(c)
    if(!view){view=new Car(c.body);this.cars.set(c,view)}
    const g=run.event.gates.at(-1)!
    const start=(c.x-g.x)*sin(g.heading)-(c.z-g.z)*cos(g.heading)
    const lane=(c.x-g.x)*cos(g.heading)+(c.z-g.z)*sin(g.heading)
    const speed=Math.max(0,c.speed),limit=Math.max(4,line.at(-1)!.s-start-5)
    const braking=Math.max(3.2,speed*speed/(2*limit))
    const roll=Math.min(t,speed/braking),travel=roll*(speed-.5*braking*roll)
    const s=start+travel,snap=ease(travel/13)
    const p=sample(line,s),a=sample(line,s-2.7),b=sample(line,s+2.7)
    const heading=atan2(b.x-a.x,a.z-b.z)
    const side=mix(lane,clamp(lane,-p.width*.36,p.width*.36),snap)
    const follow=ease(travel/6)
    view.x=mix(c.x+sin(c.heading)*travel,p.x+cos(heading)*side,follow)
    view.z=mix(c.z-cos(c.heading)*travel,p.z+sin(heading)*side,follow)
    view.heading=c.heading+angle(heading-c.heading)*snap
    const x=view.x,z=view.z,h=view.heading,dx=sin(h),dz=-cos(h)
    const ground=(f:number,r:number)=>this.road.height(x+dx*f-dz*r,z+dz*f+dx*r)
    const heave=ease(t/.28)
    view.y=mix(c.y,ground(0,0),heave)
    view.pitch=mix(c.pitch,Math.atan((ground(1,0)-ground(-1,0))*.5),heave)
    view.roll=mix(c.roll,Math.atan((ground(0,.8)-ground(0,-.8))/1.6),heave)
    view.speed=view.forwardSpeed=Math.max(0,speed-braking*roll)
    view.vx=dx*view.speed;view.vz=dz*view.speed
    view.soil=c.soil;view.dust=c.dust;view.surface=c.surface
    view.steer=mix(c.steer,angle(b.heading-a.heading)*c.spec.wheelbase/Math.max(1,distance(a,b)),snap)
    view.brake=mix(c.brake,.56,ease((t-.1)/.4))
    view.throttle=c.throttle*(1-heave)
    view.rpm=mix(c.rpm,Math.max(1030,c.rpm*view.speed/Math.max(1,speed)),heave)
    view.gear=c.gear
    for(let i=0;i<4;i++){
      const wheel=view.wheels[i],start=c.wheels[i]
      wheel.spin=start.spin-travel/c.spec.radius
      wheel.omega=view.speed/c.spec.radius
      wheel.steer=i<2?view.steer:0
      wheel.damp=start.damp;wheel.rain=start.rain
      wheel.surface=start.surface
      wheel.grounded=true
    }
    seatWheels(view,this.road,spec.wheels)
    return {car:view,opacity:1-ease((t-duration+.94)/.94)}
  }
}
