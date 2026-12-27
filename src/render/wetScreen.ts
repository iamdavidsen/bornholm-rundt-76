import * as T from 'three/webgpu'
import {attribute,mix,smoothstep,step,texture,uniform,uv,vec2,vec3} from 'three/tsl'
import type {SkyFrame} from '../world/conditions'
import {lakeLight} from './lighting'
import {ScreenShape,WiperClock} from './wipers'
import {sat} from '../math'

function glass(shape:ScreenShape){
  // A thin layer on the actual curved windscreen. The frame, visor,
  // mirror and dashboard occlude it normally when the driver looks round.
  const positions=[],coords=[],crossings=[],indices=[]
  const n=96,m=52,point=new T.Vector3()
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
    const q=2*i/n-1,p=.854*j/m
    shape.point(q,p,point)
    positions.push(point.x,point.y-.0008,point.z+.0005)
    coords.push(i/n,p)
    crossings.push(...shape.wipe(q,p,0),...shape.wipe(q,p,1))
    if(i===n||j===m)continue
    const a=i+(n+1)*j,b=a+n+1
    indices.push(a,b,a+1,b,b+1,a+1)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
  geo.setAttribute('sweep',new T.Float32BufferAttribute(crossings,4))
  geo.setIndex(indices)
  return geo
}

/** Clear each part of the glass as the moving rubber reaches it, then
 * repopulate at different rates. Coverage follows the actual sweep phase
 * including intermittent pauses, with a thin meniscus along the outer arc. */
export class WetScreen {
  readonly mesh:T.Mesh<T.BufferGeometry,T.MeshBasicNodeMaterial>
  private readonly phase=uniform(0)
  private readonly pause=uniform(0)
  private readonly amount=uniform(0)
  private readonly motion=uniform(new T.Vector2())
  private readonly flow=uniform(0)
  constructor(shape:ScreenShape,private drops:T.Texture){
    const material=new T.MeshBasicNodeMaterial({transparent:true,side:T.DoubleSide,
      depthWrite:false,forceSinglePass:true,alphaTest:.008})
    this.drops.flipY=false
    this.drops.wrapS=this.drops.wrapT=T.RepeatWrapping
    const field=attribute('sweep','vec4')
    const hit=mix(field.z,field.x,step(field.w,field.y)),radius=field.y.max(field.w)
    const inside=smoothstep(-.009,.004,radius)
    const forward=this.phase.sub(hit)
    const returning=this.phase.add(hit).sub(2)
    const dormant=this.phase.add(hit).add(this.pause.mul(2))
    const after=mix(mix(dormant,forward,step(0,forward)),returning,step(0,returning))
    const density=this.amount
    const returnTime=after.mul(this.flow)
    const coverage=mix(density,smoothstep(.04,1.36,returnTime).mul(density),inside)
    const cap=texture(this.drops)
    const slide=texture(this.drops,uv().mul(vec2(.77,.842)).add(this.motion))
    const fresh=smoothstep(cap.b,cap.b.add(.079),coverage).mul(cap.a)
    const creep=smoothstep(slide.b,slide.b.add(.113),coverage).mul(slide.a).mul(.47)
    const wet=creep.max(fresh)
    const edge=smoothstep(.001,.019,radius.abs()).oneMinus().mul(this.amount)
    const meniscus=cap.r.mul(.19).add(.08).mul(edge)
    const bright=mix(cap.r,slide.r,step(fresh,creep))
    const glint=bright.mul(bright).mul(1.34).add(bright.mul(.46))
    const sky=vec3(.69,.842,1.05).mul(lakeLight).add(.091)
    material.colorNode=sky.mul(glint.add(.0054).add(meniscus.mul(1.3)))
    material.opacityNode=wet.mul(mix(.84,.54,inside)).add(meniscus).saturate()
    const mesh=this.mesh=new T.Mesh(glass(shape),material)
    mesh.matrixAutoUpdate=false
    mesh.renderOrder=5
    mesh.name='Rain / swept windscreen'
    mesh.visible=false
  }
  update(wiper:WiperClock,dt:number,frame:SkyFrame,speed:number,active:boolean){
    this.phase.value=wiper.phase
    this.pause.value=Math.min(wiper.restTime,12)
    this.amount.value=sat(Math.sqrt(frame.rain)*1.12)
    this.flow.value=.57+frame.rain*.43+Math.min(.3,speed*.009)
    // Slow rivulets drain down the glass at the lights. Slipstream
    // carries the smaller drops upwards as the car picks up speed.
    this.motion.value.x+=dt*(.0017*frame.wind-.001)
    this.motion.value.y+=dt*(.039-Math.min(.163,speed*.0045))
    this.mesh.visible=active&&!!this.drops.image&&frame.rain>.01
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
