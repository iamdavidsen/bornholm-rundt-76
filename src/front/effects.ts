import * as T from 'three/webgpu'
import {attribute} from 'three/tsl'
import {distSq,clamp,ease,random,TAU,type XYZ} from '../math'
import {PlumeBatch,plumeSheet} from '../render/skyfire'
import {Wake} from '../race/airspace'
import type {SkyFrame} from '../world/conditions'
import type {Infantry} from './infantry'
import type {GunRig} from './gunrig'
import type {Campaign} from './gameplay'
import type {BattleEvent,BattlePoint,Side} from './battleTypes'
import type {Munition} from './ballistics'
import {range} from './sides'
import {SurfaceWake} from './surfaceWake'
import {BattleSmoke} from './crossfire'
import {deckHeight} from '../world/flotilla'
import {onDeck} from './deck'

type Tint=readonly[number,number,number]
const pulse=[3.35,.27,1.43] as const
const brass=[3.13,1.36,.37] as const
const fire=[3.53,.712,.117] as const
const coal=[2.19,.389,.072] as const
const hot=[3.67,3.54,2.64] as const
const beam=[.364,2.41,1.84] as const
const guard=[.009,2.31,1.37] as const,choir=[3.04,.031,.891] as const
const distress=[3.47,.815,.073] as const
const jade=[.069,.842,.614] as const,rose=[1.31,.119,.342] as const
const ochre=[1.17,.515,.092] as const
const earth=[.37,.289,.147] as const
const soot=[.049,.055,.064] as const
const fog=[.75,.812,.84] as const
const rock=[.386,.377,.365] as const
const leaf=[.335,.267,.119] as const
const colour=(s:Side)=>s==='human'?brass:pulse
const {sin,cos,sqrt,exp,min,max}=Math
const tail=new T.Vector3(),tip=new T.Vector3(),center=new T.Vector3(),edge=new T.Vector3()
const delta=new T.Vector3(),axis=new T.Vector3(),spot=new T.Vector3()

/** A low explosion can intersect the road. Fade its fire and glare at
 * the same contact plane as the dust, without sampling a depth texture. */
class GroundBatch extends PlumeBatch {
  private clearance=new T.BufferAttribute(new Float32Array(this.quads.capacity*4).fill(1),1)
    .setUsage(T.StreamDrawUsage)
  private touched=0
  constructor(parent:T.Group,additive:boolean){
    super(parent,plumeSheet(),additive)
    const {geometry,material}=this.quads.mesh
    geometry.setAttribute('clearance',this.clearance)
    const opacity=material.opacityNode as T.Node<'float'>
    material.opacityNode=opacity.mul(attribute('clearance','float').smoothstep(0,1))
  }
  contact(offset:number,y:number,ay:number,by:number,scale:number){
    if(offset===this.count)return
    const base=offset*4
    this.clearance.setX(base,(y-ay-by)*scale)
    this.clearance.setX(base+1,(y+ay-by)*scale)
    this.clearance.setX(base+2,(y-ay+by)*scale)
    this.clearance.setX(base+3,(y+ay+by)*scale)
    this.touched=base+4
  }
  clear(){
    super.clear()
    if(this.touched){
      this.clearance.array.fill(1,0,this.touched)
      this.clearance.needsUpdate=true
      this.touched=0
    }
  }
  draw(){
    if(this.touched)this.clearance.needsUpdate=true
    super.draw()
  }
}

/** Render directly from swept shots. Impact timing, material and muzzle
 * follow the event stream even when several fixed steps share a present.
 * The light and fire sheets, sunlit dust and salvage all use fixed pools. */
export class Crossfire {
  readonly group=new T.Group()
  private light=new GroundBatch(this.group,true)
  private smoke=new GroundBatch(this.group,false)
  private floor?:number
  private field:BattleSmoke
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
  private width=1
  private height=1
  private tier=3
  private last=0
  private bursts:BattleEvent[]=[]
  private scars:BattleEvent[]=[]
  private alarms:number[]=[]
  private trails=Array.from({length:6},()=>({serial:-1,stamp:-10,head:new T.Vector3(),track:new Wake(42)}))
  constructor(private squad:Infantry,private gun:GunRig,finish?:T.Material){
    this.field=new BattleSmoke(this.group,finish)
    this.wake=new SurfaceWake(this.smoke,this.light,squad)
    this.group.name='Island War • crossfire'
    this.light.quads.mesh.name='Tracer fire and muzzle light'
    this.smoke.quads.mesh.name='Burnout and impact vapour'
  }
  clear(){
    this.light.clear();this.smoke.clear()
    this.wake.clear();this.field.clear()
    for(const s of this.trails){s.stamp=-10;s.serial=-1;s.track.clear()}
    this.bursts.length=this.scars.length=this.alarms.length=0
    this.last=0;this.best=0
  }
  /** The launch cloud belongs to the world, not the current steering
   * tangent. Reuse the aircraft's sampled history when the rocket banks,
   * then let each section diffuse in place after impact. */
  private rocket(r:Munition){
    let path=this.trails[0]
    for(const a of this.trails){
      if(a.serial===r.serial){path=a;break}
      if(a.stamp<path.stamp)path=a
    }
    if(path.serial!==r.serial){
      path.serial=r.serial;path.track.clear()
      path.track.add(r.born,r.origin.x,r.origin.y,r.origin.z,.031)
    }
    path.head.copy(r)
    path.stamp=this.time
    path.track.add(this.time,r.x,r.y,r.z,.031)
  }
  private exhaust(){
    for(const {stamp,head,track} of this.trails){
      const age=this.time-stamp
      if(!track.count||age<0||age>1.27)continue
      let a=.39*ease((1.27-age)*1.5),w=.33+1.85*age
      tip.set(head.x+this.wind*age,head.y+.87*age,head.z-.43*this.wind*age)
      const data=track.data
      for(let j=0;j<track.count;j++){
        const k=track.at(j),t=this.time-data[k+3]
        if(t>1.27)break
        edge.set(data[k]+this.wind*t,data[k+1]+t*.87,data[k+2]-.43*this.wind*t)
        const d=this.range(edge,18)
        const opacity=.38*ease((1.27-t)*1.38)*ease((d-.73)*.29)
        const size=.391+1.85*t
        if(d>1.2){
          this.line(this.smoke,tip,edge,w,size,fog,this.day,a,opacity)
          if(d<462&&this.tier>=2&&t>.072){
            this.bill(this.smoke,16,edge,size*1.41,size*1.25,fog,this.day,opacity*.51,data[k+3]*6.47)
          }
        }
        a=opacity;w=size
        tip.copy(edge)
      }
    }
  }
  private range(p:XYZ,pad=1){
    const x=p.x-this.eye.x,y=p.y-this.eye.y,z=p.z-this.eye.z
    const depth=x*this.ahead.x+y*this.ahead.y+z*this.ahead.z
    if(depth+pad<.034||Math.abs(x*this.right.x+y*this.right.y+z*this.right.z)>depth*this.width+pad*2||
      Math.abs(x*this.up.x+y*this.up.y+z*this.up.z)>depth*this.height+pad*2)return 0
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
  private bill(batch:GroundBatch,tile:number,p:XYZ,w:number,h:number,t:Tint,k:number,a:number,angle=0){
    const x=this.right,y=this.up,c=cos(angle),s=sin(angle)
    const ax=(x.x*c+y.x*s)*w,ay=(x.y*c+y.y*s)*w,az=(x.z*c+y.z*s)*w
    const bx=(x.x*s-y.x*c)*h,by=(x.y*s-y.y*c)*h,bz=(x.z*s-y.z*c)*h
    const before=batch.count
    batch.strip(tile,p.x-ax,p.y-ay,p.z-az,p.x+ax,p.y+ay,p.z+az,bx,by,bz,bx,by,bz,t,k,a)
    if(this.floor!=null)batch.contact(before,p.y-this.floor,ay,by,1/(.045+.32*min(h,4)))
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
  /** One amber distress rocket over a town under attack. When it changes
   * hands, a staggered pair in the new colours climbs above the smoke.
   * Evaluate the arc in world space so the burst survives camera cuts. */
  private flare(p:BattlePoint,age:number,branch:number,sky:SkyFrame){
    const life=branch?17:10
    if(age<0||age>life+5)return
    const seed=p.id*2.39+branch*1.41
    const dx=sin(seed),dz=cos(seed),apex=branch?119+branch*12:91
    const colour=branch?p.owner==='human'?guard:choir:distress
    const smoke=branch?p.owner==='human'?jade:rose:ochre
    const arc=(out:T.Vector3,t:number,lag:number)=>{
      const climb=min(t/2.95,1),hang=max(0,t-2.95),swing=hang*.95+seed
      const span=climb*24+hang*.61+sin(swing)*climb
      const drift=this.wind*(climb+hang*1.37+lag*1.87)
      return out.set(p.x+dx*span+drift,p.y+5.88+apex*climb*(2-climb)-hang*3.47+lag*1.26,
        p.z+dz*span-drift*.438)
    }
    arc(center,min(age,life),0)
    const d=this.range(center,134)
    if(!d)return
    const visible=ease((this.fog-d)/(.37*this.fog))*ease((d-4)/32)*(1-.36*sky.mist)
    if(visible<.006)return
    const hotPhase=ease((age-1.95)*1.48)
    const strength=visible*ease(age*3.4)*ease((life-age)*.55)*this.energy
    if(strength>.006){
      const spark=strength*(.92+.081*sin(age*34+seed)+.057*sin(age*19))
      const size=(.81+min(d*.0074,21))*(.53+.47*hotPhase)
      this.glow(center,size*3.11,colour,spark*.82)
      this.glow(center,size,colour,spark*2.9)
      this.glow(center,size*.382,hot,spark*.89)
      if(this.tier>0){
        this.glow(center,size*4.25,colour,spark*.33,size*.179)
        arc(tail,max(0,age-.168),0)
        this.line(this.light,tail,center,size*.029,size*.21,colour,spark*2.4,.13,1)
      }
    }
    // The smoke first traces the launch and then curls upward past the
    // descending star. Sample a fixed clock, including after burnout.
    const step=this.tier<2?.388:.223
    const newest=min(life,age),frame=Math.floor(newest/step)
    let last=0,a=0
    for(let i=0;i<=24;i++){
      const t=i?(frame+1-i)*step:newest
      const lag=age-t
      if(lag>5||t<0)break
      arc(tip,t,lag)
      tip.x+=lag*.636*sin(seed+t*2.19)
      tip.z+=lag*.457*cos(seed+t*2.87)
      const size=(1.03+lag*1.61+min(d*.0015,2.51))*(.751+.249*ease(t-2))
      const clear=this.eye.distanceToSquared(tip)>size*size*16
      const strength=visible*ease((5-lag)*.367)*ease(t*1.87)*ease((life-t)*.51)
      const tint=t<1.55?fog:smoke
      if(clear&&last){
        const k=this.day+.416*ease((2-lag)*.5)
        this.line(this.smoke,tail,tip,last*.63,size*.63,tint,k,a*.387,strength*.387)
        if((this.tier>1||(frame+1-i)%2===0)&&lag>.01&&t>1.92)
          this.bill(this.smoke,16,tip,size,size*1.16,tint,k,strength*.43*ease(lag*2)*ease(t-1.92),
            seed+t*4.17+lag*.314)
      }
      tail.copy(tip);last=clear?size:0;a=strength
    }
  }
  private signals(c:Campaign,sky:SkyFrame){
    for(const p of c.war.points??[]){
      const age=p.changedAt?this.time-p.changedAt:1e4
      const attacked=p.contested||(p.owner==='human'?p.alien>0:p.owner==='alien'&&p.human>0)
      let alarm=this.alarms[p.id]??-1e4
      if(age<24){
        if(p.owner==='neutral')alarm=p.changedAt!
        else{
          if(alarm>this.time)alarm=-1e4
          this.flare(p,age,-1,sky)
          this.flare(p,age-.73,1,sky)
        }
      }else if(attacked&&this.time-alarm>33+p.id*.68){
        alarm=this.time+1.24+p.id*1.37%3.1
      }else if(!attacked&&this.time<alarm)alarm=-1e4
      this.alarms[p.id]=alarm
      this.flare(p,this.time-alarm,0,sky)
    }
  }
  private tracer(start:XYZ,end:XYZ,s:Side,strength:number,age:number,round=false,exhaust=false,personal=false){
    const d=this.range(end,round?74:32)
    if(!d||d<.41||strength<.001)return
    const distant=ease((d-432)/1324)
    const light=strength*ease((this.fog-d)/(.68*this.fog))*this.energy*(1-.58*distant)
    if(light<.001)return
    const tone=colour(s)
    const width=round?.067+.00136*d:.026+.00104*d
    const w=personal?min(width,d*this.height*.013):width
    const len=range(start,end),count=round?62:16+26*distant
    if(!len)return
    tail.copy(end).lerp(start,min(1,count/len))
    this.line(this.light,tail,end,w*.35,w,tone,light*3.1,.14,1)
    this.line(this.light,tail,end,w*.137,w*.473,hot,light*2.87,.17,1)
    this.glow(end,w*(round?6.81:4.7),tone,light*1.87)
    if(!round&&this.tier>0&&d<220){
      this.line(this.light,tail,end,w*1.91,w*3.46,tone,light*.63,0,.47)
      this.glow(end,w*2.33,hot,light*2.61)
    }
    if(round){
      this.line(this.light,tail,end,w,w*2.69,tone,light*.63,.061,.55)
      this.tint(end,tone,light*(exhaust?43:6),exhaust?27:16)
      if(exhaust&&age>0&&d<779){
        this.line(this.smoke,tail,end,w*5.25,w*.738,fog,this.day,.17,.48)
        this.glow(end,w*12,tone,light*.61)
      }
    }
  }
  private shots(c:Campaign){
    for(const s of c.war.shots){
      if(!s.live)continue
      const heavy=s.kind==='tank'||s.kind==='skimmer'||s.kind==='brute'||s.kind==='heavy'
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
      this.tracer(center,r,r.side,heavy?1.18:.91,t,heavy,rocket,true)
      if(rocket&&this.tier>0)this.rocket(r)
    }
    if(this.tier>0)this.exhaust()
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
      const strength=exp(-age*17)*w*(ray.kind==='shotgun'?.36:1.04)
      const r=.03+hit*l*.0018
      this.line(this.light,tail,tip,r*.43,r,colour(ray.side),strength*2.4,.33,.84)
      if(ray.kind!=='shotgun')this.line(this.light,tail,tip,r*.14,r*.36,hot,strength*2.43,.17,.81)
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
    // At the periscope the Manta's emitter is only three metres away.
    // Keep the muzzle flash inside the sight, including at maximum zoom.
    const radius=(heavy?1.28:e.weapon==='flak'||e.weapon==='aa'?.709:.382)+d*.00271
    const r=e.source===-1?min(radius,d*this.height*.103):radius
    const flash=exp(-age*24)*this.energy*ease((this.fog-d)/min(911,this.fog*.5))*
      (1-.47*ease((d-581)/1145))*(.29+.71*r/radius)
    const t=colour(e.side)
    this.glow(p,r*1.87,t,flash*3.47)
    this.glow(p,r*.65,hot,flash*2.63)
    if(this.tier>0&&d<433){
      this.glow(p,r*3.92,t,flash*.83,r*.48)
      this.tint(p,t,flash*(heavy?139:12.9),heavy?25:11)
      if(e.end&&age<.115){
        delta.subVectors(e.end,e)
        const l=max(.01,delta.length())
        tip.copy(p).addScaledVector(delta,(heavy?1.31:.725)*r/l)
        this.line(this.light,p,tip,r*.37,r*.11,hot,flash*3.41,.844,.22)
      }
    }
    if(d>283)return
    edge.set(p.x+age*this.wind,p.y+age*.9,p.z)
    this.bill(this.smoke,16,edge,r*(.5+age*2),r*(.5+age*2),fog,this.day,(1-age/.185)*.174,e.id)
  }
  private hit(e:BattleEvent,age:number,c:Campaign){
    const d=this.range(e,3)
    if(d<.46||d>331)return
    const water=e.material==='water'
    const unit=e.material==='unit'
    const metal=e.material==='rail'||unit||e.material==='deck'
    const soft=unit&&e.target>=0&&!c.war.units[e.target]?.vehicle&&e.target<10000
    const dust=e.material==='tree'?leaf:e.material==='terrain'?earth:water?fog:unit?soot:rock
    const t=colour(e.side),flare=exp(-age*22)
    const r=(.16+d*.002)*(e.source===-1?1.26:1)
    if(age<.095){
      this.glow(e,r*2.74,t,flare*.97*this.energy)
      this.glow(e,r,hot,flare*2.41)
      if(metal&&d<125)this.glow(e,r*4.11,t,flare*.56*this.energy,r*.27)
    }
    if(!soft)this.field.impact(e,age,d,water,metal,dust)
    const dur=metal?.24:water?.72:.686
    if(age>dur)return
    const v=age/dur,alpha=(1-v)**1.39
    const size=r*(.83+v*1.39)
    if(d>148||soft||water){
      center.set(e.x+this.wind*age*.37,e.y+(water?3.5:1.021)*v*(1.31-v),e.z)
      this.bill(this.smoke,16,center,size,size*(water?2.54:1),dust,this.day,alpha*.57,e.id)
    }
    if(this.tier===0||d>145||age>.31)return
    const n=soft?4:metal?9:water?6:4
    for(let i=0;i<n;i++){
      const spin=e.id*1.732+i*2.399
      const u=(soft?2.36:metal?8.21:2.79)+2.16*cos(spin*4.7889)
      const h=(soft?.86:water?3.81:metal?2.37:1.98)+sin(spin*8)*(metal?4.37:1.59)
      const x=u*cos(spin),z=u*sin(spin),a=max(0,age-.039)
      tip.set(e.x+x*age,e.y+age*(h-5*age),e.z+z*age)
      tail.set(e.x+x*a,e.y+a*(h-5*a),e.z+z*a)
      const w=.013+d*.00084
      if(metal){
        this.line(this.light,tail,tip,w*.42,w,i%3?t:hot,3.2,alpha*.24,alpha)
        if(!soft&&i%2===0)this.glow(tip,w*3.13,brass,alpha*1.9)
      }
      else this.line(this.smoke,tail,tip,w*.56,w,dust,this.day,alpha*.33,alpha*.86)
    }
  }

  private flames(p:XYZ,d:number,time:number,seed:number,height:number,size:number,t:Tint,power:number){
    const strength=power*(.86+.093*sin(time*12.69+seed)+.083*cos(time*22.48))
    center.set(p.x,p.y+height,p.z)
    const distant=ease((d-133)/517)
    this.glow(center,4.14*size+d*.0061,t,this.energy*strength*(.67+.55*distant))
    if(d>456)return
    this.tint(center,t,strength*71*size,9+4*size)
    const n=this.tier<2?3:5
    for(let j=0;j<n;j++){
      const off=j*2.39+seed
      const a=time*(6.34+j*.57)+off
      const r=size*(.93+.26*sin(off*2.73))*(.97+.16*sin(a))*(.55+.45*power)
      const frame=off+time*(17.18+2.67*j)
      tip.set(p.x+cos(off)*size,p.y+height*.548,p.z+sin(off)*1.32*size)
      this.field.flame(tip.x,tip.y,tip.z,r,r*(1.43+.189*cos(a*.79)),.186*sin(a*.6),frame,t,strength)
      tip.y+=r*.48
      this.glow(tip,r*1.49,t,strength*.46,r*2.11)
    }
  }
  private fires(){
    for(const f of this.field.fronts){
      const t=this.time-f.start
      const hot=ease(t*.43)*ease((f.end-this.time+2.7)*.34)*f.heat
      if(hot<=0)continue
      const d=this.range(f,38)
      if(!d)continue
      const power=hot*ease((this.fog-d)/(this.fog*.57))
      const flare=f.size*(.74+.26*hot)
      this.flames(f,d,t,f.seed,.446,1.477*flare,coal,power*.854)
      // The moving crown stays above a broken bed of separate flames.
      // It gives the seat of a distant fire a warm, beating core.
      const pulse=power*(.81+.123*sin(t*4.76+f.seed)+.067*cos(t*12.448))
      center.set(f.x+this.wind*.62,f.y+4.11*flare,f.z-.38*this.wind)
      this.glow(center,(9.27+d*.011)*flare,coal,pulse*.165,8.86*flare+d*.014)
      if(this.tier<1||d>375)continue
      const strength=power*ease((375-d)/124)
      for(let j=0;j<4;j++){
        const k=f.seed+j*1.521
        const r=(.829+.233*cos(k*8.83))*flare
        const h=r*(2.61+.814*sin(k*2+t*3.59)+.41*cos(10.21*t-k))
        this.field.flame(f.x+1.39*cos(k)+this.wind*.28,f.y+.064,f.z+1.311*sin(k)-this.wind*.12,r,h,
          -.181+sin(k+t)*.249,k+t*(18.7+j*1.234),coal,strength*.726)
      }
      if(this.tier<2||d>146)continue
      for(let j=0;j<18;j++){
        const f0=f.seed+j*13.47
        const a=(t/(1.42+.81*sin(j+f.seed))+j*.618)%1
        const h=7.6+5.4*sin(f0*3.342)
        const gust=this.wind+.79*sin(f0+6.11*a)
        tip.set(f.x+1.81*cos(f0)+a*gust*2,f.y+.47+h*a,f.z+1.49*sin(f0)-a*gust*.81)
        tail.set(tip.x-.042*gust,tip.y-.018*h,tip.z+.02*gust)
        const glow=power*sin(Math.PI*a)*ease((146-d)/46),r=.012+d*.00084
        this.line(this.light,tail,tip,r*.391,r,j%2?brass:fire,1.93,glow*.21,glow)
      }
    }
    // Secondary fire, heated engine parts and lifted cinders persist
    // beyond the short detonation, including across a redeployment cut.
    for(const w of this.field.wrecks){
      const age=this.time-w.start
      if(age<1.53||age>30)continue
      const d=this.range(w,19)
      if(!d)continue
      const power=ease((age-1.53)/1.77)*ease((30-age)/13.6)*ease((this.fog-d)/(this.fog*.5))
      if(power<.013)continue
      const t=w.alien?pulse:fire
      const height=1.33-.58*ease((age-3.85)/1.38)
      this.flames(w,d,age,w.seed,height,1.15,t,power)
      if(this.tier<1||d>156)continue
      for(let j=0;j<13;j++){
        const f=w.seed+j*1.56,life=.829+.421*sin(f*1.791)
        const a=(age/life+j*.367)%1
        const h=4.2+sin(f*3.89)*2.77
        const x=cos(f)*1.74,z=sin(f)*1.74
        const gust=this.wind+.73*sin(f+a*4.14)
        tip.set(w.x+x+a*gust,w.y+height+a*h,w.z+z-a*gust*.31)
        tail.set(tip.x-.035*gust,tip.y-.035*h,tip.z+.013*gust)
        const r=.017+.00068*d
        const glow=power*sin(Math.PI*a)
        this.line(this.light,tail,tip,r*.32,r,j%2?brass:t,2.77,glow*.21,glow)
        this.glow(tip,r*3.6,t,glow*1.04)
      }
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
    if(d>557){
      if(age>.94||e.size<1.82)return
      const fall=exp(-age*5.77)*this.energy*ease((this.fog-d)/(this.fog*.65))
      const radius=scale*2.74+d*.0054
      center.set(e.x,e.y+scale*1.5,e.z)
      this.glow(center,radius*1.72,e.side==='alien'?pulse:fire,fall*2.84)
      this.glow(center,radius*.641,hot,fall*2.11)
      return
    }
    const deck=e.y>=deckHeight-.5&&onDeck(e.x,e.z)
    const gnd=deck?deckHeight:c.island.height(e.x,e.z)
    const low=e.y-gnd<scale*1.7
    const water=low&&c.island.waterline(e.x,e.z)>gnd+.4
    this.floor=low&&!water?gnd:undefined
    this.field.blast(e,age,gnd,low,water,deck,d)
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
    const n=e.size<1.42?2:this.tier<2?3:d<265?7:4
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
      if(low&&(water||e.size<1.38)){
        const h=water?.116:.296
        edge.set(e.x+wind,e.y+.19+age*h,e.z)
        this.bill(this.smoke,16,edge,size*1.85,size*h,water?fog:deck?soot:earth,this.day,(1-ease(age/1.53))*.84,e.id*.064%1-.46)
      }
      const shards=e.size<1.42?4:this.tier<2?8:d<177?26:14
      const fragment=random(e.id*271)
      for(let j=0;j<shards;j++){
        const a=fragment()*TAU,s=(fragment()*.8+.38)*w*4.62,h=(fragment()*1.4-(low?0:.44))*w*4.8
        const dx=cos(a)*s,dz=sin(a)*s
        const w0=(.018+fragment()*.049)*sqrt(w)+d*.00071
        const length=(1-exp(-age*1.67))*.58
        tip.set(e.x+dx*length,e.y+.21+h*length-6.04*age*age,e.z+dz*length)
        if(tip.y<gnd-.03)continue
        const before=max(0,age-.089),back=(1-exp(-before*1.67))*.58
        tail.set(e.x+dx*back,e.y+.21+h*back-6.04*before*before,e.z+dz*back)
        const f=1-ease(age/1.58)
        this.line(this.smoke,tail,tip,w0*2.7,w0,water?fog:soot,this.day,f*.16,f*.69)
        if(!water){
          this.line(this.light,tail,tip,w0*.71,w0,hue,glow*1.71,f*.21,f)
          this.glow(tip,w0*4,colour(e.side),f*glow*1.38)
        }
      }
    }
    if(wreck&&age>.36&&age<2.66&&low&&!water){
      // A low secondary flame clings to the hull while the first
      // incandescent column rises above it.
      for(let i=0;i<4;i++){
        const a=(age*.751+i*.25)%1
        const k=sin(a*Math.PI)*ease((2.66-age)*1.19)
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
      this.field.observe(c,e)
      if(e.kind==='explosion'){
        const d=distSq(this.eye,e)
        if(d>(this.fog+135)**2||d>625**2&&e.size<1.82)continue
        this.bursts.push(e)
        if(d<413**2&&e.size>1.17){
          if(this.scars.length>=88)this.scars.shift()
          this.scars.push(e)
        }
      }else if(e.kind==='impact'&&distSq(this.eye,e)<330**2)this.bursts.push(e)
      else if(e.kind==='fire'&&distSq(this.eye,e)<this.fog**2)this.bursts.push(e)
    }
    this.last=events.at(-1)?.id??0
    if(this.bursts.length>640)this.bursts.splice(0,this.bursts.length-640)
  }
  private scorch(c:Campaign,a:XYZ,r:number,alpha:number){
    if(alpha<.014||!this.range(a,r))return
    const deck=a.y>=deckHeight-.5&&onDeck(a.x,a.z)
    const h=deck?deckHeight:c.island.height(a.x,a.z)
    if(Math.abs(h-a.y)>3.54||h<c.island.waterline(a.x,a.z)||deck&&!onDeck(a.x,a.z,r*1.42))return
    // Project the contact burn onto the local grade, never onto the
    // top of a wall. It stays for a few seconds after the smoke drifts off.
    const hx=deck?0:c.island.height(a.x+r,a.z)-h,hz=deck?0:c.island.height(a.x,a.z+r)-h
    this.smoke.strip(16,a.x-r,h-hx+.044,a.z,a.x+r,h+hx+.044,a.z,0,hz,r,0,hz,r,soot,.56,alpha)
  }
  private ground(c:Campaign){
    let j=0
    for(const a of this.scars){
      const age=this.time-a.time
      if(age>=24)continue
      this.scars[j++]=a
      // Nearby blasts already leave a detailed crater, so keep the broad
      // soot only as a soft edge. Farther away it carries the silhouette.
      const ink=this.tier&&a.size>=2.1?.24+.57*ease((distSq(this.eye,a)-70**2)/14000):.81
      if(age>.051)this.scorch(c,a,clamp(a.size*.764,.663,6),ink*ease((24-age)/6))
    }
    this.scars.length=j
    for(const f of this.field.fronts)this.scorch(c,f,3.8,.72*ease(this.time-f.start)*ease((f.end+6-this.time)*.16))
    for(const w of this.field.wrecks)this.scorch(c,w,4.76,.65*ease(this.time-w.start)*ease((w.end+12-this.time)*.11))
  }
  update(c:Campaign,camera:T.PerspectiveCamera,sky:SkyFrame,distance:number,tier:number,lamp:T.PointLight){
    if(c.time<this.time)this.clear()
    this.eye.copy(camera.position)
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    camera.getWorldDirection(this.ahead)
    this.time=c.time
    this.tier=tier
    this.height=1/camera.projectionMatrix.elements[5]
    this.width=this.height*camera.aspect
    this.energy=1.16-.529*sky.night-.283*sky.mist
    this.day=max(.146,1.04-.764*sky.night-.381*sky.cloud)
    this.wind=.58+sky.wind*2.83
    this.fog=min(camera.far,max(238,distance))
    this.lamp=lamp
    this.best=lamp.intensity/(this.eye.distanceToSquared(lamp.position)+1)
    this.light.clear();this.smoke.clear()
    this.field.begin(c,camera,sky,this.fog,this.day,tier)
    this.scan(c)
    this.ground(c)
    this.shots(c)
    let j=0
    for(const e of this.bursts){
      const age=this.time-e.time
      if(age<0||age>(e.kind==='fire'?.186:e.kind==='impact'?1.31:e.size===5.4?4.7:e.size>4?2.45:.985))continue
      this.bursts[j++]=e
      if(e.kind==='fire')this.report(e,age,c)
      else if(e.kind==='impact')this.hit(e,age,c)
      else {this.detonate(e,age,c);this.floor=undefined}
    }
    this.bursts.length=j
    this.fires()
    this.signals(c,sky)
    this.field.draw(c,camera)
    this.wake.update(c,camera,sky,tier,this.day)
    this.light.draw();this.smoke.draw()
  }
}
