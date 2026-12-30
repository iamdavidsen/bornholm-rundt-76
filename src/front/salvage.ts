import * as T from 'three/webgpu'
import {distSq,ease,TAU,type XYZ} from '../math'
import type {Island} from '../world/terrain'
import type {Campaign} from './gameplay'
import {Forge,dark,steel,rubber,gunmetal,plum} from './workshop'

const {sin,cos,min,max,sqrt}=Math
const slots=576
const scales=[.017,.026,.067,.117]
interface Wreck extends XYZ {heading:number;pitch:number;roll:number;seed:number;alien:boolean}
const scale=[0x302a27,.88,.21] as const
const oxidised=[0x685143,.67,.45] as const
const edge=[0x625f57,.48,.69] as const
const coal=[0xbd3d12,.62,.22,1.71] as const
const soot=[0x151415,.89,.24] as const

/** Repeated chassis parts are forged once. The silhouette stays below a
 * crouched operator as wrecks no longer block a shot. The turret basket,
 * broken sprockets and exposed exhausts distinguish a loss from a live rig. */
function remains(alien:boolean){
  const b=new Forge(.73)
  if(alien){
    b.loft([[-3.14,-.27,.09,.16,.058,.19],[-2.31,-.23,.159,.64,.111,.07],
      [-1.16,-.06,.231,1.276,.249,.09],[.417,0,.259,1.414,.296,.027],
      [2.26,.072,.191,1.091,.284,-.12],[3.02,0,.117,.361,.159,-.24]],soot,12)
    for(let i=0;i<5;i++){
      const z=1.96-i*.317
      b.loft([[z,0,.439,.82,.055,.094],[z+.16,.094,.498,.961,.095,.105],
        [z+.24,.108,.47,.924,.052,.11]],i%2?plum:gunmetal,10)
      b.box([0,.508,z],[.855,.029,.041],i===3?coal:oxidised)
    }
    for(const s of [-1,1]){
      for(let j=0;j<4;j++){
        const x=(.71+.216*j)*s,z=-3.13+j*.731
        b.loft([[z,x-.277,.088,.028,.024,-.71*s],[z+.68,x,.147,.256,.087,-.62*s],
          [z+1.66,x+.138*s,.247,.379,.142,-.34*s],[z+2.189,x+.073,.329,.368,.121,-.53*s],
          [z+2.73,x-.097,.351,.149,.061,-.51*s]],j%2?plum:steel,8)
        b.rod([x-.236,.124,z+.119],[x+.169*s,.392,z+1.898],.013,j%2?edge:oxidised,.037,5)
      }
      b.rod([s,.289,1.6],[s*1.387,.427,2.77],.226,steel,.293,10)
      b.rod([s*1.387,.427,2.77],[s*1.473,.451,3.01],.313,gunmetal,.278,10)
      b.rod([s*1.473,.451,3.01],[s*1.484,.46,3.037],.226,soot,.211,10)
    }
    b.ring([-.073,.628,-.57],.693,.103,plum,[1.691,.39,-.115],14)
    b.rod([-.081,.46,-.57],[-.008,.591,-.57],.694,gunmetal,.674,14)
    b.rod([.548,.591,-.85],[.944,.237,-2.16],.179,steel,.11,8)
    b.rod([.915,.292,-2.034],[1.257,.16,-2.58],.109,dark,.084,8)
  }else{
    b.loft([[-3.23,.071,.11,.73,.081,.013],[-2.72,.016,.27,1.185,.238,.027],
      [-1.81,0,.351,1.249,.32,.034],[1.839,0,.343,1.184,.343,-.049],
      [2.64,.07,.274,1.159,.27,-.14],[3.152,.107,.253,.841,.217,-.123]],scale,8,.39)
    for(const s of [-1,1]){
      b.box([1.173*s,.241,-.056],[.427,.391,5.394],soot,0,[.039,0,.179*s])
      for(let i=0;i<7;i++){
        const z=2.418-i*.794
        if(s<0&&i===5)continue
        const y=.317+.037*cos(i*4.555+s)
        const shift=s>0&&i===2?.119:-.026
        const x=1.263*s
        b.rod([x,y,z],[x+.324*s,y+shift,z],.361,rubber,.361,12)
        b.rod([x+.326*s,y+shift,z],[x+.36*s,y+shift,z],.285,i%3?scale:steel,.279,10)
        b.rod([x+.36*s,y+shift,z],[x+.391*s,y+shift,z],.126,i%2?edge:gunmetal,.087,8)
        if(i!==6&&i!==1){
          const x=s*1.374
          b.box([x,.693+i*.004,z],[.481,.091,.738],gunmetal,0,[shift*1.31,0,shift])
          for(let j=-1;j<2;j++)b.box([x,.746+j*shift*.257,z+j*.231],[.47,.038,.129],
            j?scale:oxidised,0,[shift,0,shift])
        }
      }
      b.rod([s*.79,.571,2.368],[s*1.021,.441,3.079],.091,steel,.135,8)
      b.rod([s*1.021,.441,3.079],[s*1.053,.42,3.151],.103,dark,.095,8)
      for(let i=0;i<6;i++)b.box([s*.521,.704-.011*s,1.33+i*.15],[.696,.074,.094],i%3?soot:steel,0,[.45,0,.035*s])
      for(let k=0;k<4;k++){
        const z=-2.56+k*1.327,x=(1.03+.2*sin(k*7))*s
        b.box([x,.65,z],[.486,.103,1.092],k%2?steel:scale,0,[.094*cos(k*8),.05*s,s*(.441+.272*sin(k))])
      }
    }
    // The broken breech rests askew against the port-side road wheels.
    b.ring([-.19,.677,-.12],.921,.106,steel,[1.69,.321,.04],18)
    b.rod([-.19,.606,-.12],[-.19,.686,-.12],.908,soot,.878,16)
    b.box([-.32,.724,-.41],[1.16,.286,1.39],gunmetal,.062,[-.221,.971,-.164])
    b.rod([-.61,.669,-.72],[-2.924,.161,-2.62],.205,steel,.096,10)
    b.rod([-.798,.641,-.879],[-1.218,.529,-1.217],.254,scale,.228,10)
    b.rod([-2.63,.233,-2.382],[-3.09,.113,-2.745],.159,gunmetal,.138,10)
    b.rod([-3.09,.113,-2.745],[-3.102,.111,-2.757],.096,soot,.092,10)
    b.rod([1.391,.099,-2.945],[1.705,.306,-2.671],.374,rubber,.369,12)
    b.rod([1.705,.306,-2.671],[1.761,.383,-2.626],.224,oxidised,.167,12)
    b.rod([-.83,.618,1.013],[-1.029,.789,.638],.027,edge,.021,5)
    b.rod([-1.029,.789,.638],[-1.413,.42,.613],.021,oxidised,.021,5)
  }
  return b.geometry()
}

/** Jagged plates with a folded rim. All debris from spent armour shares
 * this vertex-lit blank. The bright edge catches direct sun as it tumbles. */
function panel(){
  const v:number[]=[],c:number[]=[]
  const loop=[[-.5,-.35],[-.26,-.5],[.37,-.43],[.5,-.14],[.46,.44],[-.44,.5]]
  const vertex=(i:number,ring:number,k:number)=>{
    const [x,z]=loop[i%6],w=ring===0?.81:1
    v.push(x*w,ring===0?.5:ring===1?.203:.061*x-.48,z*w)
    c.push(k*1.03,k,k*.967)
  }
  for(let j=0;j<6;j++){
    const n=j+1
    vertex(j,0,.93);v.push(.047,.422,.014);c.push(.52,.46,.43);vertex(n,0,.76)
    vertex(j,2,.48);vertex(n,2,.45);v.push(0,-.52,0);c.push(.32,.33,.31)
    for(let i=0;i<2;i++){
      const k=i===0?2.16:.594
      vertex(j,i,k);vertex(n,i,k);vertex(j,i+1,k)
      vertex(n,i,k);vertex(n,i+1,k);vertex(j,i+1,k)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(v,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(c,3))
  geo.computeVertexNormals()
  return geo
}

/** Shattered sleepers, a torn exhaust, scorched wheel rims and the
 * remains of a load bed. The fragments lie below walking cover. */
function debris(){
  const b=new Forge(.667)
  for(let i=0;i<11;i++){
    const x=1.09*cos(i*7.603),z=1.41*sin(i*7.603)
    const tilt=.241*sin(i*4.136)
    b.box([x,.137,z],[.894+.372*cos(i*5.79),.147,.207],
      i%3?soot:scale,0,[tilt,i*1.613,tilt])
  }
  for(const s of [-1,1]){
    b.box([s*.861,.212,0],[.147,.248,2.788],scale,0,[s*.044,s*.169,.26*s])
    b.rod([s*.77,.26,-.96],[s*.73,.34,.92],.118,oxidised,.124,7)
    for(let i=0;i<5;i++){
      const z=1.128-.566*i
      b.box([.083,s*.024+.308,z],[1.614,.121,.394],i%3?soot:steel,0,[.48*s,.019*i,.067*s])
      b.box([.017,.362,z],[.513,.051,.109],coal,0,[.574*s,.143,.1*s])
    }
    b.ring([s*1.191,.164,.61*s],.393,.114,rubber,[1.477,.68,s*.32],13)
    b.rod([s*1.19,.06,.579*s],[1.246*s,.24,.619*s],.288,steel,.31,12)
  }
  return b.geometry()
}
export class Salvage {
  private mesh=new T.InstancedMesh(panel(),new T.MeshStandardNodeMaterial({
    roughness:.74,metalness:.326,vertexColors:true}),slots)
  private transform=new T.Object3D()
  private bodies:T.InstancedMesh[]=[]
  private remains?:T.InstancedMesh
  private color=new T.Color()
  private eye=new T.Vector3()
  private ahead=new T.Vector3()
  private island!:Island
  private tier=3
  constructor(parent:T.Group,finish?:T.Material){
    const m=this.mesh
    m.name='Island War • broken tracks and armour plate'
    m.matrixAutoUpdate=false
    m.visible=m.frustumCulled=false
    m.receiveShadow=true
    m.setColorAt(0,this.color)
    m.instanceMatrix.setUsage(T.StreamDrawUsage)
    m.instanceColor!.setUsage(T.StreamDrawUsage)
    parent.add(m)
    if(finish){
      const burn=this.remains=new T.InstancedMesh(debris(),finish,26)
      burn.name='Island War • abandoned loads'
      burn.visible=burn.frustumCulled=burn.matrixAutoUpdate=false
      burn.receiveShadow=true
      burn.instanceMatrix.setUsage(T.StreamDrawUsage)
      parent.add(burn)
    }
    if(finish)for(const alien of [false,true]){
      const shell=new T.InstancedMesh(remains(alien),finish,24)
      shell.name=alien?'Island War • grounded skimmers':'Island War • broken motor pool'
      shell.matrixAutoUpdate=false
      shell.visible=shell.frustumCulled=false
      shell.receiveShadow=true
      shell.instanceMatrix.setUsage(T.StreamDrawUsage)
      this.bodies.push(shell)
      parent.add(shell)
    }
  }
  clear(){
    this.mesh.count=0;this.mesh.visible=false
    for(const m of this.bodies){m.count=0;m.visible=false}
    if(this.remains){this.remains.count=0;this.remains.visible=false}
  }
  load(f:XYZ&{seed:number;end:number;start:number},time:number){
    const m=this.remains
    if(!m||m.count===m.instanceMatrix.count||f.end<0||time>f.end+128)return
    const d=sqrt(distSq(f,this.eye)+(f.y-this.eye.y)**2)
    if(d>179)return
    const size=ease((179-d)/52)*ease((f.end+128-time)/28)*ease(time-f.start)
    const x=f.x,z=f.z,g=this.island
    const pitch=Math.atan((g.height(x,z-.7)-g.height(x,z+.7))/1.4)
    const roll=Math.atan((g.height(x+.7,z)-g.height(x-.7,z))/1.4)
    const o=this.transform
    o.rotation.set(pitch,f.seed,roll,'ZXY')
    o.position.set(x,f.y-.123,z)
    o.scale.set(size,size,size);o.updateMatrix()
    m.setMatrixAt(m.count++,o.matrix)
  }
  begin(c:Campaign,camera:T.PerspectiveCamera,tier:number){
    this.clear()
    this.island=c.island
    this.eye.copy(camera.position)
    this.ahead.setFromMatrixColumn(camera.matrixWorld,2).negate()
    this.tier=tier
  }
  private plate(x:number,y:number,z:number,w:number,h:number,l:number,
    pitch:number,heading:number,roll:number,k:number){
    const m=this.mesh,o=this.transform
    if(m.count>=slots||w<.003)return
    o.position.set(x,y,z)
    o.rotation.set(pitch,-heading,roll,'YXZ')
    o.scale.set(w,h,l)
    o.updateMatrix()
    m.setMatrixAt(m.count,o.matrix)
    m.setColorAt(m.count++,this.color.setRGB(k*1.046,k*.997,k*.976))
  }
  blast(e:XYZ&{id:number;size:number},age:number,low:boolean,ground:number){
    if(age>2.42||this.tier<1)return
    const scale=sqrt(e.size)*.46,span=(1-Math.exp(-age*1.46))*.67
    const n=this.tier<3?5:12
    for(let i=0;i<n;i++){
      const seed=e.id*37+i*1.77
      const speed=(13+7*cos(seed*3.19))*scale
      const lift=(7+10*sin(seed*2.39)+(low?5:0))*scale
      const y=e.y+.24+span*lift-4.9*age*age
      if(y<ground)continue
      const r=scale*(.128+.069*cos(seed*1.73))*ease((2.42-age)*2.12)
      this.plate(e.x+span*speed*cos(seed),y,e.z+span*speed*sin(seed),r,.55*r,1.71*r,
        seed+age*12.3,seed*.877+age*13,seed-age*6.79,scales[i%4])
    }
  }
  shrapnel(p:XYZ&{seed:number;size:number},alpha:number){
    const d=distSq(p,this.eye)+(p.y-this.eye.y)**2
    if(d>87**2||this.mesh.count>=slots*.73)return
    const fade=alpha*ease((87-sqrt(d))/24)
    if(fade<.03)return
    for(let i=0;i<5;i++){
      const a=i*2.39+p.seed*6.341,r=p.size*(.43+.263*cos(a*3.434))
      const x=p.x+cos(a)*r,z=p.z+sin(a)*r
      const w=fade*(.088+.066*cos(a*1.94))
      const y=this.island.height(x,z)
      if(Math.abs(y-p.y)<1.02)this.plate(x,y+.017,z,w,.37*w,w*1.411,.07*sin(a),a*7.38,.13*cos(a),scales[i%4])
    }
  }
  /** Fragments follow the struck face's normal and arc back down.
   * Muzzle impacts use the same lit geometry pool as torn armour. */
  chips(p:XYZ&{nx:number;ny:number;nz:number;start:number},age:number,material:number){
    if(this.tier<2)return
    const t=(1-Math.exp(-age*3.1))*.32,wall=material<2
    const base=wall?.29:material<4?.092:.119
    const seed=p.start*36.7+p.x*.72+p.z*1.77
    const count=this.tier<3?2:4
    for(let i=0;i<count;i++){
      const a=seed+i*3.844,u=1.89+1.53*sin(a*7)
      const x=p.x+(p.nx*u+cos(a)*(wall?1.17:2.41))*t
      const z=p.z+(p.nz*u+sin(a)*(wall?1.17:2.41))*t
      const y=p.y+(p.ny*u+1.36+.99*cos(a*3.6))*t-4.9*age*age
      if(y<this.island.height(x,z))continue
      const r=(.029+.017*sin(a*5.61))*ease((.682-age)*3.9)
      this.plate(x,y,z,r,.61*r,r*1.29,a+age*13,1.3*a+age*16,a-age*27,base*(.71+.46*cos(a)))
    }
  }
  wreck(w:Wreck,age:number){
    const eye=this.eye,f=this.ahead
    if((w.x-eye.x)*f.x+(w.y-eye.y)*f.y+(w.z-eye.z)*f.z< -12)return
    const d=sqrt(distSq(w,eye)+(w.y-eye.y)**2)
    if(d>218||age>39)return
    const fade=ease((39-age)/8)*ease((218-d)/57)
    if(fade<.001)return
    const near=fade*ease((132-d)/52)
    // The full-size damaged rig disappears at 4.5s. Keep a low, buckled
    // chassis around the burn through the end of the smouldering phase.
    if(age>3.9){
      const size=fade*ease((age-3.9)/.59)
      const shell=this.bodies[+w.alien],o=this.transform
      if(size>.001&&shell&&shell.count<shell.instanceMatrix.count){
        o.position.set(w.x,w.y-(1-size)*.31,w.z)
        o.rotation.set(w.pitch,-w.heading,w.roll,'YXZ')
        o.scale.setScalar(size)
        o.updateMatrix()
        shell.setMatrixAt(shell.count++,o.matrix)
      }
    }
    if(!near)return
    const count=this.tier<2?7:15
    for(let i=0;i<count;i++){
      const theta=w.seed+i*TAU*.381966
      const speed=4.2+3.46*sin(theta*2.44),height=3.14+3.1*cos(theta*1.67)
      const loft=.84+height*.228
      const f=min(1,age/loft)
      const b=min(1,max(0,(age-loft)*2.55))
      const q=1-(1-f)**2+.09*b
      const x=w.x+speed*q*sin(theta),z=w.z-speed*q*cos(theta)
      const ground=this.island.height(x,z)
      if(ground<this.island.waterline(x,z))continue
      const r=near*(.268+.131*cos(theta*6.871))
      const y=ground+.03+(1-f)*(1.43+height*f)+b*(1-b)*.65
      this.plate(x,y,z,r,.221*r,(1.28+.58*sin(theta))*r,
        .21*cos(theta)+(1-f)*9,theta+q*7,.29*sin(theta)+(1-f)*7,scales[i%4]*.67)
    }
  }
  draw(){
    const load=this.remains
    if(load&&load.count){
      load.visible=true
      load.instanceMatrix.clearUpdateRanges()
      load.instanceMatrix.addUpdateRange(0,load.count*16)
      load.instanceMatrix.needsUpdate=true
    }
    for(const m of this.bodies)if(m.count){
      m.visible=true
      m.instanceMatrix.clearUpdateRanges()
      m.instanceMatrix.addUpdateRange(0,m.count*16)
      m.instanceMatrix.needsUpdate=true
    }
    const m=this.mesh
    if(!m.count)return
    m.visible=true
    for(const attr of [m.instanceMatrix,m.instanceColor!]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,m.count*attr.itemSize)
      attr.needsUpdate=true
    }
  }
}
