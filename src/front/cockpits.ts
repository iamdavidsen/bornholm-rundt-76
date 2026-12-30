import * as T from 'three/webgpu'
import {attribute,cameraWorldMatrix,dot,float,normalView,positionViewDirection,reflect,smoothstep,texture,uniform,uv,vec3,vec4} from 'three/tsl'
import {clamp,damp} from '../math'
import {sunDirection,twilight} from '../render/lighting'
import type {Campaign} from './gameplay'
import {flying} from './sides'
import {Binnacle} from './binnacle'
import {flightPrint} from './flightPrint'
import {Forge,finishField,finishMaterial,steel,gunmetal,dark,rubber,gold,silver,bone,plum,seam,cell,
  blaze,type P,type Finish} from './workshop'

const {PI,sin,cos}=Math
const black=[0x0d1114,.74,.15] as const
const naval=[0x203842,.58,.41] as const
const nickel=[0xa6a594,.34,.86] as const
const cyan=[0x6ef4d4,.32,.2,.77] as const
const cave=[0x142229,.66,.23] as const
const seat=[0x283330,.79,.07,0,1] as const
const bronze=[0xa65d2e,.39,.69] as const
const brass=[0xcea25a,.385,.74] as const
const cord=[0xe9a33d,.61,.09] as const
const canvas=[0x48543e,.89,.06,0,1] as const
const band=[0x656749,.85,.09,0,1] as const
const glove=[0x49372a,.61,.08,0,1] as const
const leather=[0x211c1a,.59,.16,0,1] as const
const blackPlum=[0x221829,.43,.65,0,3] as const
const horn=[0x201227,.26,.59,0,3] as const
const flesh=[0x49203d,.52,.15,0,3] as const
const hot=[0xf65eaa,.31,.27,1.64] as const
const line=[0xf557a1,.39,.19,.53] as const
const pearl=[0xead6b9,.335,.47,0,3] as const
const patina=[0x9c7564,.34,.75,0,3] as const
const lacquer=[0x382238,.32,.54,0,3] as const

/** Keep secondary bounce local to the panel. The island supplies all
 * directional and environmental lighting, including a full roll. */
function finish(field:T.Texture,hue:T.Color,driver:T.UniformNode<'vec3',T.Vector3>){
  const mat=finishMaterial(field,true)
  const base=attribute('dye','vec3'),s=attribute('finish','vec4')
  const ray=cameraWorldMatrix.mul(vec4(reflect(positionViewDirection.negate(),normalView),0)).xyz
  const glint=smoothstep(.86,.997,dot(ray,sunDirection))
  const slit=smoothstep(.08,.26,ray.y).mul(smoothstep(.39,.75,ray.y).oneMinus())
  const edge=dot(normalView,positionViewDirection).abs().oneMinus().max(0)
  const bounced=base.mul(twilight.mul(.137).add(.073))
  const aura=vec3(hue.r,hue.g,hue.b).mul(twilight).mul(s.y.mul(.026).add(.006))
  const sky=vec3(.11,.164,.232).mul(slit).add(vec3(.29,.194,.134).mul(glint))
    .mul(twilight.mul(-.87).add(1)).mul(s.y.mul(.32).add(edge.mul(edge).mul(.29)))
  mat.emissiveNode=(mat.emissiveNode as T.Node<'vec3'>).add(bounced).add(sky).add(aura)
    .add(driver.mul(base.add(s.y.mul(.13)).add(.04)))
  return mat
}

function bolt(b:Forge,c:P,r:number,d=.66){
  b.barrel(c,r,.004,steel,12)
  b.box([c[0],c[1],c[2]+.0023],[r*1.41,.0017,.00067],black,0,[0,0,d])
}
function inset(b:Forge,x:number,y:number,z:number,r:number,paint:Finish){
  b.barrel([x,y,z],r,.016,rubber,20)
  b.ring([x,y,z+.008],r*.78,r*.11,steel)
  b.barrel([x,y,z+.01],r*.634,.006,paint,17)
}

/** The Mako's bowed steel windscreen, side rails and padded glare shield.
 * The centre of the reflex glass stays clear for the game sight. */
function canopy(b:Forge,bow:P[]){
  b.loft([[-1.85,0,-.481,.211,.116],[-1.43,0,-.409,.34,.181],
    [-1.12,0,-.339,.446,.173],[-.936,0,-.318,.524,.179],[-.85,0,-.337,.547,.175]],naval,36,.69)
  b.loft([[-1.18,0,-.259,.419,.072],[-.98,0,-.196,.506,.063],
    [-.872,0,-.176,.536,.033],[-.824,0,-.167,.531,.023],[-.798,0,-.162,.515,.018]],rubber,30,.54)
  b.box([0,-.151,-.845],[1.034,.029,.083],leather,.014)
  b.pipe([[-.494,-.151,-.8],[-.232,-.146,-.8],[0,-.145,-.8],[.232,-.146,-.8],[.494,-.151,-.8]],.00255,seat)
  for(const d of [-1,1]){
    // The gasket, rolled rim and cable follow the same curved former.
    const rib:P[]=[[.531*d,-.269,-.835],[.558*d,-.172,-.782],[.576*d,-.065,-.747],
      [.569*d,.048,-.71],[.547*d,.153,-.68],[.501*d,.246,-.667],
      [.431*d,.323,-.658],[.336*d,.383,-.654],[.213*d,.428,-.648],
      [.081*d,.445,-.642],[0,.448,-.642]]
    if(d===1)bow.push(...rib)
    b.pipe(rib,.0197,dark,44,16)
    b.pipe(rib.map(([x,y,z])=>[x,y,z+.008]),.017,cell,43,14)
    b.pipe(rib.map(([x,y,z])=>[x*.971,y*.974,z-.005]),.0068,rubber,42,8)
    b.pipe(rib.map(([x,y,z])=>[x*.973,y*.972,z+.009]),.0028,bronze,43,7)
    b.pipe(rib.map(([x,y,z])=>[x*1.029,y*1.029,z+.002]),.0041,black,44,7)
    b.pipe(rib.map(([x,y,z])=>[x*.993,y*.988,z+.025]),.0015,nickel,44,5)
    const curve=new T.CatmullRomCurve3(rib.map(pt=>new T.Vector3(...pt)))
    for(let i=1;i<17;i++){
      const pt=curve.getPointAt(i/17)
      bolt(b,[pt.x*1.011,pt.y*1.01,pt.z+.024],.0037,i*.713)
    }
    const inner:P[]=[[d*.493,-.26,-.817],[d*.527,-.132,-.729],
      [d*.546,-.021,-.698],[d*.539,.066,-.671],[d*.513,.176,-.649],[d*.456,.268,-.635]]
    b.pipe(inner,.004,black,35,7)
    b.pipe(inner.map(([x,y,z])=>[x-d*.008,y,z+.0008]),.0021,steel,35,6)
    for(let i=1;i<5;i++){
      const [x,y,z]=inner[i]
      b.box([x+d*.008,y,z+.002],[.042,.011,.013],gunmetal,.005,[0,0,d*.139*(i-2)])
    }
    // Side frames with mechanical lock pawls, a striped release loop and
    // the flexible cable seam between the coaming and the canopy rail.
    b.loft([[-.991,d*.467,-.324,.102,.136],[-.812,d*.58,-.354,.067,.135],
      [-.68,d*.641,-.358,.075,.126],[-.45,d*.598,-.346,.072,.118],[-.123,d*.467,-.331,.087,.113]],cell,17,.47)
    b.pipe([[d*.535,-.237,-.913],[d*.563,-.226,-.801],[d*.61,-.23,-.677],
      [d*.577,-.216,-.53],[d*.543,-.212,-.369],[d*.472,-.191,-.135]],.042,black,31,11)
    b.pipe([[d*.55,-.183,-.823],[d*.592,-.181,-.671],[d*.577,-.173,-.53],
      [d*.544,-.166,-.361],[d*.489,-.16,-.157]],.018,gunmetal,29,12)
    b.pipe([[d*.55,-.167,-.823],[d*.592,-.166,-.671],[d*.577,-.158,-.53],
      [d*.544,-.151,-.361],[d*.489,-.145,-.157]],.0048,nickel,28,8)
    b.pipe([[d*.516,-.207,-.832],[d*.568,-.198,-.626],[d*.545,-.194,-.51],[d*.495,-.19,-.29]],.011,rubber,24,10)
    b.box([d*.537,-.176,-.718],[.074,.12,.064],gunmetal,.012,[0,0,-.11*d])
    b.box([d*.537,-.169,-.687],[.047,.078,.016],cell,.005)
    b.box([d*.535,-.164,-.674],[.033,.026,.015],black,.006)
    b.box([d*.535,-.162,-.663],[.024,.008,.009],cyan,.003)
    for(const k of [-1,1])bolt(b,[d*.537,-.167+k*.031,-.675],.0043,k*.642)
    b.rod([d*.547,-.205,-.71],[d*.573,-.175,-.674],.015,gunmetal,.009)
    b.rod([d*.573,-.175,-.674],[d*.608,-.131,-.636],.012,cord)
    for(let i=0;i<4;i++){
      const a=i/4
      b.rod([d*(.573+.035*a),-.175+.044*a,-.674+.038*a],
        [d*(.577+.035*a),-.170+.044*a,-.67+.038*a],.0128,black)
    }
    b.box([d*.552,-.408,-.544],[.112,.156,.284],cave,.013,[.21,d*.131,-d*.17])
    for(let j=0;j<7;j++){
      const y=-.295-j*.006,z=-.689+j*.033
      b.barrel([d*.548,y,z],.007,.03,steel,11)
      b.rod([d*.544,y,z],[d*.536,y+.022,z+.005],.0035,silver)
      b.oval([d*.536,y+.022,z+.005],[.007,.009,.007],j===3?redKnob:rubber,[0,0,.51],10)
    }
    b.pipe([[d*.114,-.143,-.821],[d*.121,-.117,-.84],[d*.119,-.094,-.868],
      [d*.11,-.071,-.9]],.0088,gunmetal,14,9)
    b.barrel([d*.11,-.071,-.9],.011,.023,rubber,18)
    bolt(b,[d*.11,-.071,-.888],.0053)
    b.rod([d*.108,-.069,-.906],[d*.105,-.051,-.913],.0025,cyan,.0013)
  }
  b.box([0,-.136,-.864],[.248,.041,.086],gunmetal,.012)
  b.box([0,-.123,-.845],[.177,.023,.056],black,.009)
  b.box([0,-.111,-.843],[.11,.003,.022],cell,.001)
  b.box([0,-.109,-.843],[.061,.0015,.008],cyan)
  for(const d of [-1,1])bolt(b,[.104*d,-.133,-.819],.004)
}
const redKnob=[0xb83c26,.45,.28] as const

/** A Vesper grows its pressure shell along two swept spars. Nacre carries
 * the loads, while the translucent core shows at the split seams. */
function shell(b:Forge,bow:P[]){
  b.loft([[-1.433,0,-.465,.169,.114],[-1.04,0,-.356,.417,.128],[-.918,0,-.333,.488,.144],
    [-.844,0,-.349,.494,.122]],blackPlum,29,.77)
  for(const d of [-1,1]){
    b.loft([[-1.18,d*.176,-.306,.176,.057,.21*d],[-1.016,d*.273,-.266,.215,.082,.177*d],
      [-.91,d*.382,-.235,.169,.079,.32*d],[-.792,d*.518,-.226,.112,.105,.27*d],
      [-.579,d*.637,-.287,.073,.092,.06*d],[-.439,d*.589,-.302,.081,.082,-.158*d],
      [-.216,d*.47,-.325,.088,.073,-.303*d]],lacquer,25,.79)
    const spine:P[]=[[.564*d,-.224,-.843],[.578*d,-.123,-.717],[.597*d,-.013,-.639],
      [.568*d,.113,-.601],[.523*d,.217,-.569],[.426*d,.302,-.56],[.311*d,.382,-.549],
      [.162*d,.442,-.517],[.044*d,.474,-.483]]
    if(d===1)bow.push(...spine)
    b.pipe(spine,.0267,blackPlum,46,16)
    b.pipe(spine.map(([x,y,z])=>[x*.986,y*.96,z+.012]),.0159,plum,42,15)
    b.pipe(spine.map(([x,y,z])=>[x*.967,y*.941,z+.021]),.0031,gold,43,8)
    b.pipe(spine.map(([x,y,z])=>[x*.962,y*.934,z+.019]),.00179,hot,43,6)
    b.pipe(spine.map(([x,y,z])=>[x*1.037,y*1.061,z+.012]),.0062,patina,43,9)
    // Swept shell leaves are mechanically separated by dark sinuous gaps.
    for(let i=0;i<8;i++){
      const cut=spine[i],next=spine[i+1]
      const a=new T.Vector3(...cut),v=new T.Vector3(...next).sub(a)
      const up=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.clone().normalize())
      const l=v.length()
      a.addScaledVector(v,.513)
      const x=a.x*1.019,y=a.y,z=a.z+.021
      b.put(new T.SphereGeometry(1,18,10),i%3===0?bone:pearl,[x,y,z],up,[.0148,l*.614,.0089])
      b.put(new T.SphereGeometry(1,12,8),gold,[x,y,z+.0096],up,[.0034,l*.423,.0027])
      b.put(new T.SphereGeometry(1,12,6),hot,[x,y,z+.012],up,[.00185,l*.319,.0018])
    }
    const tendril:P[]=[[d*.516,-.182,-.753],[d*.534,-.097,-.722],[d*.533,-.009,-.631],
      [d*.527,.094,-.612],[d*.48,.176,-.589],[d*.43,.238,-.579]]
    b.pipe(tendril,.0057,horn,29,8)
    b.pipe(tendril.map(([x,y,z])=>[x*.994,y,z+.004]),.0024,line,30,7)
    b.rod(tendril[5],[d*.341,.299,-.576],.0058,patina,.0004)
    b.oval([d*.431,.239,-.577],[.007,.008,.009],hot,[0,0,0],13)
    b.loft([[-.966,d*.183,-.231,.051,.041],[-.901,d*.283,-.194,.126,.046,.16*d],
      [-.833,d*.398,-.199,.122,.048,.29*d],[-.742,d*.494,-.183,.071,.049,.4*d],
      [-.673,d*.526,-.156,.034,.023,.31*d],[-.658,d*.524,-.139,.01,.004]],bone,24,.81)
    b.pipe([[d*.116,-.207,-.878],[d*.228,-.171,-.889],[d*.346,-.169,-.829],
      [d*.426,-.159,-.772],[d*.484,-.135,-.709],[d*.523,-.139,-.664]],.0048,patina,29,8)
    b.pipe([[d*.127,-.207,-.87],[d*.229,-.171,-.88],[d*.347,-.169,-.82],
      [d*.433,-.159,-.763],[d*.486,-.135,-.702],[d*.524,-.139,-.655]],.0022,hot,29,8)
    // Small illuminated recesses along the sill are layered behind the arm.
    b.pipe([[d*.504,-.198,-.781],[d*.555,-.177,-.663],[d*.563,-.162,-.489],[d*.511,-.19,-.193]],.021,plum,29,13)
    for(let i=0;i<10;i++){
      const q=i*.091,x=d*(.562-.042*q),y=-.222+.036*sin(PI*q),z=-.696+.35*q
      b.oval([x,y,z],[.036,.039,.025],i%3?seam:horn,[.27,0,-.601*d],14)
      b.oval([x-d*.008,y+.005,z+.014],[.031,.029,.015],plum,[.29,0,-.593*d],13)
      b.oval([x-d*.023,y+.019,z+.026],[.006,.019,.004],line,[.26,0,-.567*d],11)
    }
    b.oval([.547*d,-.417,-.529],[.082,.084,.213],onyx,[.108,.116*d,.077*d],22)
    b.pipe([[d*.032,-.19,-.904],[d*.083,-.163,-.891],[d*.124,-.185,-.872],
      [d*.178,-.208,-.866]],.0115,plum,17,10)
    b.pipe([[d*.032,-.184,-.896],[d*.083,-.157,-.883],[d*.124,-.179,-.864],
      [d*.178,-.202,-.858]],.0027,hot,17,7)
  }
  b.oval([0,-.21,-.878],[.129,.048,.095],horn,[0,0,0],39)
  b.oval([0,-.197,-.873],[.098,.041,.09],patina,[0,0,0],27)
  b.oval([0,-.203,-.838],[.059,.024,.044],seam,[0,0,0],22)
  b.oval([0,-.196,-.823],[.039,.014,.036],line,[0,0,0],20)
}
const onyx=[0x1e1323,.32,.61,0,3] as const

/** The cuff, palm and controls share their full local pose. With the
 * wrists kept near the lower corners, the whole sight remains available. */
function grip(b:Forge,d:number){
  const throttle=d<0
  b.rod([0,-.214,0],[0,.043,0],.027,black,.029,23)
  b.rod([0,-.103,.004],[0,.041,.004],.032,rubber,.033,22)
  for(let i=0;i<9;i++){
    const y=-.074+i*.011
    b.rod([0,y,.004],[0,y+.004,.004],.034,gunmetal,.034,22)
  }
  if(throttle){
    b.box([0,.045,-.002],[.11,.064,.076],gunmetal,.015)
    b.box([.023,.053,.035],[.043,.038,.019],dark,.006)
    b.rod([-.057,.041,0],[.056,.041,0],.041,rubber,.04,22)
    b.rod([-.061,.041,0],[-.048,.041,0],.044,brass,.044,20)
    b.rod([.048,.041,0],[.063,.041,0],.043,black,.043,20)
    inset(b,.012,.054,.04,.013,blaze)
  }else{
    b.box([-.012,.067,-.004],[.104,.079,.07],gunmetal,.019,[0,0,-.096])
    b.box([-.016,.077,.023],[.099,.054,.031],black,.012,[0,0,-.086])
    b.box([-.016,.081,.04],[.08,.044,.008],cave,.004)
    inset(b,-.034,.083,.045,.0137,redKnob)
    inset(b,.001,.079,.045,.011,steel)
    b.rod([.002,.08,.048],[-.001,.091,.072],.0035,nickel)
    b.oval([-.001,.091,.072],[.009,.008,.007],rubber,[0,0,0],13)
    b.box([.03,.099,.034],[.009,.009,.014],cyan,.003)
    b.box([-.012,.037,-.044],[.021,.031,.018],blaze,.007)
    b.box([-.018,.113,-.018],[.042,.016,.024],black,.006)
    for(let i=-1;i<=1;i++)b.box([-.017+i*.009,.121,-.015],[.0024,.005,.024],steel)
  }
  // Leather palms have a ribbed welt, double cuff and articulated index.
  b.loft([[-.033,d*.036,-.006,.024,.043],[-.016,d*.038,-.012,.029,.056],
    [.019,d*.04,-.011,.036,.053],[.047,d*.043,-.021,.035,.057,.184*d],
    [.076,d*.054,-.032,.035,.049,.245*d],[.096,d*.068,-.064,.043,.039,.41*d]],glove,26,.76)
  for(let i=0;i<4;i++){
    const y=.025-i*.021,k=1-i*.043
    const reach=throttle?-.042:-.054
    const r:P[]=[[.062*d,y,.021],[.057*d,y+.002,-.009],[.044*d,y+.006,-.031],
      [.019*d,y+.008,reach*k],[i===0?-.009*d:.002*d,y+.003,reach*k+.004]]
    b.pipe(r,.0118-i*.0005,glove,17,10)
    b.oval([d*.061,y,.004],[.009,.01,.022],leather,[0,0,d*.22],13)
    b.oval([d*.062,y,.009],[.009,.009,.016],rubber,[0,0,d*.17],12)
    b.pipe([[.069*d,y+.004,.025],[.071*d,y+.005,.004],[.061*d,y+.005,-.015]],.0015,band,7,5)
  }
  b.oval([.021*d,-.009,.047],[.029,.041,.026],glove,[0,.15*d,.45*d],21)
  const thumb:P[]=throttle?[[d*.044,-.007,.036],[d*.024,.011,.048],[d*.012,.025,.054],
    [-d*.016,.035,.055],[-d*.032,.046,.045]]:[[.041,-.005,.046],[.024,.018,.061],
    [.018,.037,.062],[-.003,.049,.061],[-.017,.055,.05]]
  b.pipe(thumb,.0159,glove,26,15)
  b.oval(thumb[2],[.0163,.0168,.0164],glove,[0,.2*d,.67*d],15)
  b.oval([thumb[2][0],thumb[2][1]-.005,thumb[2][2]+.002],
    [.0153,.0153,.0154],leather,[0,.2*d,.67*d],15)
  b.pipe(thumb.slice(2).map(([x,y,z])=>[x,y-.005,z+.002]),.0151,leather,17,14)
  b.oval(thumb[4],[.0155,.0151,.0177],leather,[.6,0,-.12*d],17)
  b.pipe(thumb.slice(0,4).map(([x,y,z])=>[x,y-.011,z+.0126]),.00115,band,17,6)
  b.oval([d*.059,-.01,.058],[.029,.043,.009],leather,[.14,d*.31,d*.25],20)
  b.box([d*.062,-.01,.069],[.026,.018,.005],band,.002,[0,d*.24,.27*d])
  b.loft([[.064,d*.053,-.048,.05,.048,.38*d],[.084,d*.064,-.054,.058,.052,.39*d],
      [.106,d*.083,-.064,.062,.054,.43*d],[.117,d*.091,-.071,.058,.056,.44*d]],leather,20,.78)
  b.loft([[.086,d*.065,-.054,.061,.055,.39*d],[.103,d*.079,-.06,.062,.058,.426*d]],band,20,.84)
  b.box([d*.072,-.033,.107],[.033,.026,.008],brass,.003,[.235,d*.232,.277*d])
  b.box([d*.072,-.033,.112],[.019,.011,.003],leather,0,[.235,d*.232,.277*d])
  b.loft([[.103,d*.082,-.071,.057,.057],[.127,d*.094,-.083,.069,.061,.28*d],
    [.146,d*.109,-.091,.075,.069,.33*d],[.159,d*.123,-.101,.061,.06,.47*d],
    [.178,d*.128,-.109,.078,.073,.51*d],[.204,d*.149,-.123,.081,.082,.47*d],
    [.241,d*.164,-.143,.072,.077,.51*d]],canvas,28,.79)
  b.pipe([[d*.067,-.037,.116],[d*.076,-.034,.136],[d*.081,-.034,.151],
    [d*.093,-.035,.172],[d*.104,-.039,.191]],.0033,band,12,6)
}

/** A Hunter's three talons curl round each induction grip. The inner
 * thumb and its plate meet the luminous edge beneath the contact lens. */
function claw(b:Forge,d:number){
  b.loft([[-.108,-d*.044,-.139,.038,.061],[-.051,-d*.019,-.063,.052,.09,.26*d],
    [.006,0,-.013,.044,.094,-.2*d],[.041,.012*d,-.004,.037,.064,-.4*d]],horn,24,.81)
  b.oval([0,.034,-.012],[.057,.069,.056],plum,[.44,.2*d,.18*d],25)
  b.barrel([0,.048,.036],.041,.018,horn,38)
  b.ring([0,.048,.045],.041,.003,patina,[0,0,0],40)
  b.barrel([0,.048,.045],.037,.005,seam,41)
  b.ring([0,.048,.049],.032,.0021,line,[0,0,0],41)
  b.oval([0,.048,.049],[.0268,.0268,.0068],lacquer,[0,0,0],36)
  b.oval([0,.048,.054],[.009,.009,.005],hot,[0,0,0],21)
  for(let i=0;i<9;i++){
    const th=i*2*PI/9+.1*d
    b.rod([.014*sin(th),.048+.014*cos(th),.055],[.023*sin(th),.048+.023*cos(th),.053],
        .0019,i%3===0?hot:patina,.0012,7)
  }
  b.oval([d*.056,-.012,.03],[.046,.062,.047],flesh,[.478,d*.365,.04*d],24)
  for(let i=0;i<3;i++){
    const y=.035-i*.031,drop=.02*i
    const a:P=[d*.083,y-.013,.054],v:P=[d*(.079-.007*i),y+.011,.006]
    const t:P=[d*.051,y+.018,-.028-drop*.14],k:P=[d*.011,y+.025,-.053]
    b.pipe([a,v,t,k],.015,flesh,18,11)
    b.oval(v,[.018,.017,.024],horn,[.394,d*.36,.08],17)
    b.oval(t,[.015,.016,.024],horn,[.354,d*.64,.075],16)
    b.pipe([[d*.088,y-.009,.056],[d*.091,y+.013,.018],[d*.081,y+.021,-.007],
      [d*.055,y+.029,-.039]],.0033,line,12,7)
    b.rod(k,[-d*.021,y+.003,-.046],.013,bone,.0018,15)
    b.loft([[.019,d*.083,y+.022,.009,.005],[.051,d*.088,y+.004,.014,.011,.26*d],
      [.071,d*.073,y-.013,.015,.011,.11*d],[.097,d*.059,y-.026,.006,.003,.08*d]],pearl,15,.74)
  }
  b.pipe([[d*.065,-.035,.051],[d*.022,-.005,.074],[-d*.013,.023,.067],[-d*.023,.042,.041]],.0177,flesh,21,11)
  b.oval([d*.016,.007,.08],[.021,.014,.017],horn,[.242,d*.514,-d*.75],20)
  b.rod([-d*.023,.042,.046],[-d*.012,.065,.037],.014,bone,.0019,18)
  b.pipe([[d*.061,-.032,.071],[d*.026,-.011,.087],[d*.004,.007,.092],
    [-d*.016,.026,.076]],.0031,hot,15,7)
  b.loft([[.048,d*.063,-.021,.047,.05,.33*d],[.105,d*.079,-.04,.054,.054,.381*d],
    [.152,d*.105,-.069,.046,.048,.3*d],[.228,d*.144,-.132,.081,.079,.53*d]],flesh,22,.81)
  b.loft([[.081,d*.067,-.03,.06,.053,.27*d],[.113,d*.083,-.048,.063,.059,.366*d],
    [.139,d*.105,-.063,.066,.062,.44*d],[.226,d*.158,-.122,.096,.083,.49*d]],lacquer,22,.7)
  for(let i=0;i<2;i++){
    const s=i*.051,z=.082+i*.03
    b.loft([[z,d*(.052+s),-.003,.014,.005],[z+.032,d*(.058+s),-.013,.029,.026,.38*d],
      [z+.071,d*(.075+s),-.037,.041,.039,.41*d],[z+.15,d*(.129+s),-.089,.018,.02,.57*d]],bone,21,.78)
    b.pipe([[d*(.059+s),.003,z],[d*(.063+s),.013,z+.043],
      [d*(.085+s),.001,z+.066],[d*(.121+s),-.053,z+.112]],.0024,hot,15,6)
  }
}

/** Only the curved perimeter where the laminate catches grazing light.
 * The centre sightline is intentionally open. */
function glazing(bow:P[],field:T.Texture,alien:boolean){
  const pos:number[]=[],tex:number[]=[],rim:number[]=[],ids:number[]=[]
  const curve=new T.CatmullRomCurve3(bow.map(v=>new T.Vector3(...v)))
  for(const d of [-1,1]){
    for(let i=0;i<=52;i++){
      const t=i/52,p=curve.getPointAt(t)
      for(let j=0;j<=4;j++){
        const s=j*.25,f=1-.217*s
        const x=d*p.x*f,y=p.y*f-.006*s,z=p.z-.056*s+.016*s*s
        const k=pos.length/3
        pos.push(x,y,z);tex.push((x+y*.3)*2.1,(y+z*.5)*2.2);rim.push((1-s)*Math.min(t*12,1))
        if(i>0&&j>0)ids.push(k-6,k-5,k,k,k-1,k-6)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
  geo.setAttribute('rim',new T.Float32BufferAttribute(rim,1))
  geo.setIndex(ids)
  geo.computeVertexNormals()
  const mat=new T.MeshBasicNodeMaterial({transparent:true,side:T.DoubleSide,depthWrite:false})
  mat.forceSinglePass=true
  const grazing=smoothstep(.03,1,attribute('rim','float'))
  const plate=texture(field,uv()).r
  const scratches=smoothstep(.758,.972,plate)
  const ray=cameraWorldMatrix.mul(vec4(reflect(positionViewDirection.negate(),normalView),0)).xyz
  const day=twilight.oneMinus()
  const flash=smoothstep(.937,.999,dot(sunDirection,ray)).mul(day)
  const gleam=smoothstep(.01,.18,ray.y).mul(smoothstep(.28,.65,ray.y).oneMinus())
  const tint=alien?vec3(.21,.036,.16):vec3(.036,.103,.119)
  const facing=ray.y.mul(.24).add(.39).add(gleam.mul(.24))
  mat.colorNode=tint.add(vec3(.39,.568,.69).mul(day).mul(facing))
    .add(vec3(1,.839,.64).mul(flash).mul(1.34)).add(scratches.mul(.226))
  mat.opacityNode=grazing.mul(plate.mul(.066).add(.071).add(scratches.mul(.087)).add(flash.mul(.109)))
  const glass=new T.Mesh(geo,mat)
  glass.name='Canopy laminate'
  return glass
}


class Canopy{
  readonly group=new T.Group()
  private right:T.Mesh
  private left:T.Mesh
  private deck:Binnacle
  private lamp=uniform(new T.Vector3())
  private turn=0
  private pitch=0
  private power=0
  constructor(readonly alien:boolean,surface:T.Texture,map:T.Texture){
    const material=finish(surface,new T.Color(alien?0xff77c5:0x79c6ec),this.lamp)
    const b=new Forge(3.43)
    const bow:P[]=[]
    if(alien)shell(b,bow)
    else canopy(b,bow)
    this.group.add(glazing(bow,surface,alien))
    // Close the footwell even at the widened narrow-screen boost FOV.
    b.box([0,-.686,-.948],[1.443,.769,.146],alien?onyx:black)
    b.box([0,-.728,-.56],[1.219,.365,.638],alien?blackPlum:rubber)
    const rigid=new T.Mesh(b.geometry(),material)
    this.group.name=alien?'Talon Vesper • flight chamber':'Mako V • pilot compartment'
    rigid.name=alien?'Pressure shell':'Windscreen and rails'
    this.deck=new Binnacle(alien,material,map)
    this.group.add(rigid,this.deck.group)
    const stick=(side:number)=>{
      const hand=new Forge(4.79)
      if(alien)claw(hand,side)
      else grip(hand,side)
      const mesh=new T.Mesh(hand.geometry(),material)
      mesh.name=side<0?'Power quadrant':'Flight stick'
      this.group.add(mesh)
      return mesh
    }
    this.left=stick(-1)
    this.right=stick(1)
    this.group.position.y=alien?-.044:-.033
    this.group.visible=false
  }
  update(campaign:Campaign,dt:number){
    const {air,p,turret}=campaign,alien=this.alien
    const side=clamp(air.headingError*1.38-p.roll*.49,-1,1)
    const pitch=clamp(air.pitchError*3.1+p.pitch*.54,-1,1)
    const thrust=clamp(air.charge*.74+Number(air.boosting)*.26,0,1)
    if(!this.group.visible||dt>.18||dt<=0){
      this.turn=side;this.pitch=pitch;this.power=thrust
    }else{
      this.turn=damp(this.turn,side,16,dt)
      this.pitch=damp(this.pitch,pitch,15,dt)
      this.power=damp(this.power,thrust,11,dt)
    }
    const turn=this.turn,up=this.pitch,power=this.power
    this.group.visible=true
    // Input deflects the handles without introducing any camera shake.
    this.right.position.set((alien?.471:.431)+turn*.029,(alien?-.221:-.233)+up*.012,-.589+up*.026)
    this.right.rotation.set(.076+.17*up,-.653-turn*.08,-.063-turn*.205,'YXZ')
    this.left.position.set((alien?-.481:-.469)+turn*.012,(alien?-.226:-.249)+.014*power,-.563-.057*power)
    this.left.rotation.set(.056-.22*power,.664,.042+.103*turn,'YXZ')
    this.deck.update(campaign)
    const fired=clamp(turret.kick,0,1)
    const alert=clamp(p.damagePulse*.82+(air.danger>0?.23:0),0,1)
    this.lamp.value.set(.31*alert+.096*fired,.042*fired,.006*fired)
    if(alien)this.lamp.value.addScaledVector(choir,power)
    else this.lamp.value.addScaledVector(engine,power)
  }
}
const choir=new T.Vector3(.088,.007,.054),engine=new T.Vector3(.011,.026,.035)

export class Cockpits{
  readonly group=new T.Group()
  private guard:Canopy
  private choir:Canopy
  private printing:T.Texture
  private owned?:T.Texture
  static async load(existingFinishField?:T.Texture){
    return new Cockpits(flightPrint(),existingFinishField)
  }
  constructor(printing:T.Texture,existingFinishField?:T.Texture){
    this.printing=printing
    const field=existingFinishField??(this.owned=finishField())
    this.guard=new Canopy(false,field,printing)
    this.choir=new Canopy(true,field,printing)
    this.group.name='Pilot interiors'
    this.group.add(this.guard.group,this.choir.group)
    this.clear()
  }
  /** Call after the pilot lens is in its final pose, in the same scene.
   * Neither the aircraft pose nor any input lives in this object. */
  update(campaign:Campaign,camera:T.PerspectiveCamera,dt:number,_tier=4){
    if(!campaign.firstPerson||!campaign.alive||!flying(campaign.p.ride)){
      this.clear()
      return
    }
    const alien=campaign.p.ride==='fighter'
    const active=alien?this.choir:this.guard
    const other=alien?this.guard:this.choir
    other.group.visible=false
    camera.updateWorldMatrix(true,false)
    this.group.matrixAutoUpdate=false
    if(this.group.parent){
      this.group.parent.updateWorldMatrix(true,false)
      this.group.matrix.copy(this.group.parent.matrixWorld).invert().multiply(camera.matrixWorld)
    }else this.group.matrix.copy(camera.matrixWorld)
    this.group.matrixWorldNeedsUpdate=true
    this.group.visible=true
    active.update(campaign,dt)
  }
  clear(){
    this.group.visible=false
    this.guard.group.visible=this.choir.group.visible=false
  }
  dispose(){
    this.clear()
    const materials=new Set<T.Material>()
    this.group.traverse(m=>{
      if(m instanceof T.Mesh){
        m.geometry.dispose()
        materials.add(m.material)
        if(m instanceof T.InstancedMesh)m.dispose()
      }
    })
    for(const material of materials)material.dispose()
    this.printing.dispose()
    this.owned?.dispose()
    this.group.removeFromParent()
    this.group.clear()
  }
}
