import * as T from 'three/webgpu'
import {attribute,mix as blend,step,texture,uv,vec3} from 'three/tsl'
import type {SkyFrame} from '../world/conditions'
import {clamp,ease,random,sat,type XYZ} from '../math'
import type {FlightFrame} from './makoFrame'
import type {Craft,Impact,Shot,Wake} from '../race/airspace'
import {Quads} from './effectQuads'

type Hue=readonly [number,number,number]
const ice=[.225,1.53,2.64] as const, flare=[2.6,.89,.217] as const
const ember=[2.66,.196,.059] as const, violet=[1.43,.327,2.5] as const
const pearl=[1.34,1.27,1.08] as const, charcoal=[.29,.243,.18] as const
const blue=[.51,.91,2.41] as const, green=[.18,1.61,.71] as const
const ion=[2.5,1.22,.58] as const
const {cos,sin,sqrt,exp,abs}=Math
const fireColor=(f:Craft)=>f.alien?f.kind==='needle'?ice:f.kind==='talon'?ember:violet:flare
const explosion=(i:Impact)=>i.species==='needle'?ice:i.species==='talon'?ember:i.species==='anvil'?violet:flare
type Vertex=XYZ

class Batch{
  count=0
  readonly quads:Quads
  constructor(scene:T.Object3D,map:T.Texture,readonly additive:boolean){
    const glow=new T.MeshBasicNodeMaterial({fog:!additive,blending:additive?T.AdditiveBlending:T.NormalBlending})
    const pigment=attribute('ink','vec4'),mask=texture(map)
    if(additive){
      glow.colorNode=pigment.rgb
      glow.opacityNode=mask.a.mul(pigment.a)
    }else{
      // The plume sheet stores illumination, incandescence and core
      // radiance separately. Water vapour has no emissive channels.
      const cloud=vec3(.078,.073,.071).mul(mask.r.add(.18))
      const fire=pigment.rgb.mul(mask.g.pow(2.16).mul(1.63).add(mask.b.pow(2.81).mul(4.66)))
        .add(vec3(.71,.61,.466).mul(mask.b.pow(3.43)))
      glow.colorNode=blend(cloud.add(fire),pigment.rgb.mul(mask.r.mul(.53).add(.299)),
        step(.8,uv().y))
      glow.opacityNode=mask.a.mul(pigment.a)
    }
    this.quads=new Quads(scene,additive?2390:1220,additive?'Incandescence • tracers, shock waves and jet wash':
      'Condensation • contrails, smoke and fire',additive?7:6,map,glow)
  }
  clear(){this.count=0;this.quads.mesh.visible=false}
  draw(){this.quads.commit(this.count)}
  /** A trapezoid between two points, their respective semi-axes
   * perpendicular to the trajectory. Amounts in scene-linear light. */
  strip(tile:number,x:number,y:number,z:number,X:number,Y:number,Z:number,
    rx:number,ry:number,rz:number,sx:number,sy:number,sz:number,
    c:Hue,energy:number,alpha:number,fade=alpha){
    if(this.count>=this.quads.capacity||alpha+fade<.007||energy<=.002)return
    const u=(tile%4+.012)*.25,v=((tile>>2)+.012)*.2
    const i=this.count++*36,q=this.quads
    const red=c[0]*energy,green=c[1]*energy,blue=c[2]*energy
    q.vertex(i,   x-rx,y-ry,z-rz,u,     v,      red,green,blue,alpha)
    q.vertex(i+9, X-sx,Y-sy,Z-sz,u+.244,v,      red,green,blue,fade)
    q.vertex(i+18,x+rx,y+ry,z+rz,u,     v+.1952,red,green,blue,alpha)
    q.vertex(i+27,X+sx,Y+sy,Z+sz,u+.244,v+.1952,red,green,blue,fade)
  }
}
let sheet:T.Texture|undefined
export function plumeSheet(){
  if(!sheet){
    sheet=new T.TextureLoader().load('./flight/plumes.webp')
    sheet.flipY=false
  }
  return sheet
}
export {Batch as PlumeBatch}
export class SkyFire {
  private readonly light:Batch
  private readonly vapor:Batch
  private readonly camera=new T.Vector3()
  private readonly right=new T.Vector3()
  private readonly up=new T.Vector3()
  private readonly look=new T.Vector3()
  private readonly pivot=new T.Vector3()
  private rank=0
  private readonly gateLight:[number,number,number]=[0,0,0]
  private readonly arcTint:[number,number,number]=[0,0,0]
  private time=0
  private fog=1200
  private scale=1
  private day=1
  private mist=0
  private wind=0
  private tier=3
  constructor(scene:T.Scene,private spill:T.PointLight){
    const map=plumeSheet()
    this.light=new Batch(scene,map,true);this.vapor=new Batch(scene,map,false)
  }
  private range(p:XYZ,pad=45){
    const dx=p.x-this.camera.x,dy=p.y-this.camera.y,dz=p.z-this.camera.z
    const depth=dx*this.look.x+dy*this.look.y+dz*this.look.z
    const len=sqrt(dx*dx+dy*dy+dz*dz)
    if(depth+pad<len*.38||len>this.fog+pad)return 0
    return len
  }
  private transmit(d:number){
    return (1-ease((d/this.fog-.178)/.821))*exp(-d*(.00039+this.mist*.0016))
  }
  private haze(batch:Batch,tile:number,x:number,y:number,z:number,width:number,
    height:number,c:Hue,intensity:number,alpha:number,angle=0){
    const u=this.right,v=this.up,k=cos(angle),s=sin(angle)
    const ax=(u.x*k+v.x*s)*width,ay=(u.y*k+v.y*s)*width,az=(u.z*k+v.z*s)*width
    const bx=(u.x*s-v.x*k)*height,by=(u.y*s-v.y*k)*height,bz=(u.z*s-v.z*k)*height
    batch.strip(tile,x-ax,y-ay,z-az,x+ax,y+ay,z+az,bx,by,bz,bx,by,bz,c,intensity,alpha)
  }
  private flash(p:Vertex,w:number,c:Hue,energy:number){
    this.haze(this.light,18,p.x,p.y,p.z,w,w,c,energy,1)
  }
  private line(batch:Batch,x:number,y:number,z:number,X:number,Y:number,Z:number,
    w:number,W:number,c:Hue,intensity:number,a:number,A=a){
    const px=x-this.camera.x,py=y-this.camera.y,pz=z-this.camera.z
    const ax=py*(Z-z)-pz*(Y-y),ay=pz*(X-x)-px*(Z-z),az=px*(Y-y)-py*(X-x)
    const q=1/sqrt(ax*ax+ay*ay+az*az+.000001)
    w*=q;W*=q
    batch.strip(17,x,y,z,X,Y,Z,ax*w,ay*w,az*w,ax*W,ay*W,az*W,c,intensity,a,A)
  }
  private ribbon(trail:Wake,origin:XYZ,opacity:number,width:number,life:number,c:Hue,hot=false){
    const t=this.time,data=trail.data,q=hot?this.light:this.vapor
    let x=origin.x,y=origin.y,z=origin.z
    let a=opacity,w=width
    let rx=0,ry=0,rz=0
    for(let i=0;i<trail.count;i++){
      const n=trail.at(i),age=Math.max(0,t-data[n+3]),l=age/life
      if(l>1)break
      const u=data[n]+age*this.wind,v=data[n+1]+age*.74,h=data[n+2]-age*this.wind*.418
      const next=opacity*(1-ease(l)),nw=width*(1+3.1*l)
      const dx=x-this.camera.x,dy=y-this.camera.y,dz=z-this.camera.z
      const ax=dy*(h-z)-dz*(v-y),ay=dz*(u-x)-dx*(h-z),az=dx*(v-y)-dy*(u-x)
      const len=sqrt(ax*ax+ay*ay+az*az)
      if(len<.001)continue
      const sx=ax/len,sy=ay/len,sz=az/len
      if(rx===0&&ry===0&&rz===0){rx=sx;ry=sy;rz=sz}
      q.strip(17,x,y,z,u,v,h,rx*w,ry*w,rz*w,sx*nw,sy*nw,sz*nw,c,hot?1.31:this.day,a,next)
      rx=sx;ry=sy;rz=sz
      a=next;w=nw;x=u;y=v;z=h
    }
  }
  private exhaust(f:Craft,side:number,offset:number,up:number,hue:Hue,r:number,power:number){
    const tip=f.mark(side,offset,up,this.pivot)
    const x=tip.x,y=tip.y,z=tip.z
    const length=(.704+f.power*2.7)*r
    const face=((x-this.camera.x)*f.vx+(y-this.camera.y)*f.vy+(z-this.camera.z)*f.vz)
      /Math.max(1,f.speed*this.camera.distanceTo(tip))
    if(face<-.74)return
    const boost=power*(.89+sin(76*this.time+f.id)*.071+sin(this.time*53)*.05)
    const air=f.alien?r*1.3:r
    const tail=f.mark(side,offset-length*2.05,up,this.pivot)
    this.line(this.light,x,y,z,tail.x,tail.y,tail.z,air*.78,air*.14,hue,.316*boost,.79,.07)
    f.mark(side,offset-length,up,this.pivot)
    this.line(this.light,x,y,z,tail.x,tail.y,tail.z,air*.67,air*.29,f.alien?hue:blue,1.75*boost,.92,.16)
    if(face>-.1){
      f.mark(side,offset-air*.22,up,this.pivot)
      this.flash(tip,air*1.52,hue,boost*(1+3*face))
      this.flash(tip,air*4.86,hue,boost*.27*(.56+face))
    }
  }
  /** No new draw calls. Thin afterburner shock cells and the low veil of
   * displaced runway mist share the ordinary flame and vapour batches. */
  private exhibition(f:Craft,d:number,l:number){
    const t=this.time
    // A front-facing white approach lamp reads against low cloud on the
    // final pass, when the airframe hides both afterburners from the car.
    if(this.day<.78&&f.inAir){
      const eye=this.camera
      const facing=((eye.x-f.x)*f.vx+(eye.y-f.y)*f.vy+(eye.z-f.z)*f.vz)/Math.max(1,f.speed*d)
      const glow=l*ease((.78-this.day)/.6)*ease((facing-.25)/.66)
      if(glow>.015){
        const lamp=f.mark(0,7.36,-.57,this.pivot)
        this.flash(lamp,.56+.0045*d,pearl,4.7*glow)
        this.flash(lamp,2.1+.011*d,pearl,.36*glow)
      }
    }
    const boost=l*ease((f.power-.48)/.54)
    if(boost<=.001)return
    if(d<145){
      const size=.84+f.power*.19
      for(const side of [-.527,.527]){
        for(let i=0;i<5;i++){
          const length=(.48+.85*i)*size
          const glow=boost*(1-.186*i)*(.94+.1*sin(t*69+side*4+i))
          const a=f.mark(side,-5.78-length,-.083,this.pivot)
          const {x,y,z}=a
          const b=f.mark(side,-5.78-length-.65*size,-.083,this.pivot)
          this.line(this.light,x,y,z,b.x,b.y,b.z,.29-.024*i,.112,pearl,3.55*glow,.87,.02)
        }
      }
    }
    if(f.phase!=='launch')return
    const core=f.mark(0,-7.32,-.085,this.pivot)
    this.illuminate(core,flare,boost*(14.3-8*this.day),13)
    if(d>=260)return
    const strength=boost*ease((f.speed+3)/28)*(1-ease((f.speed-66)/12))
    const count=this.tier<2?5:12
    for(let i=0;i<count;i++){
      const u=(i+.5)/count
      const g=f.mark((i%2?1:-1)*(.72+u*1.35),-9-u*(6+f.speed*.24),-1.55+u*.44,this.pivot)
      const width=(1.68+u*3.4)*(.95+.06*sin(t*16+i))
      this.haze(this.vapor,16,g.x+u*this.wind*.35,g.y,g.z-u*this.wind*.15,width,.72+u*1.07,pearl,this.day,
        strength*(.115+this.mist*.16)*(1-u),.07*sin(t*2+i))
    }
  }
  private readonly burning=new WeakMap<Craft,{epoch:number,from:number}>()
  /** Reconstruct the centreline between the sampled wingtips. Smoke
   * stays on the path through a break instead of rotating with the jet. */
  private damage(f:Craft,light:number){
    const leak=sat((.67-f.health/f.hpMax)*2.1)
    if(!leak)return
    let start=this.burning.get(f)
    if(!start||start.epoch!==f.epoch){
      start={epoch:f.epoch,from:this.time}
      this.burning.set(f,start)
    }
    const left=f.left,right=f.right,a=left.data,b=right.data
    const step=this.tier<2?3:this.tier===2?2:1
    const hot=f.alien?violet:flare
    for(let i=0;i<Math.min(left.count,right.count);i+=step){
      const x=left.at(i),y=right.at(i),t=a[x+3],age=this.time-t
      if(t<start.from||age>1.16)break
      const spin=t*11.37+f.id
      const X=(a[x]+b[y])*.5+age*(this.wind+sin(spin))
      const Y=(a[x+1]+b[y+1])*.5+age*(3.52+cos(spin*1.27))
      const Z=(a[x+2]+b[y+2])*.5-age*this.wind*.42
      const r=(f.kind==='anvil'?11:3.74)*(1+age*2.6)*(.9+.16*sin(spin))
      const k=light*leak*(1-ease(age*.88))
      this.haze(this.vapor,16,X,Y,Z,r*1.13,r,charcoal,this.day,k*.69,spin)
      if(age<.24&&leak>.5)this.haze(this.light,18,X,Y,Z,r,r*.79,hot,k*2.61,1-age/.24)
    }
  }
  private aeroplane(f:Craft,star=false,battle=false){
    const d=this.range(f,155)
    if(!d)return
    const l=this.transmit(d),hue=fireColor(f),s=f.size
    const thrust=l*f.power*s
    if(thrust<.009)return
    const k=f.kind,blink=sin(this.time*5.1+f.id*3.4)
    if(!f.alien){
      this.exhaust(f,k==='lark'?0:-.527,k==='lark'?-5.59:-5.78,k==='lark'?-.004:-.083,hue,1.14,thrust)
      if(k==='mako')this.exhaust(f,.527,-5.78,-.083,hue,1.13,thrust)
      if(battle&&this.time-f.fireAt<.044){
        const port=k==='lark'
        const muzzle=f.mark(port?-1.08:.87,2.52,port?.51:-.5,this.pivot)
        this.flash(muzzle,3.8+d*.003,flare,l*2.58)
        this.flash(muzzle,1.02+d*.002,pearl,l*4.74)
      }
      if(star)this.exhibition(f,d,l)
      const w=.95+d*(star?.005:.0032)
      this.flash(f.mark(-5.38,-2.085,0,this.pivot),w,ember,l*1.19)
      this.flash(f.mark(5.38,-2.085,0,this.pivot),w,green,l*1.15)
      if(blink>.965)this.flash(f.mark(0,-2,.89,this.pivot),w*1.63,pearl,l*(blink-.965)*91)
    }else{
      const big=k==='anvil',needle=k==='needle',factor=s*(big?6.62:1)
      const c=needle?ice:big?violet:ember
      const mark=f.mark(0,(needle?4.7:big?59.2:4.47)*s,(needle?0:big?1.3:-.37)*s,this.pivot)
      const e=1+sin(this.time*4.4+f.id)*.16
      this.flash(mark,3.8*factor,c,2.4*l*e)
      this.haze(this.light,18,mark.x,mark.y,mark.z,11*factor,.41*factor,c,l*e,.77)
      if(this.time-f.fireAt<.076)this.flash(mark,7*factor,pearl,l*1.64)
      const out=(needle?1.026:big?21:1.61)*s,back=(needle?-5.19:big?-68:-4.88)*s
      const up=(needle?.062:big?6:.11)*s
      for(const side of [-1,1]){
        this.exhaust(f,side*out,back,up,hue,factor*1.25,thrust)
        if(big)this.exhaust(f,side*38*s,-46*s,5*s,ember,factor*.8,thrust)
      }
    }
    if(!f.inAir||this.tier<2&&d>414)return
    if(battle)this.damage(f,l)
    const pull=star?sat(.4+abs(sin(f.bank))*.57+Math.max(0,f.pitch)*1.9+this.mist*.4)
      :sat((abs(f.turn)-.14)*1.6+Math.max(0,f.pitch)*1.47+this.mist*.4)
    const power=(f.alien?.24:pull*.58+.039)*l
    if(power>.032&&k!=='anvil'){
      const width=star?.73:f.alien?.46:.49
      const age=star?1.18:f.alien?.49:.71+.28*pull
      for(const trail of [f.left,f.right]){
        if(!trail.count)continue
        const side=trail===f.left?-1:1
        if(k==='lark')f.mark(side*5.325,-3.07,.048,this.pivot)
        else if(k==='mako')f.mark(side*5.41,-4.216,-.181,this.pivot)
        else if(k==='needle')f.mark(side*7.81,.733,.855,this.pivot)
        else f.mark(side*10.49,-7.19,-1.92,this.pivot)
        this.ribbon(trail,this.pivot,power,width,age,f.alien?hue:pearl,f.alien)
      }
    }
  }
  private illuminate(p:XYZ,tint:Hue,candela:number,radius:number){
    const dx=p.x-this.camera.x,dy=p.y-this.camera.y,dz=p.z-this.camera.z
    const d2=dx*dx+dy*dy+dz*dz
    if(d2>(radius+140)**2||candela<2)return
    const merit=candela/(d2+64)
    if(merit<this.rank)return
    this.rank=merit
    const lamp=this.spill
    lamp.position.set(p.x,p.y,p.z)
    lamp.color.setRGB(tint[0],tint[1],tint[2])
    lamp.distance=radius
    // Protect the driver when passing beside a patrol.
    lamp.intensity=candela/(1+candela/(d2+21)*.48)
  }
  private projectile(s:Shot){
    const guided=s.guided,smoke=guided||s.kind==='tank',p=this.pivot,t=this.time
    if(smoke||s.kind==='pulse'){
      const w=s.wake,n=w.at(0)
      if(s.live)p.set(s.x,s.y,s.z)
      else p.fromArray(w.data,n)
      if(w.count&&this.range(p,500)){
        this.ribbon(w,p,smoke?.61:.44,smoke?1.32:1.24,smoke?2.16:.71,smoke?pearl:violet,!smoke)
        if(smoke&&this.tier>=2)for(let i=0;i<w.count;i+=this.tier===2?3:2){
          const k=w.at(i),age=t-w.data[k+3]
          if(age>2.21)break
          const a=.38*(1-ease(age*.46))
          const x=w.data[k]+this.wind*age,y=w.data[k+1]+age*.74,z=w.data[k+2]-.418*age*this.wind
          this.haze(this.vapor,16,x,y,z,5.75+age*3.1,3.54+age*3.7,pearl,this.day,a,w.data[k+3]*3.17)
        }
      }
    }
    if(!s.live)return
    const ground=s.kind==='aaa'||s.kind==='tank'||s.kind==='sam'
    if(ground){
      const o=s.muzzle,age=t-s.born,machine=s.kind==='aaa',tank=s.kind==='tank',len=machine?.079:tank?.145:.186
      const w=machine?.61:tank?1.76:1.41
      if(age<len+.32&&this.range(o,40)){
        const a=1-ease(age/len)
        if(a>0){
          this.flash(o,w*2.7,flare,2.13*a)
          this.haze(this.light,18,o.x,o.y,o.z,w*5.2,w*.394,pearl,1.53*a,.81)
          this.illuminate(o,flare,a*(machine?31:tank?236:157),machine?15:31)
        }
        const drift=age*3.42
        this.haze(this.vapor,16,o.x+drift,o.y+drift,o.z-drift*.53,w+drift*2.55,w+drift*1.42,
          pearl,this.day,.367*(1-ease((age-len)/.32)),s.born*31)
      }
    }
    const dist=this.range(s)
    if(!dist)return
    const l=this.transmit(dist),pulse=s.kind==='pulse'
    const tint=guided?flare:pulse?violet:s.kind==='plasma'?ice:s.kind==='gun'?pearl:flare
    const fade=(.72+.28*this.day)*l*(ground?1.31:1)
    if(guided||pulse)this.illuminate(s,tint,111,40)
    const speed=sqrt(s.vx*s.vx+s.vy*s.vy+s.vz*s.vz)
    const age=t-s.born
    const delta=Math.min(age,(guided?8:pulse?13:s.kind==='aaa'?17:11)/Math.max(1,speed))
    const x=s.x-delta*s.vx,y=s.y-delta*s.vy,z=s.z-delta*s.vz
    const w=clamp(dist*this.scale*.00133,.199,1.42)*(guided?1.48:pulse?2.11:1)
    this.line(this.light,s.x,s.y,s.z,x,y,z,w*4.13,w*1.22,tint,fade*.91,.72,.24)
    this.line(this.light,s.x,s.y,s.z,x,y,z,w*1.34,w*.57,tint,fade*4.1,1,.48)
    this.flash(s,w*(guided?9:4.84),tint,fade*2.6)
    if(guided){
      const offset=2.86/Math.max(1,speed)
      this.line(this.vapor,s.x,s.y,s.z,s.x+offset*s.vx,s.y+offset*s.vy,s.z+offset*s.vz,
        .216,.129,pearl,.82*this.day,.97)
    }
  }
  private burst(e:Impact,g:FlightFrame['gate']){
    const age=this.time-e.time,d=this.range(e,146)
    if(age<0||!d)return
    const light=this.transmit(d),c=explosion(e),size=e.size
    const rand=random(e.id*371)
    if(e.kind==='breach'){
      // The portal is a tunnel of outward streaming ion trails. Its
      // centre should never contain a fireball in the pilot's face.
      if(age>.85)return
      const h=1-ease(age/.85)
      // Use the physical ring's local right, up and outward normal.
      // Steering the camera after launch must not rotate the discharge.
      const u=sin(g.heading),w=cos(g.heading),v=sin(g.tilt),b=cos(g.tilt)
      const nx=-u*b,ny=v,nz=w*b
      for(let j=0;j<39;j++){
        const a=j*2.39996,r=12+rand()*12
        const l=r*cos(a),m=r*sin(a)
        const x=e.x+w*l+u*v*m,y=e.y+b*m,z=e.z+u*l-w*v*m
        const run=age*46+rand()*19,tip=run+3+rand()*12
        this.line(this.light,x+nx*run,y+ny*run,z+nz*run,x+nx*tip,y+ny*tip,z+nz*tip,
          .047,.136,j%3?violet:ice,h*2.6,.02,.7)
      }
      return
    }
    if(e.kind==='takeoff'){
      if(age>.18&&age<3.86){
        for(let i=0;i<8;i++){
          const x=e.x+(rand()-.5)*(3+age*5)+this.wind*age,z=e.z+(rand()-.5)*(5+age*8)
          this.haze(this.vapor,16,x,e.y-.65+age*.84,z,4.6+age*2.8,1.78+age,pearl,
            this.day,(1-ease(age/3.86))*.25,rand()*.45)
        }
      }
      return
    }
    if(e.kind==='flare'){
      if(age>1.91)return
      const str=light*ease((1.91-age)/1.62)
      for(let j=0;j<7;j++){
        const point=this.pivot
        const u=(rand()-.5)*68,v=(rand()-.24)*42,w=(rand()-.5)*73
        const prop=.42*(1-exp(-age*1.43))
        point.set(e.x+e.vx*prop+u*age,e.y+e.vy*prop+v*age-age*age*6.8,e.z+e.vz*prop+w*age)
        this.flash(point,4.4,c,str*3.1)
        this.line(this.light,point.x,point.y,point.z,point.x-u*.168,point.y-(v-age*13)*.168,point.z-w*.168,.75,.22,c,str,.81,.21)
        this.haze(this.vapor,16,point.x-u*.27,point.y-v*.27,point.z-w*.27,3.7,1.56,pearl,this.day,str*.46,j*.416)
      }
      return
    }
    const fast=e.kind==='detonation'
    const life=age/(fast?.99:3.98)
    if(life>=1)return
    const drift=(1-exp(-age*2.2))*.129
    const x=e.x+e.vx*drift+this.wind*age,y=e.y+e.vy*drift+age*4.12,z=e.z+e.vz*drift
    const w=(fast?12.4:20.3)*size
    const pulse=light*exp(-age*10)
    if(age<1.38)this.illuminate(e,c,(fast?289:1778)*size*exp(-age*5.48),fast?51:141)
    if(age<.64){
      const r=w*(.5+3.46*sqrt(age))
      this.flash(e,w*3.7,c,pulse*3.81)
      this.haze(this.light,18,e.x,e.y,e.z,w*6.7,w*.221,c,pulse*1.24,.79)
      this.haze(this.light,19,e.x,e.y,e.z,r,r*.79,c,light*.93,(1-ease(age/.56))*.6,e.id)
    }
    // Asynchronous billows, breaking away from the core with the motion
    // of the destroyed craft. Alpha blend successive optical-depth frames.
    const cells=fast?1:this.tier>1?7:4
    for(let i=0;i<cells;i++){
      const offset=i?.26+rand()*.61:0
      const dx=(rand()-.5)*offset*w*1.58,dy=(rand()-.5)*offset*w*1.58,dz=(rand()-.5)*offset*w*1.48
      const twist=(rand()-.5)*2.34
      const delay=i*.012
      if(life<delay)continue
      const phase=sqrt((life-delay)/(1-delay)),frame=phase*14.99
      const n=frame|0,alpha=(1-ease((phase-.42)/.58))*(i?.84:1)
      const rad=w*(.568+phase*.85)*(i?.542:1)
      const s=1+phase*.445
      this.haze(this.vapor,n,x+dx*s,y+dy*s,z+dz*s,rad,rad,c,1.15,alpha*(1-(frame-n)*.726),twist)
      if(this.tier>2)this.haze(this.vapor,n+1,x+dx*s,y+dy*s,z+dz*s,rad,rad,c,1.15,alpha*(frame-n)*.78,twist)
      if(phase<.62)this.haze(this.light,18,x+dx,y+dy,z+dz,rad*1.8,rad*1.8,c,light*.77,(.62-phase)*.75)
    }
    if(fast||age>1.99)return
    const span=.55*(1-exp(-age*1.81))
    for(let i=0;i<(this.tier>=3?32:17);i++){
      const u=(rand()-.5)*178,v=(rand()-.38)*145,w=(rand()-.5)*178
      const ax=x+u*span,ay=y+v*span-age*age*10.51,az=z+w*span,b=1-ease(age*.54)
      const length=.022+.071*rand(),width=.215+rand()*.762
      this.line(this.light,ax,ay,az,ax-length*u,ay-length*(v-age*19.5),az-length*w,width,width*.22,
        i%3?c:pearl,b*light*3.27,.85,.1)
      if(i%4===0){
        this.haze(this.vapor,16,ax,ay,az,3.21+age,1.25+age*.82,charcoal,this.day,b*.67,u)
        this.haze(this.light,18,ax,ay,az,2.91,2.91,c,b*light,.81)
      }
    }
  }
  /** Scripted portal, local to the physical ring. No independent clock:
   * photo, rewind and replay land on the same electrical discharge. */
  private inversion(g:FlightFrame['gate']){
    const size=g.showcase
    const r=g.radius,pulse=sat(g.pulse),fold=1-r,collapse=g.closing?1-r*r:0
    const lift=sat((r-.41)*1.78)
    const burst=g.closing?4*r*fold:4*lift*(1-lift)
    // At 1.55 seconds the material shell has gone. The last .95 s
    // belong to the wave itself, even though its source is at radius 0.
    const recoil=g.finale&&g.closing?g.age-1.55:-1
    const charge=ease((recoil+.37)*2.92)*(1-ease((recoil-.035)*1.17))
    // The light radiates from the column of ionised air just ahead of
    // the lens. Centring it inside the shell bleaches out all the blades.
    // This is the ordinary air-battle spill. A closer burst can still win.
    const c=this.gateLight
    c[0]=1.06-collapse*.78;c[1]=.356+collapse*.54;c[2]=1.17+collapse*.64
    const h=g.heading,u=sin(h),w=cos(h),v=sin(g.tilt),b=cos(g.tilt)
    const source=this.pivot.set(g.x-u*b*109,g.y+v*109,g.z+w*b*109)
    this.illuminate(source,c,(13100+13200*burst+8750*pulse)*ease(r*2.35)+28900*charge,423)
    const d=this.range(g,recoil>0?308:158*size+70)
    if(!d)return
    const light=this.transmit(d),scale=size*r
    const shift=Math.min(.32,38*scale/d)
    const center=this.pivot.copy(g).lerp(this.camera,shift)
    if(charge>.002)this.recoil(center,recoil,size,light*charge*ease(d/84))
    if(r<=.002)return
    const span=scale*(1-shift),tint=this.arcTint
    for(let i=0;i<3;i++)tint[i]=ion[i]+(ice[i]-ion[i])*collapse
    const energy=(.003+.114*burst+pulse*.096)*light
    this.flash(center,121*span,g.closing?ice:violet,energy)
    this.haze(this.light,18,center.x,center.y,center.z,198*span,2.77*span,
      tint,light*(.001+.28*burst+.41*pulse),.57)
    if(burst>.016||pulse>.007){
      const arc=size*(1-shift)*(g.closing?16+r*112:26+lift*118+(1-pulse)*12)
      this.haze(this.light,19,center.x,center.y,center.z,arc,arc*.927,
        g.closing?blue:violet,light,burst*(g.closing?.231:.327)+pulse*.32)
    }
    if(this.tier<2||d>805||scale<.095)return
    // Filaments run from the iris into the orbiting contacts. Keep them
    // in the actual tilted plane, behind the emerging hull and any roofs.
    const t=this.time,roll=.061*sin(t*.16)
    for(let i=0;i<7;i++){
      const phase=t*3.48+i*2.39996
      const power=ease((cos(phase)+.12)*.881)*(.154+burst*.79+pulse*.51)
      if(power<.05)continue
      // Three glowing electrodes on the static crown. Lower bolts track
      // the rotating commutator below them.
      const theta=roll+(i===0?1.5708:i===1?2.91:i===2?.232:-2.68+(i-3)*.74+.32*sin(t*.481))
      const rim=i===0?62:i<3?67:44
      let x=0,y=0,z=0
      for(let j=0;j<=7;j++){
        const k=j/7,q=sin(k*Math.PI),reach=(20+(rim-20)*k)*scale
        const a=theta+.31*(k-1)+.128*sin(j*4.68+i*11+t*7.9)*q
        const l=cos(a)*reach,m=sin(a)*reach,n=scale*(7+k*(i===0?25:i<3?15:6)+18*q)
        const X=g.x+w*l+u*(v*m-b*n),Y=g.y+b*m+v*n,Z=g.z+u*l-w*(v*m-b*n)
        if(j)this.line(this.light,x,y,z,X,Y,Z,1.12*scale,.89*scale,
          i%3===0?ice:tint,power*light*4.71,.81)
        if(j===0||j===7)this.haze(this.light,18,X,Y,Z,7*scale,7*scale,
          tint,power*light*1.78,.78)
        x=X;y=Y;z=Z
      }
    }
  }
  /** The collector collapses to a point, then the shock front outruns
   * it. Every splinter follows the same ballistic arc on a replay seek. */
  private recoil(p:Vertex,age:number,size:number,light:number){
    const hot=light*exp(-abs(age)*4.1)
    this.flash(p,32*size,pearl,hot*14.8)
    this.flash(p,191*size,ice,hot*.637)
    this.haze(this.light,18,p.x,p.y,p.z,354*size,6.32*size,ice,hot*5.61,.91)
    if(age<=0)return
    const r=size*(9+441*age),power=light*ease(age*22)
    this.haze(this.light,19,p.x,p.y,p.z,r,r*.973,ice,power,.972)
    this.haze(this.light,19,p.x,p.y,p.z,r*.864,r*.81,blue,power,.33)
    const n=this.tier<2?0:this.tier<3?15:35
    for(let i=0;i<n;i++){
      const a=i*2.39996,speed=size*(224+143*sin(i*3.617))
      const x=cos(a)*speed,y=sin(a)*speed,z=sin(i*4.67)*speed*.412
      const dt=age*.047+.018
      const X=p.x+x*age,Y=p.y+y*age-9.2*age*age,Z=p.z+z*age
      this.line(this.light,X,Y,Z,X-x*dt,Y-y*dt,Z-z*dt,.58,.095,
        i%4===0?pearl:ice,power*2.97,.94,.13)
    }
  }
  hide(){this.rank=this.spill.intensity=0;this.light.clear();this.vapor.clear()}
  update(air:FlightFrame,camera:T.PerspectiveCamera,sky:SkyFrame,range:number,tier:number,pilot?:Craft,battle=false){
    this.hide()
    this.time=air.time;this.fog=range
    this.wind=.34+sky.wind*2.38
    this.day=1.04-sky.night*.91-sky.cloud*.069
    this.mist=sky.mist;this.tier=tier
    this.camera.copy(camera.position)
    this.scale=clamp(camera.fov/51,.46,1.52)
    camera.getWorldDirection(this.look)
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    const star=!!air.route
    for(const f of air.aircraft)if(f.active)this.aeroplane(f,star,battle)
    if(pilot?.active)this.aeroplane(pilot,star)
    for(const s of air.shots)if(s.live||s.wake.count)this.projectile(s)
    const g=air.gate
    for(const e of air.hits)this.burst(e,g)
    if(air.mode===2&&g.showcase&&(g.radius>.002||g.finale&&g.closing&&g.age<2.5))this.inversion(g)
    else if(air.mode===2&&g.radius>.025){
      const d=this.range(g,166)
      if(d){
        const transmission=this.transmit(d)*(battle?ease((d-19)/67):1),pulse=g.pulse
        // Put lens scatter in front of the tilted aperture. Move along
        // its sightline and compensate for perspective to prevent a hard
        // diagonal depth seam without shining through nearer buildings.
        const shift=Math.min(.32,38*g.radius/d),scale=g.radius*(1-shift)
        const glow=this.pivot.copy(g).lerp(this.camera,shift)
        this.flash(glow,97*scale,violet,(.161+pulse*.76)*transmission)
        this.haze(this.light,18,glow.x,glow.y,glow.z,182*scale,4.2*scale,ice,
          (.26+pulse*.63)*transmission,.61)
        if(pulse>.047){
          const radius=scale*(32+(1-sat(pulse))*96)
          this.haze(this.light,19,glow.x,glow.y,glow.z,radius,radius*.949,violet,transmission,pulse*.59)
        }
      }
    }
    this.light.draw();this.vapor.draw()
  }
}
