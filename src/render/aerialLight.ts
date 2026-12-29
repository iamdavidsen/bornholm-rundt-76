import * as T from 'three/webgpu'
import {Fn,If,Loop,dot,float,fract,getViewPosition,int,mix,rtt,screenCoordinate,
  smoothstep,texture,uniform,uv,vec2,vec3,vec4} from 'three/tsl'
import {airWater,sunDirection,twilight} from './lighting'
import {ease} from '../math'

/** One low-resolution slice of sun visibility. Four channels store four
 * successive intervals of the camera ray, in metres. Integrating to the
 * actual surface in the full-size resolve keeps a roof, drops of rain or
 * the top of a hedge from leaking a broad fringe of background light.
 * Reuses the existing directional shadow map, including the moving fleet. */
export function aerialLight(sun:T.DirectionalLight,camera:T.PerspectiveCamera,depth:T.TextureNode){
  const inv=uniform(camera.projectionMatrixInverse),world=uniform(camera.matrixWorld)
  const shadow=uniform(sun.shadow.matrix)
  const flux=uniform(new T.Vector3())
  const active=uniform(0)
  const phase=uniform(0)
  const beam=Fn(()=>{
    const ray=getViewPosition(uv(),float(.5),inv).normalize()
    const direction=world.mul(vec4(ray,0)).xyz.toVar()
    const base=shadow.mul(world.mul(vec4(0,0,0,1))).xyz.toVar()
    const step=shadow.mul(vec4(direction,0)).xyz.toVar()
    const sunMap=sun.shadow.map!.depthTexture!
    const h=fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715)))
    const jitter=fract(h.mul(52.982).add(phase)).toVar()
    const illumination=vec4(0).toVar()
    // Linear in orthographic shadow coordinates. Sixteen comparisons per
    // low-resolution pixel, spaced more closely in front of the driver.
    Loop({start:int(0),end:int(4),type:'int',condition:'<'},({i})=>{
      const t=float(i).add(jitter).mul(.25).toVar()
      function sample(start:number,length:number){
        const p=base.add(step.mul(t.mul(length).add(start))).toVar()
        const cover=texture(sunMap,vec2(p.x,p.y.oneMinus())).compare(p.z).r
        const edge=p.xy.sub(.5).abs()
        const fade=smoothstep(.376,.498,edge.x.max(edge.y))
        return mix(cover,float(.39),fade)
      }
      illumination.addAssign(vec4(sample(2,12),sample(14,16),sample(30,22),sample(52,28)))
    })
    return illumination.mul(.25)
  })()
  const field=rtt(beam,null,null,{type:T.UnsignedByteType,depthBuffer:false,resolutionScale:.25})
  field.name='Bornholm • airborne light'
  function composite(scene:T.Node<'vec4'>){
    return Fn(()=>{
      const rgb=scene.rgb.toVar()
      If(active.greaterThan(0),()=>{
        const at=uv(),z=depth.sample(at).level(float(0)).r
        const p=getViewPosition(at,z,inv).toVar()
        const range=p.length().toVar()
        const ds=vec4(range).sub(vec4(2,14,30,52)).div(vec4(12,16,22,28)).clamp(0,1)
        const air=field.sample(at).level(float(0))
        const scatter=dot(air,ds.mul(vec4(.242,.261,.275,.222))).toVar()
        const ray=world.mul(vec4(p.div(range.max(.001)),0)).xyz
        const lobe=dot(ray,sunDirection).clamp(0,1).toVar()
        const forward=lobe.pow(6).mul(.59).add(lobe.pow(36).mul(.41))
        rgb.addAssign(flux.mul(scatter.mul(forward).mul(active)))
      })
      return vec4(rgb,1)
    })()
  }
  let quality=4,tick=0
  const forward=new T.Vector3()
  function configure(tier:number,resolution:number){
    quality=tier
    field.setResolutionScale((tier>=4?.25:.185)*resolution)
  }
  function update(){
    camera.getWorldDirection(forward)
    const key=sunDirection.value
    const facing=forward.dot(key)
    const amount=ease((sun.intensity-1.42)/3.7)*ease((facing-.08)/.38)*
      (1-.76*ease((key.y-.19)/.58))*(1-twilight.value)
    active.value=(quality===0||quality>=3)&&amount>.001?amount:0
    field.autoUpdate=active.value>0
    phase.value=(tick++*.61803398875)%1
    const density=.196*(1+airWater*1.35)
    flux.value.set(sun.color.r,sun.color.g,sun.color.b).multiplyScalar(density)
  }
  return {composite,configure,update}
}
