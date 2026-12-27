import * as T from 'three/webgpu'
import type {VehicleBody} from './vehicles'
import {coachworks} from './coach'
import calibration from './wiperRig.json'
import {sat} from '../math'

const pivots=[-.635,.299]
const swing=1.521
const eccentric=.189

/** The studio screen surface in metres. q runs from left to right, p from
 * sill to roof. The lower edge follows the actual bonnet profile. */
export class ScreenShape {
  readonly data
  readonly half
  readonly tall
  readonly ratio
  readonly y
  readonly z
  readonly foot
  readonly incline
  constructor(kind:VehicleBody){
    this.data=kind==='gt'||kind==='rs'||kind==='rally'||kind==='wedge'?calibration[kind]:coachworks[kind].screen
    const [ym,,xe,yt,,,zt,,sx,sy]=this.data.f
    const dy=zt-this.data.sill[0],dz=sy*(ym-yt)
    this.tall=Math.hypot(dy,dz)
    this.half=xe*sx
    this.ratio=this.half/this.tall
    this.y=dy/this.tall
    this.z=dz/this.tall
    const full=this.data.spans.length>3
    this.incline=(full?.059:.078)/.678
    this.foot=(full?.071:.085)-this.incline*(eccentric-.158)
  }
  point(q:number,p:number,out:T.Vector3){
    const table=this.data.sill,front=this.data.f
    const col=Math.abs(q)*21,i=Math.min(20,Math.floor(col))
    const lower=table[i]+(col-i)*(table[i+1]-table[i])
    const q2=q*q,s=Math.sin(Math.PI*p)
    const a=front[0]+(front[1]-front[0])*q2
    const b=front[3]+(front[4]-front[3])*q2
    return out.set(
      q*(front[2]+(front[5]-front[2])*p+.011*s)*front[8],
      lower+(front[6]-front[7]*q2-lower)*p+.012*s,
      -(a+(b-a)*p+.021*s*(1-.36*q2))*front[9])
  }
  // The driver and passenger mechanisms have an offset linkage to
  // carry the long curved blade clear of the lower edge of the glass.
  blade(arm:number,radius:number,angle:number,out:T.Vector3){
    const c=Math.cos(angle),s=Math.sin(angle)
    return this.point(pivots[arm]-eccentric+radius*(c-s*this.incline/this.ratio),
      this.foot+radius*(this.ratio*s+this.incline*c),out)
  }
  /** At this point on the curved glass, recover phase of blade crossing
   * and the distance from the rubber tip. Used by the water shader. */
  wipe(q:number,p:number,arm:number){
    const x=q-pivots[arm]+eccentric,y=(p-this.foot)/this.ratio
    const angle=Math.atan2(y,x)-Math.atan(this.incline/this.ratio)
    const radius=Math.hypot(x,y)/Math.hypot(1,this.incline/this.ratio)
    const phase=Math.acos(1-2*sat(angle/swing))/Math.PI
    return [phase,Math.min(radius-eccentric+.158,eccentric+.52-radius,angle*.32,(swing-angle)*.32)]
  }
}

export class WiperClock {
  phase=0
  private parked=0
  private pause=0
  update(dt:number,rain:number,speed:number){
    if(dt<=0)return
    if(!this.phase){
      this.parked+=dt
      const delay=.044+Math.max(0,.68-rain)**2*6
      if(rain<.023||this.parked<delay)return
      this.pause=this.parked
      this.parked=0
    }
    const fast=sat(rain+speed*.003)
    this.phase+=dt*(1.64+fast*1.03)
    if(this.phase>=2)this.phase=0
  }
  reset(){this.phase=this.pause=this.parked=0}
  get restTime(){return this.phase?this.pause:this.parked}
  get angle(){return swing*.5*(1-Math.cos(Math.PI*this.phase))}
}

class Attachment {
  constructor(readonly index:number,readonly arm:number,readonly radius:number,
    readonly x:number,readonly y:number,readonly z:number,readonly weight:number){}
}

/** Move the original rubber, bows, fasteners and linkage in one vehicle
 * instance. No added draw and no modification to a shared team shell. */
export class Blades {
  private readonly original
  private readonly moving
  private readonly parts:Attachment[]=[]
  private readonly point=new T.Vector3()
  private readonly delta=[new T.Vector3(),new T.Vector3()]
  private readonly rest=[new T.Vector3(),new T.Vector3()]
  private readonly start=Infinity
  private readonly end:number=0
  private previous=0
  constructor(private trim:T.Mesh,private shape:ScreenShape){
    const source=this.original=trim.geometry
    const base=source.getAttribute('position')
    if(base.count!==shape.data.size)throw Error('Mismatched windscreen. Run tools/vehicle/wipers.mjs')
    const geometry=this.moving=source.clone()
    const position=geometry.getAttribute('position') as T.BufferAttribute
    position.setUsage(T.DynamicDrawUsage)
    const normal=geometry.getAttribute('normal') as T.BufferAttribute|undefined
    normal?.setUsage(T.DynamicDrawUsage)
    const pin=new T.Vector3(),stem=new T.Vector3(),v=new T.Vector3()
    for(let arm=0;arm<2;arm++){
      shape.blade(arm,eccentric+.181,0,this.rest[arm])
      shape.point(pivots[arm],0,pin)
      pin.y+=.022
      pin.z-=.018
      stem.subVectors(this.rest[arm],pin)
      stem.y+=.028*shape.z;stem.z-=.028*shape.y
      for(const [first,stride,count,link] of shape.data.spans){
        const index=first+arm*stride
        this.start=Math.min(this.start,index)
        this.end=Math.max(this.end,index+count)
        for(let i=index;i<index+count;i++){
          v.fromBufferAttribute(base,i)
          if(link){
            v.sub(pin)
            const f=v.dot(stem)/stem.lengthSq()
            const weight=f<.13?0:f<.62&&count>40?.26:1
            if(weight)this.parts.push(new Attachment(i,arm,0,base.getX(i),base.getY(i),base.getZ(i),weight))
          }else{
            // Invert the x profile at the blade's rest angle. The
            // residual in the local screen basis preserves the steel
            // bridge and moulded rubber cross-section while turning.
            let r=v.x/shape.half-pivots[arm]+eccentric
            for(let k=0;k<2;k++)r+=(v.x-shape.blade(arm,r,0,this.point).x)/shape.half
            v.sub(shape.blade(arm,r,0,this.point))
            this.parts.push(new Attachment(i,arm,r,v.x,v.y*shape.y+v.z*shape.z,v.y*shape.z-v.z*shape.y,-1))
          }
        }
      }
    }
    trim.geometry=geometry
  }
  pose(angle:number){
    if(Math.abs(this.previous-angle)<1e-6)return
    this.previous=angle
    const shape=this.shape,c=Math.cos(angle),s=Math.sin(angle)
    const p=this.moving.getAttribute('position') as T.BufferAttribute
    const normal=this.moving.getAttribute('normal') as T.BufferAttribute|undefined
    const initial=this.original.getAttribute('normal')
    const u=c-s*shape.incline/shape.ratio,v=shape.ratio*s+shape.incline*c
    for(let i=0;i<2;i++)shape.blade(i,eccentric+.181,angle,this.delta[i]).sub(this.rest[i])
    for(const a of this.parts){
      if(a.weight>0){
        const change=this.delta[a.arm],k=a.weight
        p.setXYZ(a.index,a.x+k*change.x,a.y+k*change.y,a.z+k*change.z)
      }else{
        const base=shape.point(pivots[a.arm]-eccentric+a.radius*u,shape.foot+a.radius*v,this.point)
        const y=a.x*s+a.y*c
        p.setXYZ(a.index,base.x+a.x*c-a.y*s,base.y+y*shape.y+a.z*shape.z,base.z+y*shape.z-a.z*shape.y)
        if(normal){
          // Keep the glint on the steel backing aligned with the blade.
          const x=initial.getX(a.index),h=initial.getY(a.index),d=initial.getZ(a.index)
          const b=h*shape.y+d*shape.z,z=h*shape.z-d*shape.y
          const up=x*s+b*c
          normal.setXYZ(a.index,x*c-b*s,up*shape.y+z*shape.z,up*shape.z-z*shape.y)
        }
      }
    }
    p.clearUpdateRanges()
    p.addUpdateRange(this.start*3,(this.end-this.start)*3)
    p.needsUpdate=true
    if(normal){
      normal.clearUpdateRanges()
      normal.addUpdateRange(this.start*3,(this.end-this.start)*3)
      normal.needsUpdate=true
    }
  }
  dispose(){
    this.trim.geometry=this.original
    this.moving.dispose()
  }
}

