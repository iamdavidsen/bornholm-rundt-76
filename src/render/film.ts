import * as T from 'three/webgpu'
import {pass,mrt,velocity,output,normalView,packNormalToRGB,unpackRGBToNormal,sample,vec2,vec3,vec4,
  smoothstep,uniform,dot,rtt,int,float,Loop,Fn,uv,screenSize,luminance,If,safeHalfFloat} from 'three/tsl'
import {taau} from 'three/addons/tsl/display/TAAUNode.js'
import {ssgi} from 'three/addons/tsl/display/SSGINode.js'
import {bloom} from 'three/addons/tsl/display/BloomNode.js'
import {clamp} from '../math'
import {print} from './printstock'
import {SUN,twilight,wetness,halation,airWater,lightPower} from './lighting'
import {wetRoad} from './wetRoad'

/** One HDR scene traversal. The opaque colour, normal and velocity targets
 * also drive the temporal resolver. The UI never enters the optical passes. */
export function createFilm(renderer:T.WebGPURenderer,scene:T.Scene,camera:T.PerspectiveCamera,gpu:boolean,stock:T.Data3DTexture){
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
  const lit=ao&&gi?vec4(main.rgb.mul(ao.r.mul(.855).add(.145)).add(gi.rgb.mul(main.rgb.add(.045).min(1.3))),1):main
  const reflections=uniform(1)
  const road=flow&&packed&&light?wetRoad(camera,lit,main,depth,packed,flow,reflections):lit
  const resolveSource=light?rtt(road,null,null,{type:T.HalfFloatType,depthBuffer:false}):null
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
  // A fast road pixel must never pull in the tailpipes or tow hook from
  // a different depth. Weight taps against reciprocal eye depth, keeping
  // the centre tap unconditionally, even on very thin foreground features.
  const streak=flow?Fn(()=>{
    const at=uv()
    const base=flow.sample(at).xy.toVar()
    const delta=base.mul(vec2(.5,-.5)).clamp(-.043,.043).mul(shutter).toVar()
    const z=depth.sample(at).r.oneMinus().max(.000025).toVar()
    const center=image.sample(at).rgb
    const deltaPx=delta.mul(screenSize)
    const lengthSq=dot(deltaPx,deltaPx).toVar()
    const sum=vec3(center).toVar()
    const total=float(1).toVar()
    If(lengthSq.greaterThan(.25),()=>{
      Loop({start:int(0),end:int(8),type:'int',condition:'<'},({i})=>{
        const n=float(i).sub(3.5)
        const tap=at.add(delta.mul(n.add(n.sign().mul(.5)).mul(.125))).toVar()
        const other=depth.sample(tap).level(float(0)).r.oneMinus().max(.000025)
        const difference=other.sub(z).abs().div(z)
        const relative=flow.sample(tap).level(float(0)).xy.sub(base)
        const motionError=dot(relative,relative).div(dot(base,base).add(.000089))
        const weight=smoothstep(.061,.368,motionError).oneMinus()
        const accept=smoothstep(.042,.153,difference).oneMinus().mul(weight).toVar()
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
    const edge=y.sub(low).div(y.add(low).add(.027))
    const local=edge.mul(.453).clamp(-.077,.091)
      .mul(smoothstep(.23,.76,edge.abs()).oneMinus())
      .mul(smoothstep(.26,13,lengthSq).oneMinus())
    return vec4(sum.div(total).mul(local.add(1)),1)
  })():image
  const lightRGB=streak.rgb.add(bloomPass.rgb.mul(vec3(1,.934,.873)))
  pipeline.outputColorTransform=false
  pipeline.outputNode=vec4(print(stock,lightRGB,grainTime),1)
  let scale=1,distScale=1
  function setResolution(v:number){
    scale=cinematic?clamp(v,.5,1):1
    beauty.setResolutionScale(scale)
    resolveSource?.setResolutionScale(scale)
  }
  function configure(tier:number){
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
  const previousKey=SUN.clone()
  const eye=camera.position.clone(),orientation=camera.quaternion.clone()
  function render(t:number,motion:number){
    // At a fixed hour the user can replace sun with cloud without
    // changing the shadow direction, wetness or lamp strength.
    const power=lightPower()
    const cut=aa&&(Math.abs(power-previousPower)>.216||Math.abs(previousLight-twilight.value)>.128||Math.abs(previousWet-wetness.value)>.26||
      previousKey.dot(SUN)<.994||Math.abs(previousAir-airWater)>.27||
      eye.distanceToSquared(camera.position)>400||
      Math.abs(orientation.dot(camera.quaternion))<.954)
    // Scene depths are in [0,1]. Reject every history sample for exactly
    // one frame, including the thin bright edges the resolver normally locks.
    if(cut)limits.value.set(-2,2)
    else limits.value.copy(normalLimits)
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
    eye.copy(camera.position)
    orientation.copy(camera.quaternion)
    shutter.value=cut?0:clamp(motion,0,.68)
    grainTime.value=(Math.floor(t*24)*.0341)%1
    if(flags.has('raw'))renderer.render(scene,camera)
    else pipeline.render()
  }
  return {beauty,light,pipeline,cinematic,aa,bloomPass,shutter,render,configure,setResolution,setWet,setBloom,
    get scale(){return scale},get distance(){return distScale}}
}
