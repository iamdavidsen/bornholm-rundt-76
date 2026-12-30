import * as T from 'three/webgpu'
import {attribute,float,texture,uv} from 'three/tsl'
import {clamp,sat,TAU} from '../math'
import {twilight} from '../render/lighting'
import type {Campaign} from './gameplay'
import {plates} from './flightPrint'
import {aircraftId} from './flights'
import {Forge,steel,gunmetal,dark,rubber,gold,silver,bone,seam,plum,blaze,cell,type Finish} from './workshop'

const {PI,cos,sin}=Math
const black=[0x0d1218,.68,.22] as const
const ink=[0x1e2831,.63,.24] as const
const chalk=[0xe9e4cf,.39,.27,.25] as const
const red=[0xe55c31,.38,.42,.26] as const
const onyx=[0x23152b,.54,.48,0,3] as const
const rose=[0xff539b,.35,.17,1.71] as const
const goldWire=[0xc99458,.27,.82,.08] as const
type Need='speed'|'height'|'thrust'|'boost'|'climb'
type Lamp='gear'|'burn'|'low'|'lock'|'flare'
type Window={cell:number,begin:number,end:number,channel?:Lamp}
type Pointer={x:number,y:number,r:number,channel:Need}

/** Speed and elevation scales are marked in km/h and metres MSL.
 * A +90-degree roll of the viewer gives a -90-degree visible horizon. */
export function flightScales(speed:number,elevation:number,thrust:number,boost:number,climb:number,values:number[]=[]){
  values[0]=sat(speed*3.6/900)
  values[1]=sat(elevation/600)
  values[2]=sat(thrust)
  values[3]=sat(boost)
  values[4]=sat(.5+climb/80)
  return values
}
export function needleRotation(fraction:number){return (.5-sat(fraction))*PI*1.5}
const channels:Record<Need,number>={speed:0,height:1,thrust:2,boost:3,climb:4}

class Lettering{
  private xyz:number[]=[]
  private uv:number[]=[]
  private ids:number[]=[]
  private colour:number[]=[]
  private windows:Window[]=[]
  private horizon?:Window
  private coords!:T.BufferAttribute
  private gain!:T.BufferAttribute
  private pair:number[]=[]
  window(cell:number,x:number,y:number,z:number,w:number,h:number,circle=false,brightness=1,channel?:Lamp){
    const first=this.xyz.length/3
    const orb=cell===plates.sky||cell===plates.field
    const add=(a:number,b:number)=>{
      this.xyz.push(x+a*w*.5,y+b*h*.5,z)
      this.uv.push((cell%8+.5+a*.48)/8,((cell>>3)+.5-b*.48)/4)
      this.colour.push(brightness)
      if(orb)this.pair.push(a,b)
    }
    if(circle){
      const n=64
      add(0,0)
      for(let j=0;j<n;j++){
        add(cos(j*TAU/n),sin(j*TAU/n))
        this.ids.push(first,first+1+j,first+1+(j+1)%n)
      }
    }else{
      add(-1,-1);add(1,-1);add(1,1);add(-1,1)
      this.ids.push(first,first+1,first+2,first,first+2,first+3)
    }
    const cut={cell,begin:first,end:this.xyz.length/3,channel}
    if(orb)this.horizon=cut
    if(channel)this.windows.push(cut)
  }
  build(map:T.Texture){
    const geo=new T.BufferGeometry()
    geo.setIndex(this.ids)
    geo.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    this.coords=new T.Float32BufferAttribute(this.uv,2).setUsage(T.DynamicDrawUsage)
    this.gain=new T.Float32BufferAttribute(this.colour,1).setUsage(T.DynamicDrawUsage)
    geo.setAttribute('uv',this.coords)
    geo.setAttribute('lamps',this.gain)
    const ink=texture(map,uv()).rgb.mul(attribute('lamps','float'))
    const mat=new T.MeshStandardNodeMaterial({roughness:.719,metalness:.01})
    mat.colorNode=ink.mul(.26)
    mat.emissiveNode=ink.mul(float(.695).add(twilight.mul(.35)))
    const m=new T.Mesh(geo,mat)
    m.name='Printed instrument cards'
    return m
  }
  update(campaign:Campaign){
    const {p,air}=campaign
    const h=this.horizon!
    // Turn the internal card below the fixed horizon bars. Only its
    // few UVs move; the printing plate is uploaded exactly once.
    const a=cos(p.roll),b=sin(p.roll),rise=clamp(p.pitch/PI,-.337,.337)
    for(let i=h.begin,j=0;i<h.end;i++){
      const x=this.pair[j++],y=this.pair[j++]
      const u=.149*(a*x-b*y),v=.149*(a*y+b*x)+rise
      this.coords.setXY(i,(h.cell%8+.5+u)/8,((h.cell>>3)+.5-v)/4)
    }
    this.coords.clearUpdateRanges()
    this.coords.addUpdateRange(h.begin*2,(h.end-h.begin)*2)
    this.coords.needsUpdate=true
    let dirty=false
    for(const k of this.windows){
      const lit=k.channel==='gear'?air.gear>.26:
        k.channel==='burn'?air.boosting:
        k.channel==='low'?air.pullUp||air.agl<23&&!air.rolling&&air.recovery.phase==='flight':
        k.channel==='lock'?air.danger>0:air.flare<=0
      const next=lit?(k.channel==='lock'||k.channel==='low'?2.62:1.55):.104
      if(Math.abs(this.gain.getX(k.begin)-next)<.005)continue
      dirty=true
      for(let i=k.begin;i<k.end;i++)this.gain.setX(i,next)
    }
    if(dirty)this.gain.needsUpdate=true
  }
}

function screw(b:Forge,x:number,y:number,z:number,r=.0037,angle=0){
  b.barrel([x,y,z],r,.003,steel,10)
  b.box([x,y,z+.0017],[r*1.36,r*.34,.0008],black,0,[0,0,angle])
}

function dial(b:Forge,p:Lettering,alien:boolean,x:number,y:number,r:number,card:number){
  const rim=alien?goldWire:steel
  if(!alien){
    b.box([x,y,.003],[r*2.114,r*2.114,.011],black,r*.12)
    for(const d of [-1,1])for(const e of [-1,1]){
      const dx=x+d*r*.894,dy=y+e*r*.894
      screw(b,dx,dy,.01,Math.min(.0043,r*.077),.94*d+.551*e)
    }
  }
  b.barrel([x,y,.009],r*1.066,.017,alien?seam:ink,52)
  b.barrel([x,y,.013],r*1.008,.016,alien?plum:gunmetal,52)
  b.ring([x,y,.017],r,.005,rim,[0,0,0],64)
  b.ring([x,y,.021],r*.943,.0032,alien?plum:rubber,[0,0,0],60)
  b.ring([x,y,.02],r*.901,.0012,alien?bone:silver,[0,0,0],60)
  p.window(card,x,y,.0217,r*1.85,r*1.85,true)
  if(alien){
    for(let d=-1;d<=1;d+=2){
      const arc:[number,number,number][]=[]
      for(let i=0;i<=7;i++){
        const a=i/7*1.03+.418
        arc.push([x+d*r*cos(a),y+r*sin(a),.024])
      }
      b.pipe(arc,.00143,rose,20,6)
    }
  }
}

function index(b:Forge,x:number,y:number,r:number,alien:boolean){
  const mark=alien?rose:chalk
  for(let i=-6;i<=6;i++){
    const a=i*PI/12,q=i===0||!(i%2)?.822:.851
    b.rod([x+sin(a)*r*q,y+cos(a)*r*q,.024],[x+sin(a)*r*.9,y+cos(a)*r*.9,.024],
      .0013,i===0?red:mark,.00115,6)
  }
  for(const d of [-1,1]){
    b.box([x+d*r*.565,y,.026],[r*.623,.005,.006],black)
    b.box([x+d*r*.565,y,.029],[r*.62,.0027,.0015],mark)
    b.rod([x+d*r*.23,y,.027],[x+d*r*.12,y-.008,.027],.0025,black,.002,7)
    b.rod([x+d*r*.23,y,.029],[x+d*r*.12,y-.008,.029],.0013,mark,.0012,7)
  }
  b.ring([x,y,.028],r*.055,.0017,alien?bone:red)
}

const matrix=new T.Matrix4(),lit=new T.Color()
class Hands{
  readonly mesh:T.InstancedMesh
  private readings:number[]=[]
  constructor(private needles:Pointer[],alien:boolean){
    const shape=new T.Shape()
    shape.moveTo(-.029,-.213)
    shape.lineTo(-.036,.376)
    shape.lineTo(-.014,.841)
    shape.lineTo(0,.881)
    shape.lineTo(.014,.841)
    shape.lineTo(.036,.376)
    shape.lineTo(.029,-.213);shape.closePath()
    const hand=new T.ShapeGeometry(shape)
    const mat=new T.MeshStandardNodeMaterial({color:alien?0xffcbdb:0xffe6b2,
      roughness:.37,metalness:.31,emissive:alien?0xff85ca:0xff9653,emissiveIntensity:1.15})
    this.mesh=new T.InstancedMesh(hand,mat,needles.length)
    this.mesh.name='Instrument hands'
    this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }
  update(c:Campaign){
    const readings=flightScales(c.air.speed,c.air.altitude,c.air.charge,c.air.boost,c.p.vy,this.readings)
    for(let i=0;i<this.needles.length;i++){
      const {x,y,r,channel}=this.needles[i]
      const a=needleRotation(readings[channels[channel]])
      matrix.makeRotationZ(a).scale(size.set(r,r,r)).setPosition(x,y,.0266)
      this.mesh.setMatrixAt(i,matrix)
    }
    this.mesh.instanceMatrix.needsUpdate=true
  }
}
const size=new T.Vector3()

/** The 1 km sweep covers the aircraft lock range. Contacts and landing
 * guidance share a single instanced set of phosphor marks. */
class Echo{
  readonly mesh:T.InstancedMesh
  constructor(private x:number,private y:number,private r:number,private alien:boolean){
    const shader=new T.MeshBasicMaterial({toneMapped:false})
    this.mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1),shader,184)
    this.mesh.name='Echo'
    this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }
  private line(x:number,y:number,a:number,length:number,width:number){
    const l=this.mesh
    matrix.makeRotationZ(a).scale(size.set(length,width,1))
      .setPosition(x,y,.0244+l.count*.00001)
    l.setMatrixAt(l.count,matrix)
    l.setColorAt(l.count++,lit)
  }
  update(c:Campaign){
    const p=c.p,l=this.mesh,t=c.time
    const yaw=sin(p.heading),pitch=cos(p.heading)
    const spin=t*1.48,r=this.r
    l.count=1
    matrix.makeRotationZ(-spin).scale(size.set(.00115,r*.87,1))
      .setPosition(this.x+sin(spin)*r*.439,this.y+cos(spin)*r*.439,.024)
    l.setMatrixAt(0,matrix)
    l.setColorAt(0,lit.setHex(this.alien?0xff4891:0x45d0a6))
    const nav=c.air.recovery
    if(!this.alien&&(nav?.phase==='armed'||nav?.phase==='final')){
      // The HUD's entry box becomes a course arrow at the touchdown
      // point. Keep distant guidance on the rim of the same sweep.
      const dx=nav.x-p.x,dz=nav.z-p.z,k=r*.783/Math.max(1000,Math.hypot(dx,dz))
      const x=this.x+(dx*pitch+dz*yaw)*k,y=this.y+(dx*yaw-dz*pitch)*k
      lit.setHex(nav.phase==='final'?0x5cf1dd:0xffd880)
      if(nav.aligning||nav.phase==='final'){
        const a=nav.heading-p.heading,s=sin(a),h=cos(a)
        this.line(x,y,PI/2-a,.012,.0017)
        for(const d of [-1,1]){
          this.line(x+.0034*s+d*.0024*h,y+.0034*h-d*.0024*s,-a-d*PI/4,.007,.0017)
        }
      }else{
        for(const d of [-1,1]){
          this.line(x+.004*d,y,PI/2,.009,.0016)
          this.line(x,y+.004*d,0,.009,.0016)
        }
      }
    }
    for(const f of c.air.aircraft){
      if(!f.engaged||l.count>166)continue
      const dx=f.x-p.x,dz=f.z-p.z
      if(dx*dx+dz*dz>1000**2)continue
      const x=this.x+(dx*pitch+dz*yaw)*r*.783/1000
      const y=this.y+(dx*yaw-dz*pitch)*r*.783/1000
      const friend=f.alien===this.alien
      lit.setHex(f.alien?0xff76bb:0x5cf1dd).multiplyScalar(friend?1.37:2.19)
      for(let j=0;j<2;j++){
        const d=2*j-1
        this.line(x+d*.0014,y+.0011,-d*PI/4,.0042,.00167)
        if(!friend)this.line(x+d*.0014,y-.0011,d*PI/4,.0042,.00167)
      }
      if(c.ball.tracker.id===aircraftId+f.id&&c.ball.tracker.epoch===f.epoch){
        lit.setHex(0xffe6ad).multiplyScalar(1.71)
        for(let i=0;i<12;i++){
          const a=i*TAU/12
          this.line(x+sin(a)*.006,y+cos(a)*.006,-a,.0033,.0013)
        }
      }
    }
    l.instanceMatrix.needsUpdate=true
    l.instanceColor!.needsUpdate=true
  }
}

/** Printed faces, metal rims, real moving hands and the range scope all
 * share a tilted instrument deck. Depths are measured out from its face. */
export class Binnacle{
  readonly group=new T.Group()
  private print=new Lettering()
  private pointers:Hands
  private scope:Echo
  constructor(alien:boolean,material:T.Material,plate:T.Texture){
    const block=new Forge(4.5),p=this.print
    const crew:Pointer[]=[]
    const gauge=(x:number,y:number,r:number,art:number,channel:Need)=>{
      dial(block,p,alien,x,y,r,art)
      block.barrel([x,y,.028],r*.126,.011,gunmetal,20)
      block.ring([x,y,.032],r*.105,.00126,alien?gold:steel)
      block.barrel([x,y,.034],r*.046,.002,alien?rose:brass,16)
      crew.push({x,y,r,channel})
    }
    const tx=alien?-.304:-.413,ty=alien?-.012:-.011,tr=alien?.052:.066
    if(!alien){
      // A central pressed plate with a separate flanged radio and PPI.
      block.box([0,-.076,-.049],[1.087,.357,.07],gunmetal,.018)
      block.box([0,-.061,-.021],[.686,.336,.043],cell,.011)
      for(const d of [-1,1]){
        block.box([.427*d,-.047,-.023],[.161,.271,.043],ink,.014)
        block.box([.329*d,-.024,.005],[.009,.231,.009],steel,.003)
        for(let i=0;i<5;i++){
          screw(block,d*.328,.081-i*.051,.011,.0037,i*.57)
          screw(block,d*.494,.075-i*.056,.002,.0037,i*.67)
        }
        // Ribbed rotary selectors below the instrument row.
        for(let i=0;i<3;i++){
          const x=d*(.201+i*.051)
          block.barrel([x,-.119,.006],.021,.009,dark,20)
          block.ring([x,-.119,.012],.018,.0014,silver)
          block.barrel([x,-.119,.026],.014,.028,rubber,18)
          block.box([x,-.119,.042],[.004,.021,.005],chalk,.001,[0,0,i*.68])
          for(let j=0;j<12;j++){
            const t=j*PI/6
            block.barrel([x+.014*cos(t),-.119+.014*sin(t),.027],.00145,.025,ink,6)
          }
        }
        for(let i=0;i<8;i++){
          block.box([d*.419,-.105-i*.008,.002],[.11,.005,.009],black)
          block.box([d*.419,-.102-i*.008,.006],[.112,.002,.005],steel)
        }
        block.box([d*.259,.062,.007],[.097,.013,.012],ink,.002)
        for(let n=0;n<5;n++)block.box([d*(.226+.017*n),.062,.014],[.014,.007,.003],n===1?blaze:steel)
      }
      block.box([.417,-.017,.009],[.136,.135,.021],black,.006)
      block.box([.418,.025,.02],[.124,.043,.009],gunmetal,.004)
      p.window(plates.radio,.418,.025,.025,.113,.036,false,1.31)
      p.window(plates.identity,.417,-.041,.021,.109,.063)
      for(const d of [-1,1])screw(block,.417+.062*d,-.041,.021)
      block.box([0,.092,.01],[.348,.036,.023],black,.007)
      const lights:readonly [number,Lamp][]=[
        [plates.gear,'gear'],[plates.thrust,'burn'],[plates.low,'low'],[plates.lock,'lock'],[plates.counter,'flare']
      ]
      for(let i=0;i<lights.length;i++){
        const [cell,source]=lights[i]
        const x=(i-2)*.064
        block.box([x,.092,.023],[.061,.026,.008],gunmetal,.002)
        p.window(cell,x,.092,.0276,.056,.021,false,0,source)
      }
      for(const d of [-1,1]){
        screw(block,d*.166,.092,.023,.0037,d*.5)
        for(let j=0;j<4;j++){
          const x=d*(.055+.031*j)
          block.box([x,-.117,.009],[.028,.051,.011],dark,.002)
          block.barrel([x,-.123,.023],.007,.019,steel,14)
          block.rod([x,-.123,.028],[x,-.111+j*.006,.049],.0032,silver,.0045)
          block.oval([x,-.111+j*.006,.049],[.005,.009,.005],j===2?red:chalk,[0,0,0],9)
        }
      }
      gauge(-.147,-.008,.0615,plates.velocity,'speed')
      gauge(.147,-.008,.0615,plates.height,'height')
      gauge(.26,-.013,.0445,plates.engine,'thrust')
      gauge(-.26,-.013,.0445,plates.boost,'boost')
      gauge(0,-.14,.049,plates.climb,'climb')
    }else{
      // The same flight quantities, cut into the curled Vesper iris.
      block.loft([[-.211,0,-.16,.538,.179],[-.086,0,-.131,.524,.203],[-.018,0,-.163,.459,.209],
        [-.001,0,-.193,.404,.22]],onyx,30,.6)
      block.oval([0,-.029,-.021],[.122,.132,.029],seam,[0,0,0],48)
      for(const d of [-1,1]){
        const s=(x:number)=>x*d
        const veil:[number,number,number][]=[[s(.061),.068,-.021],[s(.164),.064,.002],
          [s(.281),.045,.012],[s(.362),.071,.021],[s(.433),.117,-.014],[s(.54),.137,-.047]]
        block.pipe(veil,.014,plum,35,12)
        block.pipe(veil.map(([x,y,z])=>[x,y+.004,z+.0138]),.0028,goldWire,30,7)
        block.pipe(veil.map(([x,y,z])=>[x,y-.008,z+.012]),.002,rose,30,7)
        block.oval([s(.152),-.026,-.036],[.091,.102,.049],plum,[0,0,d*.32],25)
        for(let j=0;j<6;j++){
          const x=s(.097+.026*j)
          const y=-.131-j*.003
          block.oval([x,y,.015],[.011,.036,.019],seam,[0,0,-d*.61],16)
          block.oval([x,y,.022],[.007,.024,.016],j<4?goldWire:rose,[0,0,-d*.61],12)
        }
      }
      gauge(-.161,-.011,.059,plates.speed,'speed')
      gauge(.161,-.011,.059,plates.elevation,'height')
      gauge(.302,-.003,.049,plates.drive,'thrust')
      gauge(.399,-.031,.036,plates.cells,'boost')
      const indicators:[number,Lamp][]=[[plates.glyph,'low'],[plates.wake,'lock'],[plates.flare,'flare'],[plates.rotate,'burn']]
      for(let i=0;i<4;i++){
        const [glyph,channel]=indicators[i]
        const x=(i<2?-1:1)*(.228+.006*(i%2)),y=.024-.063*(i%2)
        block.barrel([x,y,.011],.017,.014,seam,18)
        block.ring([x,y,.02],.017,.0018,goldWire)
        p.window(glyph,x,y,.0198,.028,.028,true,0,channel)
      }
    }
    const r=alien?.0765:.0668
    dial(block,p,alien,0,-.006,r,alien?plates.field:plates.sky)
    index(block,0,-.006,r,alien)
    dial(block,p,alien,tx,ty,tr,alien?plates.sonar:plates.radar)
    this.scope=new Echo(tx,ty,tr,alien)
    this.pointers=new Hands(crew,alien)
    const deck=new T.Mesh(block.geometry(),material)
    deck.name=alien?'Vesper astrolabe':'Mako V / flight instruments'
    this.group.add(deck,p.build(plate),this.pointers.mesh,this.scope.mesh)
    this.group.position.set(0,alien?-.283:-.273,-.794)
    this.group.rotation.x=-.257
  }
  update(campaign:Campaign){
    this.print.update(campaign)
    this.pointers.update(campaign)
    this.scope.update(campaign)
  }
}
const brass:Finish=[0xc9a776,.362,.67]
