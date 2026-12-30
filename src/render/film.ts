import * as T from 'three/webgpu'
import {pass,mrt,velocity,output,normalView,packNormalToRGB,unpackRGBToNormal,sample,vec2,vec3,vec4,
  smoothstep,mix,uniform,dot,rtt,int,float,Loop,Fn,uv,screenSize,luminance,If,safeHalfFloat,getScreenPosition,getViewPosition} from 'three/tsl'
import {taau} from 'three/addons/tsl/display/TAAUNode.js'
import {ssgi} from 'three/addons/tsl/display/SSGINode.js'
import {bloom} from 'three/addons/tsl/display/BloomNode.js'
import {clamp,ease} from '../math'
import {print} from './printstock'
import {SUN,twilight,wetness,halation,airWater,lightPower} from './lighting'
import {wetRoad} from './wetRoad'
import {aerialLight} from './aerialLight'
import {wheelExposure} from './rolling'

/** Fraction of the measured frame's motion covered by the virtual shutter.
 * Exposures are about 3.8 ms at 100 km/h and 9 ms at 200 with default motion.
 * A dropped frame increases velocity-buffer displacement, not blur duration. */
export function roadShutter(speed:number,motion:number,dt:number){
  const seconds=motion*ease(speed/14)*(.32+.59*ease((speed-22)/42))/60
  return seconds/clamp(dt,1/144,1/6)
}

/** One HDR scene traversal. The opaque colour, normal and velocity targets
 * also drive the temporal resolver. The UI never enters the optical passes. */
export function createFilm(renderer:T.WebGPURenderer,scene:T.Scene,camera:T.PerspectiveCamera,gpu:boolean,stock:T.Data3DTexture,sun:T.DirectionalLight){
  const flags=new URLSearchParams(location.search)
  const cinematic=gpu&&!flags.has('basic')
  const pipeline=new T.RenderPipeline(renderer)
  const beauty=pass(scene,camera,{samples:cinematic?0:4})
  const shutter=uniform(0)
  const grainTime=uniform(0)
  if(cinematic){
    const blend=new T.BlendMode(T.MaterialBlending)
    beauty.setMRT(mrt({output,normal:vec4(packNormalToRGB(normalView),output.a),velocity:vec4(velocity.xy,0,output.a)})
      .setBlendMode('normal',blend).setBlendMode('velocity',blend))
    beauty.getTexture('normal').type=T.UnsignedByteType
    beauty.getTexture('velocity').format=T.RGBAFormat
  }
  const main=beauty.getTextureNode('output')
  const depth=beauty.getTextureNode('depth')
  const packed=cinematic?beauty.getTextureNode('normal'):null
  const normal=packed?sample<'vec3'>(uv=>unpackRGBToNormal(packed.sample(uv))):null
  const flow=cinematic?beauty.getTextureNode('velocity'):null
  const light=normal&&!flags.has('nogi')?ssgi(main,depth,normal,camera):null
  if(light){
    light.useTemporalFiltering=true
    light.aoIntensity.value=1.24
    light.giIntensity.value=3.92
    light.radius.value=2.9
    light.thickness.value=.67
    light.backfaceLighting.value=.13
    light.useScreenSpaceSampling.value=false
    light.sliceCount.value=2
    light.stepCount.value=8
    light.resolutionScale=.58
  }
  const ao=light?.getAONode(),gi=light?.getGINode()
  // Reduced-resolution indirect light cannot resolve its metre-scale radius
  // offshore. Crossfade to the haze colour already in beauty before depth
  // steps start appearing as dark bands. The cockpit has a shorter near plane.
  const row=vec4(0,0,-1,0).mul(uniform(camera.projectionMatrix))
  const edge=(metres:number)=>row.z.sub(row.w.mul(1/metres))
  const far=smoothstep(edge(258),edge(675),depth.r)
  const lit=ao&&gi?vec4(mix(main.rgb.mul(ao.r.mul(.855).add(.145))
    .add(gi.rgb.mul(main.rgb.add(.045).min(1.3))),main.rgb,far),1):main
  const reflections=uniform(1)
  const road=flow&&packed&&light?wetRoad(camera,lit,main,depth,packed,flow,reflections):lit
  const shafts=light&&!flags.has('noshafts')?aerialLight(sun,camera,depth):null
  // Chevrons write their bloom transmission into the original alpha.
  // Resolve it with the scene so subpixel edges share the same history.
  const exposed=shafts?shafts.composite(road):road
  const resolveSource=light?rtt(vec4(exposed.rgb,main.a.saturate()),null,null,{type:T.HalfFloatType,depthBuffer:false}):null
  const aa=flow?taau(resolveSource??main,depth,flow,camera):null
  const normalLimits=new T.Vector2(aa?.depthThreshold,aa?.edgeDepthDiff)
  const limits=uniform(normalLimits.clone())
  if(aa){
    aa.currentFrameWeight=.127
    aa.maxVelocityLength=200
    // r188 accepts TSL inputs at these depth comparisons despite declaring
    // them as numbers. Store them in one uniform for a clean camera cut
    // without rebuilding the pass or clearing its history render targets.
    aa.depthThreshold=limits.x as unknown as number
    aa.edgeDepthDiff=limits.y as unknown as number
  }
  const image=aa?aa.getTextureNode():main
  // A tiny reflected sun on polished chrome can exceed 1000 in the HDR
  // buffer. Limit the energy entering the blur, retaining the original
  // specular highlight in the sharp image and preserving its hue.
  const peak=image.r.max(image.g).max(image.b)
  const bloomInput=vec4(image.rgb.mul(float(8).div(peak.max(8))),1)
  const bloomPass=bloom(bloomInput,.135,.433,1.062)
  // Deep red tail lamps have little photometric luminance. At night
  // admit a share of the strongest channel into the optical spread,
  // leaving the unblurred core and the scene colour untouched.
  bloomPass.highPassFn=({input,threshold,smoothWidth})=>{
    const colour=safeHalfFloat(input)
    const peak=colour.r.max(colour.g).max(colour.b)
    const energy=luminance(colour.rgb).max(peak.mul(halation).mul(.538))
    return colour.mul(smoothstep(threshold,threshold.add(smoothWidth),energy))
  }
  bloomPass.smoothWidth.value=.24
  bloomPass.setResolutionScale(.46)
  // WebGL has no per-object motion buffer. Reproject visible static
  // scenery using the camera displacement. Use only a few samples to the
  // sides, excluding the dashboard, central subject and distant sky.
  const previousVP=new T.Matrix4()
  const toPrior=uniform(new T.Matrix4())
  const sweep=uniform(0)
  const inverseProjection=uniform(camera.projectionMatrixInverse)
  const edgeExposure=uniform(0)
  const compatibility=()=>Fn(()=>{
    const at=uv()
    const pixel=main.sample(at).toVar(),rgb=pixel.rgb.toVar()
    const edge=smoothstep(.15,.43,at.x.sub(.5).abs().mul(screenSize.x.div(screenSize.y).max(1)))
    const weight=edge.mul(edgeExposure)
    If(weight.greaterThan(.025),()=>{
      const z=depth.sample(at).level(float(0)).r.toVar()
      const eye=getViewPosition(at,z,inverseProjection).toVar()
      const metres=eye.z.negate()
      const fade=smoothstep(2.4,4.2,metres).mul(smoothstep(45,90,metres).oneMinus())
      const drift=at.sub(getScreenPosition(eye,toPrior)).mul(weight).mul(fade).toVar()
      const velocity=drift.mul(screenSize)
      const length=dot(velocity,velocity)
      If(length.greaterThan(1.0),()=>{
        const limit=screenSize.y.mul(.021)
        const step=drift.mul(limit.div(length.sqrt().max(limit))).div(6).toVar()
        const sum=vec3(rgb).toVar()
        const total=float(1).toVar()
        Loop({start:int(0),end:int(6),type:'int',condition:'<'},({i})=>{
          const tap=float(i).sub(2.5)
          const point=at.add(step.mul(tap.add(tap.sign().mul(.5)))).toVar()
          const other=depth.sample(point).level(float(0)).r
          const error=other.sub(z).abs().div(z.oneMinus().max(.000025))
          const accept=smoothstep(.035,.135,error).oneMinus()
          sum.addAssign(main.sample(point).level(float(0)).rgb.mul(accept))
          total.addAssign(accept)
        })
        rgb.assign(sum.div(total))
      })
    })
    return vec4(rgb,pixel.a.saturate())
  })()
  // How closely does a pixel follow a fixed point on the island? Compare
  // unjittered screen velocities in the preceding clip space. The camera
  // can translate and bank freely. A moving car or plane breaks the match.
  const scenery=(point:T.Node<'vec2'>,z:T.Node<'float'>,movement:T.Node<'vec2'>)=>{
    const ndc=point.sub(.5).mul(vec2(2,-2))
    const prior=toPrior.mul(vec4(ndc,z.oneMinus(),1)).xyw.toVar()
    const error=prior.xy.sub(ndc.sub(movement).mul(prior.z))
    return smoothstep(.00000068,.000021,dot(error,error)).oneMinus()
  }
  // A fast road pixel must never pull in the tailpipes or tow hook from
  // a different depth. Weight taps against reciprocal eye depth, keeping
  // the centre tap unconditionally, even on very thin foreground features.
  const streak=flow?Fn(()=>{
    const at=uv()
    const base=flow.sample(at).xy.toVar()
    // Cap the exposed streak in screen pixels after scaling by the frame
    // duration. Independent UV clamps flatten fast diagonals on wide screens.
    const exposed=base.mul(vec2(.5,-.5)).mul(shutter).toVar()
    const extent=exposed.mul(screenSize)
    const limit=screenSize.y.mul(.038)
    const delta=exposed.mul(limit.div(dot(extent,extent).sqrt().max(limit))).toVar()
    const z=depth.sample(at).r.oneMinus().max(.000025).toVar()
    const pixel=image.sample(at).toVar(),center=pixel.rgb
    const deltaPx=delta.mul(screenSize)
    const lengthSq=dot(deltaPx,deltaPx).toVar()
    const sum=vec3(center).toVar()
    const total=float(1).toVar()
    If(lengthSq.greaterThan(.25),()=>{
      // Allow the silhouette of nearby scenery to cross its background
      // only at the sides of a travelling camera. Keep the centre crisp,
      // even on a very long lens or when tracking with a stationary tripod.
      const verge=smoothstep(.153,.284,at.x.sub(.5).abs())
      const speed=smoothstep(.00000051,.0000052,dot(delta,delta))
      const cover=verge.mul(speed).mul(sweep).mul(scenery(at,z,base)).toVar()
      Loop({start:int(0),end:int(8),type:'int',condition:'<'},({i})=>{
        const n=float(i).sub(3.5)
        const tap=at.add(delta.mul(n.add(n.sign().mul(.5)).mul(.125))).toVar()
        const other=depth.sample(tap).level(float(0)).r.oneMinus().max(.000025).toVar()
        const difference=other.sub(z).abs().div(z)
        const motion=flow.sample(tap).level(float(0)).xy.toVar()
        const relative=motion.sub(base)
        const motionError=dot(relative,relative).div(dot(base,base).add(.000089))
        const weight=smoothstep(.061,.368,motionError).oneMinus()
        const accept=smoothstep(.042,.153,difference).oneMinus().mul(weight).toVar()
        // A trunk can expose background or obscure it. The nearer point
        // determines coverage in both directions. Reuse this tap's flow.
        If(cover.greaterThan(.01).and(accept.lessThan(.99)),()=>{
          const proximity=smoothstep(edge(16),edge(31),z.max(other).oneMinus()).oneMinus()
          accept.assign(accept.max(cover.mul(proximity).mul(scenery(tap,other,motion))))
        })
        sum.addAssign(image.sample(tap).level(float(0)).rgb.mul(accept))
        total.addAssign(accept)
      })
    })
    // Gentle local contrast from resolved neighbours. Keep lettering,
    // lane markings and sun glints free of halos, and taper as motion
    // sweeps across a pixel. No extra render pass or temporal history.
    const spacing=vec2(1.245).div(screenSize)
    const ring=image.sample(at.add(spacing)).rgb.add(image.sample(at.sub(spacing)).rgb)
      .add(image.sample(at.add(spacing.mul(vec2(1,-1)))).rgb)
      .add(image.sample(at.add(spacing.mul(vec2(-1,1)))).rgb)
    const y=luminance(center),low=luminance(ring).mul(.25)
    const contrast=y.sub(low).div(y.add(low).add(.027))
    const local=contrast.mul(.453).clamp(-.077,.091)
      .mul(smoothstep(.23,.76,contrast.abs()).oneMinus())
      .mul(smoothstep(.26,13,lengthSq).oneMinus())
    return vec4(sum.div(total).mul(local.add(1)),pixel.a.saturate())
  })():compatibility()
  const lightRGB=streak.rgb.add(bloomPass.rgb.mul(vec3(1,.934,.873)).mul(streak.a.mul(.95).add(.05)))
  pipeline.outputColorTransform=false
  // Cool the shadows and soften saturated foliage in the combat grade.
  // Bright plasma, tracers and fire keep their colour. UI is drawn later.
  const fieldPrint=uniform(0)
  const luma=luminance(lightRGB)
  const ink=fieldPrint.mul(smoothstep(.27,1.43,luma).oneMinus())
  const balance=mix(vec3(.903,1.005,1.105),vec3(1.045,1.008,.965),smoothstep(.028,.39,luma))
  const combat=mix(lightRGB,vec3(luma),.215).mul(balance)
  const negative=mix(lightRGB,combat,ink)
  pipeline.outputNode=vec4(print(stock,negative,grainTime),1)
  let scale=1,distScale=1,edgeEnabled=true,quality=4
  function setResolution(v:number){
    scale=cinematic?clamp(v,.5,1):1
    shafts?.configure(quality,scale)
    beauty.setResolutionScale(scale)
    resolveSource?.setResolutionScale(scale)
  }
  function configure(tier:number){
    quality=tier
    edgeEnabled=tier!==1
    distScale=[1.17,.54,.79,1,1.28][tier]
    reflections.value=tier===1||tier===2?0:1
    setResolution(1)
    if(light){
      light.resolutionScale=[.53,.32,.4,.5,.66][tier]
      light.sliceCount.value=[2,1,1,2,3][tier]
      light.stepCount.value=[9,5,7,8,11][tier]
    }
    bloomPass.setResolutionScale([.46,.3,.34,.43,.55][tier])
  }
  configure(cinematic?4:2)
  // Keep the relative response to humidity while leaving the player
  // free to choose a softer or stronger lens without dimming the lamps.
  let strength=1
  function setBloom(value:number){strength=clamp(value,0,1)/.65}
  function setWet(enabled:boolean|number){
    wetness.value=clamp(Number(enabled),0,1)
  }
  setWet(false)
  let previousLight=twilight.value,previousWet=wetness.value,previousAir=airWater,previousPower=lightPower()
  let previousNear=camera.near,previousFov=camera.fov
  const previousKey=SUN.clone()
  const eye=camera.position.clone(),orientation=camera.quaternion.clone()
  let havePose=false,previousTime=0
  function render(t:number,motion:number){
    // At a fixed hour the user can replace sun with cloud without
    // changing the shadow direction, wetness or lamp strength.
    shafts?.update()
    const power=lightPower()
    const lightingCut=Math.abs(power-previousPower)>.216||Math.abs(previousLight-twilight.value)>.128||
      Math.abs(previousWet-wetness.value)>.26||previousKey.dot(SUN)<.994||Math.abs(previousAir-airWater)>.27
    const cameraCut=!havePose||previousNear!==camera.near||Math.abs(camera.fov-previousFov)>1.35||
      eye.distanceToSquared(camera.position)>400||
      Math.abs(orientation.dot(camera.quaternion))<.954
    // The fallback reprojects camera motion in this frame's colour only.
    // It has no history to discard on an exposure change. Both paths
    // need two valid poses before they can open the motion shutter.
    const cut=cameraCut||(cinematic&&lightingCut)
    havePose=true
    // Scene depths are in [0,1]. Reject every history sample for exactly
    // one frame, including the thin bright edges the resolver normally locks.
    if(cut)limits.value.set(-2,2)
    else limits.value.copy(normalLimits)
    previousNear=camera.near
    previousFov=camera.fov
    previousLight=twilight.value
    previousWet=wetness.value
    previousKey.copy(SUN)
    previousAir=airWater
    previousPower=power
    const night=halation.value
    // Let small bulbs illuminate a wider part of the frame at midnight.
    // Humid air adds a broader skirt with a gentler increase in energy
    // so a group of cars, spray and street lighting can share the frame.
    const dark=night*night
    bloomPass.strength.value=(.135+night*(.237+airWater*.156)+dark*(.141-airWater*.095))*strength
    bloomPass.radius.value=.433+night*(.021+airWater*.172)+dark*(.091-airWater*.068)
    bloomPass.threshold.value=1.062-night*.832-dark*.04
    bloomPass.smoothWidth.value=.24-night*.103
    shutter.value=cut?0:clamp(motion,0,2.2)
    // Measure travel in metres during the exposure, independent of fps.
    if(flow)sweep.value=ease((eye.distanceTo(camera.position)*shutter.value-.052)/.119)
    eye.copy(camera.position)
    orientation.copy(camera.quaternion)
    wheelExposure.value=Math.min(.022,shutter.value*clamp(t-previousTime,0,1/6))
    previousTime=t
    // WebGL starts in eye space. WebGPU starts with clip coordinates.
    toPrior.value.multiplyMatrices(previousVP,camera.matrixWorld)
    if(flow)toPrior.value.multiply(camera.projectionMatrixInverse)
    else edgeExposure.value=edgeEnabled?shutter.value*.82:0
    previousVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    grainTime.value=(Math.floor(t*24)*.0341)%1
    if(flags.has('raw'))renderer.render(scene,camera)
    else pipeline.render()
  }
  return {beauty,light,pipeline,cinematic,aa,bloomPass,shutter,render,configure,setResolution,setWet,setBloom,fieldPrint,
    cut(){havePose=false},get scale(){return scale},get distance(){return distScale}}
}
