import * as T from 'three/webgpu'
import {random,TAU} from '../math'
import {Forge,steel,gunmetal,dark,plum,gold,bone,silver,cell,warm,seam,rubber,type Finish,type P} from './workshop'
import type {Work} from './fieldworks'

const canvas=[0x555940,.914,.026,0,1] as const
const shade=[0x323d32,.844,.046,0,1] as const
const tape=[0xb0a989,.77,.13,0,1] as const
const khaki=[0x99805c,.817,.021,0,1] as const
const lumber=[0x8e6341,.78,.021,0,2] as const
const creosote=[0x503c2f,.86,.021,0,2] as const
const oxidised=[0x714e37,.721,.51] as const
const white=[0xeee7d0,.54,.24] as const
const signal=[0xc9462b,.415,.31] as const
const lamp=[0xff8a1b,.31,.16,2.1] as const
const plinth=[0x675f53,.91,.016] as const
const iron=[0x292c26,.54,.62] as const
const soot=[0x2a2923,.92,.07] as const
const packs:Finish[]=[khaki,[0x87785b,.941,.018,0,1],[0x9d8c6b,.88,.014,0,1],[0x706954,.86,.014,0,1]]
const {sin,cos,PI}=Math

/** Alternating the joints of the two faces prevents a visible grid of
 * identical sacks. Pinch one end, crown the top and bury the lower course. */
function trench(){
  const b=new Forge(.517),r=random(20093)
  b.box([0,.381,0],[3.91,1.062,.852],soot)
  for(const s of [-1,1])for(let row=0;row<5;row++){
    const n=row%2?7:6,w=4.02/n
    for(let i=0;i<n;i++){
      const wide=w*(.529+.039*r()),x=(i-(n-1)*.5)*w+.024*(r()-.5)
      const y=row*.217+.038+.064*(r()-.5),z=s*(.247+r()*.044)
      const t=r()*.165-.082,off=.043*sin(i*1.72+row*4.74)
      const bag=row===0?packs[3]:packs[(r()*3.999)|0]
      b.loft([[z-.28,x+off,y,.254,.036,t],[z-.22,x,y,wide,.111,t],
        [z-.041,x-off*.28,y+.014,wide*1.046,.139,-t*.47],[z+.208,x,y,wide,.112,t],
        [z+.267,x+off,y-.019,.26,.039,t-.037]],bag,7,.662)
      if(row&&s>0&&i%2===0)b.rod([x-wide*.67,y,z+.257],[x+wide*.7,y+t*.15,z+.261],.008,tape,.009,5)
    }
  }
  for(const s of [-1,1]){
    for(const x of [-1.6,.01,1.62]){
      b.box([x,.379,.549*s],[.111,1.161,.089],creosote,0,[.043*s,0,x*.021])
      b.box([x,.816,.591*s],[.145,.093,.027],oxidised)
      b.rod([x,.819,.591*s],[x,.819,.622*s],.021,iron,.019,6)
    }
    b.box([0,.203,s*.548],[3.94,.163,.085],lumber)
    b.box([0,.04,s*.532],[4.02,.148,.073],creosote)
  }
  return b.geometry()
}

/** Jersey sections have a thick concrete sole, sloped face, lifting
 * eyes and galvanised, painted timber rails with individual reflectors. */
function barricade(){
  const b=new Forge(.371)
  const shape=new T.Shape()
  shape.moveTo(-.453,-.19)
  for(const [x,y] of [[-.453,.144],[-.217,.52],[-.163,.849],[.163,.849],[.217,.52],[.453,.144],[.453,-.19]])
    shape.lineTo(x,y)
  shape.closePath()
  b.put(new T.ExtrudeGeometry(shape,{depth:3.74,bevelSegments:1,bevelThickness:.025,bevelSize:.02}),
    [0x948f83,.895,.051],[-1.87,0,0],[0,PI/2,0])
  for(const s of [-1,1]){
    b.box([0,.094,.468*s],[3.737,.094,.013],plinth)
    for(const x of [-1.24,1.24]){
      b.box([x,.051,.48*s],[.31,.115,.008],soot)
      b.box([x,.061,.49*s],[.237,.081,.013],dark)
    }
    b.box([0,.683,.204*s],[3.75,.302,.058],gunmetal,0,[-s*.149,0,0])
    b.box([0,.688,.237*s],[3.72,.265,.022],white,0,[-s*.149,0,0])
    for(let i=-5;i<=5;i++){
      const x=i*.326
      b.box([x,.69,.254*s],[.125,.291,.011],signal,0,[-s*.149,0,.47*s])
    }
    for(const x of [-1.744,-.51,.51,1.744]){
      for(const y of [.589,.773])b.rod([x,y,.23*s],[x,y,(.284-(y-.61)*.151)*s],.014,steel,.016,6)
    }
    b.box([1.66*s,.861,0],[.231,.033,.279],iron)
    b.rod([1.66*s,.874,0],[1.66*s,.986,0],.088,soot,.079,10)
    b.rod([1.66*s,.979,0],[1.66*s,1.105,0],.075,lamp,.058,10)
    b.rod([1.66*s,1.105,0],[1.66*s,1.12,0],.06,steel,.058,10)
    b.pipe([[s*1.165,.839,0],[s*1.14,.962,0],[s*.981,.962,0],[s*.96,.839,0]],.021,oxidised,8,6)
  }
  return b.geometry()
}

function crate(b:Forge,x:number,y:number,z:number,style:number){
  const wood=style%3===0,paint=wood?lumber:style===1?cell:canvas
  b.box([x,y+.289,z],[.924,.568,.842],paint)
  b.box([x,y+.489,z],[.931,.028,.853],iron)
  b.box([x,y+.566,z],[.922,.054,.851],paint)
  for(const side of [-1,1]){
    const Z=z+side*.428
    for(const u of [-.314,.314]){
      b.box([x+u,y+.295,Z],[.057,.592,.023],wood?creosote:iron)
      b.box([x+u,y+.462,Z+.022*side],[.091,.139,.028],steel)
      b.box([x+u,y+.601,z],[.065,.024,.848],wood?creosote:iron)
    }
    b.box([x,y+.371,Z],[.263,.085,.016],dark)
    b.box([x,y+.399,Z+.018*side],[.206,.032,.034],steel)
    b.box([x+.065,y+.15,Z],[.195,.089,.009],tape)
    for(let n=0;n<3;n++)b.box([x+.018+n*.051,y+.15,Z+.008*side],[.026,.061,.008],iron,0,[0,0,.217])
  }
}

function stores(){
  const b=new Forge(.684)
  for(let i=-1;i<=1;i++)b.box([i*1.19,.002,0],[.16,.332,1.877],creosote)
  for(let j=0;j<9;j++)b.box([0,.139,.202*(j-4)],[2.97,.103,.188],lumber)
  for(let i=-1;i<=1;i++)for(const s of [-1,1]){
    crate(b,i*.967,.214,s*.437,i+s+2)
    if(i===1&&s===1)continue
    crate(b,i*.966,.837,s*.439,2-i)
  }
  for(let i=0;i<2;i++){
    const x=.784+i*.393
    b.rod([x,.819,.52],[x,1.331,.52],.171,rubber,.174,12)
    for(const y of [.857,1.076,1.279])b.rod([x,y,.52],[x,y+.036,.52],.181,oxidised,.181,12)
    b.rod([x,1.327,.52],[x,1.344,.52],.157,cell,.157,12)
  }
  b.loft([[-.721,-.384,1.383,.848,.049],[-.633,-.43,1.47,.912,.125],
    [.15,-.452,1.468,.884,.193],[.621,-.521,1.463,.857,.137],[.71,-.542,1.423,.831,.051]],shade,12,.45)
  for(const x of [-.938,-.107])
    b.pipe([[x,.219,-.88],[x,1.439,-.899],[x,1.544,-.613],[x,1.644,.1],[x,1.526,.611],[x,1.443,.891],[x,.217,.892]],
      .023,khaki,20,5)
  return b.geometry()
}

/** A field exchange set up on sleepers. Sewn standing seams, fabric
 * valances and the laced double door keep the tent legible up close. */
function camp(){
  const b=new Forge(.454)
  b.box([0,-.013,0],[5.574,.379,4.338],creosote)
  b.box([0,1.032,0],[5.45,1.774,4.228],canvas)
  b.box([0,.321,0],[5.486,.33,4.286],shade)
  const ridge=new T.Shape()
  ridge.moveTo(-2.741,1.838);ridge.lineTo(0,2.641);ridge.lineTo(2.741,1.838);ridge.closePath()
  b.put(new T.ExtrudeGeometry(ridge,{depth:4.255,bevelEnabled:false}),shade,[0,0,-2.131])
  for(const s of [-1,1]){
    const z=2.141*s
    for(let i=0;i<5;i++){
      const Z=(i-2)*.924
      b.box([1.415*s,2.278+.011*sin(i*2.7),Z],[3.017,.086,.943],i%3?canvas:shade,0,[0,0,-s*.283])
      b.rod([2.857*s,1.904,Z-.454],[0,2.729,Z-.454],.026,tape,.024,6)
      b.box([s*2.853,1.817,Z],[.043,.184,.917],shade)
    }
    for(let j=-1;j<=1;j++){
      const Z=1.285*j
      b.box([2.734*s,1.121,Z],[.038,.652,.895],shade)
      b.box([2.759*s,1.128,Z],[.025,.548,.801],iron)
      for(let n=0;n<5;n++)b.box([2.774*s,1.327-.103*n,Z],[.018,.059,.788],j===1?khaki:steel,0,[0,0,.331*s])
      b.rod([2.793*s,1.494,Z-.469],[2.793*s,1.494,Z+.469],.071,khaki,.063,10)
    }
    for(let j=-2;j<=2;j++){
      const Z=j*1.075
      b.rod([s*2.763,-.129,Z],[s*2.763,1.91,Z],.046,steel,.043,8)
      for(const y of [.24,1.671])b.rod([s*2.763,y,Z],[s*2.763,y+.09,Z],.052,iron,.05,8)
    }
    b.box([0,1.044,z],[1.746,1.854,.063],shade)
    for(const side of [-1,1]){
      b.box([side*.376,1.059,2.187*s],[.741,1.792,.049],canvas)
      b.box([side*.026,1.059,2.218*s],[.037,1.812,.021],creosote)
      for(let j=0;j<9;j++)b.box([side*.026,.37+.169*j,2.237*s],[.087,.012,.018],tape,0,[0,0,side*.174])
      b.box([side*1.777,1.149,z],[.851,.565,.056],iron)
      for(let j=-1;j<=1;j++)b.box([side*1.777+j*.255,1.155,z+s*.038],[.227,.493,.024],j?khaki:canvas)
      b.rod([side*2.264,.156,z],[side*2.264,1.985,z],.02,tape,.019,6)
    }
    b.box([0,2.011,z],[1.969,.112,.112],steel)
    b.box([0,1.963,z+s*.079],[.474,.062,.061],warm)
  }
  b.rod([0,2.696,-2.39],[0,2.696,2.39],.067,canvas,.066,9)
  // Matching pair of whip antennas and a ladder cable.
  for(const s of [-1,1]){
    const x=2.332*s
    b.rod([x,.193,-2.21],[x,3.719,-2.253],.051,steel,.023,7)
    b.rod([x,3.719,-2.253],[x+.151,5.539,-2.298],.02,iron,.009,6)
    b.rod([x-.74,3.328,-2.24],[x+.74,3.328,-2.24],.021,silver,.021,6)
  }
  b.pipe([[-2.332,3.57,-2.25],[-.082,2.897,-2.27],[2.332,3.57,-2.25]],.011,rubber,16,5)
  return b.geometry()
}

/** A pearl-armoured receiving array, low enough to silhouette against a
 * village roof. The captured structure remains when its standard changes. */
function spire(){
  const b=new Forge(.397)
  b.box([0,.361,0],[4.287,1.07,3.788],plum)
  for(const s of [-1,1]){
    b.box([0,.249,s*1.904],[4.294,.096,.039],gold)
    b.box([s*2.15,.249,0],[.039,.096,3.791],gold)
    for(const i of [-1,1]){
      for(let j=0;j<4;j++){
        const x=i*(.972+j*.296),z=i*(.763+j*.305)
        const armour=j===0||j===3?bone:seam
        b.box([x,.674,1.913*s],[.211,.624,.131],armour,0,[0,0,i*.254])
        b.box([2.145*s,.664,z],[.139,.621,.211],armour,0,[-i*.23,0,0])
      }
      b.box([1.885*s,.781,i*1.651],[.621,.381,.532],bone,.047)
      b.box([1.875*s,.711,i*1.935],[.473,.081,.027],gold)
      b.box([1.875*s,.716,i*1.953],[.383,.039,.023],lamp)
    }
    b.box([0,1.297,s*2.046],[1.765,.574,.169],gold,.031)
    b.box([0,1.297,s*2.133],[1.717,.527,.023],seam)
  }
  for(let j=0;j<3;j++)
    b.rod([0,.71+j*.246,0],[0,1.18+j*.246,0],2.152-j*.177,j===1?bone:plum,1.953-j*.124,16)
  for(let i=0;i<12;i++){
    const a=TAU*i/12,x=sin(a),z=cos(a)
    const outer=1.938
    b.rod([x*outer,.184,z*outer],[1.71*x,1.591,z*1.71],.167,i%2?gold:seam,.119,7)
    b.rod([x*outer,.435,z*outer],[1.78*x,1.071,z*1.78],.176,i%2?plum:bone,.132,8)
    if(i%2!==0)continue
    const y=2.754+.263*sin(a*3+1)
    b.pipe([[x*1.817,.778,z*1.817],[x*1.762,1.45,z*1.762],[x*1.242,1.891,z*1.242],[x*.681,y,z*.681]],.123,bone,10,7)
    b.rod([x*.681,y,z*.681],[x*.517,y+.535,z*.517],.129,gold,.013,8)
  }
  b.oval([0,1.732,0],[1.142,1.071,1.142],plum,[0,0,0],18)
  b.oval([0,2.506,0],[.579,.412,.579],lamp,[0,0,0],14)
  for(const t of [-1,1]){
    b.ring([0,2.693,0],1.031,.057,gold,[1.27*t,.11,.44],28)
    b.ring([0,2.727,0],1.031,.012,warm,[1.27*t,.11,.44],28)
  }
  return b.geometry()
}

export const construct:Record<Work,()=>T.BufferGeometry>={trench,barricade,stores,bivouac:camp,spire}

/** Origin at the base, halyard attachment at +3.8 m. */
export function staff(){
  const b=new Forge(.752)
  b.rod([0,-.218,0],[0,1.644,0],.069,gunmetal,.055,9)
  b.rod([0,1.633,0],[0,3.947,0],.049,silver,.034,8)
  for(const y of [1.435,1.644,2.104,3.78]){
    b.rod([0,y,0],[0,y+.04,0],.061,y>3?gold:steel,.059,10)
  }
  b.rod([0,3.896,0],[0,3.942,0],.073,gunmetal,.078,10)
  b.rod([0,3.942,0],[0,4.049,0],.071,[0x9ca5a2,.167,.644],.061,10)
  b.rod([0,4.049,0],[0,4.071,0],.067,steel,.052,10)
  b.rod([.034,1.08,-.035],[.034,3.765,-.035],.007,tape,.007,4)
  return b.geometry()
}

/** Rotating yoke, split trunnions and the pedestal that bolts through
 * the parapet. The arc lamp pivots independently between the arms. */
export function yoke(){
  const b=new Forge(.923)
  b.rod([0,-2.116,0],[0,-.741,0],.122,gunmetal,.109,10)
  b.rod([0,-1.21,0],[0,-.614,0],.133,canvas,.119,10)
  b.rod([0,-.792,0],[0,-.666,0],.151,tape,.157,10)
  b.rod([0,-.705,0],[0,-.564,0],.197,steel,.209,12)
  b.rod([0,-.604,0],[0,-.549,0],.219,gold,.219,12)
  b.box([0,-.486,0],[.954,.134,.173],cell,.023)
  for(const s of [-1,1]){
    b.box([s*.428,-.216,0],[.082,.521,.169],cell,.019)
    b.rod([s*.321,0,0],[s*.498,0,0],.129,gunmetal,.121,12)
    b.rod([s*.492,0,0],[s*.517,0,0],.103,tape,.091,10)
    b.rod([s*.507,0,0],[s*.542,0,0],.054,iron,.052,6)
    b.rod([s*.423,-.42,0],[s*.112,-.973,0],.036,steel,.044,7)
  }
  b.pipe([[-.383,.013,-.024],[-.441,-.28,-.189],[-.229,-.54,-.174],[.031,-.716,-.186],
    [.155,-.911,-.125],[.083,-1.326,-.078]],.023,rubber,18,6)
  return b.geometry()
}

export function searchlight(){
  const b=new Forge(1.057)
  b.rod([0,0,-.372],[0,0,.228],.252,canvas,.321,18)
  b.rod([0,0,-.42],[0,0,-.328],.206,cell,.277,18)
  for(let i=0;i<5;i++){
    const z=-.396+i*.082,r=.256+i*.012
    b.rod([0,0,z],[0,0,z+.023],r,gunmetal,r+.005,18)
  }
  b.rod([0,0,.175],[0,0,.314],.348,tape,.354,20)
  b.rod([0,0,.236],[0,0,.323],.355,steel,.356,20)
  b.rod([0,0,.319],[0,0,.333],.314,silver,.298,20)
  // The beam batch supplies the light. A parked unit has cold glass.
  b.rod([0,0,.332],[0,0,.345],.267,[0xafb9b8,.213,.598],.262,20)
  b.oval([0,0,.334],[.099,.099,.063],silver,[0,0,0],12)
  for(let i=0;i<8;i++){
    const x=sin(TAU*i/8),y=cos(TAU*i/8)
    b.rod([.333*x,.333*y,.307],[.333*x,.333*y,.335],.017,iron,.018,6)
    b.rod([.279*x,.279*y,-.309],[.323*x,.323*y,.224],.014,steel,.017,6)
  }
  for(let i=-2;i<=2;i++){
    const x=.101*i,h=Math.sqrt(.291**2-x*x)
    b.rod([x,-h,.358],[x,h,.358],.007,gunmetal,.007,5)
    b.rod([-h,x,.361],[h,x,.361],.007,gunmetal,.007,5)
  }
  return b.geometry()
}
