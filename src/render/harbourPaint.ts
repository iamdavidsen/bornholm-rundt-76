import * as T from 'three/webgpu'
import type {Island} from '../world/terrain'
import type {Port} from '../world/harbours'
import {dockPoint} from '../world/harbours'
import {architectureSize as dimensions} from './architecture'
import {random,TAU} from '../math'

const yellow=0xc99743, bone=0xf5ebd6, rubber=0x181a1d
type P=[number,number]

/** Painted lines, expansion joints and faint arcs of old rubber. Sample the
 * actual triangles, including on the part of each approach that drops away
 * to the quay. Transparent, with no second coplanar shadow-casting surface. */
class Decals{
  private readonly xyz:number[]=[]
  private readonly colour:number[]=[]
  private readonly index:number[]=[]
  private readonly tint=new T.Color()
  private readonly rand=random(196330)
  constructor(private readonly island:Island){}
  private vertex(x:number,z:number,alpha:number){
    this.xyz.push(x,this.island.height(x,z)+.017,z)
    this.colour.push(this.tint.r,this.tint.g,this.tint.b,alpha)
  }
  path(points:P[],width:number,c:number,opacity:number,wear=.16){
    this.tint.setHex(c)
    for(let i=0;i<points.length;i++){
      const [x,z]=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)]
      const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.max(1.e-6,Math.hypot(dx,dz))
      const weight=1-this.rand()*wear
      const u=-dz*width*.5/length*weight,v=dx*width*.5/length*weight
      const k=this.xyz.length/3,amount=opacity*weight
      if(i)this.index.push(k-2,k-1,k,k-1,k+1,k)
      this.vertex(x-u,z-v,amount)
      this.vertex(x+u,z+v,amount)
    }
  }
  stripe(x:number,z:number,a:number,b:number,w=.129,col=bone,alpha=.72){
    const n=Math.max(1,Math.ceil(Math.hypot(x-a,z-b)/1.07))
    const marks:P[]=[]
    for(let i=0;i<=n;i++)marks.push([x+(a-x)*i/n,z+(b-z)*i/n])
    this.path(marks,w,col,alpha)
  }
  mark(x:number,z:number,digit:number){
    const strokes=[
      [[.62,-.54],[1.37,.01],[-1.28,.01]],
      [[.93,-.62],[1.37,-.31],[1.37,.3],[.99,.64],[.58,.63],[-1.23,-.59],[-1.23,.69]],
      [[1.37,-.59],[1.37,.62],[.15,-.013],[.12,.311],[-.32,.68],[-.96,.68],[-1.28,.34],[-1.28,-.38],[-.82,-.67]],
      [[1.37,.18],[-.49,-.693],[-.49,.72]],
    ]
    const stroke=strokes[digit-1] as P[]
    this.path(stroke.map(([u,v])=>[x+u,z+v]),.241,bone,.78)
    if(digit===4)this.stripe(x+.487,z+.32,x-1.28,z+.32,.227,bone,.78)
  }
  lane(x:number,z:number){
    this.stripe(x+2,z,x-1.93,z,.258)
    for(const s of [-1,1])this.stripe(x-1.8,z,x-.18,z+s*.687,.23)
  }
  yard(){
    // The marshal lanes align with the individual numbers on the gantry.
    const z=5705.73
    for(let i=0;i<=4;i++){
      const v=z+(i-2)*3.49
      this.stripe(595,v,568,v,.125,i%4?bone:yellow,.76)
      for(let j=0;j<4;j++)this.stripe(567-5.73*j,v,564-5.73*j,v,.139,bone,.57)
      this.stripe(544.62,v,516,v,.127,i%4?bone:yellow,.72)
      if(i===4)continue
      this.mark(577,v+1.745,4-i)
      this.mark(523.5,v+1.745,4-i)
      this.lane(586,v+1.745);this.lane(534,v+1.745)
    }
    this.stripe(570.31,z-6.98,570.31,z+6.98,.193)
    this.stripe(516,z-6.98,516,z+6.98,.196)
    // Freight loading bays run crosswise to the ferry traffic.
    for(const s of [-1,1]){
      const lead=z+25.8*s
      this.stripe(513,lead,573,lead,.137,yellow,.66)
      this.stripe(513,lead-s*8.6,573,lead-s*8.6,.137,yellow,.67)
      for(let j=0;j<=16;j++){
        const a=513+j*3.75
        this.stripe(a,lead,a+.003,lead-s*8.6,.127,bone,.63)
        if(j>0&&j<15)continue
        for(let t=0;t<6;t++)this.stripe(a,lead-s*(t*1.24+.12),a+3.75,lead-s*(t*1.24+2.274),.16,yellow,.66)
      }
      this.stripe(572,lead+3.58*s,515,lead+3.58*s,.11,rubber,.47)
      for(let i=0;i<8;i++){
        const u=576-i*10
        this.stripe(u,z-28,u-.1,z+28,.069,rubber,.28)
      }
    }
    // Tyre marks build up on top of a few older scuffs.
    for(let i=0;i<17;i++){
      const cx=516+this.rand()*48,cz=z-13+this.rand()*27
      const r=4.4+this.rand()*11,a=this.rand()*TAU,h=.96+this.rand()*2.49
      for(const wheel of [-1,1]){
        const marks:P[]=[]
        for(let j=0;j<=32;j++){
          const angle=a+h*j/32,k=r+wheel*.805+.256*Math.sin(2*angle)
          marks.push([cx+k*Math.cos(angle),cz+k*Math.sin(angle)])
        }
        this.path(marks,.229,rubber,.087+.12*this.rand(),.37)
      }
    }
    for(const [x,v,angle] of [[566,5654,.1],[599,5675,1.52],[495,5746,1.59]]){
      const a=Math.sin(angle),b=Math.cos(angle)
      for(let j=-2;j<=2;j++){
        const u=j*3.2
        this.stripe(x+u*b,v-u*a,x+u*b+a*5.69,v-u*a+b*5.69,.13,bone,.62)
      }
      this.stripe(x-6.4*b,v+6.4*a,x+6.4*b,v-6.4*a,.12,bone,.72)
    }
  }
  contact(p:Port){
    for(const a of p.ashore){
      const car=a.name==='lastvogn'||a.name==='varevogn'
      if(!car&&a.name!=='jolle'&&a.name!=='gods'&&a.name!=='sildekasser')continue
      const [w,d]=dimensions[a.name]
      const c=Math.cos(a.yaw??0),s=Math.sin(a.yaw??0)
      const n=car?12:6
      const base=this.xyz.length/3
      this.tint.setHex(0x121418)
      for(let i=0;i<=n;i++)for(let j=0;j<=n;j++){
        const u=i/n*2-1,v=j/n*2-1
        const dx=u*(w*.5*(a.scale??1)+.52),dz=v*(d*.5*(a.scale??1)+.55)
        const alpha=1/(1+(u/.69)**6+(v/.75)**8)
        this.vertex(a.x+dx*c+dz*s,a.z-dx*s+dz*c,alpha*(car?.826:.59))
        const k=base+i*(n+1)+j
        if(i<n&&j<n)this.index.push(k,k+1,k+n+1,k+1,k+n+2,k+n+1)
      }
    }
  }
  dock(p:Port){
    for(const a of p.works){
      const pier=a.style==='berth'
      if(!pier&&a.style!=='wharf')continue
      for(const s of pier?[-1,1]:[1]){
        const offset=pier?s*(a.width*.5-1.66):-3.01
        for(let i=2;i<a.length-2;i+=5.76){
          const q=dockPoint(a,i,offset),r=dockPoint(a,i+3.27,offset)
          this.stripe(q.x,q.z,r.x,r.z,.12,yellow,.82)
        }
      }
    }
  }
  build(){
    const geo=new T.BufferGeometry()
    geo.setIndex(this.index)
    geo.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.colour,4))
    geo.computeVertexNormals()
    return geo
  }
}
export function paint(p:Port,island:Island){
  const marks=new Decals(island)
  if(p.works.some(d=>d.style==='berth'))marks.yard()
  marks.contact(p)
  marks.dock(p)
  return marks.build()
}
