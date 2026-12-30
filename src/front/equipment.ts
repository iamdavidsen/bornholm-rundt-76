import * as T from 'three/webgpu'
import {Forge,steel,gunmetal,dark,rubber,gold,silver,bone,plum,pink,cyan,cell,blaze,
  seam,varnish,type P,type Finish} from './workshop'
import {support,trigger} from './gauntlets'
import type {Side} from './battleTypes'
import type {SmallArm} from './ballistics'
import {arms,armProfile} from './arsenal'

export type Held=SmallArm|'launcher'
interface Dims {
  length:number;sight:number;grip:number;reach:number;seat:number;width:number
}
const compact: Dims={length:.536,sight:.078,grip:.304,reach:.35,seat:.088,width:.032}
const form:Record<Held,Dims>={
  rifle:{length:.915,sight:.112,grip:.242,reach:.585,seat:.073,width:.039},
  pulse:{length:.906,sight:.118,grip:.239,reach:.56,seat:.066,width:.041},
  pistol:compact,
  marksman:{length:1.074,sight:.124,grip:.213,reach:.67,seat:.068,width:.042},
  shotgun:{length:.95,sight:.099,grip:.248,reach:.622,seat:.085,width:.037},
  launcher:{length:1.005,sight:.151,grip:.274,reach:.603,seat:.121,width:.046}
}
const hilt=[0x64422b,.487,.09,0,2] as const
const blue=[0x172b3b,.309,.59] as const
const enamel=[0x29465b,.366,.542] as const
const ivory=[0xd9d3bb,.334,.42] as const
const amber=[0xffae41,.206,.28,1.12] as const
const pearl=[0x963c6c,.23,.47,.71,3] as const
const iris=[0xdc447b,.25,.23,1.39,3] as const
const ocean=[0x111f2a,.394,.69] as const
const cyanGlass=[0x224554,.094,.681] as const
const violet=[0x5b405d,.23,.7,0,3] as const
const milk=[0xffe6d3,.246,.38,0,3] as const
const carmine=[0x7d2c50,.33,.41] as const
const sea=[0x3e5548,.489,.384] as const
const redShell=[0x9d251b,.484,.038] as const

/** Reuse the hull for the shell going in and the spent one coming out.
 * The small recessed centre is the primer at the rear. */
export function shotgunHull(b:Forge){
  b.barrel([0,0,-.006],.011,.057,redShell,16)
  b.barrel([0,0,.026],.0114,.014,gold,16)
  b.barrel([0,0,.033],.0125,.002,brassRing,16)
  b.barrel([0,0,.034],.0042,.002,silver,10)
  for(let i=0;i<2;i++)b.barrel([0,0,.009-i*.007],.0111,.002,ivory,16)
}

function screw(b:Forge,x:number,y:number,z:number,r=.004){
  const n=Math.sign(x)
  b.rod([x,y,z],[x+.002*n,y,z],r,gunmetal,r,12)
  b.rod([x+.002*n,y,z],[x+.003*n,y,z],r*.537,silver,r*.56,6)
  b.rod([x+.003*n,y,z],[x+.0032*n,y,z],r*.355,dark,r*.33,6)
}

function grip(b:Forge,z:number,alien:boolean){
  b.box([0,-.093,-z+.006],[.046,.151,.069],alien?plum:hilt,.01,[-.17,0,0])
  b.box([0,-.154,-z+.015],[.051,.019,.072],rubber,.004,[-.17,0,0])
  for(const s of [-1,1]){
    b.box([s*.023,-.082,-z],[.004,.095,.049],alien?seam:rubber,.001,[-.17,0,0])
    for(let i=0;i<5;i++)b.box([s*.026,-.058-i*.014,-z+i*.002],[.004,.005,.044],alien?pink:gunmetal,.001,[-.25,0,0])
  }
  b.pipe([[0,-.046,-z-.036],[0,-.049,-z-.11],[0,-.074,-z-.101],[0,-.08,-z-.023]],.005,alien?violet:steel,14,8)
  b.pipe([[0,-.032,-z-.058],[0,-.057,-z-.067],[0,-.069,-z-.058]],.004,alien?gold:blaze,7,9)
}
function sight(b:Forge,d:Dims,kind:Held,alien:boolean){
  const z=kind==='pistol'?-.321:-.244,y=d.sight
  const side=alien?bone:steel,face=alien?pink:cyan
  if(kind==='marksman'){
    // Open, concentric mechanical rings. The actual world is magnified
    // through the optic by the lens, so the crosshair remains parallax free.
    for(let i=0;i<10;i++){
      const radius=.0469+Math.sin(i*.48)*.0011
      b.ring([0,y,z-.013*i],radius,.0082,alien?plum:gunmetal,[0,0,0],40)
    }
    b.ring([0,y,z+.004],.044,.004,side,[0,0,0],46)
    b.ring([0,y,z+.008],.041,.00126,alien?pink:gold,[0,0,0],50)
    b.ring([0,y,z-.106],.043,.0036,face)
    for(let i=0;i<28;i++){
      const w=i*Math.PI*2/28
      b.box([Math.cos(w)*.053,y+Math.sin(w)*.053,z-.022],[.007,.005,.034],i===7?face:side,.0007,[0,0,w])
    }
    b.rod([0,y+.045,z-.085],[0,y+.074,z-.085],.027,alien?violet:blue,.023,24)
    b.rod([0,y+.07,z-.085],[0,y+.076,z-.085],.021,gold,.021,24)
    b.rod([-.045,y,z-.086],[-.077,y,z-.086],.021,side,.024,24)
    b.rod([-.076,y,z-.086],[-.08,y,z-.086],.022,alien?pink:ocean,.022,24)
    b.box([0,y-.06,z-.064],[.063,.041,.086],alien?violet:steel,.008)
    for(const s of [-1,1]){
      b.box([s*.032,y-.059,z-.064],[.009,.036,.101],alien?plum:gunmetal,.003)
      screw(b,s*.038,y-.06,z-.056)
    }
    for(let i=0;i<42;i++){
      const a=i/42*Math.PI*2
      b.box([Math.cos(a)*.047,y+Math.sin(a)*.047,z+.008],[i%7?.003:.005,.00091,.0012],i%7?gold:alien?iris:ivory,0,[0,0,a])
    }
    return
  }
  if(kind==='shotgun'||kind==='pistol'){
    if(kind==='shotgun')b.box([0,y-.041,z],[.049,.021,.051],alien?plum:gunmetal,.003)
    b.box([0,y-.024,z],[.063,.024,.056],alien?violet:steel,.004)
    for(const s of [-1,1]){
      b.box([.023*s,y-.01,z],[.013,.032,.037],side,.002)
      b.barrel([.022*s,y,z+.019],.003,.002,face,12)
    }
    const front=-d.length+.031,bead=y-(kind==='pistol'?.006:.011)
    b.box([0,(bead+.012)/2,front],[.01,bead-.019,.024],alien?plum:steel,.003)
    b.barrel([0,bead-.003,front+.009],.0044,.02,face)
    return
  }
  const launcher=kind==='launcher'
  const r=launcher?.057:.046
  b.box([0,y-r-.018,z-.015],[.088,.043,.114],alien?violet:gunmetal,.007)
  for(const s of [-1,1]){
    b.box([r*s*.895,y-.05,z+.006],[.022,.03,.044],alien?violet:blue,.005,[.117,0,-s*.13])
    b.box([r*s*.933,y-.045,z+.026],[.014,.011,.005],alien?plum:gunmetal,.0016,[0,0,-s*.13])
    b.box([s*r*.914,y-.047,z+.03],[.01,.003,.002],alien?iris:amber,.0007)
    b.rod([r*s,y-.047,z+.017],[r*s*.869,y+.023,z-.003],.0078,side,.0061)
    if(alien){
      b.oval([r*s*.884,y+.023,z-.002],[.0067,.009,.007],violet)
      b.oval([r*s*.563,y+.042,z-.001],[.0094,.007,.007],gold)
      b.pipe([[r*s*.9,y+.012,z],[r*s*.754,y+.043,z-.007],[r*s*.317,y+.052,z+.003]],.0033,iris)
    }else{
      b.oval([r*s*.862,y+.022,z-.003],[.0063,.0065,.0067],steel)
      b.oval([r*s*.57,y+.039,z-.001],[.0065,.0064,.0064],steel)
      b.rod([s*.009,y+.039,z-.001],[s*.014,y+.039,z-.001],.0071,gold,.0072)
    }
    b.rod([r*s*.869,y+.023,z-.003],[r*s*.564,y+.039,z-.001],.0061,side,.0058)
    b.rod([r*s*.564,y+.039,z-.001],[0,y+.039,z-.001],.0058,side,.0067)
    b.rod([s*.042,y-.046,z+.034],[s*.036,y-.019,z+.028],.0083,alien?plum:blue,.005)
    b.box([s*.035,y-.024,z+.034],[.008,.005,.005],face,.001)
    b.barrel([s*.032,y-.065,z+.042],.0046,.005,gold,9)
  }
  if(launcher){
    b.ring([0,y,z-.004],.051,.003,alien?plum:gold)
    for(let i=0;i<13;i++)b.box([-.027+.0045*i,y-.052,z+.044],[.0023,.004,.002],i%4?ivory:face)
  }
  b.box([0,y-.051,z+.043],[.024,.007,.004],cyanGlass,.001)
  b.box([0,y-.05,z+.047],[.011,.002,.001],face)
}

/** Recessed paired witness lights alongside the sight. Each row, left
 * and right together, is a fixed number of indices in one rigid mesh.
 * Shorten the range of that mesh as the magazine runs down. */
function gauge(b:Forge,d:Dims,kind:Held,alien:boolean,mat:T.Material){
  const iron=kind==='shotgun'||kind==='pistol'
  const x=iron?.023:.039,y=d.sight
  const z=kind==='pistol'?-.289:iron?-.212:-.202
  const rows=kind==='shotgun'?armProfile(kind,alien?'alien':'human').clip:6
  const step=kind==='shotgun'?.0168/rows:iron?.0021:.0037
  const center=iron?y-.014:y-.037
  const width=iron?.009:.0086
  const lights=new Forge(3.2)
  for(const s of [-1,1]){
    b.box([s*x,center,z-(iron?.008:.004)],[width+.001,rows*step+.003,iron?.016:.007],alien?plum:gunmetal,.001)
    b.box([s*x,center,z],[width-.001,rows*step+.001,.0015],dark,.0004)
  }
  for(let i=0;i<rows;i++){
    const paint=i===0?amber:alien?iris:cyan
    for(const s of [-1,1]){
      lights.box([s*x,center+(i-(rows-1)*.5)*step,z+.001],[width-.003,step*.56,.0008],paint)
    }
  }
  const mesh=lights.mesh('Magazine indicators',mat)
  mesh.receiveShadow=false
  return {mesh,rows,stride:mesh.geometry.index!.count/rows}
}

function action(b:Forge,m:Forge,slide:Forge,kind:Held,d:Dims){
  const short=kind==='pistol',pump=kind==='shotgun',scope=kind==='marksman'
  const width=short?.032:.041,top=short?.047:pump?.049:.058
  const receiver=short?blue:pump?gunmetal:scope?sea:enamel
  grip(b,d.grip,false)
  const front=short?-.469:pump?-.491:-.54
  b.loft([[front,0,.002,width*.79,.036],[front+.041,0,0,width,top*.84],
    [-.248,0,0,width,top],[-.167,0,-.002,width*.927,top*.97],[-.13,0,-.008,width*.87,top*.78]],receiver,16,.39)
  if(!short){
    b.loft([[-.233,0,-.021,.031,.048],[-.149,0,-.024,.039,.065],
      [-.068,0,-.046,.044,.072],[.049,0,-.062,.047,.085]],pump?varnish:rubber,12,.54)
    b.box([0,.058,-.334],[.051,.012,.356],gunmetal,.002)
    if(!pump){
      b.box([0,.047,-.161],[.049,.011,.044],steel,.003)
      for(const s of [-1,1]){
        b.box([s*.024,.044,-.23],[.008,.017,.19],steel,.0015)
        b.rod([s*.02,.032,-.172],[s*.02,.051,-.172],.0056,brassRing,.0045,12)
      }
      for(let i=-1;i<=1;i++)b.box([i*.009,.053,-.15],[.005,.002,.014],i===0?ivory:gold,.0006)
    }
    if(!pump)for(let i=0;i<17;i++)
      b.box([0,.0668,-.165-i*.02],[.057,.0065,.012],i===7?steel:blue,.0016)
  }
  for(const s of [-1,1]){
    const x=s*width
    b.box([x,-.008,-.301],[.009,.047,.231],short?steel:ocean,.005)
    for(let j=0;j<3;j++)screw(b,x*1.12,-.023,-.198-j*.094,.005)
    b.box([x*1.13,.002,-.212],[.012,.013,.028],silver,.002,[0,0,.26*s])
    b.box([x*1.255,.002,-.213],[.003,.005,.017],blaze,.001)
    b.box([x*.995,-.029,-.429],[.006,.025,.052],hilt,.002)
    const w=short?7:13
    for(let j=0;j<w;j++)b.box([x,.024,-.186-j*.009],[.003,.019,.0037],dark,.0006,[.141,0,0])
    b.box([x,.024,-.384],[.006,.016,.132],dark,.002)
    slide.box([x*1.08,.023,-.358],[.014,.012,.081],silver,.001)
    if(s<0)slide.rod([x,.021,-.327],[x-.03,.021,-.311],.0062,steel,.0095)
  }
  if(short){
    slide.box([0,.035,-.333],[width*1.84,.038,.314],enamel,.005)
    for(let i=0;i<5;i++)slide.box([0,.055,-.225-i*.013],[.048,.002,.004],steel)
    b.barrel([0,0,-.485],.023,.109,steel)
    b.ring([0,0,-.521],.023,.003,gold)
    m.box([0,-.109,-d.grip],[.038,.141,.064],gunmetal,.004)
    m.box([0,-.18,-d.grip+.019],[.054,.021,.073],blue,.004)
    return
  }
  b.barrel([0,.003,(-d.length+front)*.5],pump?.021:.016,d.length+front+.045,steel)
  if(pump){
    b.barrel([0,-.039,-.68],.018,.462,ocean)
    b.barrel([0,-.039,-.901],.023,.033,brassRing)
    b.box([0,-.037,-.405],[.075,.061,.109],hilt,.006)
    b.box([0,-.068,-.414],[.05,.006,.087],steel,.002)
    b.box([0,-.071,-.414],[.035,.004,.077],dark,.001)
    for(const s of [-1,1])b.box([s*.017,-.074,-.414],[.003,.003,.071],brassRing,.001)
    shotgunHull(m)
  }else{
    m.loft([[-.484,0,-.099,.028,.141],[-.453,0,-.098,.03,.146],
      [-.364,0,-.094,.029,.145],[-.353,0,-.092,.027,.136]],scope?rubber:blue,12,.27)
    for(const s of [-1,1])for(let i=0;i<4;i++){
      const x=s*.03,z=-.376-i*.027
      m.box([x,-.146,z],[.003,.149,.007],gunmetal,.001,[.091,0,0])
    }
    m.box([0,-.24,-.422],[.069,.023,.146],rubber,.004)
    m.box([0,-.168,-.421],[.064,.014,.134],scope?ivory:blaze,.002)
  }
  const sleeve=d.length-(pump?.033:scope?.145:.108)
  b.barrel([0,.002,-(d.length+sleeve)/2],pump?.024:.026,d.length-sleeve+ .012,gunmetal)
  b.ring([0,.002,-sleeve],.026,.0033,gold)
  if(!pump)for(let i=0;i<6;i++)b.ring([0,.002,-sleeve-.013-i*.012],.026,.0017,i===0?blaze:steel)
  b.ring([0,.002,-d.length],.023,.004,steel)
  b.box([0,scope?.023:.038,-.767],[.024,scope?.021:.053,.04],steel,.005)
  if(!pump){
    b.box([0,.029,-.607],[.069,.039,.184],gunmetal,.004)
    for(const s of [-1,1])for(let i=0;i<6;i++)
      b.box([s*.035,.032,-.538-i*.026],[.006,.014,.014],steel,.002)
  }
}
const brassRing=[0x926934,.312,.79] as const
function tubes(b:Forge,m:Forge,d:Dims){
  grip(b,d.grip,false)
  b.barrel([0,0,-.48],.076,1.025,cell,36)
  b.box([0,-.054,-.346],[.068,.064,.272],gunmetal,.012)
  b.box([0,.068,-.338],[.061,.029,.398],steel,.006)
  for(const [z,r]of [[-.901,.083],[-.686,.08],[-.579,.081],[-.37,.078],[-.261,.079],[-.161,.082]]){
    b.barrel([0,0,z],r,.014,gunmetal)
    b.ring([0,0,z-.01],r,.0037,gold)
  }
  for(let i=0;i<4;i++)b.barrel([0,0,-.811-i*.015],.077,.009,i===1?ivory:blaze)
  b.barrel([0,0,-.98],.093,.061,gunmetal)
  b.barrel([0,0,-.048],.092,.19,rubber)
  for(let i=0;i<12;i++){
    const t=i*Math.PI/6
    b.box([Math.cos(t)*.083,Math.sin(t)*.083,-.759],[.01,.018,.046],dark,.004,[0,0,t])
  }
  m.barrel([0,0,-.94],.071,.435,dark)
  m.barrel([0,0,-1.082],.072,.053,blaze)
  m.barrel([0,0,-1.148],.068,.096,steel)
}

function fore(b:Forge,kind:Held,d:Dims,alien:boolean){
  if(kind==='pistol'||kind==='launcher')return
  const w=d.width,h=d.seat,l=-d.reach
  const style=alien?plum:kind==='marksman'?rubber:varnish
  b.loft([[l-.121,0,-h+.024,w*.825,.021],[l-.109,0,-h+.025,w*.996,.029],[l-.074,0,-h+.026,w,.034],
    [l+.079,0,-h+.03,w,.033],[l+.108,0,-h+.029,w*.987,.033],[l+.13,0,-h+.02,w*.821,.023]],style,20,.566)
  for(const s of [-1,1]){
    for(let i=0;i<11;i++){
      const z=l+.088-i*.0173
      b.box([s*w,-h+.026,z],[.003,.029,.0053],i===0?alien?pink:gold:alien?seam:kind==='marksman'?steel:hilt,.001,[.19,0,0])
    }
    b.pipe([[s*w*.86,-h+.051,l-.103],[s*w,-h+.048,l-.009],[s*w*.94,-h+.049,l+.092]],.0026,alien?bone:brassRing)
    b.box([s*w*.75,-h+.023,l+.095],[.016,.046,.026],alien?bone:brassRing,.004,[.18,0,0])
  }
}

function resonator(b:Forge,m:Forge,slide:Forge,kind:Held,d:Dims){
  const short=kind==='pistol',wide=kind==='launcher',pump=kind==='shotgun',scope=kind==='marksman'
  const f=-d.length,w=wide?.078:short?.038:pump?.061:.049,h=wide?.086:short?.047:pump?.055:.061
  const t=short?-.459:wide?-.717:-.635,back=short?-.171:-.086
  const edge:Finish=scope?gold:wide?carmine:milk
  grip(b,d.grip,true)
  b.loft([[f+.026,0,0,w*.51,h*.58],[t,0,.005,w*.79,h*.915],[-.424,0,.008,w,h],
    [-.314,0,.006,w*1.094,h],[-.22,0,.001,w*.91,h*.845],[back,0,-.013,w*.818,h*.811]],plum,24,.84)
  b.loft([[t,0,-.007,w*.761,h*.644],[-.355,0,.013,w*.975,h*.998],
    [-.204,0,.025,w*.897,h*.887],[back-.032,0,-.004,w*.611,h*.663]],violet,18)
  b.oval([0,-.022,back-.032],[w,.054,short?.049:.107],seam,[.14,0,0],21)
  const tip=short?-.449:scope?f+.174:f+.051
  b.barrel([0,0,(tip+f)*.5],w*.57,tip-f+.035,seam)
  for(let i=0;i<(short?2:6);i++){
    const z=f-.008+i*(short?.026:.014)
    slide.ring([0,0,z],w*(.464+.043*i),w*.112,i===1||i===4?pink:i===2?gold:violet)
  }
  for(const s of [-1,1]){
    const x=w*s,turn=.173*s
    b.loft([[f+.014,x*.585,h*.39,w*.051,h*.13,turn],[tip,x*.773,h*.418,w*.19,h*.456,turn],
      [t+.028,x*.844,h*.219,w*.31,h*.771,turn],[t+.101,x*.777,-h*.132,w*.369,h*.837,turn],
      [t+.183,x*.521,-h*.37,w*.259,h*.472,turn]],bone,18)
    const p0:P=[x*.971,h*.71,t+.071],p1:P=[x*1.146,h*.441,-.375],p2:P=[x*.774,h*.466,-.219]
    b.pipe([p0,p1,p2],.009,seam,16,10)
    b.pipe([[p0[0]*1.031,p0[1]+.003,p0[2]],[p1[0]*1.04,p1[1]+.004,p1[2]],[p2[0]*1.04,p2[1]+.004,p2[2]]],.005,pink)
    b.oval([x,-.004,-.336],[w*.32,h*.65,short?.085:.098],dark,[.13,0,.22*s])
    m.oval([x*1.14,.001,-.327],[w*.226,h*.477,short?.064:.081],carmine,[.137,0,.25*s])
    m.oval([x*1.311,.003,-.323],[w*.075,h*.306,short?.035:.063],pearl,[.122,0,.267*s])
    m.oval([x*1.373,.005,-.322],[w*.04,h*.111,short?.024:.049],iris,[.122,0,.267*s])
    for(let k=0;k<4;k++){
      const v=-.279-k*.027
      b.pipe([[x*1.24,-h*.46,v+.012],[x*1.43,.004,v-.001],[x*1.19,h*.589,v-.025]],.0037,gold,9,7)
    }
    for(let j=0;j<5;j++){
      const z=-.257-j*.034
      const breadth=w*(1-(j-2.5)**2*.061)
      b.pipe([[x*.677,-h*.681,z+.02],[s*(breadth+w*.37),-h*.364,z],[s*(breadth+w*.421),h*.24,z-.016]],
        j===0?.008:.004,j===0?gold:bone,8,7)
    }
    b.loft([[-.312,x*.75,-h*.08,.009,.012],[-.24,x*.95,.014,w*.226,h*.87,turn],
      [-.188,x*.817,.011,w*.306,h*.741,turn],[back-.019,x*.514,.009,w*.315,h*.424,turn],
      [back+.019,x*.17,-.021,.0015,.004,turn]],edge,20)
    const jewel:P=[x*.87,.036,-.207]
    b.oval(jewel,[.011,.023,.042],plum,[.237,.3*s,.072*s])
    b.oval([jewel[0]*1.044,.045,-.2],[.009,.013,.024],pearl,[.237,.302*s,.054*s])
    b.oval([jewel[0]*1.049,.048,-.198],[.006,.013,.014],iris,[.237,.267*s,.054*s])
    b.pipe([[x*.651,h*.684,-.241],[x*.892,h*.826,-.209],[x*.853,h*.66,-.183],[x*.562,h*.41,-.145]],.003,gold)
    if(pump||wide){
      const offset=wide?.028:.012
      b.loft([[f+.041,x*1.14,.033,.005,.006],[f+.149,x*1.46,.049+offset,.018,.032],
        [f+.19,x*1.42,.041+offset,.023,.034],[t,x*1.11,.009,.017,.032],[t+.101,x*.754,-.019,.008,.003]],
        pump?plum:carmine,20)
      b.rod([x*1.327,.057+offset,f+.152],[x*1.456,.073+offset,f+.144],.012,iris,.01)
      b.pipe([[x*1.12,.035,f+.041],[x*1.42,.048+offset,f+.116],[x*1.501,.061+offset,f+.202],[x,0,t]],.0037,gold)
    }
    if(!short){
      for(let j=0;j<7;j++){
        const z=tip+.017*j
        slide.rod([x*.937,h*.482,z],[x*.944,h*.61,z+.006],.0042,j===1||j===5?pink:seam,.003,8)
      }
      if(wide||pump){
        b.loft([[f-.011,x*.998,-.023,.008,.013],[f+.051,x*.964,.011,.021,.047],
          [f+.164,x*.87,.012,.026,.057],[t+.064,x*.664,.012,.014,.032]],wide?bone:violet)
        b.pipe([[x*.973,.004,f],[x*1.289,.011,f+.066],[x*1.181,.037,f+.162]],.0057,pink)
      }
    }
  }
  if(!short){
    b.loft([[-.219,0,-.036,.031,.048],[-.123,0,-.027,.049,.052],[-.034,0,-.041,.039,.071],
      [.073,0,-.061,.024,.083]],violet)
    b.oval([0,.021,-.131],[w*.74,.024,.073],bone,[.192,0,0],20)
    b.pipe([[0,.054,-.187],[0,.042,-.118],[0,.026,-.074]],.0033,pink)
  }
}

/** Enamel inspection stamp, in the local surface plane. */
function inspection(kind:Held){
  const c=document.createElement('canvas')
  c.width=640;c.height=128
  const g=c.getContext('2d')!
  g.fillStyle='#192832';g.fillRect(0,0,640,128)
  g.fillStyle='#d2be92';g.fillRect(6,5,628,118)
  g.fillStyle='#112131';g.fillRect(10,9,620,110)
  g.fillStyle='#dbc89d';g.font='900 57px sans-serif'
  g.fillText(arms.human[kind].toUpperCase(),30,70,423)
  g.font='600 25px monospace'
  g.fillText('Ø-VÆRK   ·   BHM  427-1',31,104)
  g.fillStyle='#c37e41';g.fillRect(481,10,149,109)
  g.fillStyle='#10171c';g.font='900 87px sans-serif';g.fillText('76',491,96)
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
  const plane=new T.Mesh(new T.PlaneGeometry(.123,.0246),
    new T.MeshStandardMaterial({map,metalness:.37,roughness:.43}))
  plane.position.set(kind==='pistol'?-.037:-.0461,-.005,-.289)
  plane.rotation.y=-Math.PI*.5;plane.receiveShadow=true
  return plane
}

/** One rigid draw per moving part. The support hand travels with the
 * slide on the pump action, or detaches from the fore-end to reload. */
export class HeldModel {
  readonly root=new T.Group()
  readonly slide=new T.Group()
  readonly hand=new T.Group()
  readonly magazine=new T.Group()
  readonly muzzle=new T.Object3D()
  readonly eject=new T.Object3D()
  readonly feed=new T.Vector3()
  private readonly indicator?:ReturnType<typeof gauge>
  readonly d:Dims
  constructor(readonly kind:Held,readonly side:Side,mat:T.Material){
    const isChoir=side==='alien',d=this.d=form[kind]
    this.root.name=arms[side][kind]
    const b=new Forge(3.075),m=new Forge(3.47),r=new Forge(3.35)
    if(isChoir)resonator(b,m,r,kind,d)
    else if(kind==='launcher')tubes(b,m,d)
    else{
      action(b,m,r,kind,d)
      this.root.add(inspection(kind))
    }
    const left=support(isChoir,d.reach,d.seat,d.width)
    const pump=kind==='shotgun'&&!isChoir
    // The fore-end stays on the action while the support hand reaches
    // beneath the receiver. The Choir's shatter weapon has no pump.
    fore(pump?r:b,kind,d,isChoir)
    sight(b,d,kind,isChoir)
    if(kind!=='marksman'&&kind!=='launcher'){
      this.indicator=gauge(b,d,kind,isChoir,mat)
      this.root.add(this.indicator.mesh)
    }
    const glove=left.mesh('Brace',mat),cell=m.mesh('Cell',mat)
    this.hand.position.set(0,-d.seat,-d.reach)
    glove.position.copy(this.hand.position).negate()
    this.hand.add(glove)
    if(isChoir)this.feed.set(0,0,-.327)
    else if(kind==='pistol')this.feed.set(0,-.164,-d.grip)
    else if(kind==='launcher')this.feed.set(0,0,-.94)
    else if(pump)this.feed.set(0,-.083,-.418)
    else this.feed.set(0,-.158,-.421)
    if(!pump)cell.position.copy(this.feed).negate()
    this.magazine.position.copy(this.feed)
    this.magazine.add(cell)
    if(kind!=='launcher'||isChoir)this.slide.add(r.mesh('Slide',mat))
    this.muzzle.position.set(0,0,-d.length-.018)
    this.eject.position.set(.053,.028,-.32)
    this.root.add(b.mesh('Carrier',mat),this.hand,trigger(isChoir,d.grip).mesh('Glove',mat),
      this.slide,this.magazine,this.muzzle,this.eject)
    this.root.traverse(o=>{o.castShadow=false})
  }
  rounds(loaded:number,capacity:number){
    if(!this.indicator)return
    const {mesh,rows,stride}=this.indicator
    mesh.visible=loaded>0
    mesh.geometry.setDrawRange(0,Math.ceil(rows*loaded/capacity)*stride)
  }
}
