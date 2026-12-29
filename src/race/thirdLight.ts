import {angle,clamp,damp,distance,ease,type XYZ} from '../math'
import type {Island} from '../world/terrain'
import type {Airspace,Craft} from './airspace'
import {sample,type RouteSample} from './line'

const {sin,cos,atan2,hypot}=Math
type Gate=Airspace['gate']
type Mark=XYZ&{heading:number}
type Aperture=Mark&{tilt:number,showcase:number}
const point=(p:Mark,side:number,ahead:number,up:number)=>({
  x:p.x+side*cos(p.heading)+ahead*sin(p.heading),
  z:p.z+side*sin(p.heading)-ahead*cos(p.heading),y:p.y+up
})
const bearing=(a:XYZ,b:XYZ)=>atan2(b.x-a.x,a.z-b.z)

/** Frame the three encounters once, in island coordinates. The car can
 * approach, stop, turn around or leave without dragging any of the scenery.
 * Aperture sizes include the rotating film frame outside the dark opening. */
export function lightPlan(line:readonly RouteSample[],land:Pick<Island,'height'>){
  const length=line.at(-1)!.s
  function at(s:number,side=0):Mark{
    const {x,z,heading}=sample(line,s,side)
    return {x,z,heading,y:land.height(x,z)}
  }
  function frame(anchor:Mark,right:number,ahead:number,lift:number,scale:number,observer=anchor):Aperture{
    const p=point(anchor,right,ahead,lift)
    return {...p,heading:bearing(observer,p),tilt:-.211,showcase:scale}
  }
  const start=frame(at(3,1.75),-114,340,87,.495)
  // Bring the profile out against the sky above the trees. Bank back
  // over the road on the descent, then leave on the tangent to the arc.
  const pass=at(2110),origin=frame(pass,13,205,127,.77,at(1740))
  const anvil={a:origin,b:point(pass,-69,126,112),c:point(pass,-141,39,103),d:point(pass,9,-100,110),seconds:5.54}
  const end=frame(at(length-97),-114,340,92,.536)
  // Two real launches. Hold on opposite sides of the coast before
  // turning in. Each aircraft has its own altitude and crossing time.
  const final=[-1,1].map(side=>({
    hold:point(end,side*1900,-430,193+side*42),
    mark:point(end,0,-94+side*15,side*14),
    lead:side===1?.38:.07
  }))
  return {length,anvil,apertures:[start,origin,end],final}
}
export type LightPlan=ReturnType<typeof lightPlan>

/** Only scalar cursors are mutable. A rewind captures them alongside
 * the ordinary flight dynamics and weapon history. */
export class LightRun{
  s=0
  speed=0
  act=0
  awakened=false
  concluded=false
  crossing=false
  passed=false
  release=false
  departed=0
  reset(s:number){
    this.s=s
    this.speed=this.act=this.departed=0
    this.awakened=s>65
    this.concluded=false
    this.passed=s>=1935
    this.crossing=this.release=false
  }
  progress(s:number,v:number,dt:number){
    this.s=Math.max(this.s,s)
    this.speed=damp(this.speed,v,2.4,dt)
  }
  shot(plan:LightPlan,t:number){
    if(this.s<174&&t<12)return 1
    if(this.s>1290&&this.s<2110)return 2
    return !this.concluded&&this.s>=plan.length-603?3:0
  }
  open(g:Gate,plan:LightPlan,act:number){
    this.act=act
    Object.assign(g,plan.apertures[act-1])
    g.age=g.pulse=g.radius=0
    g.serial++;g.closing=false;g.finale=act===3
  }
  private arrival(plan:LightPlan){
    const left=plan.length-this.s
    return (left-132)/clamp(this.speed,26,57)+1.55
  }
  /** The pilots are part of the same fleet, with the same bank, climb
   * and turn limits. Guide them into a racetrack orbit while the road
   * is clear, then converge on the closing aperture. Never snap position
   * or freeze a jet to wait for a driver who stops short of the line. */
  intercept(plan:LightPlan,f:Craft,g:Gate){
    const i=f.id-6,bit=1<<i
    if(i<0||i>1||(this.departed&bit)!==0)return
    const {hold,mark,lead}=plan.final[i]
    const eta=(g.finale&&g.closing?1.55-g.age:this.arrival(plan))-lead
    if(eta<13.7)this.release=true
    if(!this.release){
      const range=distance(f,hold)
      const steer=atan2(310,range-316)*(i===0?1:-1)
      return {yaw:bearing(f,hold)+steer,alt:hold.y,speed:clamp(range*.62,146,265)}
    }
    const range=distance(f,mark),yaw=bearing(f,mark)
    if(range<70||eta<-.93&&Math.abs(angle(yaw-f.heading))>Math.PI*.63){
      this.departed|=bit
      return
    }
    const speed=clamp(range/Math.max(.15,eta),92,295)
    return {yaw,alt:mark.y+Math.max(0,range-335)*.082,speed}
  }
  ready(plan:LightPlan){
    return !this.passed&&!this.crossing&&this.act===2&&this.s>=1590&&
      this.s+clamp(this.speed+3,28,58)*plan.anvil.seconds>=1935
  }
  launch(f:Craft,plan:LightPlan,gate:Gate,t:number){
    this.crossing=true
    f.start('breach',t)
    f.x=gate.x;f.y=gate.y;f.z=gate.z
    this.bank(plan,f,0)
    f.size=.01
  }
  private bank(plan:LightPlan,f:Craft,u:number){
    const {a,b,c,d,seconds}=plan.anvil
    const v=1-u,w0=v*v*v,w1=3*u*v*v,w2=3*u*u*v,w3=u*u*u
    f.x=a.x*w0+b.x*w1+c.x*w2+d.x*w3
    f.y=a.y*w0+b.y*w1+c.y*w2+d.y*w3
    f.z=a.z*w0+b.z*w1+c.z*w2+d.z*w3
    // Use the analytical velocity for Doppler, nose angle and gameplay
    // handoff. The turn is always to port, strongest at mid-bank.
    const m=3/seconds,i=m*v*v,j=m*2*u*v,k=m*u*u
    const vx=(b.x-a.x)*i+(c.x-b.x)*j+(d.x-c.x)*k
    const vy=(b.y-a.y)*i+(c.y-b.y)*j+(d.y-c.y)*k
    const vz=(b.z-a.z)*i+(c.z-b.z)*j+(d.z-c.z)*k
    f.moving(hypot(vx,vy,vz),atan2(vx,-vz),atan2(vy,hypot(vx,vz)))
    f.bank=-.314*sin(Math.PI*u)**2
  }
  /** A continuous transit, at full size well before the ship reaches
   * the road. Further passes, damage and arrivals use normal combat. */
  transit(plan:LightPlan,f:Craft,t:number,dt:number){
    const age=t-f.born,remaining=plan.anvil.seconds-age
    f.size=ease((age+.021)/1.78)
    if(!this.passed)this.bank(plan,f,Math.min(1,age/plan.anvil.seconds))
    else{f.x+=f.vx*dt;f.y+=f.vy*dt;f.z+=f.vz*dt}
    if(remaining<=0&&!this.passed){this.passed=true;return true}
    if(remaining<-.98){
      this.crossing=false
      f.phase='combat';f.since=f.turnAt=t
    }
    return false
  }
}
