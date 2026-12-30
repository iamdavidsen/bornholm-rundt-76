import * as T from 'three/webgpu'
import {TAU} from '../math'
import type {VehicleKind} from './battleTypes'
import {Forge,steel,gunmetal,dark,rubber,gold,silver,bone,plum,seam,cell,type Finish,type P} from './workshop'

export const halfWidth=8000/9,dialX=848
const {cos,sin,PI}=Math
const black=[0x090d11,.73,.11] as const
const seal=[0x132129,.64,.34] as const
const navy=[0x244155,.43,.57] as const
const army=[0x496355,.55,.47] as const
const rim=[0x7d8e82,.39,.62] as const
const pearl=[0xecd2be,.293,.48,.083,3] as const
const shell=[0x23162a,.44,.46,0,3] as const
const plumWire=[0x905574,.29,.71,.12,3] as const
const patina=[0xc89b7b,.32,.72,.03,3] as const
const varnish=[0x764522,.43,.45,0,2] as const
const cream=[0xefdfb2,.47,.12,.43] as const
const brass=[0xcea768,.29,.75,.05] as const
const aquamarine=[0x80e0cb,.29,.36,.83] as const
const cyan=[0x57d8fd,.28,.33,.71] as const
const rose=[0xea3988,.34,.52,.76,3] as const
const core=[0xffadd3,.24,.31,1.76,3] as const
const warning=[0xf08d3b,.39,.42,.29] as const

type Point=[number,number]
// Negative emission tags select the live bus and the centre of one cell.
const lamp=(color:number,bus:1|2|3|4,cell=0,count=1):Finish=>
  [color,.22,.33,-bus-(cell+.5)/count]

function plate(b:Forge,rim:Point[],z:number,d:number,r:number,paint:Finish){
  const poly=new T.Shape()
  poly.moveTo(...rim[0])
  for(let n=1;n<rim.length;n++)poly.lineTo(...rim[n])
  poly.closePath()
  b.put(new T.ExtrudeGeometry(poly,{depth:d,bevelEnabled:r>0,bevelThickness:r,bevelSize:r,bevelSegments:1}),paint,[0,0,z-d-r])
}
function bar(b:Forge,a:Point,c:Point,z:number,width:number,paint:Finish,d=2){
  const x=c[0]-a[0],y=c[1]-a[1]
  b.box([(a[0]+c[0])*.5,(a[1]+c[1])*.5,z],[Math.hypot(x,y),width,d],paint,0,[0,0,Math.atan2(y,x)])
}
function bolt(b:Forge,x:number,y:number,z:number,r=5){
  b.barrel([x,y,z],r+1.4,1.6,black,10)
  b.barrel([x,y,z+1.7],r,2.4,steel,8)
  b.box([x,y,z+3.1],[r*1.41,1.3,1],seal,0,[0,0,x*.061+y*.073])
}

// Single-line punch dies for the stamped serial plates.
const punch:Record<string,string>={V:'072',A:'618 35',G:'206854',T:'02 17',
  L:'068',Y:'042 47',N:'6082','6':'2068543','2':'025368','4':'035 28','0':'02860'}
function stamp(b:Forge,label:string,x:number,y:number,z:number){
  for(let j=0;j<label.length;j++){
    const left=x+(j-label.length*.5)*14+2
    const at=(s:string):Point=>[left+Number(s)%3*4.77,y+7-Math.floor(Number(s)/3)*7]
    for(const piece of (punch[label[j]]??'').split(' '))
      for(let k=1;k<piece.length;k++)bar(b,at(piece[k-1]),at(piece[k]),z,2.15,cream,1)
  }
}

/** Fixed top index and rotating hull tell the driver where the vehicle
 * will travel, even when the turret is looking straight back. */
function bearing(b:Forge,alien:boolean,trim:Finish){
  const x=-dialX
  b.barrel([x,0,17],36,7,alien?seam:rubber,32)
  b.ring([x,0,21],33,3,alien?patina:steel,[0,0,0],32)
  b.barrel([x,0,21],30,3,alien?shell:black,32)
  b.ring([x,0,23],29.4,.95,alien?plumWire:brass,[0,0,0],32)
  for(let j=0;j<24;j++){
    const a=TAU*j/24,r=j%6===0?6:j%3===0?4.7:2.6
    b.box([x+sin(a)*(28-r*.5),cos(a)*(28-r*.5),23.3],[j%6===0?2.45:1.55,r,1],
      j===0?warning:j%3===0?trim:rim,0,[0,0,-a])
  }
  plate(b,[[x-5.3,34],[x,25],[x+5.3,34]],26,2,0,alien?core:warning)
  plate(b,[[x-3.1,-29],[x,-24],[x+3.1,-29]],26,2,0,alien?rose:brass)
}

export function needle(kind:VehicleKind){
  const b=new Forge(.007)
  if(kind==='skimmer'){
    plate(b,[[0,21],[-11,-10],[0,-5],[11,-10]],0,1,.6,rose)
    plate(b,[[0,17],[-4,-3],[0,-1],[4,-3]],.9,.8,0,core)
    b.oval([0,-11,0],[2.5,4,1],pearl,[0,0,0],8)
  }else{
    plate(b,[[-6,-11],[-6,10],[0,20],[6,10],[6,-11]],0,1,.5,aquamarine)
    b.box([0,-2,.71],[5.3,16,1.1],seal)
    for(const side of [-1,1])b.box([side*9,-1,0],[2.7,21,1],rim)
    b.barrel([0,0,1.76],3.7,1.2,cream,10)
  }
  return b.geometry()
}

function bracing(b:Forge,s:number,aa:boolean,paint:Finish,edge:Finish){
  b.box([s*899,0,-12],[42,1030,17],rubber)
  b.box([s*881,0,-7],[6,1024,7],steel)
  b.box([s*877,0,-9],[3.3,1024,4],black)
  b.box([s*892,0,-3],[17,1024,10],paint)
  for(const d of [-1,1]){
    const x0=aa?d>0?749:778:d>0?704:729
    const x1=877,y0=d>0?490:478,y1=aa?d>0?309:338:d>0?381:363
    const pos=(u:number,v=0):Point=>[s*(x0+(x1-x0)*u),d*(y0+(y1-y0)*u+v)]
    plate(b,[pos(0),[s*x0,d*521],[s*921,d*521],[s*921,d*y1],pos(1)],2,17,2.8,paint)
    bar(b,pos(-.04,-4),pos(1.05,-4),0,8.2,black,6)
    bar(b,pos(.02,.8),pos(.99,.8),4,5.6,steel,4)
    bar(b,pos(.06,3.8),pos(.94,3.8),6,1.86,aa?silver:brass)
    bar(b,pos(.23,14),pos(.81,14),5,7,seal)
    for(let n=0;n<6;n++){
      const u=.26+n*.09
      bar(b,pos(u,14),pos(u+.058,14),6.5,3,n<2?edge:rim)
    }
    const x=s*(aa?847:831),y=d*(aa?435:449)
    b.box([x,y,5],[aa?23:36,aa?59:30,8],gunmetal,4,[0,0,d*s*(aa?.57:-.45)])
    b.barrel([x,y,11],11,6,black,12)
    b.barrel([x,y,14],9,6,aa?steel:gold,8)
    b.barrel([x,y,17],5.5,4,seal,8)
    b.box([x,y,19],[8,1.5,1.2],rim,0,[0,0,d*1.145])
    for(const f of [.28,.58,.88]){
      const [x,y]=pos(f,25)
      bolt(b,x,y,3,3.56)
    }
    for(let k=0;k<4;k++)b.box([s*867,d*(aa?422:427)+k*d*12,4],[25,7,5],black,0,[0,0,-s*d*.24])
    // Graduated optical witness marks, recessed into the inner seal.
    for(let j=0;j<9;j++){
      const y=d*(193+j*12)
      const w=j%4===0?10:4.7
      b.box([s*(877-w*.5),y,-8],[w,2.26,3],j%4===0?edge:steel)
    }
  }
}

function handle(b:Forge,s:number,aa:boolean,paint:Finish,edge:Finish){
  const x=dialX*s
  const side=(a:Point[])=>a.map(([u,v]):Point=>[u*s,v])
  const cut=aa?121:89
  plate(b,side([[886,161],[848,cut],[811,41],[811,-53],[858,-128],[886,-156],[924,-156],[924,161]]),6,22,4,black)
  plate(b,side([[887,145],[855,cut-5],[815,39],[815,-48],[863,-126],[913,-126],[913,145]]),12,8,2.9,paint)
  bar(b,[s*818,-54],[s*857,-117],14,4,steel)
  bar(b,[s*821,46],[s*856,cut-9],14,4,steel)
  b.box([s*884,0,14],[14,220,10],gunmetal)
  b.box([s*881,0,20],[2.2,162,4],aa?silver:brass)
  for(const d of [-1,1]){
    const y=d*79
    bolt(b,s*868,y,15)
    bolt(b,s*880,d*116,11,3.7)
    if(!aa){
      bar(b,[s*854,d*87],[s*880,d*129],18,8,varnish,7)
      bar(b,[s*854,d*89],[s*880,d*131],22,1.7,brass)
    }else{
      b.box([s*848,d*76,15],[15,26,4],seal)
      b.box([s*848,d*76,17],[8,20,4],edge)
    }
  }
  if(s<0){
    bearing(b,false,edge)
    for(const d of [-1,1]){
      b.box([x,d*50,15],[31,12,8],dark)
      b.box([x,d*50,20],[24,3,5],d===1?edge:rim)
    }
    return
  }
  b.box([x,0,17],[55,119,8],gunmetal,3)
  if(aa){
    // Separate feeds count all 38 rounds and the two wing missiles.
    b.box([x,3,22],[36,86,6],black,2)
    for(let n=0;n<38;n++){
      b.box([x+(n%2-.5)*16,Math.floor(n/2)*4.22-35,26],[13,2.86,2],
        lamp(n<6?0xff8041:0x79e8ea,1,n,38))
    }
    for(let j=0;j<2;j++){
      b.box([x+(j-.5)*25,52,22],[23,10,5],black)
      b.box([x+(j-.5)*25,52,25],[17,5.2,4],lamp(0xffaf55,4,j,2))
    }
    for(let j=0;j<5;j++)b.box([x+(j-2)*9.1,-47,24],[6.9,10,3],lamp(0xff6852,3,j,5))
  }else{
    for(let k=0;k<4;k++){
      const y=k*23-31
      b.box([x,y,23],[43,19,6],black,3)
      plate(b,[[x-17,y-5],[x+9,y-5],[x+17,y],[x+9,y+5],[x-17,y+5]],28,3,.78,
        lamp(k?0x84e8c1:0xffae64,1,k,4))
    }
    for(let j=0;j<6;j++)b.box([x+(j-2.5)*7,-48,23],[5,7.2,3],lamp(0xfbaa43,2,j,6))
  }
}

function terrestrial(b:Forge,aa:boolean){
  const paint=aa?navy:army,edge=aa?cyan:aquamarine
  // A shaded top visor, lower hand rest and their stepped window seals.
  for(const d of [-1,1]){
    const y=d*(d>0?490:478)
    b.box([0,y+d*19,-15],[1820,43,11],black)
    b.box([0,y+d*3,-9],[1820,6,6],rim)
    b.box([0,y+d*9,-3],[1820,9,9],rubber)
    b.box([0,y+d*24,1],[1820,24,7],paint)
  }
  for(const s of [-1,1]){
    bracing(b,s,aa,paint,edge)
    handle(b,s,aa,paint,edge)
    b.box([s*556,493,3],[249,8,7],gunmetal)
    b.box([s*560,490,7],[144,1.9,2],aa?silver:brass)
    const shoe:Point[]=[[s*168,-503],[s*168,-476],[s*194,-469],[s*339,-469],[s*361,-490],[s*361,-503]]
    plate(b,shoe,8,12,2,seal)
    for(let n=0;n<11;n++){
      const x=s*(212+n*10)
      b.box([x,-484,11],[7.2,17,5],gunmetal,0,[0,0,-s*.304])
      b.box([x,-484,14.4],[4.4,11.4,2],lamp(aa?0x75dfed:0xffc15a,2,n,11),0,[0,0,-s*.304])
    }
    bolt(b,s*192,-486,9,4)
    bolt(b,s*333,-486,9,4)
    plate(b,[[s*126,-477],[s*182,-477],[s*213,-507],[s*126,-507]],15,18,3,paint)
    b.barrel([s*162,-492,15],12,5,black,12)
    b.barrel([s*162,-492,21],9,10,aa?brass:steel,8)
    b.barrel([s*162,-492,26],5.7,4,dark,8)
    b.box([s*162,-492,28],[7.7,1.8,2],silver,0,[0,0,s*.64])
  }
  plate(b,[[-155,-513],[-136,-480],[-111,-464],[111,-464],[136,-480],[155,-513]],12,29,3,gunmetal)
  b.box([0,-484,15],[206,32,8],aa?seal:cell,4)
  b.box([0,-484,20],[130,26,4],black)
  stamp(b,aa?'LYN 40':'VAGT 62',0,-484,23)
  for(const s of [-1,1]){
    bolt(b,s*57,-484,23,3.8)
    for(let j=0;j<3;j++)b.box([s*(75+j*9),-484,21],[4.5,17,2],aa?edge:warning,0,[0,0,.26*s])
    b.box([s*124,-489,18],[17,17,10],black)
    b.barrel([s*124,-489,24],7,5,gold,12)
    const guide=aa&&s>0?lamp(0xff7854,3,49,50):lamp(0x71ffd0,2,49,50)
    b.oval([s*124,-489,27],[5.3,5.3,3.1],guide,[0,0,0],10)
  }
}

/** Manta ribs are woven around a continuous organic aperture. The
 * porcelain vanes ride above a dark flexible gasket and lit inner seam. */
function sweep(b:Forge,s:number,d:number){
  const upper=d===1
  const path:P[]=upper?
    [[531,495,-5],[665,489,-6],[747,476,-7],[810,444,-6],[854,379,-7],[873,302,-5]]:
    [[547,492,-5],[688,478,-6],[742,463,-7],[809,427,-8],[847,382,-6],[870,302,-5]]
  const turn=(u:number,z:number)=>path.map(([x,y],j):P=>[s*(x+u*j/5),d*(y+u*(1-j/5)),z])
  const curve=turn(0,-5)
  plate(b,[...curve.map(([x,y]):Point=>[x,y]),[s*920,d*256],[s*922,d*528],[s*533,d*528]],1,18,1,shell)
  b.pipe(curve,6,seam,16,6)
  b.pipe(turn(5,2),3.2,patina,16,6)
  b.pipe(turn(9,4),1.68,rose,16,5)
  b.pipe(turn(27,4),8,plum,16,6)
  b.pipe(turn(22,9),2.3,plumWire,16,5)
  b.pipe(turn(43,7),7,pearl,16,6)
  for(let n=0;n<4;n++){
    const t=-s*d*(.44+n*.24)
    const a=PI*.5*(n+.8)/5
    const x=s*(710+179*sin(a)),y=d*((upper?357:336)+142*cos(a))
    b.oval([x,y,10],[34-n*2.7,14,9],n===1?patina:pearl,[0,0,t],10)
    b.oval([x,y,17.4],[22-n,5,4.2],shell,[0,0,t],8)
    b.oval([x,y,20.2],[15.2-n,2.4,2.6],rose,[0,0,t],7)
  }
}

function iris(b:Forge,s:number){
  const x=s*dialX
  b.box([s*893,0,-17],[38,946,11],shell)
  b.box([s*878,0,-9],[5,863,9],plumWire)
  b.box([s*882,0,-3],[3,881,5],plum)
  b.oval([s*884,0,0],[64,129,16],seam,[0,0,0],18)
  b.oval([s*877,0,6],[48,109,10],plum,[0,0,0],18)
  for(const d of [-1,1]){
    const points:P[]=[[881*s,188*d,-3],[860*s,121*d,2],[829*s,77*d,5],[818*s,35*d,7],[815*s,0,8]]
    b.pipe(points,6.6,bone,16,8)
    b.pipe(points.map(([x,y,z]):P=>[x+9*s,y,z+1]),2.42,patina,15,7)
    b.pipe(points.map(([x,y,z]):P=>[x+14*s,y,z+2]),1.64,rose,15,6)
    b.oval([864*s,118*d,8],[9,53,6],pearl,[0,0,-s*d*.388],13)
    b.oval([866*s,115*d,14],[2.67,21,3],shell,[0,0,-s*d*.389],9)
    b.oval([855*s,84*d,21],[12,21,8],seam,[0,0,-s*d*.571],12)
    b.oval([855*s,84*d,27],[6.9,15,4],lamp(0xff8bc4,4,d===1?1:0,2),[0,0,-s*d*.571],10)
  }
  if(s<0){
    b.oval([x,0,4],[40,61,11],shell,[0,0,0],16)
    bearing(b,true,rose)
    for(const d of [-1,1]){
      const arc:P[]=[[s*816,33*d,23],[s*843,53*d,24],[s*871,43*d,23],[s*886,24*d,21]]
      b.pipe(arc,2.9,plumWire,14)
      b.oval([s*844,53*d,24],[6.8,8.2,3],core,[0,0,0],10)
    }
  }else{
    for(let n=0;n<7;n++){
      const x=s*(844+(n-3)**2*1.35),y=(n-3)*17
      const angle=(3-n)*.148
      b.oval([x,y,21],[22.7,8.1,7],shell,[0,0,angle],10)
      b.oval([x,y,26],[18.7,5.6,4.1],lamp(0xff6bab,1,n,7),[0,0,angle],10)
    }
    for(let j=0;j<7;j++){
      const y=(j-3)*14
      b.oval([s*877,y,25],[3.1,5,2.1],lamp(0xffc496,3,j,7),[0,0,0],8)
    }
  }
}

function organic(b:Forge){
  b.box([0,502,-12],[1580,23,9],shell)
  b.box([0,492,-7],[1548,2.4,5],patina)
  b.box([0,-505,-16],[1580,42,7],seam)
  b.box([0,-486,-10],[1548,4,5],plumWire)
  for(const s of [-1,1]){
    iris(b,s)
    for(const d of [-1,1])sweep(b,s,d)
    const horn:P[]=[[0,-479,2],[64*s,-480,6],[186*s,-488,6],[277*s,-482,3],[397*s,-489,4]]
    b.pipe(horn,8.9,plum,25,9)
    b.pipe(horn.map(([x,y,z]):P=>[x,y+6,z+6]),1.84,patina,25,6)
    for(let j=0;j<11;j++){
      const x=(102+j*14)*s,y=-487-(j>4?8-j:3+j*.24)
      b.oval([x,y,12],[5.5,11,5],shell,[0,0,-s*.48],7)
      b.oval([x,y,15],[3.2,8.1,3],lamp(0xff77ac,2,j,11),[0,0,-s*.48],7)
    }
    b.oval([58*s,-484,17],[40,17,11],pearl,[0,0,-s*.21],13)
    b.oval([48*s,-482,26],[31,8.8,4.5],seam,[0,0,-s*.21],11)
    b.oval([48*s,-482,30],[25,3,2],rose,[0,0,-s*.21],11)
  }
  b.oval([0,-485,19],[32,25,14],shell,[0,0,0],18)
  b.ring([0,-485,29],19.4,3.1,patina)
  b.oval([0,-485,31],[15,15,8],plum,[0,0,0],15)
  b.oval([0,-485,37],[6,14,4],lamp(0xffc8de,2,49,50),[0,0,0],11)
}

export function frame(kind:VehicleKind){
  const b=new Forge(.0046)
  if(kind==='skimmer')organic(b)
  else terrestrial(b,kind==='aa')
  return b.geometry()
}
