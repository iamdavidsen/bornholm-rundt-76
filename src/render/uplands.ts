import * as T from 'three/webgpu'
import {attribute,mix,normalMap,smoothstep,texture,uniform,vec2,vec3,uv} from 'three/tsl'
import {clamp,ease,mix as lerp,random} from '../math'
import {walk,type Uplands} from '../world/uplands'
import {map} from './maps'
import {granite} from './granite'

type P=T.Vector3
type Site={x:number,y:number,z:number,yaw:number}
const up=new T.Vector3(0,1,0),east=new T.Vector3(1,0,0)
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const delta=(a:P,d:P,s=1)=>a.clone().addScaledVector(d,s)
function frame(p:Site,angle=0){
  const c=Math.cos(p.yaw+angle),s=Math.sin(p.yaw+angle)
  return (u:number,y:number,w:number)=>v(p.x+c*u+s*w,p.y+y,p.z-s*u+c*w)
}
const block=1,board=.68,paint=.25,metal=-.29,glass=-.94
const iron=0x5f686a,galvanized=0x98a09c,bar=0x41494b,silver=0xc0c0ab
const cut=0xb1a699,ash=0x867c6f,cream=0xeeddb7,red=0x9e3e28,dark=0x302a21
const colour=new T.Color()

/** UVs follow the length of the actual planks and facets. A signed value
 * separates the materials, so a whole building can use a single draw. */
class Stamp {
  private data:number[]=[]
  private index:number[]=[]
  private a=v(0,0,0)
  private b=v(0,0,0)
  private rnd=random(1861)
  constructor(readonly close:boolean){}
  face(a:P,b:P,c:P,d:P,rgb:number,kind=board,shade=1){
    const i=this.data.length/12
    const n=this.a.subVectors(b,a).cross(this.b.subVectors(c,a)).normalize()
    const {x:nx,y:ny,z:nz}=n
    const {r,g,b:blue}=colour.setHex(rgb).multiplyScalar(shade*(.91+.09*ny))
    const u=this.rnd(),w=this.rnd()
    const l=a.distanceTo(b),h=a.distanceTo(d)
    this.data.push(
      a.x,a.y,a.z,nx,ny,nz,u,w,r,g,blue,kind,
      b.x,b.y,b.z,nx,ny,nz,u+l,w,r,g,blue,kind,
      c.x,c.y,c.z,nx,ny,nz,u+l,w+h,r,g,blue,kind)
    this.index.push(i,i+1,i+2)
    if(d!==c){
      this.data.push(d.x,d.y,d.z,nx,ny,nz,u,w+h,r,g,blue,kind)
      this.index.push(i,i+2,i+3)
    }
  }
  beam(a:P,b:P,h:number,z:number,col:number,kind=board,axis=up){
    const x=b.clone().sub(a).normalize()
    const w=x.clone().cross(Math.abs(x.dot(axis))>.999?east:axis).normalize()
    const y=w.clone().cross(x).multiplyScalar(h*.5)
    w.multiplyScalar(z*.5)
    const p0=a.clone().sub(y).add(w),p1=a.clone().add(y).add(w)
    const q0=b.clone().sub(y).add(w),q1=b.clone().add(y).add(w)
    w.multiplyScalar(2)
    const p2=p1.clone().sub(w),p3=p0.clone().sub(w)
    const q2=q1.clone().sub(w),q3=q0.clone().sub(w)
    this.face(p0,q0,q1,p1,col,kind)
    this.face(p1,q1,q2,p2,col,kind)
    this.face(p2,q2,q3,p3,col,kind)
    this.face(p3,q3,q0,p0,col,kind)
    this.face(p3,p0,p1,p2,col,kind,.78)
    this.face(q0,q3,q2,q1,col,kind,.78)
  }
  bake(){
    const geo=new T.BufferGeometry()
    const data=new T.InterleavedBuffer(new Float32Array(this.data),12)
    const attr=(name:string,size:number,start:number)=>geo.setAttribute(name,new T.InterleavedBufferAttribute(data,size,start))
    attr('position',3,0);attr('normal',3,3);attr('uv',2,6);attr('ink',3,8);attr('grain',1,11)
    geo.setIndex(this.index)
    geo.computeBoundingSphere()
    return geo
  }
}

/** Granite, weathered timber, enamel and galvanised iron use the same
 * mineral and weather maps as the rest of the island. */
async function finishes(){
  const [stone,rock,grain,weather]=await Promise.all([map('outcrop',8),map('gneiss',8),map('beechGrain'),map('weather')])
  const m=new T.MeshStandardNodeMaterial()
  m.name='Almindingen · stone, timber and zinc'
  const k=attribute('grain','float'),ink=attribute('ink','vec3')
  const rockAmount=smoothstep(.72,.96,k)
  const grainAmount=smoothstep(.35,.65,k).mul(rockAmount.oneMinus())
  const coords=uv().div(3.47)
  const timber=texture(grain,uv().mul(vec2(.26,2.77)))
  const textureStone=texture(stone,coords).rgb
  const pitting=texture(rock,coords)
  const shade=texture(weather,uv().mul(vec2(.81,.52))).b
  const ironAmount=smoothstep(.12,.28,k.negate())
  const windowAmount=smoothstep(.32,.89,k.negate())
  const aged=ink.mul(shade.mul(.52).add(.754)).mul(timber.g.sub(.5).mul(grainAmount).mul(1.38).add(1))
  m.colorNode=mix(aged,aged.mul(textureStone.mul(3.72).add(.29)),rockAmount)
  m.roughnessNode=mix(shade.mul(.15).add(.7),shade.mul(.21).add(.32),ironAmount).sub(windowAmount.mul(.28))
  m.metalnessNode=ironAmount.mul(.53).sub(windowAmount.mul(.17))
  const offset=pitting.rg.sub(.5).mul(rockAmount).mul(.81).add(timber.rg.sub(.5).mul(grainAmount).mul(.33))
  m.normalNode=normalMap(vec3(offset.add(.5),1))
  return m
}

type DrawLabel={p:P[],row:number}
function addLabel(list:DrawLabel[],at:ReturnType<typeof frame>,width:number,height:number,y:number,z:number,row:number){
  const x=width*.5,h=height*.5
  list.push({p:[at(-x,y-h,z),at(x,y-h,z),at(x,y+h,z),at(-x,y+h,z)],row})
}
function lettering(plates:DrawLabel[]){
  const c=document.createElement('canvas')
  c.width=1024;c.height=1024
  const ctx=c.getContext('2d')!
  const art=[
    ['#61594a','#eddbaa','F VII','KONGEMINDET','1856'],
    ['#e6d9bb','#762c23','','SKOVKIOSKEN',''],
    ['#204132','#fff4d2','RYTTERKNÆGTEN','Kongemindet',''],
    ['#204132','#fff4d2','ALMINDINGEN','Ekkodalen','']
  ]
  ctx.textAlign='center'
  for(let i=0;i<art.length;i++){
    const [bg,ink,top,body,below]=art[i]
    const y=i*256
    ctx.fillStyle=bg;ctx.fillRect(0,y,1024,256)
    ctx.strokeStyle=ink
    ctx.fillStyle=ink
    ctx.lineWidth=i===0?2:5
    ctx.strokeRect(17,y+14,990,228)
    ctx.font='bold 54px serif'
    ctx.fillText(top,512,y+73)
    ctx.font=i===0?'bold 76px serif':i===1?'bold 120px serif':'bold 116px sans-serif'
    ctx.fillText(body,512,y+(i>=2?205:160),920)
    ctx.font='bold 42px serif'
    ctx.fillText(below,512,y+214)
  }
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
  const mesh=new T.BufferGeometry(),pos:number[]=[],tex:number[]=[],index:number[]=[]
  for(const {p,row} of plates){
    const s=1-row*.25-.002,t=s-.246,j=pos.length/3
    for(const pt of p)pos.push(pt.x,pt.y,pt.z)
    tex.push(.002,t,.998,t,.998,s,.002,s)
    index.push(j,j+1,j+2,j,j+2,j+3)
  }
  mesh.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  mesh.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
  mesh.setIndex(index);mesh.computeVertexNormals()
  return new T.Mesh(mesh,new T.MeshStandardMaterial({name:'Kongemindet · hand lettered signs',map,roughness:.7}))
}

/** The late-nineteenth-century form of Kongemindet, with a square
 * rough-hewn shaft 12.6 m high, topped by a 9 m iron frame. */
function monument(b:Stamp,base:Site,labels:DrawLabel[]){
  const at=frame(base,Math.PI)
  const slab=(y:number,h:number,w:number,col:number,k=block)=>{
    b.beam(at(-w*.5,y,0),at(w*.5,y,0),h,w,col,k)
  }
  slab(6.11,12.31,5.02,b.close?0x453e37:0x958a79)
  slab(.19,.89,5.67,ash)
  slab(.74,.24,5.53,cut)
  slab(3.13,.19,5.54,ash)
  slab(3.264,.115,5.47,cut)
  slab(11.57,.14,5.43,ash)
  slab(11.87,.46,5.68,cut)
  slab(12.15,.12,5.89,ash)
  slab(12.33,.27,6.12,cut)
  slab(12.54,.18,6.23,ash)
  slab(12.67,.09,6.11,bar,metal)
  slab(12.77,.16,3.8,bar,metal)

  const colours=[0xafa494,0x939393,0xab9b8a,0x948778,0xb7b0a5,0xa4998b,0x888684,0x907566]
  const rnd=random(1856)
  for(let f=0;f<4;f++){
    const p=frame(base,Math.PI+f*Math.PI/2)
    if(b.close){
      for(let j=0;j<20;j++){
        const a=j<4?.82+j*.55:3.34+(j-4)*.515
        const h=j<4?.544:.511
        const row=j<4?2.688:2.594
        let u=-row
        while(u<row-.01){
          const l=u+.61+rnd()*.81
          const end=l>row-.51?row:l
          const x=u+.006,X=end-.006,y=a+.004,Y=a+h-.003
          const z=row+.033*rnd()
          const col=colours[Math.floor(rnd()*colours.length)]
          const chamfer=.013+.025*rnd()
          const corners=[p(x+chamfer,y+chamfer,z),p(X-chamfer,y+chamfer,z),
            p(X-chamfer,Y-chamfer,z),p(x+chamfer,Y-chamfer,z)]
          const rim=[p(x,y,z-.048),p(X,y,z-.048),p(X,Y,z-.048),p(x,Y,z-.048)]
          b.face(corners[0],corners[1],corners[2],corners[3],col,block)
          for(let k=0;k<4;k++){
            const l=(k+1)%4
            b.face(rim[k],rim[l],corners[l],corners[k],col,block,.66)
          }
          u=end
        }
      }
    }
    const lintel=2.729
    if(f===0){
      b.beam(p(-.67,1.42,lintel),p(.67,1.42,lintel),2.71,.12,dark)
      for(let i=0;i<8;i++){
        const u=(i-3.5)*.136
        b.beam(p(u,.21,2.795),p(u,2.54,2.795),.128,.07,0x3f4b3b)
      }
      for(const wing of [-1,1]){
        for(let j=0;j<6;j++){
          const y=.18+.442*j
          b.beam(p(wing*.76,y,lintel),p(wing*.76,y+.43,lintel),.34,.32,cut,block)
        }
        for(const y of [.64,2.2]){
          b.beam(p(wing*.66,y,2.846),p(wing*.27,y,2.846),.058,.026,bar,metal)
        }
      }
      b.beam(p(-.995,2.819,lintel),p(.995,2.819,lintel),.34,.36,cut,block)
      b.beam(p(-.74,2.55,2.785),p(.74,2.55,2.785),.11,.12,bar,metal)
      b.beam(p(-1,.11,3.05),p(1,.11,3.05),.22,.84,0x9d9589,block)
      b.beam(p(-1.21,.015,3.68),p(1.21,.015,3.68),.15,.53,ash,block)
      b.beam(p(-1.01,4.14,2.648),p(1.01,4.14,2.648),1.26,.19,cut,block)
      if(b.close)addLabel(labels,p,1.8,1.095,4.14,2.753,0)
    }
    for(const y of f%2?[4.65,8.94]:[7.06,10.48]){
      b.beam(p(-.206,y,2.615),p(.206,y,2.615),.76,.112,0x161b1f,glass)
      b.beam(p(-.345,y-.39,2.655),p(.345,y-.39,2.655),.1,.24,ash,block)
      if(b.close){
        for(const side of [-1,1]){
          b.beam(p(side*.247,y-.39,2.675),p(side*.247,y+.39,2.675),.084,.124,ash,block)
        }
        b.beam(p(0,y-.36,2.681),p(0,y+.38,2.681),.023,.022,iron,metal)
        b.beam(p(-.31,y+.4,2.644),p(.31,y+.4,2.644),.116,.16,cut,block)
      }
    }
    // Parapets have three horizontal rails. Iron posts and X-braces
    // are silhouette geometry even in the middle distance.
    for(const [y,x,n] of [[12.64,2.91,7],[21.68,2.46,6]]){
      for(let k=0;k<=n;k++){
        if(b.close||k%2===0)b.beam(p(-x+2*x*k/n,y,x),p(-x+2*x*k/n,y+1.12,x),.054,.054,galvanized,metal)
      }
      for(const lift of b.close?[.15,.53,.81,1.12]:[.42,1.12]){
        b.beam(p(-x,y+lift,x),p(x,y+lift,x),lift===1.12?.068:.035,.053,silver,metal)
      }
    }
    b.beam(p(1.54,12.76,1.54),p(1.54,21.5,1.54),.185,.18,iron,metal)
    b.beam(p(-1.54,20.17,1.54),p(-2.39,21.41,2.39),.104,.106,iron,metal)
    for(let i=0;i<4;i++){
      const lo=12.92+2.107*i,hi=lo+2.102
      b.beam(p(-1.61,hi,1.54),p(1.61,hi,1.54),.135,.121,iron,metal)
      b.beam(p(-1.54,lo,1.54),p(1.54,hi,1.54),.088,.062,galvanized,metal)
      b.beam(p(1.54,lo,1.569),p(-1.54,hi,1.569),.088,.064,galvanized,metal)
      if(b.close)b.beam(p(-.14,(lo+hi)/2,1.618),p(.14,(lo+hi)/2,1.618),.25,.04,iron,metal)
    }
  }
  for(let flight=0;flight<4;flight++){
    const dir=flight%2?1:-1,y=12.92+flight*2.107
    for(const side of [-1,1]){
      const z=dir*.642+.529*side
      b.beam(at(dir*1.25,y,z),at(-dir*1.25,y+2.107,z),.199,.094,bar,metal)
      b.beam(at(dir*1.25,y+.99,z),at(-dir*1.25,y+3.097,z),.068,.064,galvanized,metal)
      if(b.close)for(let k=0;k<6;k++){
        const x=dir*(1.25-.5*k),top=y+2.107*k/5
        b.beam(at(x,top,z),at(x,top+1,z),.042,.042,bar,metal)
      }
    }
    for(let k=1;k<=10;k++){
      const x=dir*(1.25-.25*k),top=y+2.107*k/10
      b.beam(at(x,top,dir*.14),at(x,top,dir*1.16),.063,.255,iron,metal)
    }
    b.beam(at(-dir*1.17,y+2.17,-1.23),at(-dir*1.17,y+2.17,1.23),.088,.64,galvanized,metal)
  }
  slab(21.398,.34,4.98,iron,metal)
  slab(21.602,.106,5.09,galvanized,metal)
  slab(21.709,.114,4.95,0xb89464,board)
  b.beam(at(-2.35,21.68,-2.36),at(-2.35,26,-2.36),.065,.065,galvanized,metal)
}

function kiosk(b:Stamp,base:Site,labels:DrawLabel[]){
  const p=frame(base,Math.PI)
  b.beam(p(-6.19,.103,0),p(6.19,.103,0),.96,5.21,ash,block)
  b.beam(p(-6.18,1.71,0),p(6.18,1.71,0),2.77,5.18,0x762e21)
  const rnd=random(1884)
  for(const side of [-1,1]){
    const trim=side*6.23
    const a=frame(base,side<0?-Math.PI*.5:Math.PI*.5)
    b.face(a(-2.61,3,6.182),a(2.61,3,6.182),a(0,4.87,6.182),a(0,4.87,6.182),red)
    if(b.close)for(let k=-13;k<=13;k++){
      const x=k*.191,y=4.78-.631*Math.abs(x)
      b.beam(a(x,.41,6.192),a(x,y,6.192),.051,.065,0xb14b30)
    }
    for(const z of [-2.57,2.57]){
      b.beam(p(trim,.35,z),p(trim,3.04,z),.17,.23,cream,paint)
    }
    const f=frame(base,side<0?0:Math.PI)
    if(b.close)for(let k=-31;k<=31;k++){
      const x=k*.196
      b.beam(f(x,.39,2.612),f(x,3.08,2.612),.058,.061,rnd()>.44?0xae472d:0x9d3e2e)
    }
    for(const x of [-4.25,-2.16,2.16,4.25]){
      const open=side===1&&Math.abs(x)<3
      const w=open?.955:.753
      b.beam(f(x-w,1.71,2.695),f(x+w,1.71,2.695),1.25,.126,open?0x1d1b14:0x344c50,open?paint:glass)
      for(const wing of [-1,1]){
        b.beam(f(x-w-.05,1.71+wing*.669,2.73),f(x+w+.05,1.71+wing*.669,2.73),.102,.196,cream,paint)
        b.beam(f(x+w*wing,1.08,2.737),f(x+w*wing,2.33,2.737),.098,.131,cream,paint)
      }
      if(!open&&b.close){
        for(const z of [-.36,0,.36]){
          b.beam(f(x+z,1.09,2.779),f(x+z,2.331,2.779),.039,.044,cream,paint)
        }
        for(const y of [1.50,1.923])b.beam(f(x-w,y,2.773),f(x+w,y,2.773),.04,.061,cream,paint)
      }else if(open&&b.close){
        b.beam(f(x-1,1.09,2.967),f(x+1,1.09,2.967),.101,.572,0xcfac76)
        for(let i=0;i<5;i++){
          const u=x-.68+i*.22
          b.beam(f(u,1.15,3.04),f(u,1.432+rnd()*.12,3.04),.123,.133,[0xf4ddae,0xc8572b,0x547251][i%3],paint)
        }
      }
    }
    const hi=f(0,4.942,0),low=f(0,2.9,3.04)
    const n=low.clone().sub(hi).normalize().cross(v(Math.cos(base.yaw),0,-Math.sin(base.yaw))).normalize()
    if(n.y<0)n.negate()
    b.beam(f(-6.65,3.92,1.52),f(6.65,3.92,1.52),.189,3.68,0x9a4930,paint,n)
    b.beam(f(-6.63,2.881,3.04),f(6.63,2.881,3.04),.216,.123,cream,paint)
    b.beam(f(-6.61,2.793,3.134),f(6.61,2.793,3.134),.108,.163,iron,metal)
    b.beam(f(6,2.83,3.13),f(6,2.63,2.8),.13,.14,galvanized,metal)
    b.beam(f(6,.09,2.8),f(6,2.61,2.8),.127,.137,galvanized,metal)
    if(b.close){
      for(let j=0;j<12;j++){
        const t=(j+.5)/12,y=5.061-t*2.045,z=3.046*t
        b.beam(f(-6.64,y,z),f(6.64,y,z),.063,.328,[0xa94927,0xa05033,0xbd5e39][j%3],paint,n)
      }
      for(let j=-38;j<=38;j++){
        const x=j*.172
        b.beam(f(x,5.073,.064),f(x,3.016,3.11),.056,.061,rnd()>.5?0xc57148:0xcb7d55,paint)
      }
    }
    for(const x of [-6.621,6.621])b.beam(f(x,5.005,0),f(x,2.922,3.088),.235,.133,cream,paint)
  }
  b.beam(p(-6.7,5.09,0),p(6.7,5.09,0),.138,.283,0xca7449,paint)
  b.beam(p(-4.37,3.86,-.82),p(-4.37,5.61,-.82),.54,.67,0x99624a,block)
  b.beam(p(-4.79,5.61,-.82),p(-3.94,5.61,-.82),.15,.85,0xa59079,block)
  b.beam(p(-.61,1.239,2.686),p(.61,1.239,2.686),2.13,.14,0x28503b)
  for(const x of [-.651,.651])b.beam(p(x,.13,2.737),p(x,2.4,2.737),.137,.119,cream,paint)
  b.beam(p(-.85,.133,2.977),p(.85,.133,2.977),.22,.671,ash,block)
  b.beam(p(-2.207,2.87,3.187),p(2.207,2.87,3.187),.703,.168,cream,paint)
  if(b.close){
    addLabel(labels,p,4.238,.614,2.87,3.277,1)
    for(let i=-14;i<=14;i++){
      const x=i*.202,tint=i%2?0xa82d19:0xfcdfaa
      b.beam(p(x,2.645,2.71),p(x,2.254,4.17),.04,.203,tint,paint)
      b.beam(p(x,2.242,4.17),p(x,2.109,4.17),.191,.046,tint,paint)
    }
    for(const x of [-2.61,2.61])b.beam(p(x,1.75,2.745),p(x,2.24,4.16),.046,.055,iron,metal)
  }
}

function furnishings(b:Stamp,land:Uplands,labels:DrawLabel[]){
  for(const base of land.benches){
    const p=frame(base),wood=0xb88f62
    for(const side of [-1,1]){
      const x=side*.779
      b.beam(p(x,-.203,-.635),p(x,.778,.182),.116,.134,0x76604a)
      b.beam(p(x,-.203,.635),p(x,.778,-.182),.122,.145,0x917455)
      b.beam(p(x,.352,-.749),p(x,.352,.749),.11,.121,0x7b6143)
      b.beam(p(-1.11,.44,.641*side),p(1.11,.44,.641*side),.08,.23,wood)
    }
    for(const z of [-.279,-.093,.093,.279]){
      b.beam(p(-1.11,.796,z),p(1.11,.796,z),.081,.18,0xd1ae86)
    }
  }
  for(const base of land.seats){
    const p=frame(base)
    for(const x of [-.49,.49])b.beam(p(x,-.119,0),p(x,.34,0),.286,.328,ash,block)
    b.beam(p(-.773,.41,0),p(.773,.41,0),.18,.387,0x996a48)
  }
  for(const base of land.markers){
    const p=frame(base,Math.PI)
    for(const col of [-.82,.82])b.beam(p(col,-.165,0),p(col,2.04,0),.121,.131,0x734636)
    b.beam(p(-1.07,1.449,.102),p(1.07,1.449,.102),.94,.118,0x204132)
    b.beam(p(-1.13,1.97,.048),p(1.13,1.97,.048),.12,.37,0x704536)
    addLabel(labels,p,2.096,.894,1.45,.167,2)
  }
}

/** A single folded outcrop follows the northern wall of Ekkodalen.
 * The dark joints cross multiple shelves, from their moss caps to the scree.
 * All three grids share samples at their common vertices. */
function rift(land:Uplands,step:number){
  const pos:number[]=[],weight:number[]=[],index:number[]=[]
  const {line,island}=land
  const gap=(u:number,w:number)=>1-ease(Math.abs(u-Math.round(u))/w)
  const fold=(u:number)=>Math.abs((u-Math.floor(u))*2-1)
  const rows=40/step,stride=rows+1
  for(let i=0;i<=(line.length-1)*3;i+=step){
    const j=Math.floor(i/3),a=line[j],b=line[Math.min(line.length-1,j+1)],v=i/3-j
    const x=lerp(a.x,b.x,v),wall=lerp(a.face,b.face,v)
    const cut=lerp(a.cut,b.cut,v)
    const conceal=3.06*(1-ease((cut-.11)/.34))
    const base=lerp(a.base,b.base,v),crown=lerp(a.crown,b.crown,v)
    const talus=island.height(x,wall+4.8)-.36
    const joint=x*.093+.026*Math.sin(x*.77)+.37*Math.sin(x*.061)
    const form=Math.sin(x*.32)*.96+.48*Math.sin(x*.49+1.43)+.58*Math.sin(x*.146)
    const fracture=.46*Math.sin(x*.88)+.34*Math.sin(x*1.35)
    for(let k=0;k<=rows;k++){
      const t=k/rows,cliff=clamp((t-.18)/.57,0,1)
      const low=ease(t/.18),high=ease((t-.75)/.25)
      const y=lerp(base,crown,cliff)
      const field=joint-y*.028+.026*Math.cos(y*1.25+x*.55)+.12*Math.sin(y*.19-x*.08)
      const sheet=y*.45+x*.082+.17*Math.sin(x*.27)-.07*Math.cos(y*.68+x*.18)
      const heel=x*.467+y*.131+.087*Math.sin(y*1.23)
      const primary=gap(field,.076)
      const seam=gap(sheet,.094)
      const split=gap(heel,.129)
      const cracks=.84*primary+.46*seam+.2*split
      const plate=.64*fold(field*1.26)+.29*fold(heel)*fold(sheet)+.18*Math.cos(2.4*x-y*.21)
      const erode=plate-cracks+.16*Math.cos(x*3.35+y*.81)
      const rough=low*(1-high)*cut
      const bevel=.47*cliff+.62*ease((cliff-.82)/.18)+.93*ease((cliff-.37-.21*Math.sin(x*.131))/.15)
      const z=wall+4.8*(1-low)-8.7*high+
        rough*(1.1+form*.58+fracture*.28+erode-bevel)
      const lip=cliff*rough*(form*.56+erode*.94+fracture*.13)
      const rise=lerp(lerp(talus,y,low),island.height(x,z)-.39,high)
      const y2=rise+lip-conceal+rough*.13*(1-cliff)*Math.sin(x*.63)
      const n=pos.length/3
      pos.push(x,y2,z)
      const dark=.41*(1-ease(cliff/.18))+.73*cracks
      const rust=.56+.21*Math.sin(x*.42-y*.27)+.14*Math.sin(x*1.53)
      const age=.51+.41*cracks+.71*ease((cliff-.52)/.38)+.58*(1-ease(cliff/.36))+.37*Math.sin(x*.49+y*.14)
      weight.push(clamp(128+plate*41+form*21,30,242),clamp(dark*241,0,227),clamp(rust*251,0,255),clamp(age*255,0,255))
      if(i&&k)index.push(n-stride-1,n-1,n,n-stride-1,n,n-stride)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('joints',new T.Uint8BufferAttribute(weight,4,true))
  geo.setIndex(index);geo.computeVertexNormals();geo.computeBoundingSphere()
  return geo
}

/** Narrow Læså stream and timber walking path. The shallow bed follows
 * the meadow, with rocks and meanders running into the grass at each end. */
async function stream(land:Uplands,trim:T.Material,labels:DrawLabel[]){
  const group=new T.Group(),timber=new Stamp(true)
  const {island,line,valleySign}=land
  const rnd=random(346)
  const at=frame(valleySign)
  for(const x of [-.792,.792])timber.beam(at(x,-.3,0),at(x,1.98,0),.134,.14,0x714336)
  timber.beam(at(-1.07,1.43,.11),at(1.07,1.43,.11),.926,.121,0x204132)
  timber.beam(at(-1.13,1.956,.056),at(1.13,1.956,.056),.125,.36,0x694331)
  addLabel(labels,at,2.095,.886,1.43,.177,3)
  function plank(t:number,side:number){
    const p=walk(t)
    const x=p.x+side
    return v(x,island.height(x,p.z)+.058,p.z)
  }
  for(let n=0;n<124;n++){
    const t=8+n*.183
    const width=1.04+.061*rnd()
    timber.beam(plank(t,-width),plank(t,width),.141,.177,[0x948263,0x76664f,0x928571,0x837464][rnd()*4|0])
    if(n%4===0){
      for(const wing of [-.94,.94]){
        const a=plank(t,wing),b=plank(t+.705,wing)
        timber.beam(delta(a,up,.087),delta(b,up,.087),.083,.095,0x786544)
      }
    }
  }
  const planks=new T.Mesh(timber.bake(),trim)
  planks.receiveShadow=planks.castShadow=true
  planks.name='Ekkodalen · plank walk'
  group.add(planks)

  const g=new T.BufferGeometry(),verts:number[]=[],ix:number[]=[],waterUV:number[]=[]
  for(let i=0;i<288;i++){
    const x=3702+i*.5,j=Math.floor(x-line[0].x)
    const z=lerp(line[j].brook,line[j+1].brook,x%1)
    const envelope=ease(i/28)*ease((287-i)/35)
    const width=(1.61+.28*Math.sin(x*.47)+.25*Math.sin(x*.223))*envelope
    for(let k=0;k<=6;k++){
      const lateral=k/3-1,q=z+width*lateral
      const y=island.height(x,q)+(.082-.102*lateral*lateral)*envelope-.016
      const n=verts.length/3
      verts.push(x,y,q)
      waterUV.push(x*.56,q*.57)
      if(i&&k)ix.push(n-8,n-7,n,n-8,n,n-1)
    }
  }
  g.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(waterUV,2))
  g.setIndex(ix);g.computeVertexNormals()
  const noise=await map('weather')
  const m=new T.MeshStandardNodeMaterial({roughness:.188,metalness:.22})
  const clock=uniform(0)
  const a=texture(noise,uv().add(vec2(clock.mul(-.17),clock.mul(.043))))
  const b=texture(noise,uv().mul(vec2(.56,1.8)).add(vec2(clock.mul(-.28),.018)))
  const band=a.b.mul(.51).add(b.b.mul(.49))
  m.colorNode=mix(vec3(.015,.039,.037),vec3(.132,.178,.147),smoothstep(.15,.83,band))
  m.normalNode=normalMap(vec3(a.rg.add(b.rg).sub(1).mul(.122).add(.5),1))
  const water=new T.Mesh(g,m)
  water.name='Læså · sun sparkles'
  water.receiveShadow=true
  group.add(water)
  return {group,clock}
}

export async function createUplands(land:Uplands){
  const [trim,stone]=await Promise.all([finishes(),granite()])
  const group=new T.Group()
  group.name='Almindingen'
  const labels:DrawLabel[]=[]
  const levels=[true,false].map(close=>{
    const mesh=new Stamp(close)
    monument(mesh,land.tower,labels)
    kiosk(mesh,land.shop,labels)
    if(close)furnishings(mesh,land,labels)
    const m=new T.Mesh(mesh.bake(),trim)
    m.name='Kongemindet, Rytterknægten'
    m.castShadow=true;m.receiveShadow=true
    m.matrixAutoUpdate=false
    group.add(m)
    return m
  })
  const summitLabels=labels.length*6
  const brook=await stream(land,trim,labels)
  group.add(brook.group)
  const names=lettering(labels)
  names.receiveShadow=true
  group.add(names)
  const ridge=[1,2,4].map(step=>{
    const mesh=new T.Mesh(rift(land,step),stone)
    mesh.name='Styrtebakkerne · '+step
    mesh.castShadow=step<=2
    mesh.receiveShadow=step<=2
    mesh.matrixAutoUpdate=false
    group.add(mesh)
    return mesh
  })
  let near=false,water=false,lod=-1
  function update(camera:T.Camera,t:number,scale:number,horizon:number){
    const p=camera.position,q=land.tower
    const d=Math.hypot(p.x-q.x,p.z-q.z)
    near=d<clamp(151*scale,110,197)+(near?16:0)
    levels[0].visible=near
    levels[1].visible=!near&&d<horizon+56
    const meadow=Math.hypot(p.x-3773,p.z-5541)
    brook.clock.value=t
    water=meadow<241*scale+(water?18:0)
    brook.group.visible=water
    names.visible=near||water
    names.geometry.setDrawRange(near?0:summitLabels,(near?summitLabels:0)+(water?6:0))
    const x=clamp(Math.round(p.x),3590,3870),s=land.line[x-3590]
    const range=Math.hypot(p.x-x,p.z-s.face)
    lod=range<96*scale+(lod===0?12:0)?0:
      range<205*scale+(lod===1?20:0)?1:range<horizon+138?2:-1
    for(let i=0;i<ridge.length;i++)ridge[i].visible=i===lod
  }
  return {group,update}
}
