import * as T from 'three/webgpu'
import {attribute,dot,mix,step,texture,uv,vec3} from 'three/tsl'
import {clamp,distSq,ease,random,sat,TAU,type XYZ} from '../math'
import {Quads} from '../render/effectQuads'
import {SUN} from '../render/lighting'
import type {SkyFrame} from '../world/conditions'
import type {Campaign} from './gameplay'
import type {BattleEvent,BattlePoint,BattleUnit} from './battleTypes'
import {Salvage} from './salvage'
import {SurfaceHits} from './impact'
import {Battlefield} from './battlefield'

const {sin,cos,sqrt,min,max}=Math
type Tone=readonly [number,number,number]
const ash=[.105,.105,.113] as const,oil=[.074,.070,.068] as const
const haze=[.27,.242,.21] as const,soil=[.41,.319,.206] as const
const chalk=[.46,.443,.403] as const,sea=[.97,1.12,1.21] as const
const highAsh=[.191,.185,.179] as const
const amber=[1.46,.337,.039] as const
const capacity=1280
class Puff {
  x=0;y=0;z=0
  w=0;h=0;roll=0
  tile=0;depth=0
  alpha=0;power=0;floor=0;warmth=0
  tint:Tone=ash
}
const backToFront=(a:Puff,b:Puff)=>b.depth-a.depth

/** Directional light transport for one camera-facing slice. The atlas
 * stores the signed difference in illumination from opposite directions
 * in each axis, integrated through a billow (tools/front/ash.ts). */
class Billows {
  readonly quads:Quads
  readonly eye=new T.Vector3()
  private basis=new T.BufferAttribute(new Float32Array(capacity*16),4).setUsage(T.StreamDrawUsage)
  private right=new T.Vector3()
  private up=new T.Vector3()
  private ahead=new T.Vector3()
  private light=new T.Vector3()
  private pool=Array.from({length:capacity},()=>new Puff())
  private active:Puff[]=[]
  private width=1
  private height=1
  reach=0
  day=1
  constructor(parent:T.Group){
    const map=new T.TextureLoader().load('./front/ash.webp')
    map.flipY=false
    // The survey fog closes at the ground tile budget. Elevated smoke
    // uses the longer optical path in column() and diffuses into the sky.
    const mat=new T.MeshBasicNodeMaterial({fog:false})
    const fog=texture(map),lamp=attribute('sunward','vec4'),ink=attribute('ink','vec4')
    const scatter=dot(fog.rgb.sub(.5),lamp.xyz).add(.092).max(0)
    const smoke=ink.rgb.mul(fog.b.mul(.32).add(.11).add(scatter.mul(3.21)))
    const flame=ink.rgb.mul(fog.r.mul(fog.r).mul(1.47)).add(vec3(1,.76,.437).mul(fog.g))
    mat.colorNode=mix(smoke,flame,step(1/3,uv().y))
    mat.opacityNode=fog.a.mul(ink.a).mul(lamp.w.smoothstep(0,1))
    this.quads=new Quads(parent,capacity,'Island War • windblown ash and dust',5,map,mat)
    this.quads.mesh.geometry.setAttribute('sunward',this.basis)
  }
  begin(camera:T.PerspectiveCamera,sky:SkyFrame,reach:number,day:number){
    this.eye.copy(camera.position)
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    this.ahead.setFromMatrixColumn(camera.matrixWorld,2).negate()
    const direct=1-.63*sky.cloud
    this.light.set(-SUN.dot(this.right),SUN.dot(this.up),-SUN.dot(this.ahead)).multiplyScalar(direct)
    this.reach=reach
    this.height=1/camera.projectionMatrix.elements[5]
    this.width=this.height*camera.aspect
    this.day=day
    this.active.length=0
  }
  add(tile:number,x:number,y:number,z:number,w:number,h:number,angle:number,tint:Tone,alpha:number,power=this.day,fire=false,floor=-1e4,warmth=0){
    if(alpha<.016||this.active.length>=capacity)return
    const u=x-this.eye.x,v=y-this.eye.y,l=z-this.eye.z
    const depth=u*this.ahead.x+v*this.ahead.y+l*this.ahead.z
    const radius=max(w,h)
    if(depth<.09||depth>this.reach+radius||
      Math.abs(u*this.right.x+v*this.right.y+l*this.right.z)>depth*this.width+radius||
      Math.abs(u*this.up.x+v*this.up.y+l*this.up.z)>depth*this.height+radius)return
    // A traveller can pass right through the column. Prevent an individual
    // billboard from filling the lens, even with a magnifying sight.
    const density=alpha*ease((depth-.14)/(radius*.98+.12))
    if(density<.012)return
    const p=this.pool[this.active.length]
    this.active.push(p)
    p.x=x;p.y=y;p.z=z;p.depth=depth;p.tile=fire?8+(tile&15):tile&7
    p.w=w;p.h=h;p.roll=angle;p.tint=tint;p.alpha=density;p.power=power;p.floor=floor;p.warmth=warmth
  }
  draw(){
    const n=this.active.length,q=this.quads
    if(!n){q.commit(0);return}
    const u=this.right,v=this.up,l=this.light
    this.active.sort(backToFront)
    let i=0
    for(const p of this.active){
      const c=cos(p.roll),s=sin(p.roll)
      const ax=(u.x*c+v.x*s)*p.w,ay=(u.y*c+v.y*s)*p.w,az=(u.z*c+v.z*s)*p.w
      const bx=(u.x*s-v.x*c)*p.h,by=(u.y*s-v.y*c)*p.h,bz=(u.z*s-v.z*c)*p.h
      const x=p.x,y=p.y,z=p.z,a=((p.tile&3)+.011)*.25,b=((p.tile>>2)+.011)/6
      const r=p.tint[0]*p.power+p.warmth,g=p.tint[1]*p.power+.26*p.warmth,d=p.tint[2]*p.power+.06*p.warmth
      const j=i*9
      q.vertex(j,x-ax-bx,y-ay-by,z-az-bz,a,b,r,g,d,p.alpha)
      q.vertex(j+9,x+ax-bx,y+ay-by,z+az-bz,a+.2445,b,r,g,d,p.alpha)
      q.vertex(j+18,x-ax+bx,y-ay+by,z-az+bz,a,b+.163,r,g,d,p.alpha)
      q.vertex(j+27,x+ax+bx,y+ay+by,z+az+bz,a+.2445,b+.163,r,g,d,p.alpha)
      const lx=l.x*c-l.y*s,ly=l.x*s+l.y*c
      // Interpolate signed clearance across each rolled puff. A soft
      // contact band hides the razor-straight cut of a depth-tested quad.
      const fade=1/(.045+.381*p.h)
      for(let k=0;k<4;k++){
        const height=y-p.floor+(k&1?ay:-ay)+(k&2?by:-by)
        this.basis.setXYZW(i++,lx,ly,l.z,height*fade)
      }
    }
    this.basis.clearUpdateRanges()
    this.basis.addUpdateRange(0,n*16)
    this.basis.needsUpdate=true
    q.commit(n)
  }
}

interface Source extends XYZ {seed:number;start:number;end:number;size:number}
export interface Hotspot extends Source {
  sector:number;heat:number;outer:boolean
  isolation?:number;relief?:number
}
interface Skirmish extends Source {charged:number;last:number;human:number;alien:number}
interface Wreck extends Source {unit:number;heading:number;pitch:number;roll:number;alien:boolean}
interface Damage extends XYZ {at:number;velocity:number;size:number;seed:number}
const near=(p:XYZ,q:XYZ)=>distSq(p,q)+(p.y-q.y)**2
const traceCount=144

/** Ash above the line of contact uses the battle clock, not the camera.
 * Keep burning hulls after their unit slots return to the reinforcement
 * pool. A cut to a jet or back to the ground sees the same aftermath. */
export class BattleSmoke {
  private cloud:Billows
  private scrap:Salvage
  private hits:SurfaceHits
  private ground:Battlefield
  private ahead=new T.Vector3()
  readonly fronts:Hotspot[]=[]
  private roads:Skirmish[]=[]
  readonly wrecks:Wreck[]=[]
  private damaged:Damage[]=Array.from({length:traceCount},()=>({x:0,y:0,z:0,at:-10,velocity:0,size:0,seed:0}))
  private cursor=0
  private next=-1
  private service=-1
  private time=0
  private wind=1
  private tier=3
  private reach=900
  private vertical=0
  private tilt=0
  private rain=0
  private veil=1
  constructor(parent:T.Group,finish?:T.Material){
    this.cloud=new Billows(parent)
    this.scrap=new Salvage(parent,finish)
    this.hits=new SurfaceHits(parent)
    this.ground=new Battlefield(parent)
  }
  clear(){
    this.cloud.quads.commit(0)
    this.scrap.clear()
    this.hits.clear()
    this.ground.clear()
    this.fronts.length=this.roads.length=this.wrecks.length=this.cursor=0
    this.next=this.service=-1
    for(const p of this.damaged)p.at=-10
  }
  /** One or two dry shoulders outside the road. Assign wind and roll
   * phases per source, so adjacent fires do not move in unison. */
  private site(c:Campaign,p:BattlePoint,outer:boolean){
    const seed=p.id*57+(outer?37:23),rng=random(seed)
    for(let n=0;n<64;n++){
      const a=rng()*TAU,d=p.radius*((outer?1.18:.316)+rng()*(outer?1.06:.45))
      const x=p.x+d*cos(a),z=p.z+d*sin(a),y=c.island.height(x,z)
      if(y<c.island.waterline(x,z)+.47||c.island.shoulder(x,z)<3.47||c.walls.at(x,z,2.52))continue
      if(Math.abs(y-c.island.height(x+2,z))+Math.abs(y-c.island.height(x,z+2))>.57)continue
      this.fronts.push({x,y,z,seed,start:-100,end:-100,heat:0,sector:p.id,outer,size:(outer?.612:.941)+.361*rng()})
      return
    }
  }
  /** The main line burns at the approach to a contested point. Flame
   * tails off after a capture, leaving smoke visible on a second sortie.
   * The second column marks an assault or a linked front, never a shot. */
  private front(c:Campaign,p:BattlePoint){
    const r=p.radius
    let humans=0,aliens=0
    for(const u of c.war.units){
      if(u.hp<=0||u.state==='aboard'||u.state==='parked'||distSq(u,p)>r*r*3.24)continue
      if(u.side==='human')humans++;else aliens++
      if(humans&&aliens)break
    }
    if(this.service<0){
      this.site(c,p,false)
      this.site(c,p,true)
    }
    const opposed=p.contested||!!(humans&&aliens)
    const linked=p.attackable?.human&&p.attackable.alien
    const push=c.war.offensive
    const assault=push?.point===p.id&&this.time>=push.eta-3
    const residual=p.changedAt?ease((86-this.time+p.changedAt)/79):0
    for(const f of this.fronts)if(f.sector===p.id){
      // Mark the approach for a relief flight. The outer shoulder is
      // already checked for open, dry ground away from the carriageway.
      if(f.outer){
        if(p.owner!=='neutral'&&p.supplied===false){
          if(f.isolation===undefined||f.relief!==undefined)
            f.isolation=this.service<0?this.time-13:this.time
          f.relief=undefined
        }else if(f.isolation!==undefined&&f.relief===undefined)f.relief=this.time
      }
      const strength=f.outer?assault?1:linked&&opposed?.8:residual*.31:
        opposed||assault?1:linked?.629:residual*.718
      if(strength<.051)continue
      if(f.end<this.time-14){
        f.start=this.service<0?this.time-19:this.time
        f.heat=strength
      }else f.heat+=(strength-f.heat)*.162
      f.end=this.time+6.1
    }
  }
  /** Group nearby ground impacts independently of flags or planned
   * routes. A column can follow a moving battle down a road. Lone
   * bullets, unopposed fire and aircraft high overhead cannot start one. */
  observe(c:Campaign,e:BattleEvent){
    if(e.kind!=='explosion'&&e.kind!=='impact'||e.material==='water')return
    if(e.kind==='explosion')this.ground.scar(c,e)
    if(this.tier>0)this.hits.add(c,e,this.cloud.eye)
    if(e.material==='deck')return
    for(const f of this.fronts)if(f.end>e.time&&distSq(f,e)<116**2)return
    let active:Skirmish|undefined
    for(const p of this.roads){
      if(distSq(p,e)>128**2||Math.abs(e.y-p.y)>16)continue
      active=p;break
    }
    if(!active){
      if(this.roads.length>=48)return
      const {x,z}=e,y=c.island.height(x,z)
      if(Math.abs(e.y-y)>5.3||y<c.island.waterline(x,z)+.1)return
      const pos=sin(e.id*4.56)
      active={x,y,z,start:e.time,end:-100,seed:e.id,charged:0,human:-10,alien:-10,last:e.time,
        size:.644+.139*pos}
      this.roads.push(active)
    }
    active.charged=min(8,max(0,active.charged-(e.time-active.last)*2.1)+(e.kind==='explosion'?2.4:.78))
    active[e.side]=e.time
    active.last=e.time
    // Let the last exchange drift away even if the victors keep firing.
    if(min(active.human,active.alien)>e.time-3.1&&active.charged>3.75){
      if(active.end<0)active.start=e.time
      active.end=e.time+4.81
    }
  }
  private wreck(c:Campaign,u:BattleUnit){
    for(const w of this.wrecks)if(w.unit===u.id&&w.start===u.died)return
    if(c.island.waterline(u.x,u.z)>u.y+.16)return
    if(this.wrecks.length>=52){
      let oldest=0
      for(let j=1;j<this.wrecks.length;j++)if(this.wrecks[j].start<this.wrecks[oldest].start)oldest=j
      if(u.died<=this.wrecks[oldest].start)return
      this.wrecks.splice(oldest,1)
    }
    const alien=u.kind==='skimmer'
    this.wrecks.push({x:u.x,y:u.y,z:u.z,start:u.died,end:u.died+29,seed:u.id*67+u.epoch*17,unit:u.id,
      size:alien?.98:1.04,heading:u.heading,pitch:u.pitch,roll:u.roll,alien})
  }
  private engine(u:BattleUnit){
    const k=sat((.55-u.hp/u.maxHp)/.39)
    if(k<=.01||near(u,this.cloud.eye)>365**2)return
    const p=this.damaged[this.cursor++%traceCount]
    const angle=u.heading,dx=cos(angle),dz=sin(angle),back=u.kind==='skimmer'?1.79:2.33
    const seed=p.seed=this.cursor*17
    const right=sin(seed*4.65)*.54
    p.at=this.time;p.velocity=2.22+1.35*k
    p.x=u.x+dx*right-dz*back;p.z=u.z+dz*right+dx*back
    p.y=u.y+(u.kind==='skimmer'?1.94:1.66)
    p.size=k
  }
  begin(c:Campaign,camera:T.PerspectiveCamera,sky:SkyFrame,reach:number,day:number,tier:number){
    const t=c.time
    this.time=t;this.wind=.75+sky.wind*3.47;this.tier=tier
    this.rain=sky.rain
    this.veil=(.91+sky.cloud*.12+sky.mist*.51)/reach
    this.reach=min(camera.far-56,reach*(1+.51*(1-sky.mist)))
    this.vertical=Math.atan2(-camera.matrixWorld.elements[1],camera.matrixWorld.elements[5])
    this.tilt=Math.abs(camera.matrixWorld.elements[9])
    this.cloud.begin(camera,sky,this.reach,day)
    this.ahead.setFromMatrixColumn(camera.matrixWorld,2).negate()
    this.scrap.begin(c,camera,tier)
    if(t>=this.service){
      for(const p of c.war.points??[])this.front(c,p)
      this.service=t+.47
    }
    const emit=t>=this.next
    for(const u of c.war.units)if(u.vehicle){
      if(u.hp<=0&&u.died>=0&&t-u.died<42)this.wreck(c,u)
      else if(emit&&u.hp>0&&u.hp<u.maxHp*.55)this.engine(u)
    }
    if(emit)this.next=t+.161
    let n=0
    for(const w of this.wrecks)if(t<w.end+14)this.wrecks[n++]=w
    this.wrecks.length=n
    n=0
    for(const p of this.roads)if(t<p.last+2.35||t<p.end+14)this.roads[n++]=p
    this.roads.length=n
  }
  flame(x:number,y:number,z:number,w:number,h:number,angle:number,frame:number,tint:Tone,amount:number){
    const index=Math.floor(frame),k=this.tier>1?frame-index:0
    const height=h*(1-this.tilt*.46)
    const roll=this.vertical+angle
    this.cloud.add(index,x,y+height*.71,z,w,height,roll,tint,amount*(1-k)/(1-.742*amount*k),.91,true)
    if(this.tier>1)this.cloud.add(index+1,x,y+height*.71,z,w,height,roll,tint,amount*k,.91,true)
  }
  /** An isolated rear garrison can lose supply without a shot being
   * fired in its district. Amber marker smoke is lighter and lower than
   * the fires on the line. On relief the last puffs drift away. */
  private marker(p:Hotspot){
    const end=p.relief??this.time
    if(p.isolation===undefined||this.time-end>13)return
    const d=sqrt(near(p,this.cloud.eye))
    if(d>this.reach)return
    const visible=ease((this.reach-d)/(.36*this.reach))*Math.exp(-((d*this.veil)**2))*
      (.19+.81*ease((d-12)/46))*(1-.33*this.rain)
    if(visible<.026)return
    const step=this.tier<2?1.14:.66
    const frame=Math.floor(this.time/step)
    for(let i=0;i<20;i++){
      const t=(frame-i)*step,s=this.time-t
      if(s>13||t<p.isolation)break
      if(t>end)continue
      const seed=p.seed+frame-i,roll=sin(seed*4.143)
      const h=4.96*s,w=2.49+h*(.218+.028*roll)
      const drift=this.wind*s*(.93+s*.08)
      const x=p.x+drift+w*.307*sin(s*1.23+p.seed)
      const y=p.y+.74+h+.117*w*roll
      const z=p.z-drift*.438+w*.314*sin(s*.864+p.seed*7)+w*.134*roll
      const a=visible*ease((13-s)/4.3)*ease(s*1.1)*ease((t-p.isolation)*.74)
      this.cloud.add(seed,x,y,z,w,w*1.29,seed*1.74+s*roll*.21,amber,
        a*(this.tier<2?.741:.546),this.cloud.day+.18)
    }
  }
  private column(p:Source,front:boolean){
    const age=this.time-p.start,tail=this.time-p.end
    if(age<0||tail>14)return
    const d=sqrt(near(p,this.cloud.eye))
    if(d>this.reach+108)return
    const station='heat' in p?p as Hotspot:undefined
    const visible=ease((this.reach+91-d)/(.32*this.reach))
    const fog=d*this.veil
    const strength=station?.heat??1
    const z=p.seed,amp=p.size*(station?.outer?.91:station?1.14:1)
    const count=this.tier<2?10:station?23:17
    const road='charged' in p
    const life=front?14:11
    const period=life/count
    const time=this.time+z*.347
    const frame=Math.floor(time/period)
    for(let i=0;i<count;i++){
      const index=frame-i
      const phase=time-index*period
      if(phase>age||phase<tail)continue
      const f=phase/life
      const density=visible*ease((age-phase)/(front?2:.73))*ease((phase-tail)/3)*
        ease((1-f)*(station?3.02:2.21))*ease(phase*1.72)
      if(density<.02)continue
      const seed=z+index*17
      const swing=sin(seed*1.56)
      const lift=station?11.27:front?8.29:4.39
      const h=phase*lift*amp*(.924+.071*swing)
      const size=(road?3.47:front?5.58:3.34)+h*((station?.324:.263)+.039*swing)
      const drift=this.wind*phase*(.88+(station?2.54:1.25)*f)
      const x=p.x+drift+(.25*size)*sin(phase*1.07+z)+.14*size*swing
      const y=p.y+h+(front?1.38:1.85)
      const b=p.z-drift*.438+.284*size*cos(phase*.55+z)+.178*size*sin(seed*2.7)
      const angle=seed*1.28+phase*.172*sin(seed*.58)
      // Fade the base into the hazy ground ahead of the higher crown.
      // The atmosphere remains transparent when the lens enters the fire.
      const transmit=Math.exp(-fog*fog*(1.42-.912*ease(h/89)))
      const opacity=(road?.47:front?.605:.67)*density*transmit*strength*(1-.174*this.rain)*
        (this.tier<2?1.19:1)*(road?.48+.52*ease(h*.124):station?.713+.287*ease(d/454):1)
      const warmth=station?ease((23-h)/22)*.119*strength*ease((2.7-tail)/2.7):0
      this.cloud.add(seed,x,y,b,size,size*(1.08+.121*swing),angle,front?ash:oil,opacity,
        this.cloud.day*(.75+.48*f),false,-1e4,warmth)
      if(this.tier>1&&index%2===0&&d<(station?this.reach:910)){
        this.cloud.add(seed+3,x+size*.43,y+.21*size,b-size*.26,size*.83,size*.72,
          angle*.58+f*.42,station?highAsh:haze,opacity*.49*(station?1:ease((910-d)/194)))
      }
      if(station&&index%3===0&&this.tier>2){
        const curl=phase*.748+z*2.345
        this.cloud.add(seed-2,x-size*.55,y+size*.28,b+size*.47,size*.777,size*.59,
          curl*.56,highAsh,opacity*.51)
      }
    }
  }
  /** Brief dust jets run across the ground before the slower column
   * develops. Airbursts get a dirty flak cloud instead of a dust ring. */
  blast(e:BattleEvent,age:number,ground:number,low:boolean,water:boolean,deck:boolean,d:number){
    const large=e.size>3.1
    if((!large&&e.size<1.38)||d>614||age>2.66)return
    const w=clamp(e.size*.5,.76,4),t=age/(large?2.66:1.42)
    const strength=ease((1-t)*1.6)*ease(age*12)*ease((614-d)/241)
    if(strength<.024)return
    const count=this.tier<2||d>168?4:large?10:6
    const tint=water?sea:!low?ash:deck?chalk:soil
    const r=(low?.84:.19)*w*(.6+3.45*sqrt(t))
    for(let i=0;i<count;i++){
      const a=i*TAU/count+e.id*.373,b=sin(e.id+37*i),k=1+.249*b
      const x=e.x+r*cos(a)*k+this.wind*age*.54,z=e.z+r*sin(a)*k
      const h=w*(.44+1.08*sqrt(t))*(1+.261*b)
      const y=low?max(e.y-.94,ground)+h*(.22+.43*t):e.y+age*1.6+sin(i*7.76)*h
      this.cloud.add(e.id+i,x,y,z,h*1.3,h*(low?water?1.33:.677:1),b*.43+age*.175,tint,
        strength*(low?.52:.39),this.cloud.day,false,low?ground:undefined)
    }
    if(!water&&large&&d<156)this.scrap.blast(e,age,low,ground)
  }
  impact(e:BattleEvent,age:number,d:number,water:boolean,metal:boolean,dust:Tone){
    if(d>154||age>1.31||metal&&age>.44)return
    const flash=e.source===-1?1.15:.72
    const n=d<66&&this.tier>1?3:1
    const speed=water?3.29:metal?.71:1.16
    const fade=flash*ease((1-age/(metal?.44:1.31))*1.24)*ease(age*33)
    const r=(.145+d*.002)*(.63+2.67*sqrt(age))
    for(let i=0;i<n;i++){
      const angle=e.id*1.617+i*2.397
      const span=i?r*.813:0
      const lift=speed*age/(1+age*1.38)
      const x=e.x+age*this.wind*.49+span*cos(angle),z=e.z+span*sin(angle)
      const y=e.y+lift*(i?.557:1.21)
      const floor=water||e.material==='terrain'||e.material==='deck'?e.y:undefined
      this.cloud.add(e.id+i,x,y,z,r*(i?.93:1.16),r*(i?.74:water?2.47:1.49),
        .38*sin(angle)+.47*age,dust,fade*(i?.32:.645),this.cloud.day,false,floor)
    }
  }
  draw(c:Campaign,camera:T.PerspectiveCamera){
    for(const p of this.damaged){
      const s=this.time-p.at
      if(s>2.21||s<0)continue
      const w=(.51+s*1.28)*(.47+p.size*.65)
      this.cloud.add(p.seed,p.x+s*this.wind,p.y+s*p.velocity,p.z-s*this.wind*.442,w,w*1.2,
        p.seed+s*.31,oil,ease(s*12)*ease((2.21-s)*.65)*.64*p.size)
    }
    for(const w of this.wrecks){
      this.scrap.wreck(w,this.time-w.start)
      this.column(w,false)
    }
    for(const p of this.fronts){
      this.scrap.load(p,this.time)
      this.column(p,true)
      if(p.isolation!==undefined)this.marker(p)
    }
    for(const p of this.roads)if(p.end>0)this.column(p,true)
    this.cloud.draw()
    this.ground.draw(c,camera,this.cloud.day,this.tier,this.fronts,this.scrap)
    this.hits.draw(this.time,this.cloud.eye,this.ahead,this.cloud.day,this.scrap)
    this.scrap.draw()
  }
}
