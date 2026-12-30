import * as T from 'three/webgpu'
import {attribute,cameraPosition,dot,floor,fract,materialColor,mix,positionGeometry,positionWorld,
  smoothstep,step,texture,uv,varying,vec2,vec3,vec4} from 'three/tsl'

export function masonry(){
  const plate=new T.TextureLoader().load('./front/scorch.webp')
  plate.name='Island War • carbon, fired clay and broken crown glass'
  plate.flipY=false
  plate.wrapS=T.RepeatWrapping
  plate.anisotropy=4
  return plate
}

/** Use the actual lime, brick and interior islands of the near street
 * atlas. No floating planes, no depth bias, no hit projected across a
 * shop sign or a silhouette. This material is never used in free roam. */
export function weathered(base:T.MeshStandardNodeMaterial,plate:T.Texture){
  const m=base.clone()
  m.name='Island War • damaged façades'
  m.addEventListener('dispose',()=>plate.dispose())
  const wash=attribute('limewash','vec4')
  const wear=step(.000001,wash.r.negate()).add(step(.000001,wash.g.negate()).mul(2))
  // Undo the broad soot tint before seeding. A second assault darkens
  // the existing burns instead of moving them to different windows.
  const clean=wash.rgb.abs().div(wear.mul(-.113).add(1))
  const phase=fract(dot(clean,vec3(19.177,41.313,7.23)))
  const pixel=uv().mul(vec2(4096,2048))
  const band=(x:number,y:number,w:number,h:number)=>{
    const a=step(vec2(x,y),pixel).sub(step(vec2(x+w,y+h),pixel))
    return a.x.mul(a.y)
  }
  // Keep the complete treatment in a single interpolator on WebGPU.
  const lime=band(0,600,1280,760).add(band(1280,1296,768,416))
  const tileMask=band(0,0,1280,600).mul(.87)
  const surface=varying(vec4(lime.sub(tileMask),band(1280,880,416,416),wear,phase))
  const grade=surface.z,seed=surface.w
  const level=grade.mul(.33)
  const near=smoothstep(26,52,cameraPosition.sub(positionWorld).length()).oneMinus()
  const u=positionGeometry.x.add(positionGeometry.z).div(12.8).add(seed)
  const mark=texture(plate,vec2(u,positionGeometry.y.div(6.4)))
  const wall=near.mul(surface.x.max(0)).mul(level)
  const eaves=surface.x.negate().max(0).mul(level.mul(level)).mul(near)
  const ash=mark.r.mul(1.23).min(1)
  // Where a shell has spalled the surface, expose the fresh core
  // beneath the soot. The upper streaks can pass onto tiles, never signs.
  const carbon=ash.mul(wall.mul(mark.g.mul(.61).oneMinus()).add(eaves))
  const mineral=mark.b
  const brick=vec3(.753,.241,.119).mul(mineral)
  const chalk=vec3(.873,.812,.687).mul(mineral)
  const core=mix(brick,chalk,smoothstep(.39,.66,mineral))
  const stripped=mix(base.colorNode as T.Node<'vec3'>,core,mark.g.mul(wall).mul(1.49).min(1))
  const fired=mix(stripped,vec3(.008,.006,.005),carbon.mul(1.09).min(.977))

  const q=pixel.sub(vec2(1288,888)).mul(.01)
  const room=fract(dot(floor(q),vec2(.591,.329)).add(seed))
  // Keep the choice of fracture independent from the chance to break:
  // otherwise all windows outside the main plume get the same hole.
  const fracture=fract(dot(floor(q),vec2(.233,.657)).add(seed.mul(4.139))).mul(8)
  const tile=floor(fracture)
  const offset=vec2(tile.mod(4),floor(tile.mul(.25)))
  const flip=step(vec2(.5,.5),fract(vec2(fracture,fracture.mul(2))))
  const face=fract(q).sub(.11).mul(1.282).clamp(.015,.985)
  const pane=mix(face,face.oneMinus(),flip)
  const cut=texture(plate,pane.add(offset).mul(vec2(.25,.5))).a.sub(.502).mul(2.656)
  const paneHit=surface.y.mul(near).mul(step(1.5,grade))
    .mul(smoothstep(.64,.94,mark.r.add(room.mul(.85)).add(level.mul(.26))))
  const hole=cut.negate().max(0).mul(paneHit)
  const glint=cut.max(0).mul(paneHit).mul(1.52).min(1)
  const smoke=surface.y.mul(near).mul(level).mul(ash).mul(.83)
  // Retain a dim glimpse of the original room through an opening.
  // A missing shard catches neither the reflected street nor the rain.
  const roomBehind=materialColor.rgb.mul(.71).add(vec3(.009,.011,.014))
  const glass=mix(mix(fired,vec3(.017,.014,.011),smoke),roomBehind,hole)
  m.colorNode=mix(glass,vec3(.52,.613,.68),glint)
  m.emissiveNode=(base.emissiveNode as T.Node<'vec3'>).mul(hole.oneMinus()).mul(smoke.oneMinus())
  m.roughnessNode=mix(base.roughnessNode as T.Node<'float'>,.986,hole.add(carbon).min(1))
  return m
}
