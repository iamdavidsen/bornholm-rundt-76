import * as T from 'three/webgpu'
import {equirectUV,texture,positionWorldDirection,positionWorld,cameraPosition,vec3,vec2,
  uniform,mix,dot,smoothstep,float,max,abs,fog,PCFShadowFilter} from 'three/tsl'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {map} from './maps'
import {loadStock} from './printstock'
import type {Island} from '../world/terrain'
import {makeSea} from './baltic'
import type {SkyFrame} from '../world/conditions'

import {SUN,lightHours,selectLight,activateLight,alignEnvironment,skyUV,sunDirection,rainfall,type Hour} from './lighting'
import {BalticDay} from './skyClock'
import {firmament} from './firmament'
export {SUN} from './lighting'

export async function atmosphere(scene:T.Scene,island:Island,high:boolean) {
  const [sky,hdr,noise,stock,stratus,spectrum]=await Promise.all([map('sky',1),new HDRLoader().loadAsync('./world/baltic.hdr'),map('weather'),loadStock(),map('stratus',2),map('swell',8)])
  const dir=sunDirection
  const skyClock=new BalticDay()
  const skyDome=firmament(stratus)
  const windStrength=uniform(1)
  let range=1,waterTime=0,lastTime=-1,advect=0,live=false
  const p=lightHours[0],rgb=(value:[number,number,number])=>uniform(new T.Vector3(...value))
  const horizon=rgb(p.horizon),cloud=rgb(p.cloud),ambient=rgb(p.ambient)
  const haze=rgb(p.haze),sunHaze=rgb(p.sunHaze),haloHue=rgb(p.halo),veilHue=rgb(p.veil),band=rgb(p.band)
  const air=uniform(p.air),mie=uniform(p.mie)
  const waterLight=rgb(p.waterLight),sparkle=rgb(p.sparkle)
  const source=uniform(1),glitter=uniform(1)
  const low=uniform(p.fogNear),highCloud=uniform(p.fogFar),glow=uniform(p.glow)
  const height=positionWorldDirection.y,angle=dot(positionWorldDirection,skyDome.sun).clamp(0,1)
  const dome=texture(sky,skyUV(equirectUV())).level(float(.42)).rgb
  // The solar disc and its aureole are independent of cloud texture detail.
  // At blue hour a strip of afterglow remains below a cool cloud ceiling.
  const halo=haloHue.mul(angle.pow(200).mul(.7).add(angle.pow(3400).mul(1.7))
    .add(angle.pow(74000).mul(9).mul(glow)))
  const horizonFade=smoothstep(low,highCloud,height)
  const daylight=smoothstep(.03,.61,glow)
  const clear=daylight.mul(smoothstep(.15,.43,skyDome.sun.y))
  const veil=veilHue.mul(angle.pow(9))
  const edge=smoothstep(.019,.239,height.abs()).oneMinus().mul(angle.pow(4).mul(.8).add(.2))
  // Resolve a band of receding cumulus above the marine horizon. Use
  // a fixed angular projection here so sunset does not flatten the band.
  const far=texture(sky,vec2(equirectUV().x.mul(2).add(skyDome.drift.mul(.17)).add(.297),
    height.clamp(0,.19).mul(.331).add(.504))).level(float(.84)).rgb
  const flecks=smoothstep(.279,.523,far.g).mul(smoothstep(.007,.062,height))
    .mul(smoothstep(.087,.173,height).oneMinus())
  const azimuth=angle.pow(6)
  const blue=clear.mul(smoothstep(.205,.51,dome.g).oneMinus()).mul(azimuth.mul(.7).oneMinus())
  const skyLight=dome.mul(dome).mul(cloud).add(ambient)
    .mul(mix(vec3(1),vec3(.804,1.035,1.174),blue)).add(veil.mul(.405))
    .mul(angle.pow(7).mul(daylight.oneMinus()).mul(.67).oneMinus())
  const rim=horizon.mul(mix(vec3(1),vec3(.676,.854,1.043),clear))
  const vapor=mix(rim.add(veil),skyLight,horizonFade)
    .add(cloud.mul(flecks).mul(far.g).mul(.252))
  // Backscatter on an approaching bank of low cloud. The horizontal
  // coefficients are world-space, shared by the sky and reflections.
  const fronts=uniform(new T.Vector3())
  const underside=smoothstep(-.037,.045,height).mul(smoothstep(.04,.275,height).oneMinus())
  const fireline=dot(positionWorldDirection.xz,fronts.xy).add(fronts.z).max(0)
    .mul(underside).mul(far.g.mul(.94).add(.45))
  scene.backgroundNode=skyDome.composite(vapor.add(halo).add(band.mul(edge)),dome.g)
    .add(vec3(1,.394,.156).mul(fireline))
  hdr.mapping=T.EquirectangularReflectionMapping
  scene.environment=hdr
  const fogEnd=uniform(1350),mist=uniform(0),pathScale=uniform(1)
  let flightHeight=0,localRange=1350
  const eye=positionWorld.sub(cameraPosition)
  const sunward=dot(eye.normalize(),dir).clamp(0,1).pow(6)
  const metres=eye.length()
  const end=smoothstep(fogEnd.mul(.14),fogEnd,metres)
  // Sea fog collects around the road. Taller crowns and ridges emerge
  // above the denser layer, without per-object volumetric ray marching.
  const bank=eye.y.mul(-.017).clamp(-.51,.162).add(.013).mul(mist).add(1)
  const scatter=metres.sub(6).max(0).mul(pathScale).mul(sunward.mul(mie).add(air.mul(bank))).negate().exp().oneMinus()
  const airTint=haze.mul(mix(vec3(1),vec3(.864,.966,1.08),clear))
  const aerialRim=mix(horizon,rim,pathScale.oneMinus().mul(1.34).min(1))
  const fogHue=mix(airTint,aerialRim,smoothstep(50,1190,metres.mul(pathScale))).add(sunHaze.mul(sunward))
  scene.fogNode=fog(fogHue,mix(scatter,float(1),end))
  const hemi=new T.HemisphereLight(p.sky,p.ground,p.fill)
  const sun=new T.DirectionalLight(p.key,p.power)
  // A single, low mip of the existing periodic weather volume projects
  // broad penumbras over the road, trees and cars alike. No shadow-pass
  // geometry, and no additional sampler on the terrain. The projection is
  // in world metres and follows the wind, independent of the camera.
  const flux=uniform(new T.Color())
  const transit=positionWorld.xz.add(dir.xz.mul(float(261).sub(positionWorld.y).div(dir.y.max(.242))))
  const advection=vec2(skyDome.drift.mul(1.91),skyDome.drift.mul(-1.28))
  const blanket=texture(noise,transit.div(1152).add(advection)).level(float(4.44)).b
  const leak=smoothstep(.454,.702,blanket)
  const direct=clear.mul(skyDome.coverage.oneMinus())
  const shadeStrength=skyDome.coverage.mul(.361).add(.278)
  const illumination=float(1).add(float(.082).sub(leak.mul(shadeStrength)).mul(direct))
  Object.assign(sun,{colorNode:flux.mul(illumination)})
  sun.castShadow=true
  const res=high?4096:2048
  sun.shadow.mapSize.set(res,res)
  const half=high?79:53
  const camera=sun.shadow.camera
  Object.assign(camera,{top:half,bottom:-half,right:half,left:-half,near:1,far:300})
  camera.updateProjectionMatrix()
  sun.shadow.normalBias=.018
  sun.shadow.bias=-.0001
  // Three r188 passes a struct to its stock filter. The published type
  // still lists individual arguments. Preserve the built-in five-tap PCF.
  type Filter=NonNullable<typeof sun.shadow.filterNode>
  const pcf=PCFShadowFilter as unknown as (p:Parameters<Filter>[0])=>T.Node<'float'>
  sun.shadow.filterNode=input=>{
    const {depthTexture,shadowCoord:pos,depthLayer}=input
    const edge=max(abs(pos.x.sub(.5)),abs(pos.y.sub(.5)))
    return mix(pcf({depthTexture,shadowCoord:pos,shadow:sun.shadow,depthLayer}),float(1),smoothstep(.376,.499,edge))
  }
  scene.add(sun,sun.target,hemi)
  const {ocean,clock,cull}=makeSea(island,high,sky,noise,spectrum,{
    grey:skyDome.grey,coverage:skyDome.coverage,extinction:skyDome.extinction,pathScale,
    solar:skyDome.sun,veil:veilHue,band,source,glitter,
    light:waterLight,sparkle,horizon:mix(rim,skyDome.grey,skyDome.coverage),wind:windStrength,illumination
  })
  scene.add(ocean)
  const right=new T.Vector3(),up=new T.Vector3(),target=new T.Vector3()
  function applyLight(l:Hour){
    fronts.value.set(0,0,0)
    sun.color.setHex(l.key)
    sun.intensity=l.power
    flux.value.copy(sun.color).multiplyScalar(l.power)
    sun.shadow.intensity=l.shadow
    sun.shadow.radius=l.softness
    hemi.color.setHex(l.sky)
    hemi.groundColor.setHex(l.ground)
    hemi.intensity=l.fill
    alignEnvironment(scene)
    right.crossVectors(SUN,T.Object3D.DEFAULT_UP).normalize()
    up.crossVectors(right,SUN).normalize()
    sun.position.copy(sun.target.position).addScaledVector(SUN,153)
    horizon.value.fromArray(l.horizon)
    cloud.value.fromArray(l.cloud)
    ambient.value.fromArray(l.ambient)
    haze.value.fromArray(l.haze)
    sunHaze.value.fromArray(l.sunHaze)
    haloHue.value.fromArray(l.halo)
    veilHue.value.fromArray(l.veil)
    band.value.fromArray(l.band)
    waterLight.value.fromArray(l.waterLight)
    sparkle.value.fromArray(l.sparkle)
    air.value=l.air;mie.value=l.mie
    low.value=l.fogNear;highCloud.value=l.fogFar;glow.value=l.glow
  }
  function setLight(index:number){
    const l=selectLight(index)
    rainfall.value.set(0,0)
    applyLight(l)
    skyDome.sun.value.copy(SUN)
    skyDome.coverage.value=0;skyDome.extinction.value=0
    skyDome.moonlight.value=0;skyDome.stars.value=0
    source.value=1;glitter.value=1
    range=1;windStrength.value=1;mist.value=0;live=false
  }
  function setConditions(frame:SkyFrame){
    const day=skyClock.sample(frame)
    const {time,wind,rain}=frame
    rainfall.value.set(rain,time)
    const dt=live&&time>=lastTime?time-lastTime:0
    if(!live||time<lastTime){
      advect=time*.00064
      waterTime=time
    }
    advect+=dt*(.000238+.00187*wind)
    waterTime+=dt*(.724+wind*1.25)
    lastTime=time
    live=true
    const humidity=Math.min(1,frame.mist*.827+rain*.632)
    mist.value=frame.mist
    applyLight(activateLight(day.light,frame.night,day.sun,day.summerMix*(1-day.shade),
      day.stars,humidity,time))
    haloHue.value.multiplyScalar(day.sunAmount)
    skyDome.sun.value.copy(day.sun)
    // The sea follows the visible disc. The shadow light is held higher
    // at dawn and dusk and swings through a half turn at moonrise.
    source.value=day.moonlight>0?-1:1
    glitter.value=day.sunAmount+day.moonlight
    skyDome.moon.value.copy(day.moon)
    skyDome.grey.value.copy(day.overcast)
    skyDome.coverage.value=day.shade
    skyDome.extinction.value=humidity
    skyDome.moonlight.value=day.moonlight
    skyDome.stars.value=day.stars
    skyDome.drift.value=advect
    windStrength.value=.825+wind*.796
    range=day.visibility
  }
  /** Apply once, after sampling the Baltic day. The next normal weather
   * update restores every uniform, including on an exit to racing. */
  function smoke(front:{x:number;z:number;all:number;local:number},night:number){
    const soot=front.local
    fronts.value.set(front.x,front.z,front.all)
    // Lower the direct sun and warm the marine horizon. Keep the sky
    // fill on infantry, particularly when looking out of dark woodland.
    const amount=soot*(1-night*.72)
    haze.value.x*=1+.105*amount;haze.value.y*=1-.061*amount;haze.value.z*=1-.185*amount
    horizon.value.x*=1+.108*amount;horizon.value.y*=1-.072*amount;horizon.value.z*=1-.184*amount
    skyDome.grey.value.multiplyScalar(1-.17*amount)
    skyDome.coverage.value+=amount*(1-skyDome.coverage.value)*.27
    cloud.value.multiplyScalar(1-.21*amount)
    air.value+=soot*.000492
    mie.value+=amount*.00031
    sun.intensity*=1-.165*amount
    sun.color.g*=1-.062*amount;sun.color.b*=1-.121*amount
    flux.value.copy(sun.color).multiplyScalar(sun.intensity)
    hemi.intensity*=1+.061*soot
  }
  setLight(0)
  return {
    sun,hemi,stock,setLight,setConditions,cull,smoke,
    // Ground detail keeps its original budget. At altitude the flight
    // mesh and sea share a much longer, weather-dependent optical path.
    get visibility(){return localRange},
    get aerialVisibility(){return fogEnd.value},
    setFlightHeight(amount:number){flightHeight=amount},
    update(position:T.Vector3,forward:T.Vector3,t:number,scale:number){
      clock.value=live?waterTime:t
      const pixels=scale<.62?1536:scale<.93?2048:res
      if(sun.shadow.mapSize.x!==pixels)sun.shadow.mapSize.set(pixels,pixels)
      // In an elevated shot follow the view ray down to the road. At
      // driving height the light volume stays anchored around the car.
      const elevation=island.height(position.x,position.z)
      const altitude=position.y-elevation
      const aerial=T.MathUtils.smoothstep(altitude,7,32)
      const down=Math.max(-forward.y,.26)
      const reach=Math.min(half*1.73,Math.max(half*.48,(altitude-1)/down))
      target.copy(position).addScaledVector(forward,half*.48+(reach-half*.48)*aerial)
      target.y=T.MathUtils.lerp(position.y-1,target.y,aerial)
      // Quantise parallel to the light's imaging plane to stop distant shadow shimmer.
      const unit=half*2/sun.shadow.mapSize.x
      for(const axis of [right,up]){
        const u=target.dot(axis)
        target.addScaledVector(axis,Math.round(u/unit)*unit-u)
      }
      sun.target.position.copy(target)
      sun.position.copy(target).addScaledVector(SUN,153)
      localRange=1230*scale/(1+scale*(1/range-1))
      const clearFlight=flightHeight*range
      fogEnd.value=localRange+clearFlight*(4420+1720*scale)
      pathScale.value=1/(1+2.35*clearFlight)
    }
  }
}
