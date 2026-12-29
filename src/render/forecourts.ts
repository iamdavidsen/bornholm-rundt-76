import * as T from 'three/webgpu'
import {random,TAU,type XZ} from '../math'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {Towns} from '../world/towns'
import {commerce,district} from '../world/frontages'
import {Parts,type Model,type Scatter} from './scatter'

const iron=0x323331,cream=0xeedcb6,oak=0x996340,brass=0xb99453,green=0x2d594b
type Point=[number,number,number]

class Fixture extends Parts {
  rail(a:Point,b:Point,r:number,paint:number,sides=5){
    const axis=new T.Vector3(...b).sub(new T.Vector3(...a))
    const rod=new T.CylinderGeometry(r,r,axis.length(),sides)
    rod.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()))
    return this.add(rod,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,paint)
  }
  round(x:number,y:number,z:number,w:number,h:number,d:number,paint:number){
    return this.add(new T.IcosahedronGeometry(1,0).scale(w,h,d),x,y,z,paint)
  }
}

/** Steel roadster with a step-through frame, mudguards and a shallow
 * wicker basket. The side-on silhouette is visible from a chase camera. */
function bicycle(){
  const p=new Fixture(),tire=0x292621,rim=0xb7af9c,frame=0x324953
  for(const s of [-1,1]){
    const x=s*.551
    p.add(new T.TorusGeometry(.322,.023,6,24),x,.343,0,tire)
     .add(new T.TorusGeometry(.302,.009,4,21),x,.343,0,rim)
     .add(new T.TorusGeometry(.367,.017,4,14,2.1),x,.343,0,frame,0,0,.54)
    for(let i=0;i<6;i++){
      const dx=.302*Math.cos(Math.PI*i/6),dy=.302*Math.sin(Math.PI*i/6)
      p.rail([x-dx,.343-dy,0],[x+dx,.343+dy,0],.0049,rim,3)
    }
    p.rail([x,.343,-.052],[x,.343,.052],.037,rim)
  }
  p.rail([-.551,.343,0],[-.103,.329,0],.021,frame)
   .rail([-.551,.343,0],[-.216,.835,0],.018,frame)
   .rail([-.103,.329,0],[-.238,.923,0],.022,frame)
   .rail([-.103,.329,0],[.416,.728,0],.024,frame)
   .rail([-.171,.579,0],[.381,.84,0],.017,frame)
   .rail([.551,.343,0],[.349,1.055,0],.024,frame)
   .rail([.348,1.054,-.218],[.348,1.054,.218],.018,rim)
   .rail([.491,.786,0],[.561,.389,0],.011,rim)
   .box(-.203,.922,0,.241,.052,.149,0x68412a,0,0,-.071)
   .box(-.544,.775,0,.384,.025,.146,rim)
   .box(-.778,.703,0,.042,.071,.091,0xc63523)
   .box(.583,.858,0,.252,.189,.295,oak)
  for(const s of [-1,1]){
    p.rail([.349,1.055,s*.211],[.191,1.072,s*.231],.024,tire)
     .rail([-.103,.329,s*.074],[-.102+s*.115,.33+s*.112,s*.074],.012,rim)
     .box(-.102+s*.115,.33+s*.111,s*.093,.079,.023,.122,tire)
  }
  for(let n=0;n<4;n++)p.box(.583,.779+n*.054,0,.273,.024,.314,0xc79056)
  return p.build().rotateX(-.091)
}

function boxOfApples(p:Fixture,x:number,y:number,z:number,fruit:number){
  p.box(x,y,z,.551,.18,.42,oak)
  for(const side of [-1,1]){
    for(let j=0;j<2;j++)p.box(x,y+.021+j*.082,z+side*.22,.563,.069,.032,0xbc8b5a)
    p.box(x+side*.266,y+.04,z,.044,.197,.455,0x855536)
  }
  for(let i=-1;i<2;i++)for(let j of [-1,1])
    p.round(x+i*.151,y+.179,z+j*.089,.082,.093,.083,fruit)
}

function market(greengrocer:boolean){
  const p=new Fixture()
  for(const side of [-1,1]){
    for(const z of [-.235,.235])p.box(side*.768,.364,z,.063,.825,.081,oak)
    p.box(side*.806,1.435,-.173,.064,1.879,.075,oak)
     .rail([side*.802,1.879,-.181],[side*.802,2.106,.478],.028,iron)
     .box(0,.691,side*.286,1.736,.093,.055,0x845431)
  }
  p.box(0,.781,0,1.871,.106,.712,oak)
   .box(0,2.263,-.253,1.927,.075,.062,iron)
   .box(0,2.055,.592,2.177,.061,.071,iron)
  const produce=greengrocer?[0x63833b,0xbc502c,0x91a359]:[0xbc3026,0xe1b53f,0x889530]
  for(let i=0;i<3;i++)boxOfApples(p,(i-1)*.579,.894,.071,produce[i])
  boxOfApples(p,.226,.069,.031,0xc64e2d)
  for(let j=0;j<9;j++){
    const x=(j-4)*.247,tint=j%2?cream:greengrocer?green:0x9a3325
    p.box(x,2.207,.018,.247,.043,1.247,tint,.24)
     .box(x,1.98,.619,.247,.154,.034,tint)
     .add(new T.CircleGeometry(.123,7,Math.PI,Math.PI),x,1.914,.638,tint)
  }
  return p.build()
}

function cafe(blue:boolean){
  const p=new Fixture(),fabric=blue?0x295a79:0xcd8a37
  p.pole(0,1.214,0,.037,2.504,iron)
   .pole(0,.749,0,.393,.07,0xd5b98d,.393,14)
   .pole(0,.092,0,.242,.112,iron,.177,9)
   .pole(0,.816,0,.054,.099,cream)
   .pole(.184,.827,.103,.042,.129,0x9c5330)
   .pole(0,2.496,0,.062,.105,brass,.012,8)
  for(let j=0;j<12;j++){
    const angle=j*TAU/12,col=j%2?cream:fabric
    p.add(new T.CylinderGeometry(.036,1.114,.353,2,1,false,angle,TAU/12),0,2.252,0,col)
     .add(new T.CylinderGeometry(1.114,1.114,.116,2,1,true,angle,TAU/12),0,2.018,0,col)
  }
  for(const s of [-1,1]){
    for(const z of [-.176,.176]){
      p.rail([s*.533,.004,z],[s*.843,.447,z],.021,iron)
       .rail([s*.841,.004,z],[s*.551,.454,z],.021,iron)
       .rail([s*.843,.427,z],[s*.924,.854,z],.021,iron)
    }
    for(let j=0;j<4;j++)p.box(s*(.55+.096*j),.468,0,.081,.037,.393,oak)
    for(let j=0;j<2;j++)p.box(s*(.906+.018*j),.736+j*.103,0,.042,.081,.421,oak,0,0,-s*.164)
  }
  return p.build()
}

function yardGate(){
  const p=new Fixture()
  for(const s of [-1,1]){
    p.box(s*.833,.482,0,.192,1.186,.209,0xc4a582)
     .box(s*.833,1.091,0,.244,.082,.272,0x8e5a3f)
     .pole(s*.833,1.18,0,.177,.122,0xa35737,.047,4)
     .box(0,.515+s*.267,-.048,1.541,.075,.071,green)
    for(let j=0;j<2;j++)p.box(s*.59,.515+(j-.5)*1.063,.043,.276,.079,.027,iron)
  }
  for(let i=-6;i<=6;i++){
    const h=.92-.166*Math.cos(i*.257)
    p.box(.111*i,h*.5+.057,0,.089,h,.062,0x54816a)
     .box(.111*i,h+.057,0,.052,.052,.057,0x54816a,0,0,Math.PI/4)
  }
  p.rail([-.636,.773,-.046],[.652,.22,-.046],.041,green)
  p.box(.51,.694,.068,.168,.044,.052,brass)
  return p.build()
}

function planting(){
  const p=new Fixture(),rnd=random(708)
  p.box(0,.151,0,1.512,.331,.478,0x60432f)
  for(const s of [-1,1]){
    for(let j=0;j<3;j++)p.box(0,.069+.112*j,s*.253,1.599,.099,.042,0x866349)
    p.box(s*.774,.176,0,.081,.421,.564,0x936743)
  }
  for(let i=0;i<22;i++){
    const x=(rnd()-.5)*1.384,z=(rnd()-.5)*.381,h=.383+rnd()*.205
    p.round(x,h,z,.209,.169,.177,i%2?0x587337:0x3e622c)
    if(i%2===0)p.round(x+.031,h+.158,z,.082,.071,.089,i%4?0xb8313b:0xe78b74)
    if(i%5===0){
      p.rail([x,h,z],[x+.026,h+.716,z],.019,0x547239)
      for(let j=0;j<6;j++){
        const c=i%2?0xd33c50:0xf3ddd0
        p.round(x+.07*Math.sin(j*2.7),h+.341+.082*j,z+.067*Math.cos(j*2.7),.074,.069,.073,c)
      }
    }
  }
  return p.build()
}

/** Reserve the kerb fixtures first, then fit stalls and moveable details.
 * The existing low street-furniture collision shape is a 1.8-metre bench,
 * matching the width, base and contact height of these small fixtures. */
export function forecourts(scene:Scatter,material:T.Material,island:Island,towns:Towns,solid:Obstacles,
  street:XZ[],entrance:(x:number,z:number)=>boolean){
  const model=(name:string,geometry:T.BufferGeometry,range:number,bounds:number,cap=96)=>
    scene.model(name,[{geometry,material}],range,bounds,cap)
  const bike=model('Steel roadster',bicycle(),65,1.55)
  const flowers=model('Oak flower trough',planting(),76,1.8)
  const gate=model('Carriage yard gate',yardGate(),89,1.8)
  const stalls=[model('Market fruit',market(false),132,2.9,32),model('Market produce',market(true),132,2.9,32)]
  const umbrellas=[model('Café • ochre',cafe(false),128,3,32),model('Café • blue',cafe(true),128,3,32)]
  const slots=new Map<number,XZ[]>()
  function reserve(p:XZ){
    const k=(p.x>>4)+(p.z>>4)*1024
    let list=slots.get(k)
    if(!list)slots.set(k,list=[])
    list.push(p)
  }
  for(const p of street)reserve(p)
  const occupied=(x:number,z:number,space:number)=>{
    for(let j=(z-space)>>4;j<=(z+space)>>4;j++)for(let i=(x-space)>>4;i<=(x+space)>>4;i++){
      const list=slots.get(i+j*1024)
      if(list)for(const p of list)if((p.x-x)**2+(p.z-z)**2<space*space)return true
    }
    return false
  }
  for(const p of towns.plots){
    if(!p.street||p.name==='smokehouse')continue
    const rng=random((p.x*7897|0)^(p.z*91713|0)),side=rng()<.5?1:-1
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),style=p.frontage??p.name
    const trade=commerce.has(style),apron=p.setback??0
    function place(m:Model,dx:number,forward:number,twist:number){
      const x=p.x+c*dx+s*(p.depth*.5+forward),z=p.z-s*dx+c*(p.depth*.5+forward)
      const yaw=p.yaw+twist,co=Math.cos(yaw),sn=Math.sin(yaw)
      const wide=stalls.includes(m)||umbrellas.includes(m)
      if(entrance(x,z)||occupied(x,z,wide?2.36:1.55))return
      const y=island.height(x,z)
      if(island.land(x,z)!=='town'||island.shoulder(x,z)<1.86)return
      const d=wide?.82:.265
      for(const u of [-.951,0,.951])for(const v of [-d,d]){
        const a=x+co*u+sn*v,b=z-sn*u+co*v
        if(Math.abs(island.height(a,b)-y)>.084||solid.at(a,b,.136)||island.shoulder(a,b)<1.293)return
      }
      const item=scene.place(m,x,y,z,yaw,1,1,1,new T.Color().setScalar(.774+rng()*.284))
      solid.furniture.add('bench',x,y,z,yaw,(point,rotation)=>scene.move(item,point,rotation))
      reserve({x,z})
    }
    if(apron>2.6){
      const port=district(p.x,p.z)==='port'
      const food=style==='bakery'||style==='fisk'||style==='inn'
      if(!port||food||style==='boghandel'){
        const canopy=umbrellas[style==='fisk'||side===1?1:0]
        place(food?canopy:stalls[style==='boghandel'||style==='keramik'?1:0],
          p.width*.211*side,Math.max(2.81,apron-.593),-.261*side)
        if(apron>5.8)place(umbrellas[side===1?0:1],
          -p.width*.216*side,apron*.638,.318*side)
      }
    }
    if(trade||rng()<.542)place(rng()<.384?bike:flowers,p.width*.282*side,trade?1.06:.839,(rng()-.5)*.198)
    if(trade&&rng()<.694)place(bike,-p.width*.305*side,1.117,.12*side)
    if(rng()<.471){
      const dx=side*(p.width*.5+1.16)
      const a=p.x+c*(dx+2.42*side)+s*.562,b=p.z-s*(dx+2.42*side)+c*.562
      if(solid.at(a,b,1.25)?.kind==='building')place(gate,dx,-1.34,.012*side)
    }
  }
}
