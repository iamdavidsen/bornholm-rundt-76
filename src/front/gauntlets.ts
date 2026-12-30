import {Forge,steel,bone,cyan,gold,dark,plum,pink,seam,rubber,type P,type Finish} from './workshop'

const leather=[0x4a362c,.626,.04,0,1] as const
const hide=[0x695341,.576,.06,0,1] as const
const canvas=[0x3f4b39,.796,.024,0,1] as const
const hem=[0x243127,.736,.045,0,1] as const
const thread=[0xb39462,.618,.03] as const
const armour=[0x293535,.434,.38] as const
const shade=[0x584051,.31,.54,0,3] as const
const ivory=[0xd3b49f,.31,.47,0,3] as const

function digit(b:Forge,alien:boolean,pts:P[],r:number){
  const skin=alien?plum:leather
  for(let i=0;i<pts.length;i++){
    const t=i/(pts.length-1)
    const radius=r*(1-.23*t)
    const p=pts[i],q=pts[i+1]
    b.oval(p,[radius*1.04,radius,radius],i===0?alien?shade:hide:skin,[0,0,0],10)
    if(q){
      b.rod(p,q,radius,skin,radius*.926,10)
      if(i===1){
        const off=(t:number):P=>[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t,p[2]+(q[2]-p[2])*t]
        b.rod(off(.28),off(.71),radius*1.047,alien?ivory:hide,radius*1.028,10)
        b.rod(off(.173),off(.233),radius*1.029,alien?pink:rubber,radius*1.029,10)
      }
    }else if(alien){
      const o=pts[i-1]
      b.rod(p,[p[0]+(p[0]-o[0])*.42,p[1]+(p[1]-o[1])*.79,p[2]+(p[2]-o[2])*.44],radius*.793,bone,.001,8)
    }
  }
}

/** Left hand around the moving fore-end. The sleeve, knuckle plates,
 * stitching and wrist dial stay in one rigid draw through the pump. */
export function support(alien:boolean,reach:number,depth:number,wide:number){
  const b=new Forge(3.43)
  const z=-reach,r=wide,oy=-depth
  const palm=alien?plum:leather,arm=alien?shade:canvas,cuff=alien?seam:hem
  const z0=z+.098
  b.loft([[z0,-.071,oy-.037,.044,.048,.37],[z0+.05,-.094,oy-.084,.063,.071,.32],
    [z0+.098,-.128,oy-.122,.065,.082,.364],[z0+.163,-.17,oy-.172,.089,.092,.402],
    [z0+.195,-.205,oy-.198,.084,.085,.389],[z0+.285,-.247,oy-.253,.109,.106,.57],
    [z0+.379,-.321,oy-.305,.119,.122,.468]],arm,18,.86)
  const a:P=[-.122,oy-.1,z+.168],c:P=[-.066,oy-.027,z+.073]
  b.rod(a,c,.066,cuff,.051,19)
  b.rod([-.102,oy-.077,z+.142],[-.086,oy-.056,z+.119],.066,alien?gold:rubber,.063,22)
  b.rod([-.1,oy-.074,z+.138],[-.098,oy-.071,z+.135],.067,alien?pink:cyan,.066,22)
  b.oval([-.041,oy-.01,z+.042],[.056,.048,.074],palm,[.396,.12,-.14],18)
  b.oval([-.009,oy-.019,z],[r+.032,.031,.061],palm,[.03,0,.1],17)
  const count=alien?3:4
  for(let i=0;i<count;i++){
    const f=i/(count-1),dz=z+(f-.5)*.084,dy=oy+.002*f
    const radius=(alien?.018:.0145)*(1-.14*f)
    digit(b,alien,[[-.024,dy-.018,dz], [r*.51,dy-.02,dz-.002],[r+.008,dy-.011,dz-.002],
      [r+.012,dy+.021-f*.006,dz-.004],[r*.91,dy+.042-f*.008,dz-.009]],radius)
    b.oval([r*.69,dy-.032,dz],[.02,.007,.01],alien?bone:hide,[0,0,.18],9)
  }
  digit(b,alien,[[-r-.009,oy+.001,z+.063],[-r-.02,oy+.03,z+.028],[-r-.017,oy+.041,z-.004],
    [-r-.011,oy+.046,z-.051]],alien?.0198:.0167)
  const lines:P[]=[[-.071,oy+.019,z+.067],[-.074,oy+.018,z+.031],[-.083,oy+.002,z-.016]]
  b.pipe(lines,.00179,alien?pink:thread,9,5)
  if(alien){
    b.loft([[z+.047,-.077,oy+.013,.018,.021,.34],[z+.123,-.129,oy-.041,.027,.063,.39],
      [z+.183,-.174,oy-.094,.041,.092,.546],[z+.321,-.265,oy-.189,.063,.096,.48],
      [z+.409,-.331,oy-.271,.093,.092,.43]],bone,16,.68)
    b.pipe([[-.069,oy+.001,z+.077],[-.107,oy-.002,z+.146],[-.172,oy-.023,z+.205],
      [-.259,oy-.112,z+.341]],.004,pink,14,7)
    for(let i=0;i<3;i++)
      b.oval([-.072-.02*i,oy+.011-i*.02,z+.073+i*.041],[.029,.018,.042],ivory,[.59,-.34,.235],11)
  }else{
    // Raised cuffs and piping interrupt the tubular silhouette.
    for(let i=0;i<5;i++){
      const dz=z+.171+i*.017
      b.rod([-.125-i*.009,oy-.102-i*.011,dz],[-.127-i*.009,oy-.105-i*.011,dz+.004],
        .071+i*.004, i%2?hem:canvas,.072+i*.004,16)
    }
    const here:P=[-.137,oy-.017,z+.167]
    const axis:P=[-.22,.69,.676]
    const place=(d:number):P=>[here[0]+d*axis[0],here[1]+d*axis[1],here[2]+d*axis[2]]
    b.rod(place(-.043),place(.002),.034,armour,.031,20)
    b.rod(place(.002),place(.008),.029,steel,.029,24)
    b.rod(place(.008),place(.012),.025,gunDial,.025,24)
    for(let i=0;i<12;i++){
      const t=i*Math.PI/6,point=place(.013)
      const u=Math.sin(t),v=Math.cos(t)
      const x=point[0]+u*.019,y=point[1]+v*.014,z=point[2]-v*.014+u*.006
      b.oval([x,y,z],[.0014,.0014,.0014],i%3?thread:cyan,[0,0,0],7)
      if(i===2||i===10)b.rod(point,[x,y,z],.0012,i===2?cyan:thread,.0008,6)
    }
  }
  return b
}
const gunDial=[0x0b181e,.142,.54] as const

/** Right wrist and independently curled index above the grip. */
export function trigger(alien:boolean,handle:number){
  const b=new Forge(3.17),z=-handle
  const skin=alien?plum:leather
  b.loft([[z+.003,.046,-.076,.039,.037],[z+.069,.062,-.129,.068,.065],
    [z+.153,.089,-.171,.082,.096],[z+.268,.134,-.246,.118,.128]],alien?shade:canvas,16)
  b.rod([.092,-.14,z+.098],[.062,-.102,z+.045],.064,alien?gold:hem,.059,22)
  b.rod([.091,-.14,z+.094],[.087,-.134,z+.087],.066,alien?pink:armour,.064,22)
  b.oval([.033,-.092,z+.003],[.038,.057,.055],skin,[.18,.06,.02],18)
  for(let i=0;i<(alien?2:3);i++){
    const y=-.094-(alien?.03:.023)*i
    digit(b,alien,[[.036,y,z-.007],[.019,y,z-.031],[-.009,y,z-.038],
      [-.026,y,z-.022],[-.023,y,z-.004]],alien?.016:.0128)
  }
  digit(b,alien,[[.035,-.061,z+.022],[.044,-.061,z-.024],[.032,-.057,z-.064],[.009,-.058,z-.073]],.013)
  digit(b,alien,[[.014,-.092,z+.042],[-.031,-.072,z+.031],[-.037,-.063,z+.007],
    [-.031,-.055,z-.008]],.0143)
  b.oval([.048,-.069,z+.038],[.026,.018,.046],alien?ivory:hide,[.416,.09,-.369],13)
  return b
}
