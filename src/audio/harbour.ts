import {fountains} from '../world/markets'
import {clamp,distSq,ease,mod,random,sat,TAU,type XZ,type XYZ} from '../math'
import type {Car} from '../drive/physics'
import type {Towns} from '../world/towns'
import type {Passage} from '../render/architecture'
import type {Reflectors} from './street'
import type {Listening} from './driving'
import {earHeight,soundSpeed} from './acoustics'
import {places,type VenueMix} from './venues'
import {filter,gain,Layer,move,pan,type Banks} from './voices'

/** Enough shadow to hear the office or storehouse come between the car
 * and the motor. Quay edges, iron rails and distant trees stay transparent. */
export function dockScreen(ear:XYZ,source:XZ,field:Reflectors,height=3.36){
  const dx=source.x-ear.x,dz=source.z-ear.z
  const n=Math.ceil(Math.hypot(dx,dz)/2.85)
  let shade=0
  for(let i=1;i<n;i++){
    const u=i/n,x=ear.x+dx*u,z=ear.z+dz*u
    const list=field.bins.get((x>>5)+1024*(z>>5))
    if(!list)continue
    const y=(ear.y+earHeight)*(1-u)+height*u
    for(const o of list){
      if(o.kind!=='building'||o.top<y-.4||o.y>y||o.light||o.asset?.motion)continue
      const a=x-o.x,b=z-o.z
      if(a*a+b*b>(o.radius+1)**2)continue
      const depth=o.hz?Math.min(o.hx-Math.abs(a*o.cos-b*o.sin),o.hz-Math.abs(a*o.sin+b*o.cos)):o.hx-Math.hypot(a,b)
      shade=Math.max(shade,ease((depth+1)/2.1)*ease((o.top-y+.4)/1.8))
      if(shade>.99)return 1
    }
  }
  return shade
}

/** A slow three-cylinder firing order. The short, irregular exhaust
 * strokes sit above the grittier rotating machinery in the driving bank. */
function* strokes(ctx:BaseAudioContext){
  const hz=16000,count=33,step=1424
  const pcm=ctx.createBuffer(1,count*step,hz),data=pcm.getChannelData(0)
  const rand=random(77011),puff=new Float32Array(2320),gear=new Float32Array(720)
  let air=0,body=0
  for(let i=0;i<puff.length;i++){
    const t=i/hz,a=TAU*t*(84+51/(1+38*t))
    air+=.39*(rand()*2-1-air)
    body+=.083*(air-body)
    const pressure=(1-Math.exp(-t*257))*Math.exp(-t*23)
    const shell=.54*Math.sin(a)+.21*Math.sin(2.16*a)+.125*Math.sin(4.09*a)
    puff[i]=(shell+1.41*body+.39*air)*pressure
    if(i<gear.length)gear[i]=(.13*Math.sin(1018*TAU*t)+.56*air)*Math.min(1,t*800)*Math.exp(-t*132)
  }
  // Spread the one-time build over the approach to the outer harbour.
  // Advancing the generator in the live mix avoids a timer or audio task.
  yield
  const weights=[.93,.62,.78],bores=[1.05,.94,1.008]
  for(let j=0;j<count;j++){
    const start=j*step+Math.floor((.074*rand()+.025*Math.sin(j*TAU/11)+.04)*step)
    const power=weights[j%3]*(.81+rand()*.31)
    const tuning=bores[j%3]*(.972+rand()*.056)
    const shut=Math.floor(hz*(.031+rand()*.019))
    for(let i=0;i<gear.length;i++)data[(start+shut+i)%data.length]+=gear[i]*power*.63
    let pos=start
    for(let s=0;s<puff.length-1;s+=tuning){
      const k=s|0
      data[pos]+=power*(puff[k]+(s-k)*(puff[k+1]-puff[k]))
      if(++pos===data.length)pos=0
    }
    if(j%3===2&&j<count-1)yield
  }
  return pcm
}

type Course=XZ&{passage:Passage}
export type TownSurvey=Pick<Towns,'placements'|'boats'>
type Ear=Pick<Car,'x'|'y'|'z'|'heading'|'speed'|'vx'|'vz'>
type Marina=Pick<VenueMix,'rigging'>

/** A short splash with the pitches rising as the trapped air escapes.
 * A soft envelope lets these little sprays overlap without a seam. */
function droplet(rand:()=>number,hz:number){
  const jet=new Float32Array(512)
  let fine=0,body=0,base=0
  for(let i=0;i<jet.length;i++){
    fine+=.78*(rand()*2-1-fine)
    body+=.39*(fine-body)
    base+=.113*(body-base)
    jet[i]=(.058*(fine-body)+.072*(body-base))*Math.min(1,i*.011,(jet.length-i)*.011)
  }
  for(let k=0;k<8;k++){
    const centre=368+rand()**1.41*3910
    const time=hz*(.00125+.0064*rand()/(1+centre*.00057))
    const decay=Math.exp(-1/time),rise=1+(.043*rand()+.028)/time
    let level=.016+.104*rand()**2,phase=0,stepAngle=TAU*centre/hz
    let p=Math.floor(rand()*285)
    for(let i=0;i<time*4.4&&p<jet.length;i++){
      jet[p++]+=level*Math.sin(phase)
      phase+=stepAngle
      stepAngle*=rise
      level*=decay
    }
  }
  return jet
}

/** One mono stream shared by both fountains. Assemble it once in small
 * sections on approach. The loop stays in memory between visits. */
function* basin(ctx:BaseAudioContext){
  const hz=16000,step=4096,count=31
  const buffer=ctx.createBuffer(1,step*count,hz),data=buffer.getChannelData(0)
  const rand=random(1967),ripples:Float32Array[]=[]
  for(let k=0;k<48;k++){
    ripples.push(droplet(rand,hz))
    if(k%4===3)yield
  }
  function layer(block:number){
    for(let i=0;i<31;i++){
      const jet=ripples[Math.floor(rand()*ripples.length)]
      let p=block*step+Math.floor((i+rand())*step/31)
      const level=.76+.35*rand()
      for(let j=0;j<jet.length;j++){
        data[p]+=jet[j]*level
        if(++p===data.length)p=0
      }
    }
  }
  for(let block=0;block<count;block++){
    layer(block)
    if(block+1<count)yield
  }
  return buffer
}

type Basin=typeof fountains[number]

class Spring {
  private readonly head:StereoPannerNode
  private readonly shade:BiquadFilterNode
  private readonly level:GainNode
  private readonly jet:AudioBufferSourceNode
  constructor(bus:AudioNode,buffer:AudioBuffer,readonly site:Basin,at:number,t:number){
    this.head=pan(bus)
    this.shade=filter(this.head,8700)
    this.level=gain(this.shade,0)
    const jet=this.jet=bus.context.createBufferSource()
    jet.buffer=buffer
    jet.loop=true
    jet.connect(this.level)
    jet.start(at,mod(t,buffer.duration))
  }

  follow(at:number,car:Ear,o:Listening,field:Reflectors){
    const p=this.site, x=p.x-car.x, z=p.z-car.z, d=Math.hypot(x,z,p.radius)
    const heading=o.heading??car.heading
    const right=(x*Math.cos(heading)+z*Math.sin(heading))/d
    const front=(x*Math.sin(heading)-z*Math.cos(heading))/d
    const speed=(car.vx*x+car.vz*z)/d, cabin=o.view?.toLowerCase()==='cockpit'
    const screen=dockScreen(car,p,field,car.y+.91)
    const reach=(1-ease((d-10)/8))/(1+(d/7)**1.85)
    const trim=(1-ease((car.speed-3)/8))*(1-.82*(o.rain??0))*(cabin?.43:1)
    const hz=9600*(1-.31*sat(-front))*(1-.51*screen)*(cabin?.38:1)
    move(this.level.gain,.61*reach*trim*(1-.91*screen),at,.087)
    move(this.head.pan,clamp(right,-.83,.83),at,.049)
    move(this.shade.frequency,hz,at,.08)
    move(this.jet.playbackRate,(p.round?.927:1.074)*(1+speed/soundSpeed),at,.057)
  }

  stop(at:number){
    move(this.level.gain,0,at,.009)
    this.jet.stop(at+.055)
  }
}

class Cutter{
  private readonly head:StereoPannerNode
  private readonly tail:StereoPannerNode
  private readonly housing:BiquadFilterNode
  private readonly air:BiquadFilterNode
  private readonly pulse:AudioBufferSourceNode
  private readonly knock:GainNode
  private readonly drive:Layer
  private readonly foam:Layer
  private check=0
  private shadow=0
  constructor(bus:AudioNode,banks:Banks,pcm:AudioBuffer,at:number,t:number){
    this.head=pan(bus)
    this.tail=pan(bus)
    this.housing=filter(this.head,1300)
    this.air=filter(this.tail,3600)
    this.drive=new Layer(banks,'pickup0',this.housing,at,.74,mod(t*.74/2.5,1))
    this.foam=new Layer(banks,'spray',this.air,at,.78,mod(.37+t*.78/5.47,1))
    this.knock=gain(this.housing,0)
    this.pulse=bus.context.createBufferSource()
    this.pulse.buffer=pcm
    this.pulse.loop=true
    this.pulse.connect(this.knock)
    this.pulse.start(at,mod(t,pcm.duration))
  }

  follow(at:number,t:number,car:Ear,o:Listening,route:Passage,field:Reflectors){
    // sample() reuses its pose. Read each position before asking for the next.
    const arrival=t-Math.sqrt(distSq(car,route.sample(t)))/soundSpeed
    const boat=route.sample(arrival)
    const x=boat.x-car.x,z=boat.z-car.z,h=boat.yaw
    const d=Math.hypot(x,z,car.y-2.21,3.8)
    if(at>=this.check){
      this.shadow=dockScreen(car,boat,field)
      this.check=at+.117
    }
    const heading=o.heading??car.heading,c=Math.cos(heading),s=Math.sin(heading)
    const side=(x*c+z*s)/d,front=(x*s-z*c)/d
    const across=(x*Math.sin(h)+z*Math.cos(h))/d
    const pitch=(soundSpeed+(x*car.vx+z*car.vz)/d)/(soundSpeed+route.speed*across)
    const wake=route.sample(arrival-1.6)
    const u=wake.x-car.x-Math.sin(wake.yaw)*3.5,v=wake.z-car.z-Math.cos(wake.yaw)*3.5
    const w=Math.hypot(u,v,car.y+.77,4.2)
    const rain=o.rain??0,wind=o.wind??0,cabin=o.view?.toLowerCase()==='cockpit'
    const swell=Math.sin(t*1.78+.5*Math.sin(t*.89))
    const speed=1-ease((car.speed-3)/19)
    const road=speed*(o.race ? .48 : 1)*(cabin ? .43 : 1)
    const air=road*(1-.74*this.shadow)*(.96-.22*rain+.07*wind)
    const tone=(1-.7*this.shadow)*(cabin ? .5 : 1)*(1-.3*sat(-front))
    const power=air*(1-ease((d-70)/44))/(1+(d/25)**1.5)
    // The governor eases off through a tight turn and picks up under
    // load again as the stern comes round. Keep the actual hull speed.
    const turn=ease(Math.abs(Math.sin(h-wake.yaw))/.47)
    const hunt=.046*Math.sin(t*.61+.74*Math.sin(t*.39))+.024*Math.sin(1.05*t+.7)+.009*swell
    const load=1+hunt-.078*turn
    const rate=clamp(pitch*load,.83,1.14)
    move(this.head.pan,clamp(side*1.08,-.89,.89),at,.056)
    move(this.tail.pan,clamp((u*c+v*s)/w,-.85,.85),at,.074)
    move(this.housing.frequency,385+tone*(4100+920*turn+6200*hunt)/(1+d*.034),at,.091)
    move(this.air.frequency,760+tone*(4400+wind*900)/(1+w*.018),at,.096)
    move(this.knock.gain,power*.218*(1+.14*across+.19*turn+1.35*hunt),at,.135)
    move(this.pulse.playbackRate,rate,at,.072)
    this.drive.set(at,power*.205*(1+.12*turn),.782*rate,.139,.093)
    const spray=road*(1-.9*this.shadow)*(1-ease((w-43)/34))/(1+(w/23)**1.6)
    this.foam.set(at,spray*(.096+.045*wind+.034*rain)*(.85+.17*swell+.08*Math.sin(t*3.1)),.761+.139*wind+.034*swell,.163,.204)
  }

  stop(at:number){
    move(this.knock.gain,0,at,.017)
    this.pulse.stop(at+.115)
    move(this.drive.node.gain,0,at,.017)
    move(this.foam.node.gain,0,at,.017)
    this.drive.stop(at+.115)
    this.foam.stop(at+.115)
  }
}

/** Port positions come from the placed boats, independent of mesh culling.
 * The travelling cutter has the same scene clock as hull and wake. */
export class Quays{
  private readonly course?:Course
  private readonly masts:XZ[]
  private readonly rand=random(7673)
  private bank?:AudioBuffer
  private building?:ReturnType<typeof strokes>
  private live?:Cutter
  private spring?:Spring
  private water?:AudioBuffer
  private filling?:ReturnType<typeof basin>
  private next=0
  private ring=0
  private settled=false
  private last=-Infinity
  private atX=0
  private atZ=0
  constructor(towns:TownSurvey,private readonly field:Reflectors){
    const vessel=towns.placements.find(p=>p.passage)
    if(vessel?.passage)this.course={x:vessel.x,z:vessel.z,passage:vessel.passage}
    // Keep the existing berth recordings in charge at the older marinas.
    const group=towns.boats.filter(b=>b.name==='sailboat')
    this.masts=group.filter(b=>!places.some(p=>(p.clip==='mast'||p.clip==='berth')&&distSq(p,b)<105**2)&&
      towns.boats.some(p=>p!==b&&p.name!=='sailboat_open'&&distSq(p,b)<45**2))
  }
  get busy(){return !!this.live||!!this.spring}

  /** The fountains are on the recessed aprons, just off the street.
   * Prepare water only if the car is actually approaching a basin. */
  private square(at:number,t:number,bus:AudioNode,car:Ear,o:Listening){
    let site:Basin|undefined
    if(!o.race&&car.speed<11.5)for(const p of fountains){
      const d2=distSq(car,p)
      if(d2>=36**2)continue
      const d=Math.sqrt(d2)
      const closing=((p.x-car.x)*car.vx+(p.z-car.z)*car.vz)/Math.max(1,d)
      const warm=this.water ? 0 : 1.65*Math.max(0,closing)
      if(d<(this.spring?19:18+warm)){site=p;break}
    }
    if(this.spring&&this.spring.site!==site){
      this.spring.stop(at)
      this.spring=undefined
    }
    if(!site)return
    if(!this.water){
      const step=(this.filling??=basin(bus.context)).next()
      if(!step.done)return
      this.water=step.value
      this.filling=undefined
    }
    if(!this.spring&&car.speed<10.5&&distSq(car,site)<18**2)this.spring=new Spring(bus,this.water,site,at,t)
    this.spring?.follow(at,car,o,this.field)
  }

  frame(at:number,bus:AudioNode,banks:Banks,car:Ear,o:Listening,venue?:Marina){
    const t=o.sceneTime,course=this.course
    if(t==null||!Number.isFinite(t)||car.y>14||car.speed>=22){
      if(this.busy||this.settled)this.clear(at)
      return
    }
    if(this.spring||!o.race&&car.speed<11.5)this.square(at,t,bus,car,o)
    // Separate entry and exit speeds prevent repeated restarts at the
    // edge of town. A passing racer needs none of these readers.
    if(!this.live&&(car.speed>=19||car.y>12)){this.settled=false;return}
    if(this.live&&(t<this.last-.08||t>this.last+1||(this.atX-car.x)**2+(this.atZ-car.z)**2>45**2))this.moor(at)
    if(at<this.next)return
    this.next=at+.2
    if(course&&distSq(car,course)<(course.passage.radius+129)**2){
      const path=course.passage,d2=distSq(car,path.sample(t))
      if(!this.bank&&d2<129**2){
        const part=(this.building??=strokes(bus.context)).next()
        if(!part.done){this.next=at;return}
        this.bank=part.value
        this.building=undefined
      }
      if(this.bank&&d2<(this.live?119:113)**2){
        this.live??=new Cutter(bus,banks,this.bank,at,t)
        this.live.follow(at,t,car,o,path,this.field)
        this.next=at+.027
        this.last=t
        this.atX=car.x;this.atZ=car.z
      }else if(this.live)this.moor(at)
    }else if(this.live)this.moor(at)
    if(!venue||o.race||car.speed>9){this.settled=false;return}
    if(at<this.ring)return
    this.ring=at+.44
    let best=39**2,near:XZ|undefined
    for(const p of this.masts){
      const d=distSq(car,p)
      if(d<best){best=d;near=p}
    }
    if(!near){this.settled=false;return}
    const wind=o.wind??0,night=o.night??0
    if(!this.settled){
      this.settled=true
      this.ring=at+1.36+(2.6-1.6*wind)*this.rand()
      return
    }
    const amount=(.41+.38*wind)*(1-.55*night)*(1-.57*dockScreen(car,near,this.field))
    const played=venue.rigging(at+Math.sqrt(best)/soundSpeed,near,amount,.84+this.rand()*.23)
    this.ring=at+(played?23+this.rand()*19-8*wind:3)
  }

  clear(at:number){
    this.spring?.stop(at)
    this.spring=undefined
    this.moor(at)
  }

  private moor(at:number){
    this.live?.stop(at)
    this.live=undefined
    this.settled=false
    this.next=0
  }
}
