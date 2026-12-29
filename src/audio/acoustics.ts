import type { Airspace, Listener } from '../race/airspace'
import { clamp, ease, type XYZ } from '../math'

export const soundSpeed = 343
export const earHeight = 1.15
export interface Radiator extends XYZ {
  vx: number
  vy: number
  vz: number
  power: number
}

export function travel(x: XYZ, ear: Listener) {
  return Math.sqrt((x.x-ear.x)**2 + (x.y-ear.y-earHeight)**2 + (x.z-ear.z)**2)
}

/** Acoustic propagation on an island with moving sources AND listener.
 * Each sample is stamped on the unpaused simulation clock. Find the last
 * wavefront to reach the driver's present position. A straight-line
 * distance rescaling gives the wrong side of an overhead turn. */
const size=160, step=8
export class Flyby {
  private ring=new Float32Array(size*step)
  private cursor=0
  private count=0
  private newest=-Infinity
  private end=Infinity
  readonly heard:Radiator={x:0,y:0,z:0,vx:0,vy:0,vz:0,power:0}
  pitch=1
  side=0
  aft=0
  rear=0
  distance=0
  speed=0
  radial=0
  private slot(back:number){
    return (this.cursor+size-1-back)%size*step
  }
  record(t:number, point:Radiator){
    if(t<this.newest+1/65)return
    const a=this.ring,i=this.cursor*step
    a[i]=t;a[i+1]=point.x;a[i+2]=point.y;a[i+3]=point.z
    a[i+4]=point.vx;a[i+5]=point.vy;a[i+6]=point.vz;a[i+7]=point.power
    this.count=Math.min(size,this.count+1)
    this.cursor=(this.cursor+1)%size
    this.newest=t
  }
  stop(time:number){
    if(this.end===Infinity)this.end=time
  }
  expired(t:number){return t-this.end>2.32}
  private arrived(back:number,t:number,ear:Listener){
    const a=this.ring,i=this.slot(back),range=(t-a[i])*soundSpeed
    return range>=0&&(a[i+1]-ear.x)**2+(a[i+2]-ear.y-earHeight)**2+(a[i+3]-ear.z)**2<=range*range
  }
  private arrival(back:number,ear:Listener){
    const a=this.ring,i=this.slot(back)
    return a[i]+Math.sqrt((a[i+1]-ear.x)**2+(a[i+2]-ear.y-earHeight)**2+(a[i+3]-ear.z)**2)/soundSpeed
  }
  sample(t:number,ear:Listener & {vy?:number},heading:number,supersonic=false){
    if(!this.count||this.expired(t))return false
    const a=this.ring, p=this.heard
    let lo=-1,hi=this.count-1
    if(supersonic){
      // A rocket can approach a little faster than its wavefront. There
      // may be two arrivals, keep the later emission for its trailing wake.
      let back=0
      while(back<this.count&&!this.arrived(back,t,ear))back++
      if(back===this.count)return false
      hi=back
    }else{
      if(!this.arrived(hi,t,ear))return false
      while(hi-lo>1){
        const mid=(lo+hi)>>1
        if(this.arrived(mid,t,ear))hi=mid
        else lo=mid
      }
    }
    const i=this.slot(hi),j=this.slot(Math.max(0,hi-1))
    let k=0
    if(hi>0){
      const first=this.arrival(hi,ear),second=this.arrival(hi-1,ear)
      k=clamp((t-first)/Math.max(.000001,second-first),0,1)
    }else if(t-this.arrival(0,ear)>=this.end-this.newest)return false
    p.x=a[i+1]+(a[j+1]-a[i+1])*k
    p.y=a[i+2]+(a[j+2]-a[i+2])*k
    p.z=a[i+3]+(a[j+3]-a[i+3])*k
    p.vx=a[i+4]+(a[j+4]-a[i+4])*k
    p.vy=a[i+5]+(a[j+5]-a[i+5])*k
    p.vz=a[i+6]+(a[j+6]-a[i+6])*k
    p.power=a[i+7]+(a[j+7]-a[i+7])*k
    const d=this.distance=Math.max(1,travel(p,ear))
    const dx=(p.x-ear.x)/d,dy=(p.y-ear.y-earHeight)/d,dz=(p.z-ear.z)/d
    // A microphone following a climb shares the vertical velocity too.
    const radial=p.vx*dx+p.vy*dy+p.vz*dz,dv=ear.vx*dx+(ear.vy??0)*dy+ear.vz*dz
    this.radial=radial-dv
    this.speed=Math.sqrt(p.vx*p.vx+p.vy*p.vy+p.vz*p.vz)
    this.aft=clamp(radial/Math.max(1,this.speed),-1,1)*.5+.5
    this.side=clamp((dx*Math.cos(heading)+dz*Math.sin(heading))*1.13,-.94,.94)
    this.rear=ease(.03+dz*Math.cos(heading)-dx*Math.sin(heading))
    // Compress only the most extreme shifts. Avoid a singularity at
    // Mach 1 and keep the bank within the useful playback range.
    const ratio=(soundSpeed+dv)/Math.max(12,soundSpeed+radial)
    this.pitch=2**(.93*Math.tanh(Math.log2(Math.max(.12,ratio))/.93))
    return true
  }
}

/** Terrain shadows matter most for launcher crews behind a nearby rise.
 * Inspect the DEM nearer the listener first so low ridges aren't missed. */
export function obstruction(terrain:Airspace['terrain'],ear:Listener,p:XYZ){
  const y=ear.y+earHeight
  const dx=p.x-ear.x,dz=p.z-ear.z
  const d2=dx*dx+dz*dz
  if(d2<28**2)return 0
  let obstruction=0
  for(let n=1;n<9;n++){
    const s=n*n/81
    const cut=terrain.height(ear.x+dx*s,ear.z+dz*s)-(y+(p.y-y)*s)
    if(cut>obstruction)obstruction=cut
    if(cut>=9)return 1
  }
  return ease(obstruction/9)
}
