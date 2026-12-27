import * as T from 'three/webgpu'
import {attribute,mix,normalMap,texture,uv,vec2,vec3} from 'three/tsl'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {random,TAU} from '../math'
import type {FarmProp,FarmSite,Farmsteads} from '../world/farmsteads'
import {Parts} from './scatter'
import {map} from './maps'

const pi=Math.PI,half=pi*.5
const cream=0xf5ebd2,white=0xe7dfc9,red=0xb33621,soot=0x272829,rust=0x664334
const oak=0xa77346,ash=0x836044,slate=0x374245,navy=0x264247,steel=0x535f5d,zinc=0xb8bfba
const weathered=[.88,.01,1],chalk=[.86,.02,.1],straw=[.94,0,1.9],enamel=[.31,.24,.05]
const iron=[.51,.44,.03],galv=[.42,.62,.01],glass=[.16,.54,0],rubber=[.77,.02,.02]
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
type Color=T.ColorRepresentation
type Point=[number,number,number]
type Label={row:number,position:T.Vector3,w:number,h:number,yaw:number}
const tint=(c:number,amount:number)=>new T.Color(c).multiplyScalar(amount)

/** Paint, grain and zinc share one shader. Texture coordinates are per part,
 * before assembling it into the yard, so the grain follows the timber. */
class Kit extends Parts {
  readonly labels:Label[]=[]
  private finish:number[]=[]
  private uv:number[]=[]
  readonly rnd=random(668)
  constructor(readonly fine:boolean){super()}
  private coat(kind:number[]){
    const u=this.rnd(),t=this.rnd()
    for(let i=this.finish.length;i<this.pos.length;i+=3){
      const x=this.pos[i],y=this.pos[i+1],z=this.pos[i+2]
      this.uv.push(u+x+.78*z,t+y+z*Math.abs(this.norm[i+1]))
      this.finish.push(...kind)
    }
  }
  block(x:number,y:number,z:number,w:number,h:number,d:number,col:Color,kind=weathered,rx=0,ry=0,rz=0){
    this.box(x,y,z,w,h,d,col,rx,ry,rz)
    this.coat(kind)
  }
  curved(x:number,y:number,z:number,w:number,h:number,d:number,r:number,col:Color,kind=enamel,rx=0,ry=0,rz=0){
    if(!this.fine)return this.block(x,y,z,w,h,d,col,kind,rx,ry,rz)
    this.form(new RoundedBoxGeometry(w,h,d,1,r),x,y,z,col,kind,rx,ry,rz)
  }
  form(g:T.BufferGeometry,x:number,y:number,z:number,col:Color,kind:number[],rx=0,ry=0,rz=0){
    this.add(g,x,y,z,col,rx,ry,rz)
    this.coat(kind)
  }
  rod(a:Point,b:Point,r:number,col:Color,kind=iron,end=r,n=8){
    const from=v(...a),to=v(...b),dir=to.clone().sub(from)
    const shape=new T.CylinderGeometry(end,r,dir.length(),n)
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0,1,0),dir.normalize()))
    this.form(shape,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,col,kind)
  }
  beam(a:Point,b:Point,h:number,d:number,col:Color,kind=weathered){
    const dir=v(...b).sub(v(...a))
    const shape=new T.BoxGeometry(dir.length(),h,d)
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(1,0,0),dir.normalize()))
    this.form(shape,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,col,kind)
  }
  label(row:number,x:number,y:number,z:number,w:number,h:number,yaw=0){
    this.labels.push({row,position:v(x,y,z),w,h,yaw})
  }
  geometry(){
    const geo=this.build()
    geo.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    geo.setAttribute('finish',new T.Float32BufferAttribute(this.finish,3))
    return geo
  }
}

async function surfaces(){
  const [noise,wood]=await Promise.all([map('weather',8),map('beechGrain',8)])
  const material=new T.MeshStandardNodeMaterial()
  material.name='Farmyards · painted oak, straw, enamel and galvanised iron'
  const finish=attribute('finish','vec3'),g=finish.z
  const patina=texture(noise,uv().mul(vec2(.69,.86))).b
  const dust=texture(noise,uv().mul(4.4)).r
  const grain=texture(wood,uv().mul(vec2(.47,2.1)))
  const surface=attribute('color','vec3').mul(patina.mul(.64).add(.69)).mul(dust.mul(.45).add(.79))
  material.colorNode=mix(surface,surface.mul(grain.g.mul(1.63).add(.18)),g)
  material.metalnessNode=finish.y
  material.roughnessNode=finish.x.add(patina.sub(.5).mul(.21))
  material.normalNode=normalMap(vec3(grain.rg.sub(.5).mul(g).mul(.31).add(.5),1))
  return material
}

const lettering=[
  ['#822918','#fff2c7','MELSTED','G Å R D B U T I K'],
  ['#20332b','#f4e3ba','ÆBLER','2 kr. / kg'],
  ['#ae311d','#f7eaca','LUND 65',''],
  ['#1b4b50','#f4e6b6','ØLE KORN','B O R N H O L M'],
  ['#f4e8d1','#354a45','BROMME','M E J E R I'],
  ['#443926','#f7d99e','HONNING',''],
  ['#b43324','#ffe9b8','JORDBÆR',''],
  ['#e7daba','#384940','MÆLK','']
]
function handpainted(){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
  canvas.width=1024;canvas.height=1024
  for(const [i,[back,ink,title,line]] of lettering.entries()){
    ctx.save();ctx.translate(i%2*512,(i>>1)*256)
    ctx.fillStyle=back;ctx.fillRect(0,0,512,256)
    ctx.strokeStyle=ctx.fillStyle=ink
    ctx.lineWidth=5;ctx.strokeRect(13,13,486,230)
    ctx.lineWidth=2;ctx.strokeRect(21,21,470,214)
    ctx.font='bold 114px Georgia, serif';ctx.textAlign='center'
    ctx.fillText(title,256,line?139:163,431)
    if(line){
      ctx.font='bold 45px Georgia, serif'
      ctx.fillText(line,256,207,415)
    }
    ctx.restore()
  }
  const tex=new T.CanvasTexture(canvas)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
  return new T.MeshStandardMaterial({map:tex,roughness:.65})
}
function placard(label:Label,transform:T.Matrix4){
  const g=new T.PlaneGeometry(label.w,label.h)
  const uv=g.attributes.uv
  for(let i=0;i<uv.count;i++){
    uv.setXY(i,((label.row%2)*512+3+uv.getX(i)*506)/1024,
      1-((label.row>>1)*256+253-uv.getY(i)*250)/1024)
  }
  g.rotateY(label.yaw).translate(...label.position.toArray())
  return g.applyMatrix4(transform)
}

// The open tractor has a wide rear axle, exposed engine block and narrower
// steer tyres. Every tread is cut in opposed chevrons around the rubber.
function wheel(b:Kit,side:number,x:number,z:number,r:number,w:number,rim:number,drive=false){
  const y=r-.024,cx=side*x,q=r*.56
  const face=(depth:number)=>cx+side*depth
  const axis=(a:number,h:number,radius:number,col:number,k=iron,n=18)=>{
    b.rod([face(a),y,z],[face(a+h),y,z],radius,col,k,radius,b.fine?n:12)
  }
  if(!b.fine){
    axis(-w*.5,w,r,0x211f20,rubber)
    axis(w*.5,.014,q,rim,enamel)
    return
  }
  const profile=[[q,-.44],[r*.76,-.48],[r*.88,-.5],[r*.953,-.37],[r*.96,.37],
    [r*.88,.50],[r*.76,.48],[q,.44],[q,-.44]].map(([u,t])=>new T.Vector2(u,w*t))
  b.form(new T.LatheGeometry(profile,32),cx,y,z,0x252324,rubber,0,0,half)
  const steps=drive?18:30
  for(let i=0;i<steps;i++){
    const a=TAU*i/steps
    for(const s of [-1,1]){
      const shape=new T.BoxGeometry(w*.55,r*.08,r*(drive?.105:.073))
      shape.rotateY((drive?.54:.25)*s).rotateX(a)
      b.form(shape,cx+s*w*.209,y+Math.cos(a)*r*.96,z+Math.sin(a)*r*.96,0x302d28,rubber)
    }
  }
  axis(-w*.448,.77*w,q*1.04,rim,enamel,25)
  axis(w*.29,w*.1,q*.82,steel)
  axis(w*.38,w*.07,q*.67,rim,enamel)
  axis(w*.45,w*.152,q*.31,drive?red:steel)
  b.form(new T.TorusGeometry(q,q*.068,5,28),face(w*.44),y,z,rim,enamel,0,half)
  for(let i=0;i<8;i++){
    const a=TAU*i/8,cy=y+q*.455*Math.cos(a),cz=z+q*.455*Math.sin(a)
    b.rod([face(w*.45),cy,cz],[face(w*.495),cy,cz],q*.071,soot,iron,q*.071,6)
  }
}
function tractor(b:Kit){
  const grey=0x5c5b52,body=0xb03820
  for(const s of [-1,1]){
    wheel(b,s,.763,-1.02,.743,.397,cream,true)
    wheel(b,s,.686,1.121,.426,.207,cream)
    b.block(s*.536,1.167,-1.037,.066,.74,1.12,body,enamel)
    b.curved(s*.712,1.556,-1.032,.432,.076,1.02,.026,red)
  }
  b.block(0,.638,-.021,.537,.33,2.788,grey,iron)
  b.block(0,.440,1.121,1.43,.144,.158,grey,iron)
  b.block(0,.727,-1.02,1.39,.328,.333,grey,iron)
  b.block(0,.946,.54,.595,.567,1.425,slate,iron)
  b.curved(0,1.293,.755,.779,.402,1.612,.096,red)
  b.curved(0,1.081,1.454,.78,.712,.253,.061,body)
  b.block(0,1.07,1.59,.66,.524,.048,soot,rubber)
  b.block(0,.826,-.351,1.086,.092,.817,grey,iron)
  b.curved(0,1.05,-.91,.54,.131,.49,.055,0x332724,rubber)
  b.curved(0,1.226,-1.154,.54,.391,.114,.05,0x40302e,rubber,-.12)
  b.rod([0,.794,-.923],[0,1.03,-.923],.085,slate)
  b.rod([0,1.18,.065],[0,1.552,-.337],.034,steel)
  b.form(new T.TorusGeometry(.223,.021,6,20),0,1.555,-.337,soot,rubber,.77)
  b.rod([.189,1.441,.985],[.189,2.246,.985],.055,soot)
  b.rod([.189,1.622,.985],[.189,2.039,.985],.089,rust)
  b.rod([.189,2.234,.985],[.189,2.246,1.054],.059,soot)
  if(!b.fine)return
  b.curved(0,.52,1.565,.84,.21,.177,.024,slate,iron)
  for(let i=-3;i<=3;i++)b.block(i*.091,.522,1.661,.065,.185,.021,steel,iron)
  b.rod([-.196,1.432,.775],[-.196,1.742,.775],.047,steel)
  b.rod([-.196,1.728,.775],[-.196,1.817,.775],.091,steel,iron,.043)
  for(let i=-6;i<=6;i++)b.block(i*.047,1.063,1.618,.021,.476,.017,0xada593,galv)
  b.form(new T.OctahedronGeometry(.076),0,1.354,1.597,cream,enamel)
  for(let i=0;i<3;i++){
    const a=TAU*i/3,k=.218*Math.cos(a)
    b.rod([0,1.555,-.337],[.218*Math.sin(a),1.555+k*.716,-.337+k*.697],.011,steel)
  }
  for(const s of [-1,1]){
    const x=s*.252
    b.rod([x,.835,-.333],[x,1.242,-.48],.012,zinc,galv)
    b.form(new T.SphereGeometry(.036,7,5),x,1.241,-.48,soot,rubber)
    b.rod([s*.29,1.15,1.282],[s*.5,1.15,1.282],.027,steel)
    b.rod([s*.49,1.169,1.245],[s*.49,1.169,1.411],.066,body,enamel,.114,18)
    b.rod([s*.49,1.169,1.409],[s*.49,1.169,1.431],.104,0xffefc9,glass,.096,18)
    b.block(s*.39,1.27,.839,.015,.15,1.34,cream,enamel)
    b.label(2,s*.40,1.269,.843,.634,.118,s*half)
    for(let i=0;i<6;i++)b.block(s*.393,1.295,.177+.028*i,.014,.19,.012,rust,iron)
    for(let i=0;i<4;i++){
      const z=.454+i*.145
      b.rod([s*.318,1.128,z],[s*.336,.868,z],.05,rust)
      b.rod([s*.318,.885,z],[s*.327,.739,z+.16],.018,steel)
    }
    b.block(s*.54,.599,-.329,.211,.043,.388,steel,iron)
    b.rod([s*.459,.81,-.323],[s*.459,.613,-.323],.022,zinc)
    b.rod([s*.477,.852,.034],[s*.646,.434,.983],.025,grey)
    b.block(s*.696,1.565,-1.56,.116,.077,.068,0xc44025,glass)
    b.block(s*.397,1.148,.615,.024,.094,.035,steel,galv)
    b.block(s*.41,1.176,.615,.033,.024,.117,zinc,galv)
    for(const a of [-1,1])b.rod([s*.552,.888,-1.027],[s*.552,1.532,-1.027+a*.435],.021,rust)
    b.rod([s*.523,1.588,-1.37],[s*.523,1.757,-1.37],.019,steel)
    b.rod([s*.523,1.75,-1.37],[s*.523,1.817,-1.37],.052,0xf17e21,glass,.042)
    b.block(s*.507,1.588,-1.413,.057,.044,.193,slate,iron)
  }
  b.rod([0,.619,-1.04],[0,.521,-1.873],.071,grey)
}

function hay(b:Kit,x:number,y:number,z:number,w:number,h:number,d:number){
  const s=tint(0xe4b055,.81+.32*b.rnd())
  b.curved(x,y,z,w,h,d,.046,s,straw)
  for(const sign of [-1,1])b.block(x+w*.27*sign,y,z,.021,h+.014,d+.013,0x836134,weathered)
  if(!b.fine)return
  for(let i=0;i<9;i++){
    const u=x+(b.rnd()-.5)*w*.78,v=y+(b.rnd()-.5)*h,a=z+(i%2?.505:-.505)*d
    b.block(u,v,a,.102+b.rnd()*.154,.006,.008,i%3?0xfbd87e:0xaf7727,straw,0,.03,b.rnd()*.47-.235)
  }
}
function stack(b:Kit){
  for(let j=0;j<2;j++)for(let level=0;level<4;level++){
    const n=level>1?5-level:4
    for(let i=0;i<n;i++)hay(b,(i-(n-1)*.5)*1.13,.207+level*.435,j-.5,1.119,.436,.986)
  }
}
function wagon(b:Kit,loaded:boolean){
  const green=loaded?0x42635a:0x335676,frame=loaded?0x91472a:0x683728
  for(const s of [-1,1]){
    wheel(b,s,.87,-.732,.484,.269,0xe3d7bd)
    wheel(b,s,.87,1.09,.484,.269,0xe3d7bd)
    b.rod([s*.648,.699,1.546],[0,.642,3.126],.058,frame)
  }
  b.block(0,.744,0,1.636,.238,3.93,frame,iron)
  b.block(0,1.006,0,2.216,.143,4.114,ash)
  for(const s of [-1,1]){
    const n=b.fine?4:1
    for(let i=0;i<n;i++){
      const y=1.073+.74*(i+.5)/n
      b.block(s*1.065,y,0,.08,.74/n-.008,4.08,tint(green,1+.08*i))
      b.block(0,y,s*2.013,2.17,.74/n-.008,.079,tint(green,1+.045*i))
    }
    for(const z of [-1.98,-.657,.657,1.98]){
      b.block(s*1.115,1.402,z,.052,.947,.09,steel,iron)
      if(b.fine)for(const y of [1.151,1.707])b.block(s*1.146,y,z,.018,.031,.034,zinc,galv)
    }
    b.block(s*.8,.866,-2.015,.221,.111,.066,red,enamel)
  }
  if(loaded)for(let i=0;i<4;i++)for(let j=0;j<2;j++)for(let k=0;k<2;k++)
    hay(b,j-.5,1.624+.433*k,i-1.5,.987,.433,.98)
}

// Hopper bins with formed sheet walls, folded radial seams, a bucket
// elevator and a common distribution pipe above the roof hatches.
function silos(b:Kit){
  const n=b.fine?40:18
  for(const x of [-4.33,4.33]){
    b.rod([x,-.38,0],[x,.48,0],4,0xa9a89a,chalk,4,n)
    const profile=[new T.Vector2(3.84,.48)]
    const rings=b.fine?56:10
    for(let i=0;i<rings;i++){
      const y=.48+i*9.85/rings
      if(b.fine)profile.push(new T.Vector2(3.878,y+.068),new T.Vector2(3.877,y+.118))
      profile.push(new T.Vector2(3.84,.48+(i+1)*9.85/rings))
    }
    b.form(new T.LatheGeometry(profile,n),x,0,0,0xb7bfbc,galv)
    b.rod([x,10.26,0],[x,12.27,0],3.98,zinc,galv,.536,n)
    b.rod([x,10.21,0],[x,10.37,0],4.01,steel,iron,4.01,n)
    b.rod([x,12.24,0],[x,12.6,0],.65,steel,iron,.65,16)
    b.rod([x,12.52,0],[0,14.57,3.14],.151,steel)
    b.block(x,1.52,-3.891,1.27,2.1,.19,steel,iron)
    b.block(x,1.53,-3.997,1.09,1.89,.045,0x829092,galv)
    if(!b.fine)continue
    for(let i=0;i<20;i++){
      const a=i/20*TAU,s=Math.sin(a),c=Math.cos(a)
      b.block(x+s*3.88,5.364,c*3.88,.085,9.79,.069,0x969f9e,galv,0,a)
      b.rod([x+3.99*s,10.286,3.99*c],[x+.54*s,12.322,.54*c],.031,0x9ca49d,galv)
    }
    for(const s of [-1,1]){
      b.rod([x+s*.248,.463,3.956],[x+s*.248,11.38,3.956],.03,steel)
      b.block(x+.498*s,1.564,-4.051,.095,.105,.056,soot,iron)
    }
    for(let i=0;i<34;i++)b.block(x,.71+.306*i,3.956,.527,.032,.039,zinc,galv)
  }
  b.block(0,.153,3.13,1.555,.72,1.555,0x918c78,chalk)
  b.block(0,7.36,3.13,.651,14.7,.687,0x8a4435,iron)
  b.block(0,14.93,3.13,1.63,1.37,1.636,0x903c29,enamel)
  b.block(0,15.683,3.13,1.794,.181,1.793,steel,galv)
  b.block(0,14.015,3.13,2.85,.159,2.94,steel,iron)
  for(const s of [-1,1])for(const w of [-1,1]){
    b.block(s*.65,7,3.13+w*.65,.113,14,.113,steel,iron)
    if(b.fine)b.block(s*1.35,14.59,3.13+w*1.35,.055,1.065,.055,zinc,galv)
  }
  if(b.fine)for(const s of [-1,1]){
    for(let i=0;i<8;i++){
      const a=s*(i%2?.65:-.65),y=i*1.735
      b.rod([a,y,3.13+s*.65],[-a,y+1.732,3.13+s*.65],.04,steel)
      b.rod([s*.65,y,3.13+a],[s*.65,y+1.732,3.13-a],.04,steel)
    }
    for(const y of [14.62,15.1]){
      b.block(s*1.35,y,3.13,.048,.045,2.77,zinc,galv)
      b.block(0,y,3.13+s*1.35,2.77,.045,.045,zinc,galv)
    }
  }
}

function barn(b:Kit,dairy:boolean){
  const w=dairy?21.3:22.8,d=dairy?8.35:9.52,h=dairy?3.5:4.71
  const rise=dairy?3.48:3.076,roof=dairy?0xb05a3e:0x454947
  const length=Math.hypot(d*.5,rise),a=Math.atan2(rise,d*.5)
  const base=0x938a7b,wall=dairy?0xe9e3cb:0x863426,doors=dairy?0x37534c:0x582e26
  b.block(0,.044,0,w+.124,.79,d+.12,base,chalk)
  b.block(0,(h+.395)/2,0,w,h-.395,d,wall,dairy?chalk:weathered)
  const gable=new T.Shape()
  gable.moveTo(-d*.5,0);gable.lineTo(d*.5,0);gable.lineTo(0,rise);gable.closePath()
  b.form(new T.ExtrudeGeometry(gable,{depth:w,bevelEnabled:false}),-w*.5,h,0,wall,chalk,0,half)
  for(const s of [-1,1]){
    b.block(0,h+rise*.5,s*d*.25,w+.84,.177,length+.71,roof,chalk,a*s)
    b.block(0,h-.19,s*(d*.5+.298),w+.85,.153,.143,0x333733,iron)
    b.block(0,h-.28,s*(d*.5+.27),w+.875,.128,.097,zinc,galv)
    b.block(0,h-.23,s*(d*.5+.058),w+.41,.312,.156,dairy?0x5c3025:white)
    for(const q of [-1,1]){
      b.block(q*(w*.5+.444),h+rise*.5,s*d*.25,.145,.27,length+.72,white,weathered,a*s)
      b.block(q*(w*.5-.164),h*.5,s*(d*.5+.087),.173,h,.159,dairy?rust:white)
      b.block(q*(w*.5-.584),h*.5-.18,s*(d*.5+.248),.11,h-.23,.11,steel,iron)
    }
    // Clay overlap courses, individual cap rolls and sheet laps.
    if(b.fine){
      const count=dairy?73:34
      for(let j=0;j<count;j++){
        const x=(j-(count-1)*.5)*(w+.77)/count
        b.block(x,h+rise*.5+.121,s*d*.25,dairy?.119:.04,dairy?.079:.052,length+.66,
          tint(roof,.94+b.rnd()*.53),chalk,a*s)
      }
      if(dairy)for(let j=1;j<16;j++){
        const f=j/16
        b.block(0,h+rise*(1-f)+.097,s*d*.5*f,w+.77,.041,.045,0x904429,chalk,a*s)
      }
      if(!dairy)for(let j=0;j<90;j++){
        b.block((j-44.5)*w/90,(h+.435)/2,s*(d*.5+.02),.043,h-.435,.044,
          tint(wall,.71+b.rnd()*.5))
      }
    }
    // Deep openings with timber frames, panes, rails and whitewashed reveals.
    const z=s*d*.5
    for(const x of (dairy?[-8.75,-6.27,-3.76,3.76,6.27,8.75]:[-9.42,-7.285,7.285,9.42])){
      const y=dairy?1.99:2.88
      b.block(x,y,z+s*.082,1.62,1.31,.153,dairy?rust:white)
      b.block(x,y,z+s*.169,1.41,1.106,.054,0x283b40,glass)
      if(!b.fine)continue
      b.block(x,y-.687,z+s*.17,1.704,.119,.275,base,chalk)
      b.block(x,y,z+s*.211,1.451,.041,.062,white)
      for(const q of [-1,1])b.block(x+.235*q,y,z+s*.213,.05,1.117,.06,white)
    }
    const width=dairy?4.08:9.78,height=h-.674
    b.block(0,height*.5,z+s*.067,width+.26,height+.07,.142,0x382820)
    for(const q of [-1,1]){
      const x=q*width*.25
      b.block(x,height*.5,z+s*.159,width*.5-.052,height,.112,doors)
      if(!b.fine)continue
      for(const u of [-1,1]){
        b.block(x+u*(width*.25-.082),height*.5,z+s*.235,.102,height,.089,white)
        b.block(x,height*.5+u*(height*.5-.112),z+s*.243,width*.5-.06,.141,.095,white)
      }
      b.beam([x-q*(width*.25-.12),.23,z+s*.25],[x+q*(width*.25-.12),height-.21,z+s*.25],.104,.081,white)
      b.block(q*.21,height*.4,z+s*.305,.175,.1,.047,soot,iron)
    }
    b.block(0,h-.589,s*(d*.5+.095),width+.93,.145,.188,steel,iron)
    // Loft hatch and farm name on the gable ends.
    b.block(s*(w*.5+.032),h+.742,0, .13,1.28,3.94,white)
    b.label(dairy?4:3,s*(w*.5+.105),h+.742,0,3.86,1.211,s*half)
    for(const j of [-1,1]){
      b.block(s*(w*.5+.078),1.85,j*1.86,.19,1.359,1.454,dairy?rust:white)
      b.block(s*(w*.5+.19),1.85,j*1.86,.07,1.126,1.236,navy,glass)
      b.block(s*(w*.5+.24),1.85,j*1.86,.053,1.105,.056,cream)
      b.block(s*(w*.5+.24),1.85,j*1.86,.054,.047,1.244,cream)
      b.block(s*(w*.5+.18),1.132,j*1.86,.264,.117,1.61,base,chalk)
      if(!b.fine)continue
      // The visible end wall gets recessed openings, stepped brick
      // courses, forged anchor ties and a bargeboard under the eave.
      const extent=d*.5
      b.beam([s*(w*.5+.099),h-.075,j*extent],[s*(w*.5+.099),h+rise-.073,0],.144,.129,dairy?rust:white)
      for(let k=0;k<8;k++){
        const z=extent*(1-(k+.5)/8)
        b.block(s*(w*.5+.093),h+rise*(k/8)-.276,j*z,.115,.194,extent*.127,dairy?0x91442d:rust,chalk)
      }
      const x=s*(w*.5+.106),z=j*3.13
      for(const sign of [-1,1])b.rod([x,h-.594,z-sign*.109],[x,h-.238,z+sign*.109],.023,soot)
      b.rod([x,h-.423,z],[x+.07*s,h-.423,z],.05,steel)
    }
  }
  b.rod([-w*.5-.49,h+rise+.145,0],[w*.5+.49,h+rise+.145,0],.216,roof,chalk)
  if(b.fine&&dairy)for(let k=-22;k<=22;k++){
    const x=k*.487
    b.rod([x-.238,h+rise+.159,0],[x+.238,h+rise+.159,0],.227,tint(roof,.92+b.rnd()*.23),chalk,.257)
  }
  for(const x of [-5.26,5.26]){
    b.block(x,h+rise+.285,0,.952,1.02,1.05,steel,iron)
    for(let j=0;j<3;j++)b.block(x,h+rise+.39+j*.187,0,1.179,.093,1.255,white)
    b.block(x,h+rise+.909,0,1.356,.167,1.354,slate,iron)
  }
}

function milkStand(b:Kit){
  b.block(0,.616,0,3.2,.124,1.44,oak)
  b.block(0,1.899,0,3.44,.112,1.74,0x844334,weathered,.16)
  for(const s of [-1,1]){
    b.block(s*1.436,.848,-.582,.128,2.25,.126,rust)
    b.block(s*1.436,.191,.58,.128,.83,.126,rust)
    b.beam([s*1.436,1.274,-.594],[s*1.436,1.778,.439],.103,.118,rust)
    b.block(0,.494,s*.617,3.13,.124,.091,ash)
    b.block(s*1.413,.196,0,.103,.119,1.204,rust)
    b.block(s*1.436,1.871,0,.121,.113,1.67,ash,weathered,.16)
  }
  b.block(0,1.788,.847,1.472,.332,.075,rust)
  b.label(7,0,1.788,.888,1.419,.304)
  for(const x of [-1.078,-.606,-.158,.602,1.073]){
    b.rod([x,.674,0],[x,1.21,0],.176,zinc,galv,.19,16)
    b.rod([x,1.204,0],[x,1.303,0],.19,zinc,galv,.117,16)
    b.rod([x,1.297,0],[x,1.392,0],.118,zinc,galv,.118,16)
    b.rod([x,1.382,0],[x,1.426,0],.144,steel,iron,.144,16)
    if(!b.fine)continue
    for(const y of [.72,1.047,1.18])b.form(new T.TorusGeometry(.187,.012,4,16),x,y,0,steel,galv,half)
    for(const s of [-1,1])b.form(new T.TorusGeometry(.052,.009,4,12),x+s*.173,1.206,0,steel,galv)
    b.block(x,1.463,0,.148,.04,.034,zinc,galv)
    for(const s of [-1,1])b.block(x+s*.062,1.441,0,.021,.051,.035,steel,iron)
  }
}

function stall(b:Kit){
  const green=0x346052
  b.block(0,1.135,-.922,4.24,2.499,.103,green)
  b.block(0,.24,0,4.27,.138,1.898,rust)
  for(const s of [-1,1]){
    for(const t of [-1,1]){
      b.block(s*2.045,.954,t*.893,.142,2.34,.148,green)
      b.beam([s*2.05,1.643,t*.893],[s*1.58,2.125,t*.893],.109,.115,white)
    }
    b.block(s*2.05,.704,0,.109,.89,1.82,green)
    b.block(0,1.862,s*.91,4.1,.132,.179,green)
  }
  if(b.fine)for(let i=-11;i<=11;i++)b.block(i*.179,1.283,-.859,.037,2.252,.043,0x294638)
  b.block(0,2.276,0,4.83,.148,2.515,oak,weathered,.185)
  for(const s of [-1,1])b.block(s*1.284,2.537,.611,.084,1.163,.095,green)
  b.block(0,2.885,.641,3.274,.827,.108,0x653625)
  b.block(0,3.315,.631,3.407,.062,.157,white)
  b.label(0,0,2.889,.702,3.223,.762)
  for(let i=-8;i<=8;i++){
    const c=i%2?cream:0xc23821
    b.block(i*.293,2.373,0,.294,.07,2.737,c,chalk,.185)
    b.block(i*.293,2.042,1.336,.294,.225,.057,c,chalk)
    if(b.fine)b.form(new T.CylinderGeometry(.147,.147,.053,12,1,false,-half,pi),i*.293,1.931,1.337,c,chalk,half)
  }
  b.block(0,.599,.75,4.12,.849,.736,green)
  b.block(0,.97,.748,4.379,.094,.915,oak)
  b.block(0,.65,1.129,4.2,.068,.081,white)
  for(let i=-2;i<=2;i++){
    const x=i*.819
    b.block(x,1.108,.732,.756,.174,.688,ash)
    for(const s of [-1,1]){
      b.block(x+s*.392,1.194,.731,.048,.29,.704,oak)
      for(const y of [1.108,1.218])b.block(x,y,.73+s*.358,.777,.092,.032,0xbc8e58)
    }
    const fruit=[0xaec152,0xd54727,0xd3a141,0xc62d22,0x95ab3b][i+2]
    if(b.fine){
      for(let j=0;j<20;j++){
        const u=(j%5-2)*.139,z=((j/5|0)-1.5)*.136
        b.form(new T.IcosahedronGeometry(.073,1),x+u,1.251+.046*b.rnd(),.73+z,tint(fruit,.67+.62*b.rnd()),enamel)
      }
    }else b.block(x,1.28,.738,.703,.156,.618,fruit,chalk)
    if(i===-1||i===1)b.label(i===-1?6:1,x,1.158,1.122,.517,.181)
  }
  // Preserving jars and a shelf, a small cash box and a tub of geraniums.
  b.block(0,1.37,-.73,3.98,.09,.363,ash)
  if(b.fine){
    for(let i=-7;i<=7;i++){
      const x=i*.198
      b.rod([x,1.396,-.705],[x,1.603,-.705],.078,i%3?0xb9751a:0x8b321c,glass,.07)
      b.rod([x,1.602,-.705],[x,1.637,-.705],.073,white,iron)
    }
    b.label(5,0,1.341,-.532,.813,.143)
  }
  b.rod([2.31,-.141,.544],[2.31,.539,.544],.211,ash,weathered,.315,13)
  for(const y of [.12,.42])b.form(new T.TorusGeometry(.239+y*.146,.022,5,16),2.31,y,.544,steel,iron,half)
  for(let i=0;i<16;i++){
    const x=2.31+.25*Math.sin(i),z=.544+.249*Math.cos(i)
    b.form(new T.IcosahedronGeometry(.128,1),x,.573+b.rnd()*.182,z,0x51631f,chalk)
    if(b.fine)b.form(new T.IcosahedronGeometry(.071,1),x,.723+b.rnd()*.156,z,red,chalk)
  }
}

function compose(p:FarmProp,b:Kit,site:FarmSite){
  switch(p.piece){
    case 'stall':stall(b);break
    case 'sign':
      for(const s of [-1,1]){
        b.block(s*.705,.657,.024,.094,1.925,.091,ash)
        b.block(s*.702,.516,-.24,.088,1.434,.091,oak,weathered,.365)
      }
      b.block(0,1.068,.064,1.494,1.048,.088,rust)
      b.label(1,0,1.068,.114,1.345,.916)
      break
    case 'tractor':tractor(b);break
    case 'stack':stack(b);break
    case 'wagon':wagon(b,site.name==='Rutsker');break
    case 'dairy':barn(b,true);break
    case 'shed':barn(b,false);break
    case 'silos':silos(b);break
    case 'churns':milkStand(b);break
    case 'pillar':
      b.block(0,.47,0,.531,1.45,.531,white,chalk)
      b.block(0,1.19,0,.71,.121,.71,0x705349,chalk)
      b.rod([0,1.24,0],[0,1.411,0],.413,rust,chalk,.209,4)
      break
  }
}

/** Merge each site into one opaque mesh per LOD and one small lettering
 * batch up close. All model coordinates stay relative to the same origin. */
function assemble(site:FarmSite,fine:boolean,body:T.Material,letters:T.Material){
  const group=new T.Group(),parts:T.BufferGeometry[]=[],labels:T.BufferGeometry[]=[]
  const origin=site.props[0]
  group.position.set(origin.x,origin.y,origin.z)
  group.name=site.name+(fine?' · close':' · distant')
  for(const p of site.props){
    const b=new Kit(fine)
    compose(p,b,site)
    const matrix=new T.Matrix4().makeRotationY(p.yaw).setPosition(p.x-origin.x,p.y-origin.y,p.z-origin.z)
    parts.push(b.geometry().applyMatrix4(matrix))
    if(fine)for(const l of b.labels)labels.push(placard(l,matrix))
  }
  if(site.fences.length){
    const b=new Kit(fine)
    for(const line of site.fences){
      const offset=(p:(typeof line)[number],y:number):Point=>[p.x-origin.x,p.y-origin.y+y,p.z-origin.z]
      for(const [i,p] of line.entries()){
        b.block(...offset(p,.467),.152,1.428,.155,ash)
        if(i)for(const y of [.438,.947])b.rod(offset(line[i-1],y),offset(p,y),.072,oak,weathered,.068,5)
      }
    }
    parts.push(b.geometry())
  }
  function batch(list:T.BufferGeometry[],material:T.Material,shadows:boolean){
    const geo=mergeGeometries(list)
    const mesh=new T.Mesh(geo,material)
    mesh.castShadow=shadows;mesh.receiveShadow=true
    group.add(mesh)
    for(const g of list)g.dispose()
  }
  batch(parts,body,fine)
  if(labels.length)batch(labels,letters,false)
  return group
}

export async function createFarmsteads(data:Farmsteads){
  const group=new T.Group()
  group.name='Bornholm · farmsteads'
  const body=await surfaces(),letters=handpainted()
  const lots=data.map(site=>{
    const near=assemble(site,true,body,letters),far=assemble(site,false,body,letters)
    group.add(near,far)
    const range=site.name==='Øle'?980:site.name==='Bromme'?740:515
    return {near,far,range}
  })
  return {group,update(camera:T.Camera,_t:number,scale:number,horizon:number){
    for(const {near,far,range} of lots){
      const d=near.position.distanceTo(camera.position)
      near.visible=d<Math.max(158,206*scale)
      far.visible=!near.visible&&d<Math.min(range*scale,horizon+65)
    }
  }}
}
