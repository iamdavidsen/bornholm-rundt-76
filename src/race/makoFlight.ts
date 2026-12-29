import type {Body} from '../drive/spec'
import type {Setup} from '../drive/setups'
import {angle,clamp,ease,mix,type XYZ} from '../math'
import {sample as onRoad,type RouteSample} from './line'
import {airfield as field} from '../world/airfield'
import type {Island} from '../world/terrain'

export const makoSplits=[1160,2110] as const

export interface MakoPlan {first:number;second:number;finish:number}
// Dry split times by chassis and difficulty, plus observed wet and
// workshop losses in seconds. No player telemetry after the lights.
interface Timing {a:number;b:number;base:[number,number,number];wet:number;trim:[number,number,number]}
const times:Record<Body,Timing>={
  gt:{a:36.4,b:56.2,base:[80.5,76,74.2],wet:4,trim:[-2,2,.8]},
  rs:{a:36,b:56.4,base:[80,76.7,75],wet:1.9,trim:[-.8,2,.7]},
  rally:{a:36,b:57,base:[80.6,78.4,77.3],wet:2,trim:[-.7,2,1.9]},
  wedge:{a:34.8,b:54.3,base:[79.8,73.9,70.6],wet:3.1,trim:[-1.4,2.2,1.4]},
  dune:{a:38.6,b:60.4,base:[86.2,83.2,82.5],wet:3.3,trim:[-1.7,4.2,1.5]},
  pickup:{a:37.7,b:59.3,base:[82.8,79.9,79],wet:2,trim:[-1.7,2,5]},
  sprint:{a:38.4,b:59.9,base:[85.1,82.2,81.6],wet:1.6,trim:[0,3.8,.9]},
  muscle:{a:41.2,b:61.1,base:[88.7,80.7,78.3],wet:4.7,trim:[-3.5,2.6,1.6]},
  arrow:{a:32.6,b:50.5,base:[77.3,70,63.3],wet:2.7,trim:[-.9,3.1,1.1]},
  estate:{a:35.3,b:55.3,base:[79.6,74.9,72.3],wet:2.6,trim:[-2,.6,2.2]}
}
export function makoPlan(body:Body,setup:Setup,difficulty:number,damp:number,rain:number):MakoPlan{
  const {a,b,base,wet,trim}=times[body]
  const tier=clamp(difficulty|0,0,2)
  const delta=setup==='factory'?0:trim[setup==='tarmac'?0:setup==='gravel'?1:2]
  const loss=wet*clamp(damp,0,1)*(.86+.14*clamp(rain,0,1))
  const offset=base[tier]-base[1]
  // Cross ahead of the driver, far enough to stay in the chase view.
  const first=a+.62+offset*.12+.79*loss+.67*delta
  // The Arrow on Pro needs an earlier transit to give the pilot room
  // for the turn back over the sea without an implausible burst of speed.
  const transit=tier===0?0:tier===1?.21:body==='arrow'?-1.28:-.35
  const second=b+transit+offset*.42+.91*loss+.82*delta
  const allowance=tier===0?2.05:tier===1?.4:0
  const finish=base[tier]+loss+delta*.8+allowance
  return {first,second,finish:Math.round(finish*10)/10}
}

type Point=[number,number,number]
interface Knot extends XYZ{s:number;heading:number;pitch:number;k:number}
export interface MakoPose extends XYZ{
  heading:number;pitch:number;bank:number
  speed:number;vx:number;vy:number;vz:number
  power:number;gear:number
}
// The airframe, including gear datum, uses the carrier model coordinates.
const launch=371,lane=-19,run=328,stand=1.947,lift=78
const west=field.angle-Math.PI/2

// Natural C2 spline through surveyed marks with initial tangent clamped
// to the take-off roll. Resample in metres, to make the flying clock
// independent of marker density and preserve instantaneous roll.
function curve(marks:Point[],first:number,axis:number,h:number[]){
  const n=marks.length,y=marks.map(p=>p[axis]),g:number[]=[],z:number[]=[],m:number[]=[]
  g[0]=.5;z[0]=3*((y[1]-y[0])/h[0]-first)/h[0]
  for(let i=1;i<n-1;i++){
    const a=h[i-1],b=h[i],d=2*(a+b)-a*g[i-1]
    g[i]=b/d;z[i]=(6*((y[i+1]-y[i])/b-(y[i]-y[i-1])/a)-a*z[i-1])/d
  }
  m[n-1]=0
  for(let i=n-2;i>=0;i--)m[i]=z[i]-g[i]*m[i+1]
  return (i:number,u:number)=>{
    const w=1-u,t=h[i],a=m[i],b=m[i+1]
    return {x:y[i]*w+y[i+1]*u+((w*w*w-w)*a+(u*u*u-u)*b)*t*t/6,
      d:(y[i+1]-y[i])/t+((1-3*w*w)*a+(3*u*u-1)*b)*t/6,q:w*a+u*b}
  }
}
function bake(marks:Point[]){
  const h=marks.slice(1).map(([x,y,z],i)=>Math.hypot(x-marks[i][0],y-marks[i][1],z-marks[i][2]))
  const cx=curve(marks,Math.sin(west),0,h),cy=curve(marks,0,1,h),cz=curve(marks,-Math.cos(west),2,h)
  const path:Knot[]=[],lengths=[0]
  for(let i=0;i<marks.length-1;i++){
    const n=Math.ceil(h[i]/4)
    for(let j=i?1:0;j<=n;j++){
      const x=cx(i,j/n),y=cy(i,j/n),z=cz(i,j/n)
      const prev=path.at(-1),s=prev?prev.s+Math.hypot(x.x-prev.x,y.x-prev.y,z.x-prev.z):0
      const horiz=Math.hypot(x.d,z.d),len=Math.hypot(horiz,y.d)
      const k=(x.d*z.q-z.d*x.q)/(horiz*len*len)
      path.push({x:x.x,y:y.x,z:z.x,s,heading:Math.atan2(x.d,-z.d),pitch:Math.atan2(y.d,horiz),k})
    }
    lengths.push(path.at(-1)!.s)
  }
  return {path,lengths}
}

export class MakoFlight {
  // Build thrust progressively beside the car before pulling away. The
  // distance curve has slope 2.25 at rotation, where it must reach lift
  // speed. All subsequent crossing times stay fixed for a given plan.
  readonly roll=2.25*run/lift
  readonly crossings:readonly [number,number,number]
  readonly finish:number
  private readonly path:Knot[]
  private readonly distances:number[]
  private readonly rates:number[]
  private readonly times:number[]
  private readonly pose:MakoPose={x:0,y:0,z:0,heading:west,pitch:0,bank:0,speed:0,vx:0,vy:0,vz:0,power:0,gear:1}
  constructor(line:readonly RouteSample[],private island:Island,plan:MakoPlan){
    this.finish=plan.finish
    this.crossings=[plan.first,plan.second,plan.finish]
    const local=(u:number,v:number,y:number):Point=>{const p=field.pos(u,v);return [p.x,y,p.z]}
    const cross=(s:number,above:number):Point=>{const p=onRoad(line,s);return [p.x,island.height(p.x,p.z)+above,p.z]}
    const end=field.pos(launch-run,lane)
    const first=cross(makoSplits[0],27),second=cross(makoSplits[1],24),finish=cross(line.at(-1)!.s,32)
    // Westbound takeoff, offshore turn, two Kystvejen crossings separated by
    // an inland circuit, then a second sea turn back over the finish gantry.
    const knots=[
      local(launch-run,lane,island.height(end.x,end.z)+stand),local(-164,lane,43),
      local(-573,200,132),local(-647,716,199),local(-304,1144,197),
      local(192,1156,146),local(553,772,108),local(553,284,83),first,
      local(469,-676,116),local(754,-1050,187),local(1166,-1042,202),
      local(1402,-655,131),second,
      local(1607,208,105),local(1817,479,179),local(2137,775,222),
      local(2475,836,180),local(2933,487,122),local(2789,-171,75),finish,
      local(1918,-309,135),local(602,-192,310),local(-40,-380,440)
    ]
    const {path,lengths}=bake(knots)
    this.path=path
    // Cubic distance vs time. The harmonic mean at the timing lines
    // keeps velocity continuous, including when a replay seeks backwards.
    const t=this.times=[this.roll,...this.crossings]
    const d=this.distances=[0,...[first,second,finish].map(mark=>lengths[knots.indexOf(mark)])]
    const a=d[1]/(t[1]-t[0]),b=(d[2]-d[1])/(t[2]-t[1]),c=(d[3]-d[2])/(t[3]-t[2])
    this.rates=[lift,2*a*b/(a+b),2*b*c/(b+c),c*.771]
  }
  /** Race clock in seconds. Reuses one pose and never reads the car. */
  sample(elapsed:number):MakoPose{
    const o=this.pose,age=elapsed-this.roll
    if(age<=0){
      const t=clamp(elapsed/this.roll,0,1),s=run*t*t*(.4+t*(.95-.35*t))
      const p=field.pos(launch-s,lane)
      o.x=p.x;o.z=p.z;o.y=this.island.height(p.x,p.z)+stand
      o.heading=west;o.bank=o.pitch=0
      o.speed=run/this.roll*t*(.8+t*(2.85-1.4*t))
      o.power=.21+.5*ease((elapsed+1.72)/1.72)+.29*ease(elapsed/3.3);o.gear=1
    }else{
      const {distances:d,times:t,rates:r,path}=this,i=elapsed<t[1]?0:elapsed<t[2]?1:2
      const dt=t[i+1]-t[i],u=clamp((elapsed-t[i])/dt,0,1)
      const delta=d[i+1]-d[i],b=3*delta-(2*r[i]+r[i+1])*dt,a=(r[i]+r[i+1])*dt-2*delta
      const s=d[i]+u*(r[i]*dt+u*(b+u*a))+Math.max(0,elapsed-this.finish)*r[3]
      o.speed=r[i]+u*(2*b+3*u*a)/dt
      let l=0,h=path.length-1
      while(h-l>1){const mid=(l+h)>>1;if(path[mid].s<=s)l=mid;else h=mid}
      const p=path[l],q=path[h],w=clamp((s-p.s)/(q.s-p.s),0,1)
      o.x=mix(p.x,q.x,w);o.y=mix(p.y,q.y,w);o.z=mix(p.z,q.z,w)
      o.heading=p.heading+angle(q.heading-p.heading)*w;o.pitch=mix(p.pitch,q.pitch,w)
      o.bank=Math.atan2(mix(p.k,q.k,w)*o.speed*o.speed,9.81)*ease((age-.72)/1.82)
      o.gear=1-ease((age-.54)/1.5)
      const cruise=.67+.18*Math.abs(Math.sin(o.bank))
      o.power=mix(1,cruise,ease((age-1)/2))+.12*ease((elapsed-this.finish+2.7)/2.7)
    }
    o.vx=o.speed*Math.sin(o.heading)*Math.cos(o.pitch);o.vy=o.speed*Math.sin(o.pitch);o.vz=-o.speed*Math.cos(o.heading)*Math.cos(o.pitch)
    // A slow driver may still be on course well after the flypast.
    // Leave the island on the final tangent without freezing in midair.
    const coast=elapsed-this.finish-(this.path.at(-1)!.s-this.distances[3])/this.rates[3]
    if(coast>0){o.x+=coast*o.vx;o.y+=coast*o.vy;o.z+=coast*o.vz}
    return o
  }
}
