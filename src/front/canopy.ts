import * as T from 'three/webgpu'
import {clamp,ease,mix,sat} from '../math'
import type {Operator} from './operator'
import {Forge,type P,type Finish,blaze,bone,dark,gold,plum,pink,seam,silver,steel} from './workshop'

const {sin,cos,PI}=Math
const kelp:Finish=[0x39463d,.73,.11,0,1]
const hemp:Finish=[0x82734e,.81,.04,.03,1]
const stitch:Finish=[0xc0ad80,.78,.06,.04,1]
const copper:Finish=[0x974f20,.41,.58]
const cord:Finish=[0x3e4037,.68,.04,0,1]
const sail:Finish=[0xd6cc9f,.79,.05,.155,1]
const russet:Finish=[0xb24316,.71,.07,.124,1]
const sea:Finish=[0x21544d,.61,.09,.13,1]
const vein:Finish=[0xf4529a,.31,.16,1.43,3]
const shell:Finish=[0x753959,.38,.54,.07,3]
const x0=.366,z0=-.329,top=.083

/** The wing has a windward skin, ribs and a separate fabric return.
 * Keep the brake lines attached as the whole rig banks over the player. */
function panel(b:Forge,shape:(x:number,t:number)=>P,dye:Finish,n=6,m=10){
  const pos:number[]=[],ix:number[]=[]
  for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
    const id=pos.length/3
    pos.push(...shape(i/n,j/m))
    if(i&&j)ix.push(id-m-2,id-m-1,id-1,id-m-1,id,id-1)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setIndex(ix)
  b.put(geo,dye)
}

function cell(u:number,v:number,puff:number):P{
  const arch=u*u
  return [u*4.64,5.53-arch*1.63+sin(v*PI)*.18+puff*(.73+.27*sin(v*PI)),
    -2.91+arch*.85+v*(3.92-.81*arch)]
}

function ramAir(b:Forge){
  const panels=14
  for(let i=0;i<panels;i++){
    const w=i*2/panels-1
    const dye=[sea,russet,sail,sea,sea,sea,sail][Math.min(i,panels-1-i)]
    const piece=(a:number,t:number,up:boolean)=>{
      const h=sin(PI*a)*.132
      return cell(w+a*2/panels,t,up?.174+h:-h)
    }
    panel(b,(u,t)=>piece(u,t,false),dye)
    panel(b,(u,t)=>piece(u,t,true),dye)
    panel(b,(u,t)=>piece(u,.148,t>0),kelp,5,1)
    panel(b,(u,t)=>piece(u,1,t>0),sea,5,1)
    panel(b,(u,t)=>cell(w,t,u*.174),stitch,1)
    // Double-stitched cell seams, bridle tab and the leading lip.
    b.pipe([cell(w,0,0),cell(w,.25,0),cell(w,.51,0),cell(w,.75,0),cell(w,1,0)],.016,hemp,11,5)
    b.pipe([piece(0,0,false),piece(.5,0,false),piece(1,0,false)],.019,stitch,6,6)
  }
  panel(b,(u,t)=>cell(1,t,u*.174),stitch,1)
  for(const s of [-1,1]){
    for(const t of [.09,.43,.91]){
      const root:P=[x0*s,top,z0+(t-.43)*.068]
      for(const i of [1,3,5,7]){
        const end=cell(s*i/7,t,0)
        const link:P=[mix(root[0],end[0],.46),mix(root[1],end[1],.46),mix(root[2],end[2],.46)]
        b.rod(root,link,.0044,t>.6?hemp:cord,.0033,5)
        b.rod(link,end,.0031,cord,.0029,5)
        if(i>1)b.rod(link,cell(s*(i-1)/7,t,0),.0025,hemp,.0027,5)
        b.oval(end,[.059,.024,.044],kelp,undefined,8)
      }
    }
  }
}

/** Folded nylon webbing, stainless gates and a separate orange pull loop.
 * The two snap hooks carry the leading and trailing rows of the chute. */
function harness(b:Forge,s:number){
  const x=s*x0,z=z0
  b.box([x,-.237,z],[.049,.417,.011],kelp,.004)
  b.box([x,-.132,z+.006],[.046,.208,.006],hemp,.002)
  b.box([x,-.137,z+.01],[.039,.179,.002],kelp)
  for(const sign of [-1,1]){
    b.box([x+sign*.021,-.237,z+.006],[.003,.401,.003],hemp)
    for(let i=0;i<25;i++){
      b.box([x+sign*.014,-.06-i*.0062,z+.0117],[.0014,.0039,.001],stitch)
    }
    b.rod([x+sign*.017,-.26,z+.006],[x-sign*.017,-.33,z+.006],.00086,hemp,.00084,4)
  }
  for(const y of [-.238,-.151,-.061]){
    b.box([x,y,z+.004],[.059,.016,.028],dark,.003)
    b.box([x,y,z+.018],[.053,.009,.005],steel,.002)
    b.box([x,y,z+.021],[.033,.004,.0015],y<-.18?blaze:gold)
  }
  const loop:P[]=[[x-.021,-.036,z],[x-.027,-.004,z],[x-.024,.025,z],[x,.043,z-.002],
    [x+.024,.026,z],[x+.027,-.004,z],[x+.022,-.036,z],[x,-.036,z],[x-.021,-.036,z]]
  b.pipe(loop,.0058,silver,31,9)
  b.box([x,-.037,z],[.052,.019,.03],kelp,.005)
  for(const j of [0,1]){
    const q=z-.025+j*.056
    b.ring([x,.061,q],.025,.0046,steel,[0,PI*.46,0])
    b.box([x,.067,q],[.022,.051,.011],j?hemp:kelp,.003)
    b.rod([x-s*.018,.047,q],[x+s*.017,.047,q],.0042,gold)
  }
  b.barrel([x,-.102,z+.013],.013,.0035,dark)
  b.barrel([x,-.102,z+.016],.0096,.0032,gold)
  b.barrel([x,-.102,z+.019],.0032,.0027,steel,6)
  b.pipe([[x,-.142,z+.009],[x-s*.036,-.159,z+.06],[x-s*.05,-.21,z+.047],
    [x-s*.043,-.237,z+.022],[x,-.238,z+.011]],.0072,blaze,21,8)
  b.rod([x-s*.048,-.194,z+.055],[x-s*.05,-.221,z+.041],.009,copper,.008)
  // A continuous return over the hip. Even at full downward pitch the
  // lower ends run back into the harness, beyond the bottom of the view.
  const path:P[]=[[x,-.429,z],[x,-.487,z+.006],[s*.359,-.56,-.27],[s*.312,-.61,-.109],
    [s*.26,-.643,.073],[s*.236,-.672,.31],[s*.22,-.663,.79]]
  const view=(u:number,t:number):P=>{
    const f=t*(path.length-1),i=Math.min(path.length-2,Math.floor(f))
    const [a,y,z]=path[i],[b,v,w]=path[i+1]
    return [mix(a,b,f-i)+(u-.5)*.05,mix(y,v,f-i),mix(z,w,f-i)]
  }
  panel(b,view,kelp,3,path.length-1)
  for(const u of [.067,.933]){
    const p=Array.from({length:path.length},(_,i)=>view(u,i/(path.length-1)))
    for(let i=1;i<p.length;i++)b.rod(p[i-1],p[i],.0018,hemp,.0018,4)
  }
  b.box([x,-.444,z],[.065,.017,.024],steel,.003)
  b.box([x,-.444,z+.011],[.045,.013,.008],kelp)
  b.box([s*.31,-.617,-.115],[.084,.033,.077],dark,.006,[-.216,0,0])
  b.box([s*.31,-.604,-.119],[.062,.019,.047],silver,.003,[-.216,0,0])
  b.box([s*.31,-.593,-.115],[.048,.013,.035],kelp,.004,[-.216,0,0])
  b.box([x,-.377,z+.008],[.043,.044,.008],russet,.003)
  for(const i of [-1,0,1])b.box([x+i*.01,-.377,z+.013],[.003,.022,.002],stitch,0,[0,0,-.32])
}

/** The Vesper's escape wing deploys like the vanes of a shell.
 * The gaps between the five pairs of blades are open to the sky. */
function aureole(b:Forge){
  b.oval([0,5.08,-.29],[.29,.21,.56],plum)
  b.ring([0,4.946,-.29],.242,.031,gold,[PI*.5,0,0])
  b.oval([0,4.897,-.29],[.15,.048,.15],pink)
  for(const s of [-1,1]){
    for(let i=0;i<5;i++){
      const a=i/4-.5
      const blade=(u:number,v:number):P=>{
        const arc=cos(PI*(i/4-.5))
        const wing=sin(PI*u)**.73
        const reach=(.135+(4.5-1.6*Math.abs(a))*u)*(.61+arc*.39)
        return [s*reach,5.09+.27*wing-.89*u*u+sin(PI*v)*.154*wing,
          -.39+a*(.52+7.13*u)+2.05*u*u-.82*u+(v-.5)*(.074+1.23*wing)]
      }
      panel(b,blade,i%2?shell:plum,22,6)
      const tip=blade(1,.5),root=blade(0,.5)
      const line=(u:number)=>blade(u,.08)
      const path=Array.from({length:11},(_,k)=>line(k*.1))
      b.pipe(path,.035,bone,28,8)
      b.pipe(Array.from({length:11},(_,k)=>blade(k*.1,.927)),.025,gold,29,7)
      b.pipe(Array.from({length:10},(_,k)=>blade(k*.1+.035,.684)),.018,vein,29,6)
      b.rod(line(.93),tip,.043,bone,.004)
      b.oval(root,[.125,.105,.096],gold)
      if(i%2===0){
        const tab=blade(.642,.2)
        b.oval(tab,[.083,.062,.083],pink)
        b.rod([s*x0,top,z0],tab,.0046,vein,.0038,6)
      }
    }
    const a:P=[s*x0,top,z0]
    b.rod(a,[s*.21,4.952,-.25],.006,gold,.0043,6)
    b.rod(a,[s*.17,4.923,-.28],.0042,vein,.003,6)
  }
}
function bridle(b:Forge,s:number){
  const x=s*x0,z=z0
  b.pipe([[s*.21,-.57,.79],[s*.219,-.606,.254],[s*.238,-.544,.029],
    [s*.262,-.46,-.146],[x-s*.021,-.251,z+.024],
    [x,-.06,z],[x,top,z]],.021,seam,42,11)
  b.pipe([[s*.22,-.549,.32],[s*.22,-.589,.249],[s*.222,-.538,.016],
    [s*.248,-.453,-.15],[x-s*.042,-.251,z+.009]],.0067,bone,23,7)
  b.pipe([[x-s*.01,-.244,z+.042],[x-s*.024,-.303,-.255],[s*.283,-.434,-.16],
    [s*.239,-.527,.051],[s*.211,-.576,.32]],.0033,vein,19,6)
  const center:P=[x,-.088,z+.021]
  b.oval([x,-.112,z],[.049,.124,.024],plum)
  b.ring(center,.039,.0054,bone)
  b.ring(center,.027,.0031,gold)
  b.ring(center,.021,.0016,vein)
  b.oval(center,[.012,.013,.008],pink)
  for(const sign of [-1,1]){
    const p0:P=[x+s*sign*.002,top+.011,z]
    const p1:P=[x+sign*.039,.018,z+.007]
    const p2:P=[x+sign*.052,-.079,z+.015]
    const p3:P=[x+sign*.033,-.18,z+.014]
    const p4:P=[x-s*.027,-.272,z+.045]
    b.pipe([p0,p1,p2,p3,p4],.0096,bone,23,9)
    b.rod([x+sign*.036,-.006,z+.016],p0,.011,gold,.0035,9)
    b.rod(p1,[x+sign*.048,.072,z-.013],.009,bone,.0008,9)
    b.pipe([p1,[x+sign*.039,-.054,z+.025],p2,p3],.0023,vein,14,6)
  }
  for(let i=0;i<6;i++)b.oval([x-s*i*.0015,-.149-.013*i,z+.017],[.018-i*.0016,.0031,.006],i%2?gold:vein,undefined,10)
  b.oval([x,top,z],[.027,.034,.024],gold)
  b.oval([x,top+.007,z+.017],[.016,.016,.009],pink)
}

/** A single rigid batch for each side's view model. The dome lives in
 * the horizon frame, so tilting the head reveals the wing above. */
export function canopyMesh(alien:boolean,material:T.Material){
  const b=new Forge(3.42)
  if(alien)aureole(b)
  else ramAir(b)
  for(const s of [-1,1])if(alien)bridle(b,s);else harness(b,s)
  const mesh=b.mesh(alien?'Choir • escape fan':'Guard • ram-air wing',material)
  mesh.castShadow=false
  return mesh
}

export class Canopy {
  private human?:T.Mesh
  private alien?:T.Mesh
  private active?:T.Mesh
  constructor(private group:T.Group,private material:T.Material){}
  clear(){
    if(this.active)this.active.visible=false
    this.active=undefined
  }
  prepare(side:Operator['side']){
    return side==='alien'?(this.alien??=canopyMesh(true,this.material)):
      (this.human??=canopyMesh(false,this.material))
  }
  update(p:Operator,camera:T.PerspectiveCamera,motion:number){
    if(!p.glide){
      if(this.active)this.clear()
      return
    }
    const model=this.prepare(p.side)
    if(this.active!==model){
      this.clear()
      this.active=model
      if(!model.parent)this.group.add(model)
      model.visible=true
    }
    const t=p.sailTime
    const bank=clamp(p.lean*.061,-.113,.113)
    const tug=sin(t*4.86)*.008+sin(t*2.7)*.011
    const rise=(1-ease(t/.39))*.295*motion
    const span=clamp(camera.aspect/1.74,.51,1.29)
    model.position.copy(camera.position)
    model.rotation.set((-p.dive*.13+tug+rise)*motion,-p.heading+bank*.21*motion,
      (bank-tug)*motion,'YXZ')
    model.scale.set(.39*span,.39,.39)
  }
}
