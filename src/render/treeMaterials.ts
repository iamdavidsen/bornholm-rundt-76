import {gust,windPhase} from './wind'
import * as T from 'three/webgpu'
import {attribute, cameraViewMatrix, cameraWorldMatrix, diffuseColor, dot, float, floor, fract, mix, normalView, normalWorldGeometry,
  instanceColor, normalLocal, referenceAttribute, subBuild, transformNormal,
  cameraPosition, positionWorld, positionGeometry, positionLocal, positionViewDirection, screenCoordinate, sin, smoothstep, texture, uniform,
  uv, vec2, vec3, vec4} from 'three/tsl'
import {map} from './maps'
import {worldLocked} from './still'
import {lakeLight,wetness} from './lighting'

/** Vegetation rows are compacted around the camera. The last occupant of
 * a slot is unrelated to its current one. Use the same current transform,
 * normal and tint as an InstancedMesh, but let worldLocked reproject the
 * deformed position without copying entire reserves of old poses every frame. */
class Rooted extends T.MeshLambertNodeMaterial {
  override setupPosition(builder:T.NodeBuilder){
    if(!builder.renderer.getMRT()?.has('velocity')||!(builder.object instanceof T.InstancedMesh)||!this.positionNode){
      return super.setupPosition(builder)
    }
    const pose=referenceAttribute('instanceMatrix','mat4') as unknown as T.Node<'mat4'>
    positionLocal.assign(pose.mul(positionLocal).xyz)
    normalLocal.assign(transformNormal(normalLocal,pose))
    if(builder.object.instanceColor){
      instanceColor.assign(referenceAttribute('instanceColor','vec3') as unknown as T.Node<'vec3'>)
    }
    positionLocal.assign(subBuild(this.positionNode,'POSITION','vec3') as unknown as T.Node<'vec3'>)
    return positionLocal
  }
}

/** Wind bends an entire tuft, but its fine blades face in many directions.
 * The diffuse response is broader than a flat sheet and there is a warm
 * transmitted lobe only while the sun is behind the tuft. */
class StemLight extends T.PhongLightingModel {
  constructor(){super(false)}
  override direct({lightDirection,lightColor,reflectedLight}:T.LightingModelDirectInput){
    const L=lightDirection as T.Node<'vec3'>
    const E=(lightColor as T.Node<'vec3'>).mul(1/Math.PI)
    const facing=dot(normalView,L)
    const scattered=facing.mul(.771).add(.181).max(0)
    const through=dot(positionViewDirection,L).negate().max(0).pow(4)
      .mul(facing.mul(.46).oneMinus()).mul(.269)
    const colour=vec3(1.11,1.024,.72).mul(through).add(scattered)
    const direct=reflectedLight.directDiffuse as T.Node<'vec3'>
    direct.addAssign(E.mul(diffuseColor.rgb).mul(colour))
  }
}

export class LivingGrass extends Rooted {
  override setupLightingModel(){return new StemLight()}
  override emissiveNode=diffuseColor.rgb.mul(vec3(.084,.102,.127)).mul(lakeLight)
}

/** A broad diffuse lobe for the individual leaves in a shoot, a warm forward
 * scattering lobe for light seen through a leaf, and a narrow waxy glint. The
 * light colour already includes the scene's moving shadow map. */
class LeafLight extends T.PhongLightingModel {
  constructor(){super(false)}
  override direct({lightDirection,lightColor,reflectedLight}:T.LightingModelDirectInput){
    const L=lightDirection as T.Node<'vec3'>
    const E=(lightColor as T.Node<'vec3'>).mul(1/Math.PI)
    const V=positionViewDirection
    const facing=dot(normalView,L)
    const wrap=facing.mul(.716).add(.273).max(0)
    const back=dot(V,L).negate().max(0).pow(3)
    const through=facing.negate().max(0).mul(.406).add(.085).mul(back.mul(1.83).add(.764))
    const blade=vec3(1.19,1.075,.661).mul(through).add(wrap)
    const half=L.add(V).normalize()
    const shine=dot(normalView,half).max(0).pow(20)
      .mul(wetness.mul(.035).add(.036)).mul(facing.max(0))
    const direct=reflectedLight.directDiffuse as T.Node<'vec3'>
    const specular=reflectedLight.directSpecular as T.Node<'vec3'>
    direct.addAssign(E.mul(diffuseColor.rgb).mul(blade))
    specular.addAssign(E.mul(shine))
  }
}

class Foliage extends Rooted {
  override setupLightingModel(){return new LeafLight()}
}

/** Reconstruct the irradiance on each side of the tree, including the
 * shadows cast by the other branches above it. This map is in the frame
 * of the visible face of the tree, so the sun stays fixed as we drive past. */
class CrownLight extends T.PhongLightingModel {
  constructor(private field:T.Node<'vec3'>){super(false)}
  override direct({lightDirection,lightColor,reflectedLight}:T.LightingModelDirectInput){
    const L=lightDirection as T.Node<'vec3'>
    const E=(lightColor as T.Node<'vec3'>).mul(1/Math.PI)
    const bearing=cameraWorldMatrix.mul(vec4(L,0)).xz.normalize()
    const sun=dot(this.field.xz,bearing).add(this.field.y).clamp(0,1.04)
    const facing=dot(positionViewDirection,L).negate().max(0).pow(3)
    const tinted=vec3(1,.97,.94).add(vec3(.39,.27,.12).mul(facing))
    const direct=reflectedLight.directDiffuse as T.Node<'vec3'>
    direct.addAssign(E.mul(diffuseColor.rgb).mul(sun).mul(tinted))
  }
}

class Canopy extends Rooted {
  constructor(private field:T.Node<'vec3'>){super({alphaTest:.412})}
  override setupLightingModel(){return new CrownLight(this.field)}
}

export async function makeTreeMaterials(){
  const [leaves,fold,canopy,volume,beech,beechNormal,pine,pineNormal,weather]=await Promise.all([
    map('branches',4),map('branchFold',2),map('canopy',2),map('canopyLight',2),
    map('beechBark',4),map('beechGrain',4),map('pineBark',4),map('pineGrain',4),map('weather')
  ])
  for(const image of [leaves,canopy,beech,pine])image.colorSpace=T.SRGBColorSpace
  const clock=uniform(0)
  const detail=attribute('forest','vec2')
  // Use complementary screen pixels at the overlap of a tree and its
  // impostor. The ground and sky don't show through double-faded silhouettes.
  const hash=fract(fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715)))
    .mul(52.982).add(floor(clock.mul(60)).mul(.618034)))
  // Don't pull a chase camera through the tailgate every time it crosses a
  // birch. Dither just the fragments in a short capsule between the lens
  // and the car. A branch ahead of the driver stays entirely visible.
  const sight=uniform(new T.Vector4(0,0,0,0))
  const ray=positionWorld.sub(cameraPosition)
  const along=dot(ray,sight.xyz).clamp(0,sight.w.abs())
  const clearance=ray.sub(sight.xyz.mul(along))
  const radial=dot(clearance,clearance)
  // A negative length marks a first-person lens. Brush the leaves
  // away from the face and rifle without turning tree trunks invisible.
  const reveal=smoothstep(.72,2.15,radial.add(sight.w.abs().lessThan(.01).select(3,0)))
  const real=hash.lessThan(detail.x.mul(reveal))
  const solid=hash.lessThan(detail.x.mul(sight.w.lessThan(0).select(1,reveal)))
  const sway=sin(positionLocal.x.mul(.094).add(positionLocal.z.mul(.136)).add(windPhase.mul(1.76))).mul(gust)
  // Near meshes store the upright fraction in the far atlas channel.
  // The crown and branches gradually shelter as the tree comes down.
  const height=positionGeometry.y.max(0).mul(detail.y)
  const stemWind=vec3(1,.018,.37).mul(sway).mul(height.mul(height).mul(.00031))
  const flutter=sin(positionLocal.x.mul(1.83).add(positionLocal.y.mul(.74)).add(positionLocal.z)
    .add(windPhase.mul(3.41))).mul(gust).mul(height.mul(.0067).min(.026))
  function bark(color:T.Texture,normal:T.Texture){
    const mat=new T.MeshStandardNodeMaterial({map:color,normalMap:normal,roughness:.89,
      normalScale:new T.Vector2(.74,.74),vertexColors:true})
    // Young moss and tide marks at each root. Local height keeps the
    // line fixed to the trunk during a knockdown and subsequent rest.
    const foot=positionGeometry.y
    const stain=texture(weather,positionWorld.xz.mul(.51).add(vec2(.27,-.23).mul(foot))).b
    const moss=smoothstep(.03,1.37,foot.add(stain.sub(.5).mul(1.64))).oneMinus()
    mat.colorNode=texture(color).rgb.mul(mix(vec3(1),vec3(.39,.634,.263),moss))
    mat.roughnessNode=float(.898).sub(wetness.mul(.271)).add(moss.mul(.064))
    mat.maskNode=solid
    mat.positionNode=worldLocked(positionLocal.add(stemWind))
    return mat
  }
  const leaf=new Foliage({alphaTest:.383,side:T.DoubleSide,vertexColors:true})
  leaf.colorNode=texture(leaves).bias(float(-.46))
  leaf.maskNode=real
  leaf.positionNode=worldLocked(positionLocal.add(stemWind).add(vec3(.83,.27,.39).mul(flutter)))
  // Bend the surface toward the open sky computed by the nursery baker.
  // Never flip the entire cluster when a folded twig turns edge-on.
  const detailNormal=texture(fold).xyz.sub(.5).mul(.86)
  const N=normalWorldGeometry.add(detailNormal)
  leaf.normalNode=cameraViewMatrix.mul(vec4(N,0)).xyz.normalize()
  const bounce=diffuseColor.rgb.mul(vec3(.094,.128,.176)).add(vec3(.002,.0034,.0046)).mul(lakeLight)
  leaf.emissiveNode=bounce

  // Share the exact wind, fade, texture bias and alpha threshold. Keep
  // the cutout on the second pass as separate leaves can quantize
  // to identical depths at the far end of the detailed range.
  const cover=new Rooted({alphaTest:leaf.alphaTest,side:leaf.side,colorWrite:false,fog:false})
  cover.lights=false
  cover.colorNode=leaf.colorNode
  cover.positionNode=leaf.positionNode
  cover.maskNode=leaf.maskNode
  const lit=leaf.clone()
  lit.depthWrite=false
  lit.depthFunc=T.EqualDepth

  // The impostor has one face. Blend neighbouring views as the camera moves
  // past, and rotate the irradiance coefficients into the scene's world frame.
  const view=floor(detail.y)
  const fraction=smoothstep(.22,.78,fract(detail.y))
  const uv0=uv().add(vec2(view.mul(.125),0))
  const uv1=uv().add(vec2(view.add(1).mod(8).mul(.125),0))
  const color=mix(texture(canopy,uv0).bias(float(-.57)),texture(canopy,uv1).bias(float(-.57)),fraction)
  const hemisphere=mix(texture(volume,uv0).bias(float(-.38)).rgb,texture(volume,uv1).bias(float(-.38)).rgb,fraction)
    .sub(vec3(128/255,0,128/255)).mul(vec3(1.25,255/336,1.25))
  const f=normalWorldGeometry
  const crownN=vec3(
    f.x.mul(hemisphere.z).add(f.z.mul(hemisphere.x)),
    hemisphere.y,
    f.z.mul(hemisphere.z).sub(f.x.mul(hemisphere.x))
  )
  const crown=new Canopy(crownN)
  crown.colorNode=color
  crown.positionNode=worldLocked(positionLocal)
  crown.normalNode=cameraViewMatrix.mul(vec4(crownN.add(vec3(0,.035,0)),0)).xyz.normalize()
  crown.maskNode=hash.greaterThanEqual(detail.x)
  crown.emissiveNode=bounce
  return {clock,sight,leaf,cover,lit,crown,beech:bark(beech,beechNormal),pine:bark(pine,pineNormal)}
}
