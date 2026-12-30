import * as T from 'three/webgpu'
import {attribute,frontFacing,positionLocal,sin,texture,uv,vec2,vec3} from 'three/tsl'
import {ease,random} from '../math'
import {twilight,wetness} from '../render/lighting'
import {gust,windPhase} from '../render/wind'
import type {SkyFrame} from '../world/conditions'
import type {PlumeBatch} from '../render/skyfire'
import type {BattlePoint} from './battleTypes'
import type {Campaign} from './gameplay'
import {fieldPosts,footprints,type Post,type Work} from './fieldworks'
import {badge} from './insignia'
import {construct,staff,searchlight,yoke} from './outposts'

const palette=[
  ['#08282d','#007d75','#58f9dc'],
  ['#32152f','#ac1858','#ff78ac'],
  ['#201d1b','#8b5933','#ffba50']
]
/** One shared print run. The two flags use the same squadron heraldry
 * seen on the deployment map. Nameplates show the actual local post. */
function sheet(points:BattlePoint[]){
  const page=document.createElement('canvas'),n=points.length
  page.width=n*256;page.height=3*224+80
  const p=page.getContext('2d',{alpha:false})!
  p.textBaseline='middle'
  const r=random(7246)
  for(const [row,[ink,ground,trim]] of palette.entries())for(const q of points){
    p.save()
    p.translate(256*q.id,row*224)
    p.fillStyle=ink
    p.fillRect(0,0,256,224)
    p.fillStyle=ground
    p.beginPath()
    p.moveTo(6,3);p.lineTo(231,3);p.lineTo(144,140);p.lineTo(6,140);p.closePath()
    p.fill()
    p.fillStyle=trim
    p.fillRect(3,3,7,137)
    p.fillRect(10,4,243,5)
    p.fillRect(10,134,243,5)
    for(let i=0;i<3;i++){
      p.beginPath()
      p.moveTo(179+i*14,139);p.lineTo(189+i*14,139);p.lineTo(210+i*14,103);p.lineTo(200+i*14,103)
      p.closePath();p.fill()
    }
    p.font='900 72px sans-serif'
    p.fillStyle='#f8efd9';p.fillText(q.label,166,63)
    if(row===2){
      p.strokeStyle=trim;p.lineWidth=7
      for(const x of [37,92]){p.beginPath();p.moveTo(x,36);p.lineTo(129-x,103);p.stroke()}
    }else{
      p.save()
      p.translate(28,15);p.scale(1.76,1.76)
      const icon=badge(row?'alien':'human')
      for(const match of icon.matchAll(/<path ([^>]*?)d="([^"]+)"([^>]*)>/g)){
        const path=new Path2D(match[2])
        if(match[0].includes('stroke=')){
          p.strokeStyle=trim;p.lineWidth=3;p.stroke(path)
        }else p.fill(path,'evenodd')
      }
      p.restore()
    }
    p.strokeStyle='rgba(246,236,205,.27)'
    p.lineWidth=1;p.setLineDash([2,2])
    p.strokeRect(12,12,230,118)
    p.setLineDash([])
    p.fillStyle=trim
    p.fillRect(3,148,250,72)
    p.fillStyle=ink;p.fillRect(48,151,202,66)
    p.font='900 40px sans-serif'
    p.fillText(q.label,10,186)
    p.fillStyle='#f8efd9'
    p.font='900 26px sans-serif'
    p.fillText(q.name.toUpperCase(),56,179,187)
    p.font='bold 11px sans-serif'
    p.fillStyle=trim
    p.fillText(row===0?'ISLAND GUARD    //    76':row===1?'THE CHOIR    //    76':'NO CONTROL',57,202,172)
    for(let i=0;i<1372;i++){
      p.fillStyle=i%2?'rgba(234,216,171,.102)':'rgba(24,16,19,.154)'
      p.fillRect(2+r()*251,2+r()*218,r()**3*5+1,1)
    }
    p.restore()
  }
  // The hand-painted emergency cover fits over the normal nameplate.
  // Keep the flag above it in the colours of the isolated garrison.
  for(const q of points){
    p.save()
    p.translate(256*q.id,3*224)
    p.fillStyle='#25201b';p.fillRect(0,0,256,80)
    p.fillStyle='#ffae2e';p.fillRect(3,4,250,72)
    p.fillStyle='#241f19';p.fillRect(48,7,202,66)
    p.font='900 40px sans-serif';p.fillText(q.label,10,42)
    for(let i=0;i<15;i++){
      p.beginPath()
      const x=5+i*16.1
      p.moveTo(x,14);p.lineTo(x+7,5);p.lineTo(x+15,5);p.lineTo(x+8,14)
      p.closePath();p.fill()
    }
    p.fillStyle='#fff0d6';p.font='900 23px sans-serif'
    p.fillText(q.name.toUpperCase(),56,27,186)
    p.fillStyle='#ffae2e';p.font='900 24px sans-serif'
    p.fillText('SUPPLY CUT',56,56,186)
    p.restore()
  }
  const map=new T.CanvasTexture(page)
  map.name='Island War • sector plates and standards'
  map.flipY=false
  map.anisotropy=4;map.colorSpace=T.SRGBColorSpace
  return map
}

type Pool=T.InstancedMesh<T.BufferGeometry,T.Material>
function pool(parent:T.Group,name:string,g:T.BufferGeometry,m:T.Material,n:number){
  const mesh=new T.InstancedMesh(g,m,n)
  mesh.name='Fieldworks • '+name
  mesh.count=0
  mesh.frustumCulled=mesh.visible=mesh.matrixAutoUpdate=false
  mesh.receiveShadow=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  parent.add(mesh)
  return mesh
}
const transform=new T.Object3D()
const origin=new T.Vector3(),aim=new T.Vector3(),lateral=new T.Vector3(),sight=new T.Vector3()
const right=new T.Vector3(),up=new T.Vector3()
const amber=[1.168,1.053,.759] as const,ice=[.774,.962,1.231] as const
const guard=[.076,1.92,1.38] as const,choir=[2.5,.126,.762] as const,alarm=[3.06,.74,.073] as const
function place(m:Pool,x:number,y:number,z:number,yaw:number,w=1,h=1){
  transform.position.set(x,y,z)
  transform.rotation.set(0,yaw,0)
  transform.scale.set(w,h,w)
  transform.updateMatrix()
  m.setMatrixAt(m.count++,transform.matrix)
}

function pennants(parent:T.Group,map:T.Texture,cloth:boolean){
  const geo=cloth?new T.PlaneGeometry(1,1,18,6).translate(.5,-.5,0):new T.PlaneGeometry(1,1)
  const data=new T.InstancedBufferAttribute(new Float32Array(128*4),4)
  data.setUsage(T.DynamicDrawUsage)
  geo.setAttribute('signalPrint',data)
  const mat=new T.MeshStandardNodeMaterial({side:T.DoubleSide,roughness:.868,metalness:.028})
  const signal=attribute('signalPrint','vec4'),u=uv().x,v=uv().y.oneMinus()
  const face=cloth?frontFacing.select(u,u.oneMinus()):u
  const {width,height}=map.image as HTMLCanvasElement
  const color=texture(map,vec2(face.mul(250).add(3).add(signal.x.mul(256)).div(width),
    v.mul(cloth?138:72).add(signal.y).div(height))).rgb
  if(cloth){
    const t=windPhase.mul(6.77).add(signal.z)
    const phase=u.mul(9.37).sub(t).add(v.mul(1.69))
    const fold=sin(phase).add(sin(phase.mul(1.73).add(v.mul(3.21))).mul(.251))
    const lift=u.mul(u).mul(gust.mul(.09).sub(.227).sub(wetness.mul(.14)))
    const wave=fold.mul(gust.mul(.074).add(.143)).mul(u)
    mat.positionNode=positionLocal.add(vec3(wave.mul(.398),lift.add(wave.mul(.27)),wave))
    mat.colorNode=color.mul(fold.mul(.212).add(.916))
  }else mat.colorNode=color
  mat.emissiveNode=color.mul(signal.w).mul(twilight.mul(cloth?.189:.66).add(.066))
  const mesh=pool(parent,cloth?'Wind signals':'Wayfinding',geo,mat,128)
  return {mesh,data}
}

function commit(attr:T.BufferAttribute,n:number){
  if(!n)return
  attr.clearUpdateRanges()
  attr.addUpdateRange(0,n*attr.itemSize);attr.needsUpdate=true
}

export function pennant(p:BattlePoint,t:number,power=p.supplied===false?0:1){
  const raised=p.changedAt?ease((t-p.changedAt)/2.69):1
  const high=p.owner==='neutral'?.476:.585+.415*power
  return .34+(high-.34)*raised
}
export function emergencyFlash(t:number,id:number){
  const phase=(t+id*.47)%2.68
  return ease(1-Math.abs(phase-.202)*5)+ease(1-Math.abs(phase-.622)*5)
}

/** Rigid parts and cloth use a fixed number of draws independent of how
 * many sectors enter the frustum. Only cloth and the sign change hands. */
export class FieldPosts{
  readonly group=new T.Group()
  private body=new Map<Work,Pool>()
  private pole:Pool
  private yokes:Pool
  private lamps:Pool
  private flags?:ReturnType<typeof pennants>
  private signs?:ReturnType<typeof pennants>
  private view=new T.Frustum()
  private matrix=new T.Matrix4()
  private sphere=new T.Sphere()
  private power:number[]=[]
  private sectors?:BattlePoint[]
  private last=0
  constructor(material:T.Material){
    this.group.name='Island War • outposts'
    for(const kind of Object.keys(construct) as Work[]){
      this.body.set(kind,pool(this.group,kind,construct[kind](),material,128))
    }
    this.pole=pool(this.group,'Signal staffs',staff(),material,128)
    this.yokes=pool(this.group,'Pedestals',yoke(),material,64)
    this.lamps=pool(this.group,'Searchlights',searchlight(),material,64)
  }
  private signal(p:Post,q:BattlePoint,t:number,y:number,light:PlumeBatch,dist:number,fade:number){
    const flags=this.flags!,signs=this.signs!,i=flags.mesh.count
    if(i>=128)return
    const [w,d]=footprints[p.kind],c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    const camp=p.kind==='bivouac'||p.kind==='spire'
    const h=camp?1.426:1,span=p.kind==='barricade'?1.837:camp?2.894:2.164
    const x=p.x-c*w*.404+s*d*.38,z=p.z+s*w*.404+c*d*.38
    const side=q.owner==='human'?0:q.owner==='alien'?1:2
    const power=this.power[q.id],isolated=side!==2&&q.supplied===false
    const live=side===2?.62:.18+power*(q.contested?.62+.199*Math.sin(t*5.48):.82)
    const rise=pennant(q,t,power)
    place(this.pole,x,y,z,p.yaw,1,h)
    flags.data.setXYZW(i,p.sector,side*224+3,(p.x*.94+p.z*.23)%6.28,live)
    place(flags.mesh,x,y+h*(2.64+1.153*rise),z,.416+.086*Math.sin(p.x),span,span*.545)
    const length=p.kind==='barricade'?1.46:camp?1.67:1.248
    const front=p.kind==='barricade'?.295:p.kind==='spire'?2.158:camp?d*.5+.132:.63
    signs.data.setXYZW(i,p.sector,isolated?3*224+4:side*224+148,0,isolated?.58:live)
    place(signs.mesh,p.x+s*front,y+(camp?1.295:.672),p.z+c*front,p.yaw,length,length*.297)
    if(side===2||fade<.01)return
    // Battery telltales follow the emergency pattern at the supply relay.
    const flash=emergencyFlash(t,q.id)
    const k=fade*(isolated?.052+flash*1.82:q.contested?.79+flash*1.49:.43)
    const colour=isolated?alarm:side===1?choir:guard
    const H=y+h*4.043,u=right,v=up
    const r=(.58+dist*.012)*ease(dist*.56)
    light.strip(18,x-u.x*r,H-u.y*r,z-u.z*r,x+u.x*r,H+u.y*r,z+u.z*r,
      r*v.x,r*v.y,r*v.z,r*v.x,r*v.y,r*v.z,colour,k,1)
  }
  private watch(p:Post,q:BattlePoint,t:number,y:number,sky:SkyFrame,camera:T.PerspectiveCamera,light:PlumeBatch,fade:number){
    if(p.watch===undefined||this.lamps.count>=64)return
    const [w,d]=footprints[p.kind],c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    const camp=p.kind==='bivouac'||p.kind==='spire'
    const x=p.x+c*w*.39-s*d*.129,z=p.z-s*w*.39-c*d*.129,h=y+(camp?3.984:2.02)
    const phase=t*.261+p.x*.18+p.z*.212,motor=this.power[q.id]
    const yaw=p.watch+Math.sin(phase)*1.233*motor
    const altitude=-.28+motor*((camp?.917:.763)+.181*Math.cos(phase*1.912)+.059*Math.sin(phase*.747))
    place(this.yokes,x,h,z,yaw)
    transform.rotation.set(-altitude,yaw,0,'YXZ')
    transform.updateMatrix()
    this.lamps.setMatrixAt(this.lamps.count++,transform.matrix)
    // Cut the beam before the head parks. Use actual optical depth
    // in mist and rain, leaving a clear view directly down a beam
    // and for pilots passing through it.
    const on=fade*ease((sky.night-.056)*1.39)*ease((motor-.61)/.39)
    if(on<=.01)return
    aim.set(0,0,1).applyQuaternion(transform.quaternion)
    origin.set(x,h,z).addScaledVector(aim,.419)
    sight.subVectors(camera.position,origin)
    const dist=sight.length()
    sight.normalize()
    lateral.crossVectors(aim,sight)
    const side= ease(lateral.length()/.457)
    lateral.normalize()
    const a=on*ease((dist-.72)/5.63)
    const tint=q.owner==='alien'?ice:amber
    const lamp=(.18+.82*ease(.137+sight.dot(aim)))*a
    const r=1.16+.011*dist,u=right,v=up
    const {x:X,y:H,z:Z}=origin
    light.strip(18,X-u.x*r,H-u.y*r,Z-u.z*r,X+u.x*r,H+u.y*r,Z+u.z*r,
      r*v.x,r*v.y,r*v.z,r*v.x,r*v.y,r*v.z,tint,2.994,lamp)
    const {x:i,y:j,z:k}=lateral
    const len=(camp?296:251)*(1-.44*sky.mist)
    const power=a*side*(.194+sky.mist*.085+sky.rain*.043)
    if(power<.004)return
    // Split the soft profile of tile 17 along its centreline. A single
    // tapered quad would pinch the core along a triangle diagonal.
    const u0=.253,u1=.497,v0=.9,v1=.9976,batch=light.quads
    const red=tint[0]*power,green=tint[1]*power,blue=tint[2]*power
    let ax=X,ay=H,az=Z,span=.363,alpha=1
    for(let m=1;m<=14;m++){
      const t=(m/14)**3,l=t*len,W=.363+l*.136
      const bx=X+l*aim.x,by=H+l*aim.y,bz=Z+l*aim.z
      const fade=(1-t)/(1+t*3.67)
      for(let sign=-1;sign<=1;sign+=2){
        if(light.count>=batch.capacity)return
        const n=light.count++*36
        batch.vertex(n,ax,ay,az,u0,v0,red,green,blue,alpha)
        batch.vertex(n+9,bx,by,bz,u1,v0,red,green,blue,fade)
        batch.vertex(n+18,ax+sign*span*i,ay+sign*span*j,az+sign*span*k,u0,v1,red,green,blue,alpha)
        batch.vertex(n+27,bx+sign*W*i,by+sign*W*j,bz+sign*W*k,u1,v1,red,green,blue,fade)
      }
      ax=bx;ay=by;az=bz;span=W;alpha=fade
    }
  }
  update(c:Campaign,camera:T.PerspectiveCamera,tier:number,sky:SkyFrame,light:PlumeBatch){
    const list=fieldPosts(c.walls)
    this.group.visible=!!list
    if(!list)return
    if(!this.flags){
      const map=sheet(c.war.points)
      this.flags=pennants(this.group,map,true)
      this.signs=pennants(this.group,map,false)
    }
    const signs=this.signs
    if(!signs)return
    // Clock the winches and the searchlight motors for the whole grid.
    // A turn away or a cut to the cockpit must not restart the motion.
    const dt=c.time-this.last,reset=c.war.points!==this.sectors||dt<0
    for(const q of c.war.points){
      const want=q.owner==='neutral'||q.supplied===false?0:1
      const power=this.power[q.id]
      this.power[q.id]=reset?want:want?Math.min(1,power+dt*.62):Math.max(0,power-dt*.856)
    }
    this.sectors=c.war.points
    this.last=c.time
    for(const mesh of this.body.values())mesh.count=0
    this.yokes.count=this.lamps.count=this.pole.count=signs.mesh.count=this.flags.mesh.count=0
    right.setFromMatrixColumn(camera.matrixWorld,0)
    up.setFromMatrixColumn(camera.matrixWorld,1)
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
      camera.coordinateSystem,camera.reversedDepth)
    const reach=([277,347,412,515,612][tier]??612)*Math.max(1,Math.min(1.48,camera.projectionMatrix.elements[5]*.586))
    const eye=camera.position
    for(const p of list){
      const d=(p.x-eye.x)**2+(p.y-eye.y)**2+(p.z-eye.z)**2
      if(d>reach*reach)continue
      this.sphere.center.set(p.x,p.y+2,p.z)
      this.sphere.radius=sky.night>.052&&p.watch!==undefined?302:7.6
      if(d>110**2&&!this.view.intersectsSphere(this.sphere))continue
      const mesh=this.body.get(p.kind)!
      if(mesh.count>=mesh.instanceMatrix.count)continue
      const dist=Math.sqrt(d),ratio=dist/reach
      const y=p.y-ease((ratio-.776)/.224)*6.5
      place(mesh,p.x,y,p.z,p.yaw)
      if(p.mast)this.signal(p,c.war.points[p.sector],c.time,y,light,dist,ease((.8-ratio)/.39))
      if(p.watch!==undefined)this.watch(p,c.war.points[p.sector],c.time,y,sky,camera,light,ease((.807-ratio)/.266))
    }
    for(const child of this.group.children){
      const m=child as Pool
      m.visible=m.count>0
      m.castShadow=tier>=2&&m!==this.flags.mesh&&m!==signs.mesh
      commit(m.instanceMatrix,m.count)
    }
    commit(signs.data,signs.mesh.count)
    commit(this.flags.data,this.flags.mesh.count)
  }
}
