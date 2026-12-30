import * as T from 'three/webgpu'
import {distSq,ease,TAU} from '../math'
import type {PlumeBatch} from '../render/skyfire'
import type {Island} from '../world/terrain'
import type {Crossing} from './battleTypes'
import type {Campaign} from './gameplay'
import {Forge,steel,gunmetal,cell,blaze,gold,dark,silver,warm,rubber,type P} from './workshop'

const {sin,cos,sqrt,abs,PI}=Math
const paint=[0xe4ddca,.496,.325] as const
const amber=[2.09,1.14,.239] as const
const guard=[.17,1.83,1.36] as const
const choir=[2.14,.227,.854] as const

/** Portable back-to-back microwave link. Open legs and a slender
 * centre column keep the sightline across the road clear. Local +Z
 * points back down the route towards the Island Guard. */
export function transmitter(){
  const b=new Forge(1.494)
  b.rod([0,.311,0],[0,2.973,0],.088,steel,.052,12)
  b.rod([0,-.139,0],[0,.524,0],.283,rubber,.272,8)
  b.rod([0,.449,0],[0,.548,0],.292,cell,.245,8)
  for(let i=0;i<3;i++){
    const a=TAU*i/3+.223
    const at=(d:number,h:number):P=>[d*sin(a),h,d*cos(a)]
    b.rod(at(.776,-.328),at(.776,.106),.047,steel,.053,8)
    b.rod(at(.776,-.092),at(.776,.037),.106,rubber,.078,8)
    b.rod(at(.776,.052),at(.106,1.147),.048,silver,.053,7)
    b.rod(at(.571,.381),at(.106,1.147),.073,blaze,.062,8)
    b.rod(at(.626,.299),at(.565,.401),.069,gunmetal,.076,8)
    b.rod(at(.575,.381),at(.165,.592),.026,steel,.034,6)
    b.box(at(.132,1.139),[.176,.199,.186],gunmetal,.019,[0,a,0])
    b.rod(at(.217,1.151),at(.244,1.151),.038,gold,.037,8)
  }
  for(const [h,r,mat] of [[.556,.191,steel],[1.046,.204,dark],[1.19,.212,paint],[1.261,.16,cell],
    [1.737,.121,blaze],[2.242,.119,gunmetal],[2.728,.123,steel],[2.86,.19,dark],[3.181,.161,gunmetal]] as const)
    b.rod([0,h,0],[0,h+.067,0],r,mat,r*.966,12)
  b.box([0,.811,0],[.521,.441,.364],cell,.026)
  for(const s of [-1,1]){
    b.box([0,.81,.186*s],[.394,.298,.029],dark)
    for(let i=0;i<6;i++)b.box([-.148+i*.059,.782,.206*s],[.031,.137,.018],steel)
    b.box([0,.914,.206*s],[.227,.023,.009],warm)
    b.box([s*.269,.801,0],[.045,.384,.288],gunmetal)
    b.box([s*.304,.8,0],[.036,.214,.198],paint,0,[.785,0,0])
    b.box([s*.327,.8,0],[.013,.129,.117],blaze,0,[.785,0,0])
    // A feed horn and a white weather hood on each end of the link.
    const z=(v:number):P=>[0,2.058,s*v]
    b.rod(z(.057),z(.235),.148,gunmetal,.278,16)
    b.rod(z(.206),z(.304),.303,cell,.294,16)
    b.rod(z(.241),z(.274),.306,blaze,.306,16)
    b.rod(z(.299),z(.343),.278,paint,.229,16)
    b.rod(z(.338),z(.373),.119,steel,.097,12)
    b.rod(z(.362),z(.419),.068,gold,.039,9)
    b.pipe([[s*.213,1.009,0],[s*.226,1.393,.071],[s*.107,1.612,.083],[s*.194,1.894,.182]],.018,rubber,12,5)
    b.rod([0,2.693,0],[s*.517,2.07,0],.044,paint,.048,8)
    b.rod([0,1.413,0],[s*.517,2.07,0],.044,blaze,.048,8)
    b.rod([s*.501,2.063,0],[s*.663,2.063,0],.068,steel,.041,8)
    b.rod([s*.622,2.051,0],[s*.673,2.959,0],.023,gunmetal,.011,7)
    b.rod([s*.673,2.949,0],[s*.674,3.015,0],.023,blaze,.024,7)
  }
  b.rod([0,3.231,0],[0,3.358,0],.145,silver,.047,12)
  b.rod([0,3.313,0],[0,3.822,0],.024,steel,.009,7)
  for(let i=0;i<6;i++){
    const x=.146*sin(i*TAU/6),z=.146*cos(i*TAU/6)
    b.rod([x,2.913,z],[x,3.191,z],.011,steel,.011,5)
  }
  return b.geometry()
}

const steps=96
/** Staggered ticks read like surveying stakes. Following the real
 * grade keeps the glow on the ground over cambers and roadside ditches. */
function contour(q:Crossing,island:Island){
  const vertices=new Float32Array(steps*6)
  for(let i=0;i<steps;i++)for(let j=0;j<2;j++){
    const h=(i+j*(i%4?.433:.694))*TAU/steps
    const x=q.x+sin(h)*q.radius,z=q.z+cos(h)*q.radius,k=i*6+j*3
    vertices[k]=x;vertices[k+1]=Math.max(island.height(x,z),island.waterline(x,z))+.088;vertices[k+2]=z
  }
  return {x:q.x,z:q.z,radius:q.radius,vertices}
}

const transform=new T.Matrix4(),dye=new T.Color(),up=new T.Vector3(),right=new T.Vector3()
export class ForwardRelays {
  readonly group=new T.Group()
  private body:T.InstancedMesh
  private lens:T.InstancedMesh
  private rim=new Map<number,ReturnType<typeof contour>>()
  constructor(material:T.Material){
    this.group.name='Island War • road crossings'
    this.body=new T.InstancedMesh(transmitter(),material,3)
    this.body.castShadow=this.body.receiveShadow=true
    this.lens=new T.InstancedMesh(new T.CylinderGeometry(.132,.137,.273,16).translate(0,3.049,0),
      new T.MeshBasicMaterial(),3)
    for(const mesh of [this.body,this.lens]){
      mesh.frustumCulled=mesh.matrixAutoUpdate=false
      mesh.count=0
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.group.add(mesh)
    }
  }
  update(c:Campaign,camera:T.PerspectiveCamera,night:number,light:PlumeBatch){
    const crossings=c.war.crossings,eye=camera.position
    this.group.visible=crossings.length>0
    if(!this.group.visible)return
    right.setFromMatrixColumn(camera.matrixWorld,0)
    up.setFromMatrixColumn(camera.matrixWorld,1)
    let n=0
    for(const q of crossings){
      const d=sqrt(distSq(q,eye)+(q.y-eye.y)**2)
      if(d>392||n>=3)continue
      const {x,z}=q,y=q.y-4*ease((d-325)/67)
      const tone=q.owner==='human'?guard:q.owner==='alien'?choir:amber
      const blink=.757+.243*sin((c.time-q.born)*(q.contested?8.57:3.34)+q.key)
      const brightness=blink*ease((392-d)/117)*(1-.36*night)
      transform.makeRotationY(-q.heading).setPosition(x,y,z)
      this.body.setMatrixAt(n,transform)
      this.lens.setMatrixAt(n,transform)
      this.lens.setColorAt(n++,dye.setRGB(tone[0],tone[1],tone[2]).multiplyScalar(blink*1.72))
      const w=.819+.0127*d,u=right,v=up,H=y+3.049
      const glow=brightness*ease((d-.59)/3.2)
      light.strip(18,x-u.x*w,H-u.y*w,z-u.z*w,x+u.x*w,H+u.y*w,z+u.z*w,
        v.x*w,v.y*w,v.z*w,v.x*w,v.y*w,v.z*w,tone,1.379,glow)
      // A progressing pair of lights climbs the mast as the link locks.
      if(d>=90)continue
      const progress=abs(q.capture)
      const fade=ease((90-d)/24)*(1-.277*night)
      if(progress>.012){
        const h=y+1.348+progress*1.345
        const hue=q.capture>0?guard:choir
        for(const s of [-1,1]){
          const X=x+s*.113*cos(q.heading),Z=z+s*.113*sin(q.heading)
          light.strip(17,X,y+1.348,Z,X,h,Z,.064*u.x,.064*u.y,.064*u.z,
            .071*u.x,.071*u.y,.071*u.z,hue,1.171,fade,fade*.734)
        }
      }
      let rim=this.rim.get(q.id)
      if(!rim||rim.x!==x||rim.z!==z||rim.radius!==q.radius){
        rim=contour(q,c.island);this.rim.set(q.id,rim)
      }
      const a=rim.vertices
      for(let j=0;j<a.length;j+=6){
        const X=a[j],Y=a[j+1],Z=a[j+2]
        const stake=j%24===0,h=stake?.132:.079
        const w=fade*(stake?.629:.47)*(1.36-.36*night)
        light.strip(17,X,Y,Z,a[j+3],a[j+4],a[j+5],0,h,0,0,h,0,tone,1,w)
        if(stake)light.strip(17,X,Y-.043,Z,X,Y+.746,Z,.111*u.x,.111*u.y,.111*u.z,
          .045*u.x,.045*u.y,.045*u.z,tone,.83,w,0)
      }
    }
    this.group.visible=n>0
    if(!n)return
    this.body.count=this.lens.count=n
    this.body.instanceMatrix.needsUpdate=this.lens.instanceMatrix.needsUpdate=this.lens.instanceColor!.needsUpdate=true
  }
}
