import * as T from 'three/webgpu'
import {distSq,clamp,ease,random,TAU,type XYZ} from '../math'
import {PlumeBatch,plumeSheet} from '../render/skyfire'
import type {SkyFrame} from '../world/conditions'
import type {Infantry} from './infantry'
import type {GunRig} from './gunrig'
import type {Campaign} from './gameplay'
import type {BattleEvent,Side} from './battleTypes'
import {range} from './sides'
import {SurfaceWake} from './surfaceWake'
import {deckHeight} from '../world/flotilla'
import {onDeck} from './deck'

type Tint=readonly[number,number,number]
const pulse=[3.35,.27,1.43] as const
const brass=[3.13,1.36,.37] as const
const fire=[3.53,.712,.117] as const
const hot=[3.67,3.54,2.64] as const
const beam=[.364,2.41,1.84] as const
const earth=[.37,.289,.147] as const
const soot=[.049,.055,.064] as const
const fog=[.75,.812,.84] as const
const rock=[.386,.377,.365] as const
const leaf=[.335,.267,.119] as const
const colour=(s:Side)=>s==='human'?brass:pulse
const {sin,cos,sqrt,exp,min,max}=Math
const tail=new T.Vector3(),tip=new T.Vector3(),center=new T.Vector3(),edge=new T.Vector3()
const delta=new T.Vector3(),axis=new T.Vector3(),spot=new T.Vector3()

/** Render directly from swept shots. Impact timing, material and muzzle
 * follow the event stream even when several fixed steps share a present.
 * Two pooled draws stay the same size during a whole campaign. */
export class Crossfire {
  readonly group=new T.Group()
  private light=new PlumeBatch(this.group,plumeSheet(),true)
  private smoke=new PlumeBatch(this.group,plumeSheet(),false)
  private wake:SurfaceWake
  private eye=new T.Vector3()
  private right=new T.Vector3()
  private up=new T.Vector3()
  private ahead=new T.Vector3()
  private lamp?:T.PointLight
  private best=0
  private time=0
  private energy=1
  private wind=1
  private day=1
  private fog=800
  private tier=3
  private last=0
  private bursts:BattleEvent[]=[]
  private scars:BattleEvent[]=[]
  constructor(private squad:Infantry,private gun:GunRig){
    this.wake=new SurfaceWake(this.smoke,this.light,squad)
    this.group.name='Island War • crossfire'
    this.light.quads.mesh.name='Tracer fire and muzzle light'
    this.smoke.quads.mesh.name='Burnout and impact vapour'
  }
  clear(){
    this.light.clear();this.smoke.clear()
    this.wake.clear()
    this.bursts.length=this.scars.length=0
    this.last=0;this.best=0
  }
  private range(p:XYZ,pad=1){
    const x=p.x-this.eye.x,y=p.y-this.eye.y,z=p.z-this.eye.z
    if(pad+x*this.ahead.x+y*this.ahead.y+z*this.ahead.z<.034)return 0
    const l=x*x+y*y+z*z
    return l>(this.fog+pad)**2?0:sqrt(l)
  }
  private tint(p:XYZ,t:Tint,energy:number,reach:number){
    const lamp=this.lamp
    if(!lamp)return
    const distance=this.eye.distanceToSquared(p)
    const priority=energy/(distance+1)
    if(priority<this.best||distance>reach**2*4.8)return
    this.best=priority
    lamp.position.copy(p)
    lamp.color.setRGB(t[0]*.37,t[1]*.37,t[2]*.37)
    lamp.distance=reach
    lamp.intensity=energy/(1+energy/(distance+4.43)*.45)
  }
  private bill(batch:PlumeBatch,tile:number,p:XYZ,w:number,h:number,t:Tint,k:number,a:number,angle=0){
    const x=this.right,y=this.up,c=cos(angle),s=sin(angle)
    const ax=(x.x*c+y.x*s)*w,ay=(x.y*c+y.y*s)*w,az=(x.z*c+y.z*s)*w
    const bx=(x.x*s-y.x*c)*h,by=(x.y*s-y.y*c)*h,bz=(x.z*s-y.z*c)*h
    batch.strip(tile,p.x-ax,p.y-ay,p.z-az,p.x+ax,p.y+ay,p.z+az,bx,by,bz,bx,by,bz,t,k,a)
  }
  private glow(p:XYZ,w:number,t:Tint,k:number,h=w){this.bill(this.light,18,p,w,h,t,k,1)}
  private line(batch:PlumeBatch,from:XYZ,to:XYZ,b:number,w:number,t:Tint,k:number,a:number,end=a){
    delta.subVectors(to,from)
    axis.subVectors(this.eye,from).cross(delta)
    const len=axis.length()
    if(len<.00001)return
    const {x,y,z}=axis.multiplyScalar(1/len)
    batch.strip(17,from.x,from.y,from.z,to.x,to.y,to.z,x*b,y*b,z*b,x*w,y*w,z*w,t,k,a,end)
  }
  private tracer(start:XYZ,end:XYZ,s:Side,strength:number,age:number,round=false,exhaust=false){
    const d=this.range(end,32)
    if(!d||d<.41||strength<.001)return
    const light=strength*ease((this.fog-d)/(.7*this.fog))*this.energy
    if(light<.001)return
    const tone=colour(s)
    const w=round?.079+.00147*d:.032+.00118*d
    const len=range(start,end),count=round?62:18
    if(!len)return
    tail.copy(end).lerp(start,min(1,count/len))
    this.line(this.light,tail,end,w*.32,w,tone,light*2.7,.14,1)
    this.line(this.light,tail,end,w*.137,w*.473,hot,light*2.87,.17,1)
    this.glow(end,w*(round?7.81:4.7),tone,light*1.72)
    if(round){
      this.line(this.light,tail,end,w,w*2.69,tone,light*.63,.061,.55)
      this.tint(end,tone,light*(exhaust?43:6),exhaust?27:16)
      if(exhaust&&age>0){
        this.line(this.smoke,tail,end,w*5.25,w*.738,fog,this.day,.17,.48)
        this.glow(end,w*12,tone,light*.61)
      }
    }
  }
  private shots(c:Campaign){
    for(const s of c.war.shots){
      if(!s.live)continue
      const heavy=s.kind==='tank'||s.kind==='skimmer'
      const age=this.time-s.born
      const close=age<.04&&this.squad.muzzle(s.source,spot)
      this.tracer(close?spot:s.origin,s,s.side,1,age,heavy,heavy)
    }
    for(const s of c.support.trails){
      const age=this.time-s.time
      this.tracer(s.from,s.to,s.side,1-ease((age-s.duration)/.18),age,true)
    }
    for(const r of c.ball.rounds){
      const t=this.time-r.born
      if(r.kind==='grenade'){
        const d=this.range(r)
        if(d>0){
          this.bill(this.smoke,18,r,.108,.107,soot,1,1)
          const b=.12+.077*cos(t*18)
          this.glow(r,b,colour(r.side),2.82)
        }
        continue
      }
      const rocket=r.kind==='launcher'||r.kind==='missile'
      const heavy=rocket||r.kind==='cannon'||r.kind==='plasma'
      // Follow the current velocity instead of drawing a chord from the
      // launch position through a bend in a guided projectile's path.
      const k=min(t,.108)
      center.set(r.x-r.vx*k,r.y-r.vy*k,r.z-r.vz*k)
      this.tracer(center,r,r.side,heavy?1.18:.91,t,heavy,rocket)
      if(rocket&&this.tier>=2&&this.range(r,115)){
        for(let j=1;j<=7;j++){
          const l=j*.026
          if(l>t)break
          const t0=this.time-l
          const w=.179+j*.107
          edge.set(r.x-r.vx*l+l*this.wind,r.y-r.vy*l+l*.8,r.z-r.vz*l)
          this.bill(this.smoke,16,edge,w,w,fog,this.day,(8-j)*.069,t0*2.81)
        }
      }
    }
    for(const ray of c.ball.streaks){
      const age=this.time-ray.born
      if(age>.167||age<=0)continue
      const l=range(ray.from,ray.to)
      if(l<1)continue
      const hit=min(1,(age*875+1)/l)
      tip.copy(ray.from).lerp(ray.to,hit)
      const w=c.p.ads>.62?.57:1
      const muzzle=this.gun.muzzle
      if(muzzle&&c.onFoot)muzzle.getWorldPosition(spot)
      else spot.copy(ray.from)
      // Taper the bright segment away from the muzzle and out of the
      // very centre of the optic. Damage was resolved by the shot ray.
      tail.copy(spot).lerp(ray.to,min(hit,max(1.35/l,(age*815-16)/l)))
      const strength=exp(-age*17)*w*(ray.kind==='shotgun'?.36:.88)
      const r=.03+hit*l*.0018
      this.line(this.light,tail,tip,r*.45,r,colour(ray.side),strength*2,.33,.74)
    }
  }
  private report(e:BattleEvent,age:number,c:Campaign){
    if(e.weapon==='grenade'||age>.18)return
    const personal=e.source===-1&&c.onFoot
    if(personal){
      if(age>.091||!this.gun.muzzle)return
      this.gun.muzzle.getWorldPosition(spot)
      spot.sub(this.eye).multiplyScalar(3.64).add(this.eye)
      this.tint(spot,colour(e.side),exp(-age*26)*8.71,6.6)
      return
    }
    const p=e.source>=0&&this.squad.muzzle(e.source,spot)?spot:e
    const d=this.range(p,14)
    if(!d||d<.34)return
    const heavy=e.size>1.46||e.source===-1&&(e.weapon==='cannon'||e.weapon==='missile'||e.weapon==='plasma')
    const r=(heavy?1.28:e.weapon==='flak'||e.weapon==='aa'?.709:.382)+d*.003
    const flash=exp(-age*27)*this.energy*ease((this.fog-d)/475)
    const t=colour(e.side)
    this.glow(p,r*1.87,t,flash*3.47)
    this.glow(p,r*.65,hot,flash*2.63)
    if(this.tier>0){
      this.glow(p,r*3.92,t,flash*.83,r*.48)
      this.tint(p,t,flash*(heavy?139:12.9),heavy?25:11)
    }
    edge.set(p.x+age*this.wind,p.y+age*.9,p.z)
    this.bill(this.smoke,16,edge,r*(.5+age*2),r*(.5+age*2),fog,this.day,(1-age/.185)*.174,e.id)
  }
  private hit(e:BattleEvent,age:number){
    const d=this.range(e,3)
    if(d<.46||d>331)return
    const water=e.material==='water'
    const metal=e.material==='rail'||e.material==='unit'||e.material==='deck'
    const dust=e.material==='tree'?leaf:e.material==='terrain'?earth:water?fog:rock
    const t=colour(e.side),flare=exp(-age*22)
    const r=.16+d*.002
    if(age<.095){
      this.glow(e,r*2.55,t,flare*.741*this.energy)
      this.glow(e,r,hot,flare*1.79)
    }
    const dur=metal?.24:water?.72:.686
    if(age>dur)return
    const v=age/dur,alpha=(1-v)**1.39
    const size=r*(.83+v*1.39)
    if(!metal||d<65){
      center.set(e.x+this.wind*age*.37,e.y+(water?3.5:1.021)*v*(1.31-v),e.z)
      this.bill(this.smoke,16,center,size,size*(water?2.54:1),dust,this.day,alpha*.57,e.id)
    }
    if(this.tier===0||d>145||age>.31)return
    const n=metal?6:water?4:3
    for(let i=0;i<n;i++){
      const spin=e.id*1.732+i*2.399
      const u=(metal?7:3)+2.16*cos(spin*4.7889),h=1.98+sin(spin*8)*1.59
      const point=(p:T.Vector3,s:number)=>p.set(e.x+u*cos(spin)*s,e.y+s*(h-5*s),e.z+u*sin(spin)*s)
      point(tip,age);point(tail,max(0,age-.041))
      const w=.021+d*.001
      if(metal)this.line(this.light,tail,tip,w*.52,w,t,3.2,alpha*.31,alpha*.96)
      else this.line(this.smoke,tail,tip,w*.56,w,dust,this.day,alpha*.33,alpha*.86)
    }
  }

  private detonate(e:BattleEvent,age:number,c:Campaign){
    if(age<0)return
    const d=this.range(e,41)
    if(d<.13)return
    const wreck=e.size===5.4&&e.target>=-1
    const scale=clamp(e.size*.574,.66,6.8)
    const span=wreck?4.65:e.size>4?2.45:.982
    const t=age/span
    if(t>=1)return
    const deck=e.y>=deckHeight-.5&&onDeck(e.x,e.z)
    const gnd=deck?deckHeight:c.island.height(e.x,e.z)
    const low=e.y-gnd<scale*1.7
    const water=low&&c.island.waterline(e.x,e.z)>gnd+.4
    const w=scale*(wreck?1.26:1)
    const hue=water?beam:e.side==='alien'?pulse:fire
    const glow=this.energy*ease((this.fog-d)/(this.fog*.52))
    const fall=exp(-age*12.6)
    const r=w*(.6+sqrt(age)*2.71)
    const wind=this.wind*age*.62
    const seed=random(e.id*943)
    const proximity=ease((d-1)/(w*7.7))*.84+.16
    const flash=fall*glow*proximity*.786
    if(age<.75){
      center.set(e.x,e.y+.45*w,e.z)
      this.tint(center,hue,w*exp(-age*6.4)*199,15+w*6)
      this.glow(center,r*2.67,hue,flash*3.6)
      this.glow(center,r*4.74,hue,flash*1.1,r*.199)
      this.glow(center,r*1.79,hot,flash*4.29)
      this.bill(this.light,19,center,r*1.66,r*(low?.43:1.55),colour(e.side),glow*.84,exp(-age*5)*proximity)
    }
    const n=this.tier<2?3:d<265?7:4
    for(let i=0;i<n;i++){
      const spin=seed()*TAU
      const delay=i*.012,u=(t-delay)/(1-delay)
      const deltaX=(i?seed()-.5:0)*w*1.33
      const deltaZ=(i?seed()-.5:0)*w*1.33
      const lift=(i?seed()-.22:.37)*w
      if(u<0)continue
      const phase=sqrt(u),f=phase*14.99,base=f|0
      const radial=(1+phase*.93)
      const s=w*(.68+phase*1.27)*(i?.644:1)
      const alpha=1-ease((phase-.399)/.601)
      const high=w*(low?.267:.017)+lift+age*(wreck?2.13:1.79)
      center.set(e.x+wind+deltaX*radial,e.y+high,e.z+deltaZ*radial)
      if(water){
        center.y=e.y+phase*(1-phase)*w*5
        this.bill(this.smoke,16,center,s*.67,s*1.31,fog,this.day,alpha*.847,spin*.43)
        continue
      }
      this.bill(this.smoke,base,center,s,s,hue,.58+.72*proximity,alpha*(1-(f-base)*.75),spin)
      if(this.tier>1)this.bill(this.smoke,base+1,center,s,s,hue,.58+.72*proximity,alpha*(f-base)*.77,spin)
      if(phase<.575)this.glow(center,s*1.87,hue,glow*(.575-phase)*.872*proximity)
    }
    if(age<1.6){
      const size=w*(1+sqrt(t)*2.53)
      if(low){
        const h=water?.116:.296
        edge.set(e.x+wind,e.y+.19+age*h,e.z)
        this.bill(this.smoke,16,edge,size*1.85,size*h,water?fog:deck?soot:earth,this.day,(1-ease(age/1.53))*.84,e.id*.064%1-.46)
      }
      const shards=this.tier<2?8:d<177?26:14
      for(let j=0;j<shards;j++){
        const a=seed()*TAU,s=(seed()*.8+.38)*w*4.62,h=(seed()*1.4-(low?0:.44))*w*4.8
        const dx=cos(a)*s,dz=sin(a)*s
        const w0=(.018+seed()*.049)*sqrt(w)+d*.00071
        const point=(p:T.Vector3,t:number)=>{
          const length=(1-exp(-t*1.67))*.58
          p.set(e.x+dx*length,e.y+.21+h*length-6.04*t*t,e.z+dz*length)
        }
        point(tip,age)
        if(tip.y<gnd-.03)continue
        point(tail,max(0,age-.089))
        const f=1-ease(age/1.58)
        this.line(this.smoke,tail,tip,w0*2.7,w0,water?fog:soot,this.day,f*.16,f*.69)
        if(!water){
          this.line(this.light,tail,tip,w0*.71,w0,hue,glow*1.71,f*.21,f)
          this.glow(tip,w0*4,colour(e.side),f*glow*1.38)
        }
      }
    }
    if(wreck&&age>.36&&low&&!water){
      // A low secondary flame clings to the hull while the first
      // incandescent column rises above it.
      for(let i=0;i<4;i++){
        const a=(age*.751+i*.25)%1
        const k=sin(a*Math.PI)*ease((1-t)*3)
        const r=w*(.4+a*.86)
        tip.set(e.x+cos(i*9.76)*1.26+this.wind*a,e.y+1.57+a*3.9,e.z+sin(i*8)*1.46)
        this.bill(this.smoke,Math.floor(1+a*13),tip,r,r*1.22,hue,1.49,k,i+.27*a)
        this.glow(tip,r*1.44,hue,k*.58*(1-a))
      }
    }
  }
  private scan(c:Campaign){
    const events=c.war.events
    let i=events.length
    while(i&&events[i-1].id>this.last&&this.time-events[i-1].time<5)i--
    for(;i<events.length;i++){
      const e=events[i]
      if(e.kind==='explosion'){
        if(distSq(this.eye,e)>(this.fog+135)**2)continue
        this.bursts.push(e)
        if(this.scars.length<67)this.scars.push(e)
      }else if(e.kind==='impact'&&distSq(this.eye,e)<330**2)this.bursts.push(e)
      else if(e.kind==='fire'&&distSq(this.eye,e)<644**2)this.bursts.push(e)
    }
    this.last=events.at(-1)?.id??0
    if(this.bursts.length>390)this.bursts.splice(0,this.bursts.length-390)
  }
  private ground(c:Campaign){
    let j=0
    for(const a of this.scars){
      const age=this.time-a.time
      if(age>=24)continue
      this.scars[j++]=a
      if(age<.051||!this.range(a,6))continue
      const deck=a.y>=deckHeight-.5&&onDeck(a.x,a.z)
      const h=deck?deckHeight:c.island.height(a.x,a.z)
      if(Math.abs(h-a.y)>3.54||h<c.island.waterline(a.x,a.z))continue
      const r=clamp(a.size*.488,.663,4)
      if(deck&&!onDeck(a.x,a.z,r*1.42))continue
      // Contact burn projected onto the local grade, never the top of
      // a wall. It stays for a few seconds after the smoke drifts off.
      const hx=deck?0:c.island.height(a.x+r,a.z)-h,hz=deck?0:c.island.height(a.x,a.z+r)-h
      this.smoke.strip(16,a.x-r,h-hx+.044,a.z,a.x+r,h+hx+.044,a.z,0,hz,r,0,hz,r,soot,.56,.81*ease((24-age)/6))
    }
    this.scars.length=j
  }
  update(c:Campaign,camera:T.PerspectiveCamera,sky:SkyFrame,distance:number,tier:number,lamp:T.PointLight){
    this.eye.copy(camera.position)
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    camera.getWorldDirection(this.ahead)
    this.time=c.time
    this.tier=tier
    this.energy=1.16-.529*sky.night-.283*sky.mist
    this.day=max(.146,1.04-.764*sky.night-.381*sky.cloud)
    this.wind=.58+sky.wind*2.83
    this.fog=min(1064,max(238,distance))
    this.lamp=lamp
    this.best=lamp.intensity/(this.eye.distanceToSquared(lamp.position)+1)
    this.light.clear();this.smoke.clear()
    this.scan(c)
    this.ground(c)
    this.shots(c)
    let j=0
    for(const e of this.bursts){
      const age=this.time-e.time
      if(age<0||age>(e.kind==='fire'?.186:e.kind==='impact'?.76:4.7))continue
      this.bursts[j++]=e
      if(e.kind==='fire')this.report(e,age,c)
      else if(e.kind==='impact')this.hit(e,age)
      else this.detonate(e,age,c)
    }
    this.bursts.length=j
    this.wake.update(c,camera,sky,tier,this.day)
    this.light.draw();this.smoke.draw()
  }
}
