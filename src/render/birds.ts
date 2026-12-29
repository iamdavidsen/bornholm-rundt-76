import * as T from 'three/webgpu'
import {Fn,attribute,cameraPosition,dot,normalWorld,positionLocal,positionPrevious,positionWorld,vec3} from 'three/tsl'
import {clamp,ease,mix,random,TAU} from '../math'
import type {Island} from '../world/terrain'
import type {Obstacle,Obstacles} from '../world/obstacles'
import {architectureSize,type ArchitecturePlacement} from './architecture'
import {rainfall,sunDirection,twilight} from './lighting'

// Long axis of the water or field, measured clockwise from +X. Keep
// the launch corridors at the airport and offshore fleet unoccupied.
type Site=[name:string,x:number,z:number,radius:number,angle:number,lift:number,count:number,field?:boolean]
const sites:Site[]=[
  ['Rønne · ferry approach',569,5683,49,-.41,13,6],
  ['Rønne · fishing slips',600,5837,41,.23,12,5],
  ['Hasle',775,3351,47,1.52,12,4],
  ['Vang',1232,1698,42,1.36,13,5],
  ['Hammersø',1793,688,54,-.74,11,4],
  ['Sandvig',1971,554,38,-.53,12,4],
  ['Allinge',2386,822,49,.92,14,5],
  ['Tejn',2844,1578,54,.75,14,4],
  ['Gudhjem · fish quay',5057,2606,51,.65,13,7],
  ['Listed',7241,4449,40,.35,11,4],
  ['Svaneke · northern basin',7810,4698,37,1.28,12,4],
  ['Svaneke · lighthouse',7961,4947,60,1.85,13,6],
  ['Årsdale',7825,5601,46,1.69,12,4],
  ['Nexø',7692,6795,53,1.75,13,5],
  ['Snogebæk',7284,7817,48,1.95,11,4],
  ['Dueodde · point',6583,8844,57,.22,10,6],
  ['Dueodde · sandbar',5912,8619,59,.02,10,5],
  ['Boderne',4149,7583,38,.22,13,3],
  ['Melsted',5192,3072,46,.81,12,3,true],
  ['Rutsker',1840,2619,56,-.39,11,4,true],
  ['Øle',6222,6800,55,.07,12,3,true],
  ['Bromme',4286,3613,45,.58,11,3,true],
  ['Snellemark pasture',2689,5758,46,.04,10,3,true]
]

type Ground=Pick<Island,'height'|'waterline'|'rain'|'wind'|'ground'>
type Solids=Pick<Obstacles,'bins'>

/** A small flight floor local to each site. Spread the tops of obstacles
 * out as a climb gradient, so a bird clears a mast without snapping up at
 * the footprint. Read the actual buildings, windbreaks and moored boats
 * once, after grading. Nothing is written back to the collision world. */
function flightFloor(x:number,z:number,r:number,land:Ground,solid:Solids,boats:readonly ArchitecturePlacement[]){
  const step=5,h=Math.ceil((r+29)/step),n=2*h+1
  const a=new Float32Array(n*n)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const u=x+(i-h)*step,v=z+(j-h)*step
    a[i+j*n]=Math.max(land.height(u,v),land.waterline(u,v))+7.6
  }
  function rise(px:number,pz:number,w:number,d:number,c:number,s:number,top:number){
    const pad=step*1.52,b=Math.ceil((Math.max(w,d)+pad)*1.42/step)
    const u=h+Math.round((px-x)/step),v=h+Math.round((pz-z)/step)
    for(let i=Math.max(0,u-b);i<=Math.min(n-1,u+b);i++)
      for(let j=Math.max(0,v-b);j<=Math.min(n-1,v+b);j++){
        const dx=x+(i-h)*step-px,dz=z+(j-h)*step-pz
        if(Math.abs(dx*c-dz*s)<=w+pad&&Math.abs(dx*s+dz*c)<=d+pad)
          a[i+j*n]=Math.max(a[i+j*n],top+2.35)
      }
  }
  const seen=new Set<Obstacle>(),limit=h*step+6
  for(let i=(x-limit)>>5;i<=(x+limit)>>5;i++)for(let j=(z-limit)>>5;j<=(z+limit)>>5;j++){
    const bin=solid.bins.get(i+j*1024)
    if(bin)for(const o of bin){
      if(o.top-o.y<3||seen.has(o))continue
      seen.add(o)
      const crown=o.kind==='tree'?3.1:0
      rise(o.x,o.z,o.hx+crown,(o.hz||o.hx)+crown,o.cos,o.sin,o.top+crown*.58)
    }
  }
  for(const p of boats){
    if(Math.abs(p.x-x)>limit+57||Math.abs(p.z-z)>limit+57)continue
    const [w,d,y]=architectureSize[p.name],k=p.scale??1,turn=p.yaw??0
    rise(p.x,p.z,.5*w*k,.5*d*k,Math.cos(turn),Math.sin(turn),p.y+y*k)
  }
  // Two sweeps of the maximum slope constraint. Smooth the remaining
  // grid corners with a quadratic B-spline at sample time.
  const dy=step*.31
  for(const s of [1,-1]){
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const k=s===1?i+j*n:a.length-1-i-j*n
      if(i)a[k]=Math.max(a[k],a[k-s]-dy)
      if(j)a[k]=Math.max(a[k],a[k-n*s]-dy)
    }
  }
  return (px:number,pz:number)=>{
    const u=clamp((px-x)/step+h,1,n-2),v=clamp((pz-z)/step+h,1,n-2)
    const i=Math.round(u),j=Math.round(v),dx=u-i,dz=v-j
    const l=.5*(.5-dx)**2,b=.5*(.5-dz)**2,f=.5*(.5+dz)**2,q=.5*(.5+dx)**2
    let height=0
    for(let m=-1;m<=1;m++){
      const k=i+(j+m)*n
      height+=(a[k-1]*l+a[k]*(1-l-q)+a[k+1]*q)*(m<0?b:m>0?f:1-b-f)
    }
    return height
  }
}

/** The path is sampled from simulation time, including on a replay seek.
 * A few birds peel off together on the far side of the updraft. Independent
 * time scales for drift, turn radius, thermals and wing beats keep the
 * flock from repeating the same circuit or flapping in step. */
class Flight {
  readonly root=new T.Vector3()
  readonly before=new T.Vector3()
  readonly after=new T.Vector3()
  readonly phase:number
  readonly span:number
  readonly trail:number
  readonly line:number
  readonly hz:number
  bank=0
  pitch=0
  heading=0
  stroke=0
  beat=0
  breeze=0
  frame=-1
  detailed=false
  last?:Float32Array
  constructor(readonly flock:Flock,index:number,rng:()=>number){
    this.phase=rng()*TAU
    this.span=(flock.field?.69:1)*(.927+.132*rng())
    this.trail=index*.302+(index>3?1.39:0)+.041*rng()
    this.line=(rng()-.5)*8
    this.hz=(flock.field?3.92:2.81)+.61*rng()
  }
  private at(t:number,wind:number,p:T.Vector3){
    const {x,z,r,c,s,base,omega,offset,floor}=this.flock
    const u=this.phase,air=wind*Math.sin(t*.72+offset)
    // Let individuals slide across the formation on different radii.
    // Keep an angular gap even when the wind compresses the whole turn.
    const a=offset+t*omega+this.trail+.17*Math.sin(.126*t+offset)+.051*Math.cos(.203*t+u)
    const radius=r*(1+.024*this.line+.071*Math.sin(.237*t+u)+.024*Math.sin(.391*t+u))
    const long=radius*(.84+.092*Math.cos(.094*t+offset))*Math.cos(a)+5.6*Math.sin(.072*t+offset)
    const cross=radius*(.58+.103*Math.sin(.132*t))*Math.sin(a)+4.6*Math.sin(.147*t+offset)
    const px=x+c*long-s*cross+1.84*air,pz=z+s*long+c*cross-1.22*air
    const low=floor(px,pz)
    const high=base+1.31*Math.sin(t*.317+u)+1.68*Math.cos(t*.226+offset)+.65*air
    const clearance=.5*(low+high+Math.sqrt((low-high)**2+5))
    p.set(px,clearance+1.05+this.line*.22+.56*Math.sin(.51*t+u),pz)
  }
  sample(t:number,wind:number){
    const a=this.before,b=this.after,p=this.root,h=.185,u=this.phase
    this.at(t-h,wind,a);this.at(t,wind,p);this.at(t+h,wind,b)
    const vx=(b.x-a.x)/(2*h),vz=(b.z-a.z)/(2*h)
    const ax=(a.x+b.x-2*p.x)/(h*h),az=(a.z+b.z-2*p.z)/(h*h)
    const speed=Math.max(2,Math.hypot(vx,vz))
    // Bank into horizontal acceleration. Crab into the prevailing breeze.
    const gust=this.breeze=(.19+wind)*(.57*Math.sin(t*1.36+u)+.37*Math.sin(t*2.7+this.flock.offset))
    this.heading=Math.atan2(vx-2.7*wind, -vz-1.83*wind)
    this.pitch=clamp(Math.atan2(b.y-a.y,2*h*speed),-.39,.44)+.023*gust
    this.bank=clamp(Math.atan2(vx*az-vz*ax,9.81*speed),-.87,.87)+.12*gust
    this.beat=t*TAU*this.hz+u+.67*Math.sin(t*1.73+u)+.31*Math.sin(t*3.13)
    this.stroke=ease((Math.sin(t*.921+u)+.61*Math.cos(t*.553+u*3)+
      .31*Math.sin(t*1.491-u)+this.pitch*1.21+(this.flock.field?.51:-.15)-wind*.23)*2)
    p.y-=.036*this.stroke*Math.cos(this.beat-.41)
  }
}

class Flock {
  readonly x:number
  readonly z:number
  readonly r:number
  readonly field:boolean
  readonly base:number
  readonly c:number
  readonly s:number
  readonly omega:number
  readonly offset:number
  readonly birds:Flight[]
  readonly floor
  constructor(site:Site,land:Ground,solid:Solids,boats:readonly ArchitecturePlacement[]){
    const [,x,z,r,yaw,lift,count,field]=site,rng=random(x*931+z)
    this.x=x;this.z=z;this.r=r;this.field=!!field
    this.c=Math.cos(yaw);this.s=Math.sin(yaw)
    this.offset=rng()*TAU
    this.omega=(rng()<.5?-1:1)*(12.6+1.9*rng())/r
    this.base=Math.max(land.height(x,z),land.waterline(x,z))+lift
    this.floor=flightFloor(x,z,r,land,solid,boats)
    this.birds=Array.from({length:count},(_,i)=>new Flight(this,i,rng))
  }
}

// Local metres, bill towards -Z. A pale herring gull with ink-black
// primaries and white mirrors, or the shorter, broader hooded crow.
// The two species share joint locations, but not their outlines.
function plumage(field:boolean,fine:boolean){
  const pos:number[]=[],bones:number[]=[],color:number[]=[],indices:number[]=[]
  const white=0xf5f2e7,straw=0xffbf36,black=0x202431,slate=0x939fae
  const head=field?0x30313e:white,wing=field?0x42495d:slate
  const belly=field?0x93929a:0xf2eee3,tip=field?0x252631:0x252731
  const vertex=(x:number,y:number,z:number,hex:number,joint:number,k=1)=>{
    const c=new T.Color(hex)
    pos.push(x,y,z);color.push(c.r*k,c.g*k,c.b*k)
    return bones.push(joint)-1
  }
  function face(a:number,b:number,c:number,reverse=false){
    if(reverse)indices.push(a,c,b)
    else indices.push(a,b,c)
  }
  function quad(a:number,b:number,c:number,d:number,reverse=false){
    face(a,b,c,reverse);face(a,c,d,reverse)
  }
  // Longitudinal sections from crown through neck, keel and rump.
  type Section=[z:number,y:number,halfWidth:number,halfHeight:number,upper:number,lower?:number]
  function loft(rows:Section[],joint:number,sides:number,x=0){
    for(let i=0;i<rows.length;i++){
      const [z,y,w,h,top,bottom]=rows[i],start=bones.length
      for(let j=0;j<sides;j++){
        const u=j/sides*TAU,b=Math.cos(u)
        const bone=joint|| (z<-.16?1:z<-.12?17:0)
        vertex(x+w*Math.sin(u),y+h*b,z,b<.23&&bottom?bottom:top,bone,.94+.06*b)
      }
      if(i)for(let j=0;j<sides;j++){
        const a=start+j,b=start+(j+1)%sides
        quad(a-sides,a,b,b-sides)
      }
    }
  }
  const back=field?0x7d7f88:0x9ca8b8
  loft([
    [-.249,.05,.002,.003,head],[-.243,.053,.019,.018,head],
    [-.23,.056,.031,.031,head],[-.211,.056,.04,.039,head],
    [-.19,.052,.044,.043,head],[-.166,.043,.045,.044,head],
    [-.143,.029,.048,.046,head],[-.116,.014,.057,.055,head],
    [-.083,.005,.068,.064,field?back:head,field?head:belly],[-.046,.003,.075,.068,back,belly],
    [.017,-.003,.077,.066,back,belly],[.101,-.008,.061,.047,back,belly],
    [.19,-.001,.036,.027,wing,belly],[.237,.006,.003,.004,wing]
  ],0,fine?14:6)
  const bill=field?0x444653:straw
  loft([
    [-.314,.037,.001,.001,bill],[-.309,.045,.006,.007,bill],
    [-.301,.048,.009,.009,bill],[-.293,.048,.01,.012,bill,field?black:0xce3514],
    [-.277,.05,.011,.01,bill,field?black:0xe98e18],[-.238,.051,.016,.014,bill],
    [-.222,.051,.011,.012,bill]
  ],1,fine?10:4)
  for(const s of [-1,1]){
    if(fine){
      const amber=field?black:0xb08032
      loft([[-.217,.061,.001,.001,amber],[-.213,.061,.004,.006,amber],
        [-.208,.061,.004,.006,amber],[-.203,.061,.001,.001,amber]],1,8,s*.0378)
      loft([[-.215,.061,.001,.001,black],[-.212,.061,.003,.0044,black],
        [-.208,.061,.003,.0044,black],[-.205,.061,.001,.001,black]],1,8,s*.0406)
      const glint=vertex(s*.0436,.064,-.212,white,1)
      face(glint,vertex(s*.0436,.062,-.213,white,1),vertex(s*.0436,.062,-.211,white,1),s>0)
      const feet=field?black:0xbb8874
      loft([[.056,-.042,.002,.002,feet],[.123,-.044,.006,.005,feet],
        [.18,-.029,.008,.004,feet],[.207,-.022,.001,.001,feet]],0,5,s*.021)
    }
    // Paired upper and lower airfoils. Separate leading-edge coverts,
    // slaty mantle, white secondary trailing edge and black hand.
    const rows:[number,number,number][]=[
      [.021,-.078,.154],[.112,-.087,.173],[.181,-.078,.17],
      [.269,-.096,.155],[.369,-.132,.13],[.453,-.12,.119],
      [.528,-.092,.095],[.585,-.054,.085],[.645,-.009,.079],
      [.697,.042,.086],[.743,.087,.109],[.763,.111,.114]
    ]
    if(field)for(const section of rows){
      section[1]-=.033*ease((.78-section[0])/.19)
      section[2]+=.045*ease((.78-section[0])/.22)
    }
    const bone=(x:number)=>{
      const k=s<0?3:7,h=s<0?11:14
      return x<.15?k:x<.21?h:x<.33?k+1:x<.41?h+1:x<.552?k+2:x<.616?h+2:k+3
    }
    const joint=(x:number,y:number,z:number,c:number,k=1)=>vertex(s*x,y,z,c,bone(x),k)
    const n=fine?7:3
    for(const upper of [true,false]){
      let prev=-1
      for(let i=0;i<rows.length;i++){
        if(!fine&&(i===1||i===3||i===5||i===8||i===10))continue
        const [x,a,b]=rows[i],start=bones.length
        const isTip=i>=7
        for(let j=0;j<n;j++){
          const v=j/(n-1)
          const arch=Math.sin(Math.pow(v,.79)*Math.PI)*(b-a)
          const y=.019-.015*v+(upper?.131:-.036)*arch
          const edge=!field&&j===n-1&&!isTip
          const mirror=!field&&(i===10&&v<.87||i===9&&v>.68&&v<.96)
          const c=mirror||edge?white:isTip?tip:upper?wing:field?0x303340:0xe1e4e6
          const coverts=upper&&fine&&j===4
          const shade=j===0?1.21:coverts?.75:upper&&v>.72?.89:1
          joint(x,y,mix(a,b,v),c,shade)
          if(j&&prev>=0)quad(prev+j-1,prev+j,start+j,start+j-1,upper!==(s>0))
        }
        prev=start
      }
    }
    if(fine){
      // Individually tapered secondaries and long swept primaries.
      // Corvid primaries separate into fingers instead of a pointed tip.
      function edge(x:number){
        const i=Math.max(1,rows.findIndex(row=>row[0]>=x)),a=rows[i-1],b=rows[i]
        return mix(a[2],b[2],(x-a[0])/(b[0]-a[0]))
      }
      for(let i=0;i<17;i++){
        const x=.063+i*.041,hand=ease((x-.35)/.29),base=x-.009-.078*hand
        const finger=field?hand*ease((.786-x)/.14):0
        const w=.024-.006*hand-.002*finger
        const end=x+.027*finger
        const z=edge(x)+.013+.007*hand+.063*finger
        const ink=i>12||field,shade=ink?tip:0xb1bdc7
        const light=field?0x363745:ink?0x404251:white
        const a=joint(base-.021,.011,edge(base)-.069,shade)
        const b=joint(end-w,-.002,z-.009,shade)
        const c=joint(end,-.005,z,light)
        const d=joint(end+w,-.003,z-.012,light)
        const e=joint(base+.029,.01,edge(base)-.064,shade)
        face(a,b,c,s<0);face(a,c,d,s<0);face(a,d,e,s<0)
      }
    }
  }
  // Fan of overlapping rectrices. The outer pair are shorter and lift
  // slightly when the bird trims its tail in a turn.
  const count=fine?11:5,tail=field?black:white
  for(let i=0;i<count;i++){
    const u=i/(count-1)*2-1,w=.094/(count-1),x=u*.085
    const z=(field?.35:.309)-.029*u*u
    const a=vertex(x*.36-w,.003,.134,wing,2)
    const b=vertex(x-w,-.009+.016*u*u,z-.009,tail,2,.86)
    const c=vertex(x,-.004+.016*u*u,z,tail,2)
    const d=vertex(x+w,-.009+.016*u*u,z-.009,tail,2,.93)
    const e=vertex(x*.36+w,.003,.134,wing,2)
    face(a,b,c);face(a,c,d);face(a,d,e)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return {pos:new Float32Array(pos),color:new Float32Array(color),bones:new Uint8Array(bones),
    normal:geometry.getAttribute('normal').array,indices:new Uint16Array(indices)}
}

type Skin=ReturnType<typeof plumage>
class Skeleton {
  readonly joints=Array.from({length:18},()=>new T.Matrix4())
  private readonly angles=new T.Euler(0,0,0,'YXZ')
  private readonly hinge=new T.Matrix4()
  private bend(bone:number,parent:number,x:number,y:number,z:number,pitch:number,yaw:number,roll:number){
    const m=this.hinge.makeRotationFromEuler(this.angles.set(pitch,yaw,roll)),a=m.elements
    m.setPosition(x-a[0]*x-a[4]*y-a[8]*z,y-a[1]*x-a[5]*y-a[9]*z,z-a[2]*x-a[6]*y-a[10]*z)
    this.joints[bone].multiplyMatrices(this.joints[parent],m)
  }
  private blend(bone:number,parent:number){
    const a=this.joints[parent].elements,b=this.joints[parent+1].elements
    const m=this.joints[bone].elements
    for(let i=0;i<16;i++)m[i]=.5*(a[i]+b[i])
  }
  fly(b:Flight,span:number){
    const {beat:q,stroke:w,bank,breeze:g}=b
    const root=this.joints[0].makeRotationFromEuler(this.angles.set(b.pitch,-b.heading,-bank))
    root.scale(this.size.setScalar(span))
    root.setPosition(b.root)
    this.bend(1,0,0,.026,-.143,-b.pitch*.63,.12*bank,.71*bank)
    this.blend(17,0)
    this.bend(2,0,0,0,.136,-.065+.137*g-.11*w*Math.cos(q-.91),.22*bank,.073*g)
    const fold=w*ease(-Math.sin(q)),sweep=.62*fold
    for(let i=0;i<2;i++){
      const s=i*2-1,k=i*4+3
      // A recovery stroke closes the elbow and sweeps the wrist back.
      // On the power stroke the hand opens late and twists into the air.
      const a=.132+.72*w*Math.cos(q)+.051*s*g
      const arm=.139+.84*w*Math.cos(q-.33)+.066*g
      const wrist=-.128+.95*w*Math.cos(q-.77)-.34*fold-.055*s*g
      this.bend(k,0,s*.035,0,0,0,-s*.44*fold,s*a)
      this.bend(k+1,k,s*.18,.01,.01,0,s*.87*fold,s*(arm-a))
      this.bend(k+2,k+1,s*.368,.016,-.069,.17*w*Math.sin(q),-s*(sweep+.43*fold),s*(wrist-arm))
      this.bend(k+3,k+2,s*.584,.013,0,.12*w*Math.sin(q-.45),-.14*s*fold,
        s*(-.087+.19*w*Math.sin(q-1.11)+.102*g))
      // Half weights across the three joints. Compute each blended
      // transform once for the airfoil, coverts and feather roots.
      for(let j=0;j<3;j++)this.blend(11+i*3+j,k+j)
    }
  }
  private readonly size=new T.Vector3()
}

const capacity=24,stride=12

/** One opaque stream for every flock in view. Keep the previous position
 * of each articulated vertex with the bird, independent of its slot in the
 * stream. This gives the temporal pass both body and wing motion. */
export class Birds {
  private readonly flocks:Flock[]
  private readonly rig=new Skeleton()
  private readonly shapes=[plumage(false,false),plumage(false,true),plumage(true,false),plumage(true,true)]
  private readonly buffer=new T.InterleavedBuffer(new Float32Array(stride*capacity*
    Math.max(...this.shapes.map(g=>g.bones.length))),stride).setUsage(T.StreamDrawUsage)
  private readonly index=new T.BufferAttribute(new Uint16Array(capacity*
    Math.max(...this.shapes.map(g=>g.indices.length))),1).setUsage(T.StreamDrawUsage)
  private readonly frustum=new T.Frustum()
  private readonly view=new T.Matrix4()
  private readonly bounds=new T.Sphere(new T.Vector3(),1.1)
  private vertices=0
  private indexCount=0
  private last=-100
  private frame=0
  readonly mesh:T.Mesh<T.BufferGeometry,T.MeshLambertNodeMaterial>
  constructor(private land:Ground,solid:Solids,boats:readonly ArchitecturePlacement[]=[]){
    this.flocks=sites.map(site=>new Flock(site,land,solid,boats))
    const shape=new T.BufferGeometry()
    shape.setAttribute('position',new T.InterleavedBufferAttribute(this.buffer,3,0))
    shape.setAttribute('normal',new T.InterleavedBufferAttribute(this.buffer,3,3))
    shape.setAttribute('color',new T.InterleavedBufferAttribute(this.buffer,3,6))
    shape.setAttribute('prior',new T.InterleavedBufferAttribute(this.buffer,3,9))
    shape.setIndex(this.index)
    shape.setDrawRange(0,0)
    const m=new T.MeshLambertNodeMaterial({vertexColors:true,side:T.DoubleSide})
    m.positionNode=Fn(()=>{
      positionPrevious.assign(attribute('prior','vec3'))
      return positionLocal
    })()
    // Thin pale vanes transmit warm light from above, even when the
    // underside faces the road. Dark primaries stay legible in silhouette.
    const eye=cameraPosition.sub(positionWorld).normalize()
    const sheen=dot(normalWorld,eye.add(sunDirection).normalize()).max(0).pow(13)
    const edge=dot(normalWorld,eye).abs().oneMinus().max(0).pow(3)
    const transmitted=attribute('color','vec3').mul(vec3(.29,.245,.173))
      .mul(dot(normalWorld,sunDirection).negate().max(0))
    m.emissiveNode=transmitted.add(vec3(.062,.075,.103).mul(edge.mul(.55).add(sheen))).mul(twilight.oneMinus())
    this.mesh=new T.Mesh(shape,m)
    this.mesh.name='Gulls and hooded crows'
    this.mesh.frustumCulled=false
    this.mesh.visible=false
  }
  private draw(b:Flight,skin:Skin,scale:number,detail:boolean){
    const {pos,normal,color,bones,indices}=skin
    const data=this.buffer.array,base=this.vertices
    const old=detail===b.detailed&&b.frame===this.frame-1
    const last=b.last??=new Float32Array(this.shapes[b.flock.field?3:1].pos.length)
    b.frame=this.frame;b.detailed=detail
    this.rig.fly(b,scale)
    let k=base*stride
    for(let i=0;i<bones.length;i++){
      const m=this.rig.joints[bones[i]].elements
      const j=3*i,x=pos[j],y=pos[j+1],z=pos[j+2]
      const a=normal[j],v=normal[j+1],c=normal[j+2]
      const px=m[0]*x+m[4]*y+m[8]*z+m[12]
      const py=m[1]*x+m[5]*y+m[9]*z+m[13]
      const pz=m[2]*x+m[6]*y+m[10]*z+m[14]
      data[k++]=px;data[k++]=py;data[k++]=pz
      data[k++]=m[0]*a+m[4]*v+m[8]*c
      data[k++]=m[1]*a+m[5]*v+m[9]*c
      data[k++]=m[2]*a+m[6]*v+m[10]*c
      data[k++]=color[j];data[k++]=color[j+1];data[k++]=color[j+2]
      data[k++]=old?last[j]:px;data[k++]=old?last[j+1]:py;data[k++]=old?last[j+2]:pz
      last[j]=px;last[j+1]=py;last[j+2]=pz
    }
    this.vertices+=bones.length
    const index=this.index.array
    for(let i=0;i<indices.length;i++)index[this.indexCount++]=indices[i]+base
  }
  update(camera:T.PerspectiveCamera,t:number,scale=1,visibility=1230){
    this.mesh.visible=false
    this.mesh.geometry.setDrawRange(0,0)
    this.indexCount=this.vertices=0
    this.frame+=t<this.last||t-this.last>.18?2:1
    this.last=t
    const p=camera.position,land=this.land
    const night=Math.max(twilight.value,land.ground.conditions?.night??0)
    const rain=Math.max(land.rain,rainfall.value.x)
    const altitude=p.y-Math.max(land.height(p.x,p.z),land.waterline(p.x,p.z))
    const active=(1-ease((night-.33)/.44))*(1-ease((rain-.15)/.48))*(1-ease((altitude-38)/34))
    if(active<.005)return
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
      camera.coordinateSystem,camera.reversedDepth)
    const zoom=clamp(camera.projectionMatrix.elements[5]*.52,.83,2.4)
    const range=Math.min(visibility*.66,(153+93*scale)*Math.sqrt(zoom))*active
    let count=0
    for(const f of this.flocks){
      const far=range*(f.field?.76:1)
      if((p.x-f.x)**2+(p.z-f.z)**2>(far+f.r+18)**2)continue
      for(const b of f.birds){
        b.sample(t,land.wind)
        const distance=p.distanceTo(b.root)
        if(distance>far||distance<2.1||count>=capacity)continue
        this.bounds.center.copy(b.root)
        if(!this.frustum.intersectsSphere(this.bounds))continue
        const fade=ease((far-distance)/(.26*far))*ease((distance-2.1)/3.3)
        if(fade<.08)continue
        const detail=distance<(b.frame===this.frame-1&&b.detailed?73:64)*zoom
        const skin=this.shapes[(f.field?2:0)+(detail?1:0)]
        this.draw(b,skin,b.span*fade,detail)
        count++
      }
    }
    if(!count)return
    this.mesh.geometry.setDrawRange(0,this.indexCount)
    this.mesh.visible=true
    this.index.clearUpdateRanges()
    this.index.addUpdateRange(0,this.indexCount)
    this.index.needsUpdate=true
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0,this.vertices*stride)
    this.buffer.needsUpdate=true
  }
}
