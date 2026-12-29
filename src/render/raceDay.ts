import * as T from 'three/webgpu'
import {retire} from './retire'
import {attribute,mix,positionGeometry,sin,texture,uv,vec3} from 'three/tsl'
import type {Drive} from '../race/drive'
import type {Car} from '../drive/physics'
import type {Event as Race} from '../race/events'
import {splitSpacing,type SplitPlan,type SplitChoice,type SplitWay} from '../race/split'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {sample,type RoutePoint} from '../race/line'
import {pacePlan,type Bend} from '../race/pace'
import {angle,distSq,TAU} from '../math'
import {racePrint} from './racePrint'
import {gust,windPhase} from './wind'
import {twilight} from './lighting'

export type Review={car:Car,next:number,elapsed?:number,player?:{way?:SplitChoice}}
/** The time control extends onto the verge. In a finish still, omit the
 * non-solid gantry if the car straddles a tower. Keep the actual pose,
 * official finish stripe, race timing and replay untouched. */
export function stripeOnly(line:RoutePoint,car:Car){
  const side=Math.abs((car.x-line.x)*Math.cos(line.heading)+(car.z-line.z)*Math.sin(line.heading))
  const turn=car.heading-line.heading
  const extent=.5*(Math.abs(Math.cos(turn))*car.spec.width+Math.abs(Math.sin(turn))*car.spec.length)
  return side+extent>line.width*.5+(line.offRoad?.65:.24)
}
type Point=[number,number,number]
type Bridge='start'|'lap'|'finish'
const navy=0x142737,rubber=0x202323,iron=0x576065,brass=0xb08a4d,steel=0xa9aea9
const ivory=0xeee7d4,white=0xffffff,red=0xcd331c,gold=0xf49b1d
const branch={gravel:0x65e8dc,tarmac:0xffc35a}
const arms:SplitWay[]=['gravel','tarmac']
const gridSpacing=(event:Race)=>event.special?.kind==='split'?splitSpacing:3.94
const signs=[-1,1]
const colour=new T.Color(),up=new T.Vector3(0,1,0),right=new T.Vector3(1,0,0)
const u=new T.Vector3(),v=new T.Vector3(),w=new T.Vector3()

/** One shared print and one physical finish per course. Timing hardware
 * receives sunlight and shadow. The boards have reflective lettering and
 * the overhead lamps rise through the film's bloom threshold at dusk. */
class Stock {
  readonly sheet=racePrint()
  readonly metal=new T.MeshStandardNodeMaterial({side:T.DoubleSide})
  readonly fabric=new T.MeshStandardNodeMaterial({side:T.DoubleSide})
  readonly signals=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  readonly marking=new T.MeshStandardNodeMaterial({side:T.DoubleSide,transparent:true,opacity:.81,
    depthWrite:false,forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
  constructor(){
    const ink=attribute('ink','vec4'),print=texture(this.sheet.map,uv()).rgb.mul(ink.rgb)
    const coat=ink.w.saturate()
    for(const material of [this.metal,this.fabric,this.marking]){
      material.colorNode=print
      material.metalnessNode=mix(.46,.058,coat)
      material.roughnessNode=mix(.39,.61,coat)
      material.emissiveNode=print.mul(ink.w).mul(twilight.mul(.744).add(.106))
    }
    const cloth=attribute('cloth','vec3')
    const wave=windPhase.mul(3.12).sub(cloth.x.mul(4.4)).add(cloth.y.mul(.82)).add(cloth.z)
    const hem=cloth.x.mul(gust),fold=sin(wave).add(sin(wave.mul(1.87)).mul(.38)).mul(hem)
    this.fabric.positionNode=positionGeometry.add(vec3(fold.mul(-.043),
      sin(wave.mul(.79)).mul(hem).mul(.091).sub(cloth.x.mul(.097)),fold.mul(.138)))
  }
}

/** World space geometry for one site. Build once when it comes into
 * range. Even the clamps, cables and diagonals share the main draw. */
class Batch {
  readonly xyz:number[]=[]
  readonly colours:number[]=[]
  readonly motion:number[]=[]
  private uv:number[]=[]
  private index:number[]=[]
  private baseX=0
  private baseZ=0
  private a=0
  private b=1
  constructor(private stock:Stock,private island:Island){}
  at(p:RoutePoint){
    this.baseX=p.x;this.baseZ=p.z
    this.a=Math.sin(p.heading);this.b=Math.cos(p.heading)
    return this
  }
  world(x:number,z:number){
    return {x:this.baseX+this.b*x-this.a*z,z:this.baseZ+this.a*x+this.b*z}
  }
  ground(x:number,z=0){
    return this.island.height(this.baseX+this.b*x-this.a*z,this.baseZ+this.a*x+this.b*z)
  }
  private vertex(x:number,y:number,z:number,u:number,v:number,light:number){
    this.xyz.push(this.baseX+this.b*x-this.a*z,y,this.baseZ+this.a*x+this.b*z)
    this.uv.push(u,v);this.colours.push(colour.r,colour.g,colour.b,light)
  }
  private quad(j:number){this.index.push(j,j+1,j+2,j,j+2,j+3)}
  face(a:Point,b:Point,c:Point,d:Point,tint:number,light=.043,stamp='white'){
    colour.setHex(tint)
    const [l,bottom,r,top]=this.stock.sheet.signs[stamp]
    this.quad(this.xyz.length/3)
    this.vertex(...a,l,bottom,light);this.vertex(...b,r,bottom,light)
    this.vertex(...c,r,top,light);this.vertex(...d,l,top,light)
  }
  panel(x:number,y:number,z:number,width:number,height:number,stamp:string,lum=.78,vertical=false,back=false){
    const l=x-(back?-1:1)*width*.5,r=2*x-l,b=y-height*.5,t=y+height*.5
    if(vertical)this.face([r,b,z],[r,t,z],[l,t,z],[l,b,z],white,lum,stamp)
    else this.face([l,b,z],[r,b,z],[r,t,z],[l,t,z],white,lum,stamp)
  }
  private six(p:Point[],tint:number,light:number){
    const f=(a:number,b:number,c:number,d:number)=>this.face(p[a],p[b],p[c],p[d],tint,light)
    f(0,1,2,3);f(7,6,5,4);f(4,5,1,0);f(3,2,6,7);f(4,0,3,7);f(1,5,6,2)
  }
  box(x:number,y:number,z:number,dx:number,dy:number,dz:number,tint:number,light=.04){
    const l=x-dx*.5,r=x+dx*.5,b=y-dy*.5,t=y+dy*.5,f=z+dz*.5,k=z-dz*.5
    this.six([[l,b,f],[r,b,f],[r,t,f],[l,t,f],[l,b,k],[r,b,k],[r,t,k],[l,t,k]],tint,light)
  }
  rod(start:Point,end:Point,width:number,tint:number){
    u.set(end[0]-start[0],end[1]-start[1],end[2]-start[2]).normalize()
    v.crossVectors(u,Math.abs(u.y)>.9?right:up).normalize().multiplyScalar(width*.5)
    w.crossVectors(u,v)
    const pts:Point[]=[]
    for(const p of [start,end])for(const i of [0,1,2,3]){
      const a=i===0||i===3?-1:1,b=i<2?-1:1
      pts.push([p[0]+a*v.x+b*w.x,p[1]+a*v.y+b*w.y,p[2]+a*v.z+b*w.z])
    }
    this.six(pts,tint,.036)
  }
  disc(x:number,y:number,z:number,radius:number,tint:number,light=.05){
    colour.setHex(tint)
    const origin=this.xyz.length/3
    const [u,v]=this.stock.sheet.signs.white
    for(let i=0;i<16;i++){
      const angle=TAU*i/16
      this.vertex(x+Math.cos(angle)*radius,y+Math.sin(angle)*radius,z,u,v,light)
      if(i>1)this.index.push(origin,origin+i-1,origin+i)
    }
  }
  flag(x:number,y:number,z:number,length:number,phase:number){
    const {x:ox,z:oz}=this.world(x,z)
    const [l,b,r,t]=this.stock.sheet.signs.flag
    const base=this.xyz.length/3
    for(let j=0;j<=7;j++)for(let i=0;i<=16;i++){
      const s=i/16,h=j/7
      const fold=Math.sin(s*9.41+phase+h*.47)*.073*s
      const shade=.91+Math.sin(phase+s*13.9)*.088
      this.xyz.push(ox+s*length*.942,y+h*length*28/37-.078*s,oz+s*length*.31+fold)
      this.uv.push(l+(r-l)*s,b+(t-b)*h)
      this.colours.push(shade,shade,shade,.39)
      this.motion.push(s,h,phase)
      if(i&&j){
        const n=base+i+j*17
        this.index.push(n-18,n-17,n,n-18,n,n-1)
      }
    }
  }
  build(name:string,material:T.Material){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    if(material===this.stock.signals){
      const tint=new Float32Array(this.xyz.length)
      g.setAttribute('color',new T.BufferAttribute(tint,3).setUsage(T.DynamicDrawUsage))
    }else{
      g.setAttribute('ink',new T.Float32BufferAttribute(this.colours,4))
    }
    if(this.motion.length)g.setAttribute('cloth',new T.Float32BufferAttribute(this.motion,3))
    g.setIndex(this.index);g.computeVertexNormals();g.computeBoundingSphere()
    if(this.motion.length)g.boundingSphere!.radius+=.74
    const mesh=new T.Mesh(g,material)
    mesh.name=name;mesh.matrixAutoUpdate=false
    mesh.castShadow=mesh.receiveShadow=material!==this.stock.signals&&material!==this.stock.marking
    return mesh
  }
}

interface Lamp{first:number,step:number}
class Site {
  readonly root=new T.Group()
  frame=0
  private phase=-1
  private colour?:T.BufferAttribute
  constructor(body:Batch,flags:Batch,paint:Batch,bulbs:Batch,stock:Stock,private lamps:Lamp[]){
    if(body.xyz.length)this.root.add(body.build('Rundt • temporary structures',stock.metal))
    if(flags.xyz.length)this.root.add(flags.build('Dannebrog • wind',stock.fabric))
    if(paint.xyz.length){
      const m=paint.build('Rundt • timing stripe',stock.marking)
      m.renderOrder=-5;this.root.add(m)
    }
    if(bulbs.xyz.length){
      const signals=bulbs.build('Rundt • starting lights',stock.signals)
      this.colour=signals.geometry.getAttribute('color') as T.BufferAttribute
      this.root.add(signals)
    }
  }
  lights(elapsed:number){
    if(!this.colour)return
    const phase=elapsed>=0?elapsed<7?4:0:elapsed<-2?1:elapsed<-1?2:3
    if(this.phase===phase)return
    this.phase=phase
    for(const {first,step} of this.lamps){
      const green=phase===4,on=green||step<=phase
      for(let j=0;j<16;j++){
        if(on)this.colour.setXYZ(first+j,green?.068:8.7,green?6.7:.066,green?.75:.016)
        else this.colour.setXYZ(first+j,.054,.013,.008)
      }
    }
    this.colour.needsUpdate=true
  }
  dispose(){
    this.root.removeFromParent()
    for(const child of this.root.children)retire(child as T.Mesh)
    this.root.clear()
  }
}

/** Temporary works on the actual verges. x is across the road, +z behind
 * the timing line, and every base is individually levelled on the terrain. */
class Works {
  private body:Batch
  private cloth:Batch
  private paint:Batch
  private bulbs:Batch
  private lamps:Lamp[]=[]
  constructor(private stock:Stock,private terrain:Island,private solid:Obstacles){
    this.body=new Batch(stock,terrain)
    this.cloth=new Batch(stock,terrain)
    this.paint=new Batch(stock,terrain)
    this.bulbs=new Batch(stock,terrain)
  }
  private locate(p:RoutePoint){
    this.body.at(p);this.cloth.at(p);this.paint.at(p);this.bulbs.at(p)
  }
  private release(){return new Site(this.body,this.cloth,this.paint,this.bulbs,this.stock,this.lamps)}
  private transponder(x:number,y:number,side:number){
    const b=this.body
    b.box(x,y+.126,0,.79,.38,.84,rubber)
    b.box(x,y+.319,0,.77,.053,.778,steel)
    b.box(x,y+.55,0,.59,.474,.569,navy)
    b.box(x,y+.61,0,.61,.09,.578,gold,.4)
    for(const dir of signs){
      b.box(x+dir*.344,y+.105,0,.058,.36,.78,iron)
      b.box(x+dir*.322,y+.245,.32,.067,.178,.068,brass)
    }
    b.box(x-side*.365,y+.69,0,.142,.228,.248,rubber)
    b.box(x-side*.449,y+.697,0,.034,.138,.119,0x88d2ff,.68)
  }
  private board(x:number,y:number,width:number,height:number,stamp:string){
    const b=this.body
    b.box(x,y,0,width+.046,height+.052,.122,navy)
    for(const s of signs){
      b.panel(x,y,s*.067,width,height,stamp,.92,true,s<0)
      b.box(x+s*(width*.5+.011),y,0,.026,height+.084,.162,steel)
      b.box(x,y+s*height*.5,0,width+.056,.035,.163,iron)
    }
  }
  private pennant(x:number,y:number,z:number,length:number){
    const b=this.body
    const h=length*28/37
    b.box(x,y+h*.5-.395,z,.041,h+.93,.041,ivory)
    b.box(x,y+h+.073,z,.088,.096,.088,brass)
    this.cloth.flag(x,y,z,length,x*.67+y*.57)
  }
  /** Preserve the open view of the harbour until a driver enters the race. */
  poles(p:RoutePoint,race:Race,style:'entry'|'control'|'lanes'|'merge'|SplitWay){
    this.locate(p)
    const b=this.body,entry=style==='entry',cross=!!p.offRoad
    const mako=entry&&race.special?.kind==='mako',light=entry&&race.special?.kind==='eclipse'
    const split=entry&&race.special?.kind==='split'
    const badge=split?'split':light?'eclipse':mako?'mako':race.kind
    const ordinary=entry?badge:cross?'crossControl':'control'
    const cap=light?0xff8167:mako?0x87e3db:entry?0xffb232:cross?0xf56daa:0xdeff5c
    const radius=p.width*.5+(cross?2.54:.785)
    for(const side of signs){
      const lane=side<0?'gravel':'tarmac'
      const arm=style==='lanes'||style==='merge'?lane:style==='gravel'||style==='tarmac'?style:undefined
      const print=style==='merge'?'merge':arm??ordinary
      const x=side*radius,y=b.ground(x)
      const tint=arm?branch[arm]:split?branch[lane]:cap
      const h=mako?6.32:cross?5.12:arm?4.73:entry?4.07:3.85
      const w=mako?1.27:cross?.946:arm?1.031:entry?.909:.753
      const base=y+(cross?1.13:.909)
      this.transponder(x,y,side)
      b.box(x,y+h*.5+.55,0,.109,h+1,.108,steel)
      this.board(x,base+.5*h,w,h,print)
      b.box(x,base+h+.146,0,w+.124,.23,.265,navy)
      b.box(x,base+h+.137,.151,w*.88,.123,.062,tint,1.56)
      b.box(x,base+h+.137,-.151,w*.88,.123,.062,arm?tint:ivory,1.36)
      b.box(x,base+h+.29,0,w+.166,.052,.364,steel)
      if(entry){
        b.box(x,y+.851,0,.759,.104,.492,iron)
        this.pennant(x,base+h+.536,0,1.446)
      }
    }
    return this.release()
  }
  /** One-way plates. Leave the zinc runners exposed at the back so the
   * driver never sees a reflected arrow after passing the sign. */
  private plate(x:number,y:number,width:number,height:number,stamp:string){
    const b=this.body
    b.box(x,y,0,width+.053,height+.056,.136,iron)
    b.panel(x,y,.081,width,height,stamp,.965)
    for(const d of signs){
      b.box(x,y+d*height*.503,0,width+.078,.046,.183,steel)
      b.box(x,y+d*height*.295,-.095,width-.131,.071,.075,steel)
      b.box(x+d*width*.5,y,0,.033,height+.064,.181,navy)
    }
  }
  /** A hairpin precedes the straight overlooking Brændesgård. Place the
   * first sign after the turn, where both lanes are in the windscreen.
   * All three installations share the timing hardware's metal draw. */
  junction(plan:SplitPlan){
    const {fork,tarmac:{line}}=plan
    const b=this.body,p=sample(line,fork-200)
    this.locate(p)
    const span=p.width*.5+.817
    const base=Math.max(b.ground(0),b.ground(-span),b.ground(span))
    const bottom=base+5.05,top=bottom+2.123
    for(const d of signs){
      const x=d*span,y=b.ground(x)
      b.box(x,y+.088,0,.761,.328,.87,rubber)
      b.box(x,y+.257,0,.725,.061,.814,steel)
      for(const s of signs)b.box(x,(y+top)*.5,s*.257,.121,top-y,.108,steel)
      for(let j=0;j<7;j++){
        const a=y+(top-y)*j/7,h=y+(top-y)*(j+1)/7
        const z=j%2?.255:-.255
        b.rod([x,a,z],[x,h,-z],.052,iron)
        b.box(x,h,0,.146,.069,.618,iron)
      }
      const tint=d<0?branch.gravel:branch.tarmac
      b.box(x,y+1.397,.326,.137,2.1,.053,tint,.8)
      b.rod([x,bottom-.683,-.251],[x-d*1.529,bottom,-.251],.095,iron)
      b.box(0,d<0?bottom:top,-.245,2*span,.137,.201,steel)
      for(const inset of [.19,.81])b.box(inset*x,(top+bottom)*.5,-.172,.092,top-bottom,.096,iron)
      this.plate(d*(span-.035)*.5,(top+bottom)*.5,span-.261,top-bottom,d<0?'gravelRoad':'tarmacRoad')
    }
    for(const d of signs)b.box(d*.636,bottom-.382,-.172,.063,.831,.101,iron)
    this.plate(0,bottom-.487,1.825,.877,'fork200')
    // The advance pair and the square turn markers stand fully on the
    // verge. The left square sits on the island between the branches.
    for(const advance of [true,false]){
      const q=sample(line,fork+(advance?-120.4:16))
      this.locate(q)
      const w=advance?3.77:2.252,h=advance?1.596:2.252
      for(const d of signs){
        const way=d<0?'gravel':'tarmac'
        const x=d*(q.width*.5+.563+w*.5),reach=.278*w
        const y=Math.max(b.ground(x-reach),b.ground(x+reach))+(advance?2.97:2.316)
        for(const s of signs){
          const foot=x+s*reach,t=b.ground(foot)
          b.box(foot,t+.095,0,.476,.246,.578,rubber)
          b.box(foot,t+.239,0,.33,.079,.369,steel)
          b.box(foot,(y+t)*.5+h*.155,-.161,.089,y-t+h*.36,.087,steel)
          b.box(foot,t+.645,-.161,.14,.53,.106,navy)
          b.box(foot,t+.645,-.1,.104,.455,.025,branch[way],.88)
          b.box(foot,y-.295*h,-.217,.108,.122,.089,brass)
        }
        this.plate(x,y,w,h,way+(advance?'Road':'Arrow'))
        if(advance){
          const label=y-h*.5-.504
          b.box(x,label,-.155,2*reach+.112,.113,.126,iron)
          this.plate(x,label,1.747,.864,'fork120')
        }
      }
    }
    return this.release()
  }
  private lightBar(x:number,y:number,z:number){
    const b=this.body
    b.box(x,y,z,1.921,.736,.408,navy)
    b.box(x,y+.405,z,1.995,.081,.693,iron)
    b.box(x,y-.385,z,1.943,.054,.462,steel)
    for(let i=0;i<3;i++){
      const centre=x+(i-1)*.612
      b.disc(centre,y,z+.218,.295,steel)
      b.disc(centre,y,z+.23,.269,rubber)
      this.lamps.push({first:this.bulbs.xyz.length/3,step:i+1})
      this.bulbs.disc(centre,y,z+.244,.222,white)
      b.box(centre,y+.292,z+.288,.586,.049,.366,rubber)
    }
  }
  private tower(x:number,y:number,side:number,top:number,style:Bridge){
    const b=this.body
    this.transponder(x,y,side)
    const r=.306
    for(const u of signs)for(const d of signs){
      b.box(x+r*u,(top+y)*.5,d*.326,.08,top-y,.08,steel)
      b.box(x+r*u,y+.086,d*.341,.214,.218,.221,iron)
      b.box(x+r*u,y+.248,d*.341,.113,.223,.118,brass)
    }
    for(let i=0;i<=7;i++){
      const z=side*r,t=y+(top-y)*i/7
      b.box(x,t,0,.738,.064,.717,i===0?navy:iron)
      if(i){
        const prev=t-(top-y)/7
        const d=i%2?r:-r
        for(const dir of signs)b.rod([x+dir*r,prev,d],[x+dir*r,t,-d],.051,steel)
        if(i>4||i===1){
          b.rod([x-r,prev,z],[x+r,t,z],.05,steel)
          b.rod([x-r,t,z],[x+r,prev,z],.05,steel)
        }
      }
    }
    const bh=Math.min(3.43,top-y-2.81),mid=y+.89+bh*.5
    b.box(x,mid,0,.808,bh+.082,.747,navy)
    for(const d of signs){
      b.panel(x,mid,.381*d,.753,bh,style==='start'?'post':'timing',.85,true,d<0)
      b.box(x+d*.408,mid,0,.049,bh+.06,.818,steel)
      b.box(x+d*.351,top-.12,0,.144,.483,.838,brass)
      b.box(x,mid+d*(bh*.5+.074),0,.831,.096,.774,red,.31)
    }
    this.pennant(x,top+.318,0,1.98)
  }
  private arch(p:RoutePoint,style:Bridge){
    this.locate(p)
    const b=this.body,r=p.width*.5+(p.offRoad?1.2:.81)
    const top=Math.max(b.ground(0),b.ground(-r),b.ground(r))+(p.offRoad?8.295:7.18)
    const size=p.offRoad?2.367:1.689
    const signY=top-size*.5-.131
    const wide=r*2+.92
    for(const d of signs){
      this.tower(d*r,b.ground(d*r),d,top,style)
      for(const h of [top-.055,top-size-.168]){
        b.box(0,h,d*.338,wide,.095,.102,steel)
      }
      b.box(0,top-.068,d*.429,wide+.109,.099,.085,ivory)
      b.box(0,top-size-.213,d*.429,wide+.109,.069,.083,steel)
    }
    const n=Math.ceil(wide/1.16)
    for(let i=0;i<n;i++){
      const x=-wide*.5+wide*i/n,t=-wide*.5+wide*(i+1)/n
      b.rod([x,top-size-.181,-.328],[t,top-size-.181,.328],.051,steel)
      b.rod([x,top-.081,.328],[t,top-.081,-.328],.049,steel)
      b.box(x,signY,0,.048,size,.703,iron)
    }
    b.box(0,signY,0,wide,size,.799,navy)
    const title=style==='start'?'START':style==='lap'?'BORNHOLM':'FINISH'
    b.panel(0,signY,.413,wide,size,title,.786)
    b.panel(0,signY,-.413,wide,size,style==='lap'?'BORNHOLM':title,.661,false,true)
    for(const side of signs){
      const lightX=side*(r-1.625)
      if(style==='start'){
        for(const q of signs)b.box(lightX+q*.638,top-size-.403,0,.072,.426,.076,steel)
        this.lightBar(lightX,top-size-.757,.014)
      }
      for(const dx of [.352,.791]){
        const x=side*r*dx
        b.rod([x,top-.04,.351],[x,top+.264,.847],.068,iron)
        b.box(x,top+.252,.842,.671,.283,.292,navy)
        b.box(x,top+.224,1.002,.57,.194,.038,0xffd19a,2.38)
        b.box(x,top+.404,.877,.723,.049,.44,steel)
        b.box(x,top-size-.253,0,.825,.08,.28,0xffe6c1,1.458)
      }
    }
  }
  /** All start box brackets and the transverse stripe lie on the same
   * triangles the tyres use. No billboard or glow over the asphalt. */
  private stripe(x:number,z:number,width:number,length:number,tint:number){
    const b=this.paint
    const n=Math.ceil(width/.519),m=Math.ceil(length/.519)
    const corner=(u:number,v:number):Point=>[u,b.ground(u,v)+.014,v]
    for(let i=0;i<n;i++)for(let j=0;j<m;j++){
      const l=x+width*(i/n-.5),r=l+width/n,d=z+length*(j/m-.5),k=d+length/m
      b.face(corner(l,d),corner(r,d),corner(r,k),corner(l,k),tint,.125)
    }
  }
  private line(p:RoutePoint,style:Bridge){
    this.paint.at(p)
    const width=p.width-.655
    if(style==='start'){
      this.stripe(0,0,width,.231,ivory)
      this.stripe(0,-.249,width,.058,ivory)
    }else{
      const n=Math.round(width/.534)
      for(let i=0;i<n;i++)for(let j=0;j<2;j++){
        this.stripe(width*((i+.5)/n-.5),(.5-j)*.46,width/n,.46,(i+j)%2===0?ivory:rubber)
      }
      for(const d of signs)this.stripe(0,d*.539,width,.109,ivory)
    }
  }
  private advert(p:RoutePoint,dir:number,mark:number,mast:boolean){
    const b=this.body.at(p)
    this.cloth.at(p)
    const x=(p.width*.5+.715)*dir
    const w=3.48
    const y0=b.ground(x,-w*.5),y1=b.ground(x,w*.5)
    if(Math.abs(y0-y1)>.48)return
    for(const z of [-w*.5,0,w*.5]){
      const q=b.world(x,z)
      if(this.terrain.shoulder(q.x,q.z)<.376||this.solid.at(q.x,q.z,.344))return
    }
    const front=x-dir*.139
    const top=Math.max(y0,y1)+.957
    const back=x+dir*.119
    for(const s of signs){
      const z=s*(w*.5-.111),y=b.ground(x,z)
      b.box(x,y+.04,z,.503,.202,.377,rubber)
      b.box(x,(top+y)*.5,z,.059,top-y,.051,steel)
      b.rod([x,top-.11,z],[x+dir*.278,y+.072,z],.037,steel)
      b.box(x,top-.166,z,.081,.159,.079,brass)
    }
    if(mast){
      const z=-w*.5+.11
      b.box(x+dir*.091,top+1.63,z,.06,3.54,.065,ivory)
      b.box(x+dir*.091,top+.22,z,.115,.084,.093,iron)
      this.pennant(x+dir*.091,top+3.09,z,1.356)
    }
    b.box(x,top-.018,0,.276,.077,w+.011,steel)
    b.box(x,top-.421,0,.21,.796,w,navy)
    b.box(x,top-.836,0,.287,.047,w+.021,iron)
    const z=-dir*w*.5
    b.face([front,top-.805,z],[front,top-.805,-z],[front,top-.049,-z],[front,top-.049,z],white,.419,'ad'+mark)
    b.face([back,top-.805,-z],[back,top-.805,z],[back,top-.049,z],[back,top-.049,-z],white,.224,'ad'+mark)
  }
  portal(race:Race,p:RoutePoint,style:Bridge,paintOnly=false){
    if(paintOnly){this.line(p,style);return this.release()}
    this.arch(p,style);this.line(p,style)
    if(style==='start'){
      for(let i=0;i<race.field;i++){
        const s=3+(race.field-i-1)*gridSpacing(race)
        const offset=(i%2===0?-1:1)*(race.field===1?0:race.field===2?1.95:1.75)
        this.paint.at(sample(race.line,s,offset))
        this.stripe(0,-2.548,2.514,.111,ivory)
        for(const sign of signs){
          this.stripe(sign*1.202,-2.066,.109,.851,ivory)
          this.stripe(sign*1.202,2.193,.109,.397,ivory)
        }
      }
    }
    if(p.offRoad){
      for(const s of [p.s-6,p.s-17]){
        const q=sample(race.line,s)
        if(q.offRoad)for(const d of signs)this.advert(q,d,d>0?1:0,s<p.s-10)
      }
    }else{
      const grid=style==='start',end=grid?p.s+18:race.length
      const count=grid?Math.ceil(end/5.83):9
      for(let j=0;j<count;j++){
        const s=grid?1.419+j*5.83:p.s-3.63-j*5.81
        if(s<0||s>race.length||Math.abs(s-p.s)<3.15)continue
        const q=sample(race.line,s)
        if(Math.abs(angle(sample(race.line,s+2).heading-sample(race.line,s-2).heading))>.12)continue
        for(const dir of signs){
          const m=(j+(dir===1?4:0)+race.id.length)%9
          this.advert(q,dir,m,j%4===0&&Math.abs(s-p.s)>8)
        }
      }
    }
    return this.release()
  }
  braking(road:Pick<Race,'line'>,bend:Bend){
    for(const d of [100,50]){
      const p=sample(road.line,bend.s-d)
      if(p.offRoad)continue
      this.locate(p)
      const b=this.body,side=-Math.sign(bend.direction)
      const x=side*(p.width*.5+.821),q=b.world(x,0),y=b.ground(x)
      if(this.terrain.shoulder(q.x,q.z)<.64||this.solid.at(q.x,q.z,.414))continue
      b.box(x,y+.08,0,.72,.24,.591,rubber)
      b.box(x,y+.763,0,.086,1.439,.075,steel)
      b.box(x,y+1.428,0,1.079,1.339,.156,navy)
      b.panel(x,y+1.428,.084,1.025,1.281,(bend.direction>0?'right':'left')+d,.793)
    }
    return this.release()
  }
}

function warnings(road:Pick<Race,'line'|'length'|'gates'>,start:number,plan?:SplitPlan){
  const profile=pacePlan(road.line)
  // The fast arm has a shallow but very slow corner along Neksøvej.
  // Never announce an unchosen turn over the two-way fork boards.
  return 'bends' in profile?profile.bends.filter((b,i,list)=>
    b.s>start+131&&b.s<road.length-45&&(!i||b.s-list[i-1].s>103)&&
    (plan?b.angle>.72&&b.speed<21&&Math.abs(b.s-plan.fork)>20:b.angle>1.04&&b.speed<20)&&
    !road.gates.some(g=>Math.abs(g.s-b.s+100)<11||Math.abs(g.s-b.s+50)<11)):[]
}

/** Keep each station in its own world position while it is visible,
 * including the previous control in the rear view. A pooled flag jumping
 * from the last gate to the next produces a long temporal reprojection. */
export class RaceDay {
  readonly group=new T.Group()
  private sites=new Map<string,Site>()
  private stock=new Stock()
  private frame=0
  private lastRace?:Race
  private bends:Bend[]=[]
  private gravelBends:Bend[]=[]
  private obstacles!:Obstacles
  constructor(private island:Island){this.group.name='Rundt • temporary course'}
  private show(key:string,create:(works:Works)=>Site,elapsed=0){
    let cell=this.sites.get(key)
    if(!cell){
      cell=create(new Works(this.stock,this.island,this.obstacles))
      cell.root.name=key
      this.sites.set(key,cell);this.group.add(cell.root)
    }
    cell.frame=this.frame;cell.root.visible=true;cell.lights(elapsed)
  }
  update(drive:Drive,review?:Review,photo=false){
    this.frame++
    this.obstacles=drive.obstacles
    const race=drive.session,car=review?.car??drive.car
    if(!race){
      const dirt=drive.crossring
      if(!drive.trial&&distSq(car,dirt.marker)<358**2){
        this.show('crossring/entry',works=>works.poles({...dirt.marker,width:15},dirt,'entry'))
      }
      const flight=drive.exhibition
      if(!drive.trial&&distSq(car,flight.marker)<358**2){
        // Stand outside the runway edges, clear of the 400 m practice sprint.
        this.show('mako/entry',works=>works.poles({...sample(flight.line,0,-9),width:46},flight,'entry'))
      }
      for(const event of drive.starts)if(distSq(car,event.marker)<358**2){
        this.show(event.id+'/entry',works=>works.poles(event.marker,event,'entry'))
      }
    }else{
      const event=race.event,next=review?.next??race.player.next,t=review?.elapsed??race.elapsed
      const {id,gates,line,field}=event
      const start=3+(field-1)*gridSpacing(event)+(field<4?12.42:6.96)
      const split=race.split??(event.special?.kind==='split'?event.special.plan:undefined)
      const active=next===0||(next===1&&t<24)
      if(active&&distSq(car,event.marker)<(start+254)**2){
        this.show(id+'/launch/'+field,works=>{
          const arch=sample(line,start)
          // Keep the near support clear of the driver's view of runway 29.
          if(event.special?.kind==='mako')arch.width=13.8
          return works.portal(event,arch,'start')
        },t)
      }
      if(split){
        const {first,shared}=split
        if(distSq(car,gates[first-1])<448**2)this.show(id+'/fork',works=>works.junction(split))
        // Two real controls share each race index. Stream by physical
        // distance so neither set vanishes on a choice or a replay cut.
        for(const arm of arms)for(let j=first;j<shared;j++){
          const point=split[arm].gates[j]
          if(distSq(car,point)>(j<next?237:398)**2)continue
          this.show(id+'/control/'+j+'/'+arm,works=>works.poles(point,event,arm))
        }
      }
      // The grid, common legs and finish use one physical reference.
      // In particular, keep the finish adverts on the last 50 m of road.
      for(let j=Math.max(0,next-1);j<Math.min(gates.length,next+2);j++){
        if(split&&j>=split.first&&j<split.shared)continue
        const point=gates[j]
        if(distSq(car,point)>(j<next?237:398)**2)continue
        const lap=Math.abs(point.s-point.lap*event.lapLength)<.001
        if(point.finish||lap){
          if(!active||distSq(point,event.marker)>70**2){
            const edge=!!(photo&&point.finish&&stripeOnly(point,car))
            this.show(id+'/line/'+j+(edge?'/edge':''),works=>works.portal(event,point,point.finish?'finish':'lap',edge))
          }
        }else{
          const style=split&&j===split.first-1?'lanes':split&&j===split.shared?'merge':'control'
          this.show(id+'/control/'+j,works=>works.poles(point,event,style))
        }
      }
      if(event!==this.lastRace){
        this.lastRace=event
        this.bends=warnings(event,start,split)
        this.gravelBends=split?warnings(split.gravel,start,split):[]
      }
      const gravel=split&&next>=split.first&&next<split.shared&&(review?review.player?.way:race.player.way)==='gravel'
      const road=gravel?split.gravel:event
      const from=road.gates[next-1]?.s??0,to=road.gates[next]?.s??road.length
      for(const bend of gravel?this.gravelBends:this.bends){
        if(bend.s<from-69||bend.s>to+185)continue
        if(distSq(car,sample(road.line,bend.s))>426**2)continue
        const arm=gravel&&bend.s>split.fork?'gravel/':''
        this.show(id+'/warning/'+arm+bend.s,works=>works.braking(road,bend))
      }
    }
    for(const [key,cell] of this.sites){
      if(cell.frame===this.frame)continue
      cell.root.visible=false
      if(this.sites.size>14&&this.frame-cell.frame>18){cell.dispose();this.sites.delete(key)}
    }
  }
}
