import {angle,clamp} from '../math'
import {weatherGrip} from '../drive/spec'
import {sample,type RouteSample} from './line'

/** Geometry-based driver notes shared by the road chevrons and HUD.
 * These are advice only. The player's steering and grip never read the route. */
export interface Bend {
  s:number
  speed:number
  direction:number
  angle:number
}
export const PACE_STEP=4
/** Plan only at the three grip endpoints. During a shower interpolate
 * kinetic energy (proportional to tyre grip) at the sampled distance.
 * No rebuilt 30 km profiles or step changes on a changing road. */
const plans=new WeakMap<readonly RouteSample[],{dry:PacePlan,wet?:PacePlan,storm?:PacePlan,current?:WeatherNotes}>()
export function pacePlan(line:readonly RouteSample[],wet:boolean|number=false,rain=0){
  let set=plans.get(line)
  if(!set){set={dry:new PacePlan(line)};plans.set(line,set)}
  if(!wet)return set.dry
  set.wet??=new PacePlan(line,true)
  if(+wet===1&&!rain)return set.wet
  set.storm??=new PacePlan(line,true,1)
  if(+wet===1&&rain===1)return set.storm
  const p=set.current
  if(p&&p.damp===+wet&&p.rain===rain)return p
  return set.current=new WeatherNotes(set.dry,set.wet,set.storm,+wet,rain)
}
class WeatherNotes{
  constructor(private dry:PacePlan,private wet:PacePlan,private storm:PacePlan,
    readonly damp:number,readonly rain:number){}
  private blend(d:number,w:number,r:number){
    return Math.sqrt(d*d*(1-this.damp)+this.damp*(w*w*(1-this.rain)+r*r*this.rain))
  }
  limit(s:number){
    return this.blend(this.dry.limit(s),this.wet.limit(s),this.storm.limit(s))
  }
  next(s:number,speed:number){
    const d=this.dry.next(s,speed)
    if(!d)return
    const w=this.wet.next(s,speed),r=this.storm.next(s,speed)
    return {...d,speed:this.blend(d.speed,w?.speed??d.speed,r?.speed??d.speed)}
  }
}
export class PacePlan {
  readonly speed:Float32Array
  readonly bends:Bend[]=[]
  constructor(line:readonly RouteSample[],wet=false,rain=0){
    const traction=(p:RouteSample)=>wet?weatherGrip(p.offRoad??p.surface,1,rain):1
    const end=line.at(-1)?.s??0,n=Math.ceil(end/PACE_STEP)+1
    this.speed=new Float32Array(n)
    if(line.length<2)return
    let bend:Bend|undefined
    const emit=()=>{
      if(bend&&bend.angle>.395)this.bends.push(bend)
      bend=undefined
    }
    let previous=-Infinity
    for(let i=0;i<n;i++){
      const s=i*PACE_STEP,p=sample(line,s),a=sample(line,s-10),b=sample(line,s+10)
      const delta=angle(Math.atan2(b.x-p.x,p.z-b.z)-Math.atan2(p.x-a.x,a.z-p.z))
      // Integrate over arc length. The straight chord nearly vanishes at a
      // hairpin, which would exaggerate both curvature and steering angle.
      const signed=delta/10
      const curvature=s<5||s>end-5?0:Math.abs(signed)
      const grip=p.offRoad==='sand'?4.35:p.offRoad==='grass'?5.24:p.surface==='asphalt'?9.5:6.9
      const speed=clamp(Math.sqrt(grip*traction(p)/Math.max(.0001,curvature)),5,74)
      this.speed[i]=speed
      if(curvature<.0044)continue
      const direction=Math.sign(signed)
      if(bend&&(direction!==bend.direction||s-previous>16||s-bend.s>105))emit()
      if(!bend)bend={s,speed,direction,angle:0}
      if(speed<bend.speed){bend.s=s;bend.speed=speed}
      bend.angle+=curvature*PACE_STEP
      previous=s
    }
    emit()
    // Leave room to steer while braking instead of assuming straight-line grip.
    for(let i=n-2;i>=0;i--){
      const v=this.speed[i+1],p=sample(line,i*PACE_STEP)
      const decel=p.offRoad==='sand'?3.88:p.offRoad==='grass'?4.23:p.surface==='asphalt'?7.5:5.45
      this.speed[i]=Math.min(this.speed[i],Math.sqrt(v*v+2*PACE_STEP*decel*traction(p)))
    }
  }
  limit(s:number){
    const t=clamp(s/PACE_STEP,0,this.speed.length-1),a=Math.floor(t)
    return this.speed[a]+(this.speed[Math.ceil(t)]-this.speed[a])*(t-a)
  }
  next(s:number,speed:number){
    const limit=s+clamp(speed*3.35+26,51,222)
    let i=0,j=this.bends.length
    while(i<j){
      const k=(i+j)>>1
      if(this.bends[k].s<s-5)i=k+1
      else j=k
    }
    const b=this.bends[i]
    if(b&&b.s<=limit)return b
  }
}
