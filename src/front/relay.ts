import * as T from 'three/webgpu'
import {distSq,ease,TAU,type XYZ} from '../math'
import type {BattlePoint} from './battleTypes'
import type {Campaign} from './gameplay'
import {emergencyFlash} from './standards'
import {PlumeBatch,plumeSheet} from '../render/skyfire'
import type {Island} from '../world/terrain'
import {Forge,steel,cell,gold,dark,blaze,cyan,silver,gunmetal,rubber,type P,type Finish} from './workshop'

const paint=[0xefe9d4,.32,.41] as const
const blue=[0x296667,.36,.48] as const
const mint=[0x6ee5a8,.24,.14,1.2] as const
const rescue=[0x237358,.37,.45] as const
const panel=[0x171f25,.576,.341] as const
const yellow=[0xedaa37,.405,.41] as const
const arc=[.39,1.84,1.53] as const
const pink=[2.09,.34,1.08] as const
const neutral=[1.91,1.51,.695] as const
const emergency=[3.49,.861,.056] as const
const shadow=[.04,.04,.04] as const
const pulse=(p:BattlePoint)=>p.owner==='human'?arc:p.owner==='alien'?pink:neutral
const {cos,sin}=Math

/** A field relay. The flag is a volume of projected light, so an
 * armoured vehicle can cross the centre of a captured road. */
function relay(){
  const b=new Forge(1.71)
  b.rod([0,-.076,0],[0,.124,0],.72,gunmetal,.63,12)
  b.rod([0,.108,0],[0,.168,0],.653,panel,.651,12)
  b.rod([0,.162,0],[0,.216,0],.61,steel,.525,12)
  b.rod([0,.199,0],[0,.231,0],.473,dark,.468,24)
  for(const [w,y,t,c] of [[.444,.235,.021,silver],[.369,.249,.031,gold],[.229,.26,.055,blue]] as const)
    b.ring([0,y,0],w,t,c,[Math.PI*.5,0,0],32)
  b.oval([0,.206,0],[.197,.153,.197],steel,[0,0,0],20)
  for(let i=0;i<12;i++){
    const a=TAU*i/12,x=sin(a),z=cos(a)
    const at=(r:number,h:number):P=>[r*x,h,r*z]
    b.box(at(.657,.097),[.167,.213,.34],i%3?cell:yellow,.021,[.116,a,0])
    b.box(at(.598,.211),[.11,.039,.127],rubber,.008,[0,a,0])
    b.rod(at(.598,.228),at(.598,.253),.027,gold,.024,7)
    if(i%3===0){
      b.rod(at(.786,.161),at(.786,.263),.0351,panel,.041,12)
      b.rod(at(.786,.263),at(.786,.314),.041,silver,.037,12)
    }else{
      b.box(at(.759,.158),[.137,.026,.067],rubber,.007,[0,a,0])
    }
  }
  return b.geometry()
}
function pack(med:boolean){
  const b=new Forge(1.86),fill=med?paint:cell,facing=med?rescue:yellow
  b.box([0,.174,0],[.712,.326,.428],fill,.038)
  b.box([0,.213,0],[.73,.038,.449],gunmetal,.009)
  b.box([0,.299,0],[.728,.127,.439],fill,.021)
  b.pipe([[-.108,.343,0],[-.118,.446,0],[.12,.446,0],[.106,.343,0]],.018,gunmetal)
  b.rod([-.077,.459,0],[.077,.459,0],.0188,rubber)
  for(const s of [-1,1]){
    b.box([0,.164,.219*s],[.25,.214,.016],facing,.004)
    b.box([s*.357,.157,0],[.019,.194,.319],gunmetal,.007)
    b.box([s*.369,.239,0],[.029,.052,.249],steel,.009)
    if(med){
      b.box([0,.164,.231*s],[.053,.157,.01],mint)
      b.box([0,.164,.231*s],[.157,.053,.01],mint)
    }else for(let i=-1;i<=1;i++){
      b.box([i*.059,.164,.231*s],[.035,.112,.01],dark,.002,[0,0,-.22])
      b.box([i*.059,.208,.235*s],[.031,.019,.01],paint)
    }
    for(const n of [-1,1]){
      b.box([s*.218,.189,n*.213],[.057,.363,.041],rubber,.005)
      b.box([s*.218,.37,0],[.057,.015,.437],rubber,.003)
      b.box([s*.218,.221,n*.227],[.071,.102,.017],silver,.008)
    }
    b.box([s*.31,.379,0],[.041,.024,.386],med?mint:blaze,.004)
  }
  return b.geometry()
}

const mat=new T.Matrix4(),v=new T.Vector3(),q=new T.Quaternion(),k=new T.Vector3(1,1,1)
const vertical=new T.Vector3(0,1,0),ray=new T.Vector3()
class Pool {
  readonly mesh:T.InstancedMesh
  constructor(parent:T.Group,geometry:T.BufferGeometry,material:T.Material,name:string,count:number){
    const m=this.mesh=new T.InstancedMesh(geometry,material,count)
    m.frustumCulled=false;m.name=name
    m.receiveShadow=true;m.count=0;m.castShadow=true
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    parent.add(m)
  }
  add(p:XYZ,yaw:number,drift=0){
    const m=this.mesh
    if(m.count>=m.instanceMatrix.count)return
    mat.compose(v.set(p.x,p.y+drift,p.z),q.setFromAxisAngle(vertical,yaw),k)
    m.setMatrixAt(m.count++,mat)
  }
  begin(){this.mesh.count=0}
  end(){if(this.mesh.visible=this.mesh.count>0)this.mesh.instanceMatrix.needsUpdate=true}
}
type Zone={x:number;z:number;radius:number;rim:Float32Array}
type Tint=readonly[number,number,number]

export class Relays {
  readonly group=new T.Group()
  private body:Pool
  private ammo:Pool
  private aid:Pool
  private arcs=new Map<number,Zone>()
  private light=new PlumeBatch(this.group,plumeSheet(),true)
  private shade=new PlumeBatch(this.group,plumeSheet(),false)
  private right=new T.Vector3()
  private up=new T.Vector3()
  constructor(material:T.Material){
    this.group.name='Sector relays and supplies'
    this.body=new Pool(this.group,relay(),material,'Signal platforms',13)
    this.ammo=new Pool(this.group,pack(false),material,'Ammunition cases',18)
    this.aid=new Pool(this.group,pack(true),material,'First aid',12)
  }
  private radial(p:XYZ,y:number,w:number,h:number,t:Tint,power:number){
    const r=this.right,u=this.up
    this.light.strip(18,p.x-w*r.x,y-w*r.y,p.z-w*r.z,p.x+w*r.x,y+w*r.y,p.z+w*r.z,
      h*u.x,h*u.y,h*u.z,h*u.x,h*u.y,h*u.z,t,power,1)
  }
  private pool(p:XYZ,w:number){
    this.shade.strip(18,p.x-w,p.y+.024,p.z,p.x+w,p.y+.024,p.z,0,0,w,0,0,w,shadow,1,.729)
  }
  private build(q:BattlePoint,island:Island){
    const n=128,radius=q.radius,x=q.x,z=q.z
    const rim=new Float32Array(n*6)
    for(let i=0;i<n;i++)for(let j=0;j<2;j++){
      const a=TAU*(i+j*.672)/n,m=i*6+j*3
      rim[m]=x+sin(a)*radius
      rim[m+2]=z+cos(a)*radius
      rim[m+1]=Math.max(island.waterline(rim[m],rim[m+2]),island.height(rim[m],rim[m+2]))+.084
    }
    const zone={x,z,rim,radius}
    this.arcs.set(q.id,zone)
    return zone
  }
  private beam(p:XYZ,a:number,b:number,w:number,W:number,t:Tint,intensity:number,start=1,end=1){
    const r=this.right
    this.light.strip(17,p.x,a,p.z,p.x,b,p.z,r.x*w,r.y*w,r.z*w,r.x*W,r.y*W,r.z*W,t,intensity,start,end)
  }
  private boundary(q:BattlePoint,c:Campaign,eye:XYZ,strength:number,t:Tint){
    let zone=this.arcs.get(q.id)
    if(!zone||zone.x!==q.x||zone.z!==q.z||zone.radius!==q.radius)zone=this.build(q,c.island)
    const rim=zone.rim
    for(let k=0;k<rim.length;k+=6){
      const x=rim[k],z=rim[k+2],y=rim[k+1]
      const d=(eye.x-x)**2+(eye.z-z)**2
      if(d>101**2)continue
      const alpha=strength*(1-ease((Math.sqrt(d)-53)/48))
      const marker=k%24===0
      const width=marker?.12:.057
      this.light.strip(17,x,y,z,rim[k+3],rim[k+4],rim[k+5],0,width,0,0,width,0,t,.89,alpha)
      if(!marker)continue
      this.beam(ray.set(x,y,z),y-.07,y+1.3,.093,.052,t,alpha*.93,.81,0)
    }
  }
  /** A six-metre landing circle conforms to road camber and field
   * contours. It can disappear behind cover just like a field relay. */
  private dropZone(c:Campaign,light:number){
    const d=c.dispatch
    if(!d)return
    const age=c.time-d.born,left=d.eta-c.time
    if(left<-.57)return
    const close=distSq(d,c.p)<7.5**2
    const tint=close?neutral:d.side==='human'?arc:pink
    const strength=light*ease(age*3.1)*ease((left+.57)*2.1)
    const n=48,r=6.4
    for(let i=0;i<n;i++){
      const a=i*TAU/n,b=(i+.75)*TAU/n
      const x=d.x+r*sin(a),z=d.z+r*cos(a),X=d.x+r*sin(b),Z=d.z+r*cos(b)
      const y=c.island.height(x,z)+.085,Y=c.island.height(X,Z)+.085
      const lift=.75+.21*sin(age*7.32-TAU*4*i/n)
      this.light.strip(17,x,y,z,X,Y,Z,0,.104,0,0,.104,0,tint,strength*lift,1)
      if(i%6)continue
      this.beam(ray.set(x,y,z),y-.07,y+.61+lift*.48,.139,.028,tint,strength*.88,1,0)
      this.radial(ray,y+.07,.58,.52,tint,strength*lift)
    }
  }
  update(c:Campaign,camera:T.PerspectiveCamera,night:number){
    this.ammo.begin();this.aid.begin();this.body.begin()
    this.light.clear();this.shade.clear()
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    const p=camera.position,k=1-.28*night
    for(const q of c.war.points){
      const dist=distSq(q,p)
      if(dist>489**2)continue
      const glow=(1-ease((Math.sqrt(dist)-223)/265))*k
      const tone=pulse(q)
      if(dist<164**2){
        this.body.add(q,0)
        this.pool(q,1.32)
        this.boundary(q,c,p,glow*(q.contested?.83:.634),tone)
      }
      const lift=.84+.16*sin(c.time*(q.contested?8:2.46)+q.id)
      // Only a short battery mast remains in isolated towns. It still
      // identifies the defenders under a double amber distress flash.
      const cut=q.owner!=='neutral'&&q.supplied===false
      const height=q.y+(cut?2.36:5.88)
      const width=.09+Math.sqrt(dist)*.00154
      this.radial(q,q.y+.284,.701,.676,tone,lift*glow*1.14)
      this.beam(q,q.y+.244,height,width*2.7,width*1.32,tone,glow*.471,.97,.18)
      this.beam(q,q.y+.269,height,width*.54,width*.48,tone,glow*1.72,.92,.78)
      if(cut){
        const flash=emergencyFlash(c.time,q.id)
        this.radial(q,height,width*7.4,width*7.4,emergency,glow*(.512+flash*3.1))
        this.radial(q,height,width*16,width*2.2,emergency,glow*flash*.78)
        continue
      }
      this.radial(q,height,width*5.7,width*5.7,tone,lift*glow*2.16)
      const a=q.y+.242+(c.time*1.42+q.id)%5.58
      this.radial(q,a,width*3.1,width*.94,tone,lift*glow*.86)
    }
    if(c.dispatch)this.dropZone(c,k)
    for(const s of c.supplies){
      const d=distSq(p,s)
      if(d>98**2)continue
      const alpha=ease((39+s.born-c.time)*2)*(1-ease((Math.sqrt(d)-53)/44))
      const col=s.med?arc:neutral
      ;(s.med?this.aid:this.ammo).add(s,s.id*2.399)
      this.pool(s,.79)
      this.beam(s,s.y+.33,s.y+1.61,.065,.028,col,alpha,1,0)
      this.radial(s,s.y+.56,.395,.395,col,alpha*k*(.71+.28*sin(4*c.time)))
    }
    this.body.end();this.ammo.end();this.aid.end()
    this.light.draw();this.shade.draw()
  }
}
