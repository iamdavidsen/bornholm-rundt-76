import type {XYZ} from '../math'
import {clamp,sat} from '../math'
import type {Car} from '../drive/physics'
import type {Obstacle} from './obstacles'
import type {Plant} from './flora'
import type {Stratum} from './geology'

/** Pose of a displaced tree or loose rock. Orientation acts on the whole
 * original model, including its initial azimuth and non-uniform scale. */
export interface BreakMotion extends XYZ {
  qx:number; qy:number; qz:number; qw:number
  hidden:boolean; age:number
}
export type Loose=Plant|Stratum
type Height=(x:number,z:number)=>number
export interface Strike extends BreakMotion {
  readonly number:number
  readonly source:Loose
  readonly tree:boolean
  readonly size:number
  readonly driver:Car|null
  readonly speed:number
  readonly hitX:number; readonly hitY:number; readonly hitZ:number
  /** Horizontal direction of the impulse into the target. */
  readonly dx:number; readonly dz:number
  readonly radius:number; readonly centre:number
  travel:number; metres:number; up:number; lift:number
  turn:number; spin:number
  landed:number; resting:boolean
}

const weight=(o:Obstacle)=>o.kind==='tree'
  ?clamp((o.hx*2-.38)/.335,0,1.22)
  :clamp((o.hx/.64-.49)/1.44,.05,1.3)

/** Closing speed at the contact in m/s needed to uproot or dislodge a prop.
 * Energy scales with mass. At crawling speeds a big trunk is still a barrier. */
export function breakSpeed(o:Obstacle,mass:number){
  const w=weight(o)
  return (o.light?.36:o.kind==='tree'?2.25+9.1*w**1.55:2.55+12.6*w**1.62)*Math.sqrt(1050/mass)
}

/** The damaged layout belongs to the world, not the camera. All competitors
 * see the cleared line. Only freshly hit objects enter the dynamics loop. */
export class Breakaways {
  readonly active:Strike[]=[]
  readonly down:Loose[]=[]
  serial=0
  private time=0
  private pushes=new WeakMap<Car,{o:Obstacle,at:number,sum:number}>()
  height:Height=()=>0
  restore(from=0){
    this.pushes=new WeakMap()
    for(let i=from;i<this.down.length;i++){
      const p=this.down[i]
      p.motion=undefined
      if('sync' in p)p.sync?.()
    }
    this.down.length=from
    for(let i=this.active.length-1;i>=0;i--)if(!this.active[i].source.motion)this.active.splice(i,1)
    this.serial++
  }
  /** A retake restores fallen props to the original layout, except those
   * already hit at the chosen moment. Keep their in-flight transforms too. */
  resume(from:number,moving:readonly Strike[]){
    this.restore(from)
    this.active.length=0
    for(const strike of moving){
      const m={...strike}
      m.source.motion=m
      this.active.push(m)
      if('sync' in m.source)m.source.sync?.()
    }
  }
  /** Negative means this contact still needs a static collision. Otherwise
   * the returned speed is the impulse actually transmitted to the chassis. */
  hit(o:Obstacle,c:Car,nx:number,nz:number,x:number,z:number){
    const p=o.asset!
    const tree='scale' in p
    const ax=x-c.x-c.cgForward*Math.sin(c.heading)
    const az=z-c.z+c.cgForward*Math.cos(c.heading)
    const ux=c.vx-az*c.yawRate,uz=c.vz+ax*c.yawRate
    const closing=-ux*nx-uz*nz
    if(closing<=.0001)return o.light?0:-1
    const speed=Math.hypot(ux,uz)
    const strength=breakSpeed(o,c.spec.mass)
    // An angled bumper can tear a root sideways. Receding contacts and
    // almost tangential brushes only count the real normal component.
    const strike=Math.min(speed,closing+Math.min(closing*1.35,.265*(speed-closing)))
    const w=weight(o),ratio=1050/c.spec.mass
    const size=tree?o.hx*2:o.hx/.64
    const lever=ax*nz-az*nx
    const invMass=1+lever*lever/c.inertia
    const push=strike<strength
    if(push){
      if(o.light)return 0
      // A slow car can push a sapling over or roll a loose stone aside.
      // Accumulate only the impulse opposed by the obstacle under power.
      // Coasting into it, rubbing alongside or waiting can't earn a break.
      const nose=(nz*Math.cos(c.heading)-nx*Math.sin(c.heading))*(c.gear<0?-1:1)
      if(speed>2.8||size>(tree?.62:1.26)||nose<.57||!c.grounded||c.throttle<.11||c.brake>.2||c.handbrake>.2)return -1
      let force=this.pushes.get(c)
      if(!force||force.o!==o||this.time-force.at>.094){
        force={o,at:-1,sum:0}
        this.pushes.set(c,force)
      }
      if(this.time>force.at){
        force.sum+=Math.min(.11,closing/invMass)
        force.at=this.time
      }
      if(force.sum<.65*strength)return -1
    }
    this.pushes.delete(c)
    const drag=o.light?.013+.068*size:tree?.59+2.2*w:1.04+4.05*w
    const lost=Math.min(closing*.55/invMass,drag*ratio*(.7+.3*sat(26/speed))*(.46+.54*closing/speed))
    c.vx+=nx*lost;c.vz+=nz*lost
    c.yawRate=clamp(c.yawRate+clamp(lost*lever/c.inertia,-.42,.42),-3.4,3.4)
    c.refreshVelocity()
    // Carry a little of the tangential sweep into the debris. A hard
    // square hit sends the crown ahead and sheds the butt to one side.
    const hand=(ux*nz-uz*nx)/speed
    const side=Math.abs(hand)>.055?Math.sign(hand):o.id%2?1:-1
    const bias=push?2.45:tree?.81:.91
    const fx=ux/speed*.58-nx*.61+uz/speed*bias*side
    const fz=uz/speed*.58-nz*.61-ux/speed*bias*side
    const mag=Math.hypot(fx,fz)
    const dx=fx/mag,dz=fz/mag
    this.detach(o,c,speed,dx,dz,x,c.y+.43,z,push)
    return lost
  }
  /** Share the existing hinge and rock trajectories with the battle.
   * A shock never creates a driving skill, or an impulse on the garage car. */
  scatter(o:Obstacle,at:XYZ,speed:number){
    if(!o.asset||o.asset.motion||speed<breakSpeed(o,1050))return false
    const x=o.x-at.x,z=o.z-at.z,length=Math.hypot(x,z)
    const dx=length>.013?x/length:Math.sin(o.id*2.39996)
    const dz=length>.013?z/length:Math.cos(o.id*2.39996)
    this.detach(o,null,speed,dx,dz,o.x-dx*o.hx,at.y,o.z-dz*o.hx,false)
    return true
  }
  private detach(o:Obstacle,c:Car|null,speed:number,dx:number,dz:number,x:number,height:number,z:number,push:boolean){
    const p=o.asset!,tree='scale' in p
    const w=weight(o),size=tree?o.hx*2:o.hx/.64
    const kick=Math.min(1.3,speed/28)
    const centre=tree?0:p.h*[.429,.085,.227,.336][p.index-2]
    const radius=tree?p.scale*6.6:Math.max(.09,.79*Math.min(size*.68,p.h*[.5,.708,.877,.367][p.index-2]))
    const travel=push?(tree?2.35:4.85):tree?Math.min(33,speed*1.04):Math.min(34,speed*(1.025-.214*w))
    const spin=tree?1.18+kick*2.13-w*.24:Math.min(20,.58*travel/radius)
    const y=this.height(p.x,p.z)
    const m:Strike={
      x:p.x,y:p.y,z:p.z,qx:0,qy:0,qz:0,qw:1,hidden:false,age:0,
      number:++this.serial,source:p,tree,size,driver:c,speed,
      hitX:x,hitY:Math.max(y+.12,Math.min(o.top,height)),hitZ:z,dx,dz,
      radius,centre,travel,metres:0,turn:0,spin,
      up:tree?.45+kick*1.75:push?.42:Math.min(5.1,travel*(.32-.153*sat(w))+.27),
      lift:tree?0:p.y+centre-y,landed:0,resting:false
    }
    p.motion=m
    this.active.push(m)
    this.down.push(p)
  }
  tick(dt:number){
    this.time+=dt
    for(let i=this.active.length-1;i>=0;i--){
      const m=this.active[i]
      m.age+=dt
      if(m.resting){
        if(m.age>3.7)this.active.splice(i,1)
        continue
      }
      const p=m.source
      m.metres+=m.travel*dt
      const x=p.x+m.metres*m.dx,z=p.z+m.metres*m.dz
      const ground=this.height(x,z)
      m.up-=9.81*dt
      m.lift+=m.up*dt
      if(m.tree){
        m.travel*=Math.exp(-dt*5.45)
        if(m.lift<0){m.lift=0;m.up=0}
        // Gravity about a hinge at the severed base, then the first
        // branches yield. Sample the hillside where the crown comes down.
        m.spin+=dt*14.715*Math.sin(m.turn)/m.radius
        m.turn+=m.spin*dt
        const rise=this.height(x+m.dx*m.radius,z+m.dz*m.radius)-ground
        const rest=Math.acos(clamp(rise/m.radius+.085,-.52,.62))
        if(m.turn>=rest){
          m.turn=rest
          if(!m.landed)m.landed=m.age
          if(m.spin>.44)m.spin*=-.147
          else {m.spin=0;if(m.travel<.08)m.resting=true}
        }
        m.x=x;m.y=ground-.06+m.lift;m.z=z
      }else{
        // A scanned boulder has a varied origin and unequal axes. Rotate
        // around its measured centre and integrate the rebound on the slope.
        const last=this.height(x-m.dx*m.travel*dt,z-m.dz*m.travel*dt)
        m.lift+=last-ground
        const floor=m.radius*Math.min(1,m.age*7)
        if(m.lift<=floor){
          m.lift=floor
          if(m.up<-.62){
            if(!m.landed)m.landed=m.age
            m.up*=-.34;m.travel*=.67
          }else if(m.up<0){
            if(!m.landed)m.landed=m.age
            m.up=0;m.travel=Math.max(0,m.travel-5.3*dt)
          }
          m.spin+=(Math.min(22,m.travel/m.radius)-m.spin)*sat(16*dt)
          if(m.travel<.08&&m.up===0&&m.age>.2)m.resting=true
        }
        m.travel*=Math.exp(-.74*dt)
        m.turn+=dt*m.spin
        const off=m.centre*Math.sin(m.turn)
        m.x=x-m.dx*off;m.y=ground+m.lift-m.centre*Math.cos(m.turn);m.z=z-m.dz*off
      }
      if(m.age>4.5)m.resting=true
      const half=m.turn*.5,s=Math.sin(half)
      m.qx=m.dz*s;m.qz=-m.dx*s;m.qw=Math.cos(half)
      if('sync' in p)p.sync?.()
    }
  }
}
