import * as T from 'three/webgpu'
import {Fn,atan,attribute,float,floor,mix,modelViewMatrix,normalView,positionGeometry,positionLocal,
  positionPrevious,reference,smoothstep,texture,uniform,vec2,vec3,vec4} from 'three/tsl'
import {wetness} from './lighting'
import type {VehicleBody} from './vehicles'

/** Duration in seconds, set by the same shutter as the camera. */
export const wheelExposure=uniform(0)
const families:VehicleBody[]=['gt','rs','rally','wedge','dune','pickup','sprint','muscle','arrow','estate']
let profile:Promise<T.Texture>|undefined
export function wheelProfiles(path:string){
  return profile??=fetch(path+'rolling.webp').then(async response=>{
    if(!response.ok)throw Error('Missing wheel profile table')
    const data=await createImageBitmap(await response.blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'})
    const image=new T.Texture(data)
    image.name='Wheel profiles / circular shutter'
    image.flipY=false
    image.generateMipmaps=false
    image.minFilter=T.LinearFilter
    image.needsUpdate=true
    return image
  }).catch(error=>{profile=undefined;throw error})
}

/** Rotate a point on the visible surface back into the previous wheel's
 * local frame. Opposite wheels are the same mesh reversed about Y. */
export function axleSample(target:T.Vector3,side:number,delta:number,omega:number){
  return target.set(Math.abs(omega),Math.cos(delta),side*Math.sin(delta))
}

type WheelGraph=Pick<T.MeshStandardNodeMaterial,
  'positionNode'|'normalNode'|'colorNode'|'metalnessNode'|'roughnessNode'|'aoNode'> & Partial<Pick<T.MeshPhysicalNodeMaterial,
  'clearcoatNode'|'clearcoatNormalNode'|'clearcoatRoughnessNode'>>
const sharedGrid=new WeakMap<T.Texture,WheelGraph>()
const sharedHero=new WeakMap<T.Texture,WheelGraph>()

/** Keep each wheel's true mesh, pivot, tyre and lighting. Sample the radial
 * exposure of the actual spokes and sidewall instead of dragging a
 * straight line through the hub in post. No extra wheel meshes or draws.
 * The pre-integrated layers are in tools/vehicle/rolling.mjs. */
export function rollingWheel(kind:VehicleBody,keys:string[],profiles:T.Texture,
  source?:T.MeshPhysicalNodeMaterial){
  const wheel=source?.clone()??new T.MeshStandardNodeMaterial({side:T.DoubleSide})
  wheel.name='Turned rims and sidewalls'
  const id=families.indexOf(kind)
  const cellCoord=new T.Vector2((id%2)*256+1,(id>>1)*640)
  const centre=(key:string)=>{
    const n=Math.max(0,keys.indexOf(key))
    return new T.Vector2((1568+64*(n%8))/2048,(1568+64*Math.floor(n/8))/2048)
  }
  // One shared wheel graph for the grid and another for the film finish.
  // Keep the material and livery coordinates private to each driver.
  const programs=source?sharedHero:sharedGrid
  wheel.userData={cell:cellCoord,wheelpaint:centre('wheelpaint'),bronze:centre('bronze')}
  const graph=programs.get(profiles)
  if(graph)return Object.assign(wheel,graph)
  const coating=reference('userData.race.coating','vec4',null)
  const sample=reference('userData.roll','vec3',null)
  const p=positionGeometry
  const span=sample.x.mul(wheelExposure)
  const amount=smoothstep(.058,.258,span)
  const radius=p.yz.length()
  wheel.positionNode=Fn(()=>{
    // Let temporal filtering resolve the turning tread, keeping camera,
    // suspension and vehicle motion in the screen-space velocity field.
    const q=positionLocal.toVar()
    // At long exposures the front spokes sweep the space in front of
    // the brake disc. Integrate their outer depth too, or screen-space
    // occlusion draws sharp black spokes on the blurred alloy. Keep
    // the hub, the lip, tyre, inner barrel and suspension pivot intact.
    const swept=smoothstep(.19,.81,span).mul(smoothstep(.023,.055,radius))
      .mul(smoothstep(.166,.199,radius).oneMinus()).mul(smoothstep(-.045,.012,p.x))
    q.x.assign(mix(p.x,float(.092),swept.mul(.958)))
    const y=q.y.mul(sample.y).sub(q.z.mul(sample.z))
    const z=q.z.mul(sample.y).add(q.y.mul(sample.z))
    positionPrevious.assign(mix(q,vec3(q.x,y,z),amount))
    return q
  })()

  const r=radius
  const theta=atan(p.z,p.y.add(.000001)).mul(1/(2*Math.PI)).add(.5)
  const exposure=span.div(.133).max(1).log2().min(4)
  const layer=floor(exposure).min(3)
  // Car families use different cells of the same profile and livery
  // sheets. Supply those coordinates as data so the grid can share
  // one wheel program across all rival body shapes.
  const cell=reference('userData.race.wheel.cell','vec2',null)
  const u=theta.mul(254).add(cell.x).div(512)
  const v=r.mul(128/.4096).clamp(.5,127.5).add(cell.y).add(layer.mul(128)).div(3200)
  const a=texture(profiles,vec2(u,v))
  const b=texture(profiles,vec2(u,v.add(128/3200)))
  const band=mix(a,b,exposure.sub(layer))
  const swatch=(key:string)=>{
    const center=reference('userData.race.wheel.'+key,'vec2',null)
    const ink=reference('userData.race.paint','texture',null).context({
      getUV:()=>center,getTextureLevel:()=>float(0)
    }) as unknown as T.Node<'vec4'>
    return ink.rgb
  }
  // A blur of the actual materials, including custom team wheel colours.
  const neutral=vec3(1,.991,.95).mul(band.r.mul(band.r))
  const hue=neutral.add(swatch('wheelpaint').mul(band.g)).add(swatch('bronze').mul(band.b))
  const alloy=band.a
  const tyre=smoothstep(.15,.43,alloy).oneMinus()
  const colour=reference('userData.race.paint','texture',null) as unknown as T.Node<'vec4'>
  const ink=colour.rgb.mul(attribute('color','vec3'))
  const code=reference('userData.race.table','texture',null) as unknown as T.Node<'vec4'>
  const base=(source?.colorNode as T.Node<'vec3'>|undefined)??ink
  const metal=(source?.metalnessNode??code.b) as T.Node<'float'>
  const rough=(source?.roughnessNode??code.g) as T.Node<'float'>
  const fade=amount.mul(smoothstep(.016,.043,r)).mul(smoothstep(-.106,-.041,p.x))
  // Keep the turned, polished lip. Blend face lighting on the moving
  // spokes into a dish following the radius of the actual wheel.
  const disk=fade.mul(smoothstep(.177,.202,r).oneMinus())
  const radial=p.yz.div(r.max(.02))
  const dish=radial.mul(r.mul(2.71).sub(.21))
  const normal=modelViewMatrix.mul(vec4(1,dish,0)).xyz.normalize()
  const detail=(source?.normalNode??normalView) as T.Node<'vec3'>
  wheel.normalNode=mix(detail,normal,disk).normalize()
  if(wheel instanceof T.MeshPhysicalNodeMaterial){
    // Let the varnish integrate with the aluminium. Using the stationary
    // spoke normals here otherwise leaves sharp bright spokes at speed.
    wheel.clearcoatNormalNode=mix(normalView,normal,disk).normalize()
    wheel.clearcoatNode=mix((source?.clearcoatNode??float(0)) as T.Node<'float'>,alloy.mul(.28),disk)
    wheel.clearcoatRoughnessNode=mix((source?.clearcoatRoughnessNode??float(.2)) as T.Node<'float'>,float(.23),disk)
  }
  const clean=mix(base,hue.mul(wetness.mul(tyre).mul(.29).oneMinus()),fade)
  // The rolling film follows radius, so a dirty sidewall stays stable
  // when the shutter has integrated several spokes into a single band.
  const edge=smoothstep(.15,.256,r).mul(smoothstep(.293,.354,r).oneMinus())
  const load=coating.x.mul(edge.mul(.32).add(.135))
  const earth=mix(vec3(.073,.046,.026),vec3(.236,.161,.083),coating.y)
  wheel.colorNode=mix(clean,earth,load)
  wheel.metalnessNode=mix(metal,alloy.mul(.91),fade).mul(load.oneMinus())
  wheel.roughnessNode=mix(rough,alloy.mul(-.326).add(.625)
    .mul(wetness.mul(tyre).mul(.36).oneMinus()),fade)
  wheel.aoNode=mix((source?.aoNode??float(1)) as T.Node<'float'>,float(.88),fade)
  const {positionNode,normalNode,colorNode,metalnessNode,roughnessNode,aoNode}=wheel
  const shared:WheelGraph={positionNode,normalNode,colorNode,metalnessNode,roughnessNode,aoNode}
  if(wheel instanceof T.MeshPhysicalNodeMaterial){
    shared.clearcoatNode=wheel.clearcoatNode
    shared.clearcoatNormalNode=wheel.clearcoatNormalNode
    shared.clearcoatRoughnessNode=wheel.clearcoatRoughnessNode
  }
  programs.set(profiles,shared)
  return wheel
}
