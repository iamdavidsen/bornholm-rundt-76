import * as T from 'three/webgpu'
import {angle,ease,mix,random,sat,type XYZ} from '../math'
import type {PlumeBatch} from '../render/skyfire'
import type {SkyFrame} from '../world/conditions'
import type {Island} from '../world/terrain'
import {deckHeight} from '../world/flotilla'
import {onDeck} from './deck'
import type {BattleUnit} from './battleTypes'
import type {Campaign} from './gameplay'
import type {Infantry} from './infantry'

const {min,max,sin,cos,sqrt,abs}=Math
const white=[1.49,1.77,1.87] as const
const spray=[.86,1.01,1.15] as const
const sand=[.645,.439,.271] as const
const earth=[.418,.329,.218] as const
const chaff=[.394,.371,.211] as const
const ion=[2.92,.104,1.15] as const
const core=[3.56,2.38,1.97] as const
type Tint=readonly[number,number,number]
type Source=Pick<BattleUnit,'x'|'y'|'z'|'heading'|'vx'|'vz'>
type Trace={x:number,z:number,heading:number,at:number,epoch:number,phase:number}
const rim=new T.Vector3(),out=new T.Vector3(),axis=new T.Quaternion(),tilt=new T.Euler()
const sole=new T.Vector3()
const sides=[-1,1]
const bins=208

class Contact {
  x=0;y=0;z=0
  dx=0;dy=0;dz=0
  tx=0;tz=0
  size=0;alpha=0;roll=0
  born=-10;life=0
  tint:Tint=white
  water=false
  wet=false
}

/** The Manta can cross a beach, an inland basin and the sea in one run.
 * Deposit its wake in world space at each side of the hull. Tracks have
 * their own dry dust renderer, so they only contribute displaced water.
 * All contacts share the two existing combat batches, including the wash
 * left behind when the driver circles back. */
export class SurfaceWake {
  private contacts=Array.from({length:bins},()=>new Contact())
  private cursor=0
  private traces:Trace[]=[]
  private now=-1
  private right=new T.Vector3()
  private up=new T.Vector3()
  private forward=new T.Vector3()
  private rnd=random(187894)
  private wasAir=false
  private wasSwimming=false
  constructor(private smoke:PlumeBatch,private light:PlumeBatch,private squad:Pick<Infantry,'plant'>){}
  clear(){
    for(const p of this.contacts)p.life=0
    this.traces.length=this.cursor=0
    this.now=-1
    this.wasSwimming=this.wasAir=false
  }
  private release(island:Island,source:XYZ,x:number,z:number,dx:number,dz:number,at:number,
    size:number,load:number,tracked=false,tx=0,tz=0){
    // Sample steel under a boot on the flight deck. A swimmer at the
    // same chart position still moves through water twenty metres below.
    const deck=source.y>=deckHeight-.5&&onDeck(source.x,source.z)
    if(deck&&!onDeck(x,z))return
    const floor=deck?deckHeight:island.height(x,z),line=island.waterline(x,z)
    const water=line>floor+.018
    const base=deck?'asphalt':island.surface(x,z)
    const solid=base==='asphalt'||base==='rock'
    const wet=water?1:ease((island.damp-.16)/.74)*(solid?1:.42)
    const dry=water||tracked||solid?0:(base==='grass'?.34:1)*(1-island.damp)
    const strength=load*max(dry,wet)
    if(strength<.055)return
    const q=this.contacts[this.cursor++%bins]
    q.born=at
    q.tint=water?white:wet>dry?spray:base==='sand'?sand:base==='grass'?chaff:earth
    q.wet=wet>dry;q.water=water
    q.x=x;q.y=max(line,floor);q.z=z
    q.dx=dx*(water?1.67:1);q.dz=dz*(water?1.67:1)
    q.tx=tx;q.tz=tz
    q.roll=this.rnd()-.5
    q.dy=(water?4.8:q.wet?4:2.5)*size*(1+.62*q.roll)
    q.size=size*(.81+this.rnd()*.4)
    q.alpha=(water?.77:q.wet?.259:.55)*strength
    q.life=(.56+.31*this.rnd())*sqrt(size)*(water?1.77:q.wet?1:1.4)
  }
  private sample(u:Source,epoch:number,last:Trace|undefined,dt:number){
    return last&&last.epoch===epoch&&abs(last.at+dt-this.now)<.0001&&
      (u.x-last.x)**2+(u.z-last.z)**2<(1+dt*63)**2
  }
  private nozzle(u:BattleUnit,island:Island,eye:XYZ,boost:boolean,pace:number,night:number,fade:number){
    const v=this.light,at=this.now
    const origin=max(u.y,island.waterline(u.x,u.z))+.069+.079*sin(at*3.1+u.id*7.9)
    // Local nozzle centres and roll/pitch factors match the posed shell.
    axis.setFromEuler(tilt.set(.82*u.pitch,-u.heading,.82*u.roll,'YXZ'))
    const power=(.316+pace*.46+(boost?.76:0))*(1+.061*sin(31*at+u.id))*fade*(1-.49*night)
    for(let i=-1;i<=1;i++){
      const size=i?.14:.268
      rim.set(i*1.177,i?1.519:1.714,i?3.212:3.393).applyQuaternion(axis)
      rim.x+=u.x;rim.y+=origin;rim.z+=u.z
      out.set(0,0,size*(.37+(boost?4.7:1.5)*pace)).applyQuaternion(axis)
      if((eye.x-rim.x)*out.x+(eye.y-rim.y)*out.y+(eye.z-rim.z)*out.z<-.015)continue
      out.add(rim)
      const r=this.right,w=size*6.2,h=this.up
      v.strip(18,rim.x-w*r.x,rim.y-w*r.y,rim.z-w*r.z,rim.x+w*r.x,rim.y+w*r.y,rim.z+w*r.z,
        w*h.x,w*h.y,w*h.z,w*h.x,w*h.y,w*h.z,ion,power*2.15,1)
      if(pace>.06){
        const l=size*.23
        v.strip(17,rim.x,rim.y,rim.z,out.x,out.y,out.z,h.x*size,h.y*size,h.z*size,
          h.x*l,h.y*l,h.z*l,core,power,pace,0)
      }
    }
  }
  private hull(c:Campaign,u:BattleUnit,last:Trace,dt:number,rate:number){
    const tracked=u.kind!=='skimmer'
    const speed=Math.hypot(u.vx,u.vz)
    if(tracked&&(speed<1.5||c.island.damp<.14&&u.y>c.island.waterline(u.x,u.z)+1.62))return
    const power=ease(speed/16)
    const freq=(7+speed*.79)*rate
    let phase=last.phase+freq*dt
    while(phase>=1){
      phase--
      const age=phase/freq,t=1-age/dt
      const x=mix(last.x,u.x,t),z=mix(last.z,u.z,t)
      const h=last.heading+t*angle(u.heading-last.heading),a=sin(h),b=cos(h)
      const move=u.vx*a-u.vz*b,slide=u.vx*b+u.vz*a
      for(const s of sides){
        // Reverse from the opposite end of the tread. The open skirt
        // pushes more water out of the side leading a broadside skid.
        const along=((tracked?-2.72:.19)*(move<-.1?-1:1))+(this.rnd()-.5)*(tracked?.54:.74)
        const r=s*(tracked?1.33:1.39)
        const px=x+r*b+along*a,pz=z+r*a-along*b
        const reach=(1.87+power*3.23+this.rnd()*1.23)*s
        const load=tracked?.93*ease((speed-1.5)/13):.231+.56*power+.19*sat(s*slide/9)
        const size=tracked?.91:1+.16*power
        this.release(c.island,u,px,pz,b*reach+u.vx*.085,a*reach+u.vz*.085,this.now-age,size,load,tracked,
          u.vx/freq,u.vz/freq)
      }
    }
    last.phase=phase
  }

  private operator(c:Campaign,last:Trace,dt:number){
    const p=c.p
    if(!p.airborne){
      const water=p.swim||p.y<c.island.waterline(p.x,p.z)-.02
      const land=this.wasAir||p.swim&&!this.wasSwimming
      // Send spray out past the lens on both sides when landing. A
      // swimmer parts the surface with alternate strokes ahead of it.
      if(land||water){
        const a=sin(p.heading),b=cos(p.heading)
        const stroke=Math.floor(last.phase)
        last.phase+=p.speed*dt/(p.swim?1.83:1.41)
        if(land||Math.floor(last.phase)>stroke){
          const n=land?8:2
          for(let j=0;j<n;j++){
            const angle=land?j*Math.PI*.25+this.rnd()*.27:((Math.floor(last.phase)&1)?1:-1)*(.68+.49*j)
            const x=sin(p.heading+angle),z=-cos(p.heading+angle)
            const f=land?.35:.68,reach=land?.59:.31
            this.release(c.island,p,p.x+a*f+x*reach,p.z-b*f+z*reach,x*2+p.vx*.48,z*2+p.vz*.48,
              this.now,(land?.396:.206)+this.rnd()*.143,land?.82:.61)
          }
          last.phase=land?0:last.phase%2
        }
      }
    }
    this.wasSwimming=p.swim
    this.wasAir=p.airborne
  }
  private draw(q:Contact,age:number,eye:XYZ,wind:number,day:number,tier:number){
    const x0=q.x-eye.x,y0=q.y-eye.y,z0=q.z-eye.z
    const f=this.forward
    if(x0*f.x+y0*f.y+z0*f.z< -5)return
    const d2=x0*x0+y0*y0+z0*z0
    const reach=73+12*tier
    if(d2>reach*reach)return
    const t=age/q.life,fade=ease((1-t)*1.58)*ease((1-d2/(reach*reach))*2.4)
    const alpha=q.alpha*fade
    if(alpha<.016)return
    const trail=age/(1+age*1.24),drift=age*age*wind
    const x=q.x+q.dx*trail+drift,z=q.z+q.dz*trail
    const y=q.y+.072*q.size+q.dy*trail*.96
    const size=q.size*(.43+.954*sqrt(t)+.54*t)
    const right=this.right,up=this.up
    // Project the spacing onto the image plane. Stretching a sprite
    // down the hull axis instead can turn it edge-on in the chase view.
    const tx=right.x*q.tx+right.z*q.tz,ty=up.x*q.tx+up.z*q.tz
    const u=q.roll*.53+Math.atan2(ty,tx),a=sin(u),b=cos(u)
    const w=size+.92*sqrt(tx*tx+ty*ty),h=size*.93
    const ax=(right.x*b+up.x*a)*w,ay=(right.y*b+up.y*a)*w,az=(right.z*b+up.z*a)*w
    const bx=(right.x*a-up.x*b)*h,by=(right.y*a-up.y*b)*h,bz=(right.z*a-up.z*b)*h
    const k=alpha*ease((d2-.022)/(.58+size*size))
    this.smoke.strip(16,x-ax,y-ay,z-az,x+ax,y+ay,z+az,bx,by,bz,bx,by,bz,q.tint,day,
      k*ease(age*21)*(q.water?.41:.81))
    if(q.water){
      // The shore wave and the two feathered ribbon halves can pass
      // through each other. Do not orient a flat patch at the camera.
      const r=q.size*(.87+t*1.54),v=q.y+.054
      const wx=-q.tz*r,wz=q.tx*r
      const opacity=alpha*.281*ease((d2-.3)*.51)*ease(age*28)
      if(q.tx||q.tz){
        this.smoke.strip(17,x,v,z,x+q.tx*1.65,v,z+q.tz*1.65,wx,0,wz,wx*.32,0,wz*.32,q.tint,day,opacity,0)
        this.smoke.strip(17,x,v,z,x-q.tx*2.7,v,z-q.tz*2.7,wx,0,wz,wx*1.4,0,wz*1.4,q.tint,day,opacity,0)
      }else if(d2>1.3){
        this.smoke.strip(19,x-r,v,z,x+r,v,z,0,0,r,0,0,r,q.tint,day,opacity*.54)
      }
    }
    if(!q.wet||tier<2||d2>48**2||age>.68)return
    // A few glints follow ballistic arcs independently of the mist.
    const count=tier>=3?3:1
    for(let i=0;i<count;i++){
      const vel=q.dy*(.732+i*.149+q.roll*.113)
      const delta=age*(vel-4.9*age)
      if(delta<0)continue
      const l=age*(.719+.21*i+q.roll*.54),spread=age*(i-1)*.74
      const px=q.x+q.dx*l+spread,py=q.y+.027+delta,pz=q.z+q.dz*l-spread
      const s=(.012+.009*i)*q.size*min(1,.23+d2*.168)
      const dt=(.013+q.roll*.008)*min(1,.32+d2*.142)
      this.smoke.strip(17,px-q.dx*dt,py-(vel-9.8*age)*dt,pz-q.dz*dt,px,py,pz,
        right.x*s,right.y*s,right.z*s,right.x*s,right.y*s,right.z*s,white,day*1.87,0,min(.88,k*1.28))
    }
  }
  update(c:Campaign,camera:T.PerspectiveCamera,sky:SkyFrame,tier:number,day:number){
    const dt=c.time-this.now
    if(dt<0||dt>.26)this.clear()
    this.now=c.time
    const eye=camera.position
    this.forward.setFromMatrixColumn(camera.matrixWorld,2).negate()
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    for(const u of c.war.units){
      if(u.hp<=0||u.state==='aboard'||u.kind==='drone'||!u.vehicle&&tier<1)continue
      const x=u.x-eye.x,y=u.y-eye.y,z=u.z-eye.z
      const d2=x*x+y*y+z*z
      const reach=u.vehicle?81+18*tier:29+4*tier
      if(d2>reach*reach)continue
      const prev=this.traces[u.id+1],live=this.sample(u,u.epoch,prev,dt)
      const next=prev??(this.traces[u.id+1]={x:0,z:0,heading:0,epoch:0,phase:0,at:0})
      if(!live)next.phase=0
      if(u.vehicle){
        if(u.kind==='skimmer'&&d2>17&&d2<115**2){
          const boost=u===c.war.mounted&&c.road.boosted
          this.nozzle(u,c.island,eye,boost,sat(Math.hypot(u.vx,u.vz)/31),sky.night,ease((115-sqrt(d2))/42))
        }
        if(live&&dt>0)this.hull(c,u,next,dt,d2>42**2||tier<2?.53:1)
      }else{
        const step=this.squad.plant(u,sole)
        if(live&&step===prev.phase+1&&step>0&&u.vx*u.vx+u.vz*u.vz>2.91){
          this.release(c.island,u,sole.x,sole.z,-u.vx*.187,-u.vz*.187,this.now,u.kind==='brute'?.39:.289,.72)
        }
        next.phase=step
      }
      next.x=u.x;next.z=u.z;next.heading=u.heading;next.at=this.now;next.epoch=u.epoch
    }
    if(c.onFoot&&c.alive){
      const prev=this.traces[0],live=this.sample(c.p,c.cut,prev,dt)
      if(live&&dt>0)this.operator(c,prev,dt)
      if(!live){
        this.wasAir=c.p.airborne
        this.wasSwimming=c.p.swim
      }
      const next=prev??(this.traces[0]={x:0,z:0,heading:0,epoch:0,phase:0,at:0})
      if(!live)next.phase=0
      next.x=c.p.x;next.z=c.p.z;next.at=this.now;next.epoch=c.cut
    }
    for(const q of this.contacts){
      const age=this.now-q.born
      if(age>=0&&age<q.life)this.draw(q,age,eye,.31+sky.wind*.88,day,tier)
    }
  }
}
