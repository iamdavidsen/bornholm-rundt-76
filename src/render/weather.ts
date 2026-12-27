import * as T from 'three/webgpu'
import {equirectUV,texture,positionWorldDirection,positionWorld,cameraPosition,vec3,vec2,
  normalize,uniform,mix,dot,reflect,smoothstep,float,sin,max,abs,fog,PCFShadowFilter} from 'three/tsl'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {map} from './maps'
import {loadStock} from './printstock'
import {WIDTH,DEPTH,STRIDE,type Island} from '../world/terrain'
import type {SkyFrame} from '../world/conditions'

import {SUN,lightHours,selectLight,activateLight,alignEnvironment,skyUV,sunDirection,type Hour} from './lighting'
import {BalticDay} from './skyClock'
import {firmament} from './firmament'
export {SUN} from './lighting'

/** Coarse depth and metric distance to the beach at 4 m per texel.
 * Signed elevation stops at the 5 m seabed, so drive the incoming ripples
 * with a separate distance field. Two chamfer sweeps are enough at this
 * resolution. One texel of the green channel is four metres (16 units).
 */
function coastMap(island:Island){
  const w=WIDTH/4,h=DEPTH/4,stride=w*2
  const buf=new Uint8Array(stride*h)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const y=island.elevation[j*2*STRIDE+i*2],k=j*stride+i*2
    buf[k]=Math.max(0,Math.min(255,128+y*.125))
    buf[k+1]=y>=0?0:255
  }
  for(const direction of [1,-1]){
    const across=direction*2,row=direction*stride
    for(let j=1;j<h-1;j++){
      let k=direction>0?j*stride+3:(h-j)*stride-3
      for(let i=1;i<w-1;i++,k+=across){
        if(!buf[k])continue
        buf[k]=Math.min(buf[k],buf[k-across]+16,buf[k-row]+16,
          buf[k-row-across]+23,buf[k-row+across]+23)
      }
    }
  }
  const depth=new T.DataTexture(buf,w,h,T.RGFormat)
  depth.minFilter=depth.magFilter=T.LinearFilter
  depth.needsUpdate=true
  return depth
}

export async function atmosphere(scene:T.Scene,island:Island,high:boolean) {
  const [sky,hdr,noise,stock,stratus]=await Promise.all([map('sky',1),new HDRLoader().loadAsync('./world/baltic.hdr'),map('weather'),loadStock(),map('stratus',2)])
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
  const low=uniform(p.fogNear),highCloud=uniform(p.fogFar),glow=uniform(p.glow)
  const height=positionWorldDirection.y,angle=dot(positionWorldDirection,skyDome.sun).clamp(0,1)
  const dome=texture(sky,skyUV(equirectUV())).rgb
  // The solar disc and its aureole are independent of cloud texture detail.
  // At blue hour a strip of afterglow remains below a cool cloud ceiling.
  const halo=haloHue.mul(angle.pow(200).mul(.7).add(angle.pow(3400).mul(1.7))
    .add(angle.pow(74000).mul(9).mul(glow)))
  const horizonFade=smoothstep(low,highCloud,height)
  const daylight=smoothstep(.03,.61,glow)
  const veil=veilHue.mul(angle.pow(9))
  const edge=smoothstep(.019,.239,height.abs()).oneMinus().mul(angle.pow(4).mul(.8).add(.2))
  const skyLight=dome.mul(dome).mul(cloud).add(ambient).add(veil.mul(.39))
    .mul(angle.pow(7).mul(daylight.oneMinus()).mul(.67).oneMinus())
  scene.backgroundNode=skyDome.composite(mix(horizon.add(veil),skyLight,horizonFade).add(halo).add(band.mul(edge)),dome.g)
  hdr.mapping=T.EquirectangularReflectionMapping
  scene.environment=hdr
  const fogEnd=uniform(1350),mist=uniform(0)
  const eye=positionWorld.sub(cameraPosition)
  const sunward=dot(eye.normalize(),dir).clamp(0,1).pow(6)
  const metres=eye.length()
  const end=smoothstep(fogEnd.mul(.14),fogEnd,metres)
  // Sea fog collects around the road. Taller crowns and ridges emerge
  // above the denser layer, without per-object volumetric ray marching.
  const bank=eye.y.mul(-.017).clamp(-.51,.162).add(.013).mul(mist).add(1)
  const scatter=metres.sub(6).max(0).mul(sunward.mul(mie).add(air.mul(bank))).negate().exp().oneMinus()
  const fogHue=mix(haze,horizon,smoothstep(40,1050,metres)).add(sunHaze.mul(sunward))
  scene.fogNode=fog(fogHue,mix(scatter,float(1),end))
  const hemi=new T.HemisphereLight(p.sky,p.ground,p.fill)
  const sun=new T.DirectionalLight(p.key,p.power)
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
  // Low-resolution depth lookup permits shallow turquoise coves and a moving
  // foam line wherever the actual terrain intersects the Baltic.
  const depth=coastMap(island)
  const clock=uniform(0)
  const world=positionWorld.xz
  const coast=texture(depth,world.add(2).div(vec2(WIDTH,DEPTH)))
  const shallow=smoothstep(.04,.523,coast.r)
  const near=coast.g.mul(63.75)
  const sampleA=texture(noise,world.div(54).add(vec2(clock.mul(.0067),clock.mul(.0035))))
  const sampleB=texture(noise,world.div(15).sub(vec2(clock.mul(.0067),clock.mul(.009))))
  const sampleC=texture(noise,world.div(129).add(vec2(clock.mul(.003),0)))
  const cap=texture(noise,world.mul(vec2(.39,.61)).add(vec2(clock.mul(-.027),clock.mul(.067))))
  const cam=cameraPosition.sub(positionWorld),view=normalize(cam)
  const d=cam.length()
  const wash=smoothstep(5,22,near).oneMinus().mul(smoothstep(110,410,d).oneMinus())
  // Broken waves follow shore distance, so they run towards land even
  // on the reverse side of peninsulas. A crossing swell breaks coherence.
  const wind=sin(dot(world,vec2(.147,.189)).add(clock.mul(.54)))
  const phase=near.mul(.832).add(clock.mul(1.86)).add(wind.mul(.88))
    .add(sampleA.b.sub(.5).mul(3.28)).add(sampleB.b.sub(.5).mul(1.07))
  const wave=sin(phase)
  const small=cap.rg.sub(.5).mul(.094)
  const ripples=sampleA.rg.sub(.5).mul(.191).add(sampleB.rg.sub(.5).mul(.247))
    .add(sampleC.rg.sub(.5).mul(.105)).add(small).mul(windStrength)
  const normal=normalize(vec3(ripples.x.add(wind.mul(.021)),1,
    ripples.y.add(wash.mul(wave).mul(.076))))
  const reflectDir=reflect(view.negate(),normal)
  const fresnel=dot(view,normal).clamp(0,1).oneMinus().pow(5)
  const shine=dot(reflectDir,dir).clamp(0,1)
  const reflection=texture(sky,skyUV(equirectUV(vec3(reflectDir.x,abs(reflectDir.y).add(.08),reflectDir.z)))).rgb
  const crest=wave.mul(.5).add(.5)
  const bubbles=sampleB.b.mul(.51).add(cap.b.mul(.66))
  const pulse=smoothstep(.72,1.08,crest.add(bubbles.sub(.57).mul(.72)))
  const swash=smoothstep(.35,2.77,near.sub(wind.mul(.5)).sub(crest.mul(1.46))).oneMinus()
  const comb=sin(world.x.mul(.121).sub(world.y.mul(.183)).add(phase.mul(.368)))
  const breaking=smoothstep(.19,.89,sampleA.b.add(comb.mul(.224)))
  const foam=swash.mul(.773).add(pulse.mul(breaking.mul(.79).add(.146))).min(1)
    .mul(smoothstep(.315,.918,bubbles)).mul(wash)
  const shade=mix(vec3(.021,.087,.134),vec3(.078,.243,.247),shallow)
    .mul(sampleC.b.mul(.38).add(.79))
  const tinted=mix(shade,reflection.mul(reflection).mul(vec3(1.07,1.27,1.37)),fresnel.mul(.45).add(.132))
  const spec=shine.pow(330).mul(2.71).add(shine.pow(2020).mul(5.77))
  const storm=skyDome.grey.mul(vec3(.576,.732,.796))
    .mul(fresnel.mul(.38).add(sampleB.b.mul(.409)).add(.183))
  const marineLight=mix(tinted.mul(waterLight),storm,skyDome.coverage.mul(.681))
  const surface=mix(marineLight.add(sparkle.mul(spec)),vec3(1.18,1.24,1.21).mul(waterLight),foam)
  const seaMat=new T.MeshBasicNodeMaterial({fog:false})
  const marine=mix(vec3(.258,.398,.472).mul(waterLight),horizon,smoothstep(270,1950,d))
  const fogSea=smoothstep(7,316,d).mul(skyDome.extinction)
  seaMat.colorNode=mix(mix(surface,marine,smoothstep(57,1480,d)),skyDome.grey,fogSea)
  const ocean=new T.Mesh(new T.PlaneGeometry(20000,20000),seaMat)
  ocean.name='Baltic Sea'
  ocean.rotation.x=-Math.PI*.5
  ocean.position.set(WIDTH*.5,0,DEPTH*.5)
  ocean.renderOrder=10
  scene.add(ocean)
  const right=new T.Vector3(),up=new T.Vector3(),target=new T.Vector3()
  function applyLight(l:Hour){
    sun.color.setHex(l.key)
    sun.intensity=l.power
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
    applyLight(l)
    skyDome.sun.value.copy(SUN)
    skyDome.coverage.value=0;skyDome.extinction.value=0
    skyDome.moonlight.value=0;skyDome.stars.value=0
    range=1;windStrength.value=1;mist.value=0;live=false
  }
  function setConditions(frame:SkyFrame){
    const day=skyClock.sample(frame)
    const {time,wind,rain}=frame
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
  setLight(0)
  return {
    sun,hemi,stock,setLight,setConditions,
    get visibility(){return fogEnd.value},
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
      fogEnd.value=1230*scale/(1+scale*(1/range-1))
    }
  }
}

