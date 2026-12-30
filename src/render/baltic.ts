import * as T from 'three/webgpu'
import {equirectUV,texture,positionWorld,positionLocal,cameraPosition,vec3,vec2,cameraViewMatrix,vec4,
  normalize,uniform,mix,dot,reflect,smoothstep,float,sin,cos,max,abs} from 'three/tsl'
import {WIDTH,DEPTH,STRIDE,type Island} from '../world/terrain'
import {TAU} from '../math'
import {skyUV} from './lighting'
import {worldLocked} from './still'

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
    buf[k+1]=y>=0?0:176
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
  // The last shoal response fades by 39 m. Reserve green values above
  // 44 m (176) for wave shelter, without an extra texture or sample.
  // Quay faces in Nexø's two basins should not generate beach breakers.
  for(let z=6644;z<=6864;z+=4)for(let x=7648;x<=7780;x+=4){
    const mouth=Math.min(1,Math.max(0,(z-6736)/42))
    const lee=7773-29*mouth-x
    if(lee>=-7)buf[(z/4)*stride+x/2+1]=176+Math.round(79*Math.min(1,(lee+7)/24))
  }
  const depth=new T.DataTexture(buf,w,h,T.RGFormat)
  depth.minFilter=depth.magFilter=T.LinearFilter
  depth.needsUpdate=true
  return depth
}

/** The ocean is tessellated by apparent size, not by island area. A
 * stationary world-space wave passes through these eye-relative rings
 * as the camera travels. Beyond the coast the horizon is a flat skirt. */
export function marineGrid(high:boolean){
  const sectors=high?184:116,rings=high?110:74
  const p=[0,0,0],n=[0,1,0],indices:number[]=[]
  for(let i=1;i<=rings;i++){
    const r=i===rings?9400:i===rings-1?560:4.7*(Math.exp(4.44*i/rings)-1)
    for(let j=0;j<sectors;j++){
      const a=TAU*j/sectors
      p.push(r*Math.sin(a),0,r*Math.cos(a));n.push(0,1,0)
      const k=1+(i-1)*sectors+j,b=k+(j===sectors-1?1-sectors:1)
      if(i===1)indices.push(0,k,b)
      else indices.push(k-sectors,k,b,k-sectors,b,b-sectors)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(n,3))
  geo.setIndex(indices)
  return geo
}

type F=T.Node<'float'>
type V2=T.Node<'vec2'>
type V3=T.Node<'vec3'>
interface Sky {
  grey:V3,coverage:F,extinction:F,pathScale:F
  light:V3,sparkle:V3,horizon:V3,wind:F,illumination:F
  solar:V3,veil:V3,band:V3,source:F,glitter:F
}
function rotate(p:V2,c:number,s:number){
  return vec2(p.x.mul(c).sub(p.y.mul(s)),p.x.mul(s).add(p.y.mul(c)))
}
const seaSize=vec2(WIDTH,DEPTH)
const direction=vec2(.881,.473)
const flip=vec2(1,-1)
export function makeSea(island:Island,high:boolean,sky:T.Texture,noise:T.Texture,spectrum:T.Texture,skyLight:Sky){
  const depth=coastMap(island)
  const {grey,coverage,extinction,light,sparkle,horizon,wind,illumination}=skyLight
  const clock=uniform(0)
  const mat=new T.MeshBasicNodeMaterial({fog:false})
  const drift=direction.mul(clock)
  // Three non-parallel trains at different wavelengths. A short
  // capillary wave travels more slowly than a long gravity wave.
  const roll=(p:V2)=>rotate(p,.97437,-.22495).sub(drift.mul(1.76)).div(79.4).mul(flip)
  const swell=(p:V2)=>rotate(p,.86949,.49393).sub(drift.mul(3.75)).div(295.8).mul(flip)
  const chop=(p:V2)=>rotate(p,.74314,-.66913).sub(drift.mul(.87)).div(19.3).mul(flip)
  const shore=(p:V2)=>p.add(2).div(seaSize)
  const phase=(p:V2,d:F,h:F)=>d.mul(.891).add(clock.mul(2.108))
    .add(sin(dot(p,vec2(.142,.217)).add(clock.mul(.441))).mul(1.028))
    .add(h.sub(.5).mul(1.61))
  // Geometry uses the two long bands. Land intersects this same raised
  // surface at the tidal edge, giving the foam a moving waterline.
  const p=positionLocal.xz.add(cameraPosition.xz)
  const shelf=texture(depth,shore(p)).level(float(0)).g.mul(63.75)
  const a=texture(spectrum,swell(p)).level(float(1.38)).b
  const b=texture(spectrum,roll(p)).level(float(1.81)).b
  const exposed=(depth:F)=>smoothstep(44,63.75,depth).oneMinus()
  const seaState=smoothstep(.86,15,shelf)
  const off=a.sub(.5).mul(.591).add(b.sub(.5).mul(.343))
  const on=sin(phase(p,shelf,a)).mul(.094).add(b.sub(.5).mul(.16))
  const height=mix(on,off,seaState).mul(wind).mul(mix(.085,1,exposed(shelf))).mul(smoothstep(84,275,positionLocal.length()).oneMinus())
  mat.positionNode=worldLocked(vec3(p.x,height,p.y))
  // The fragment slope is the rotated derivative of the same periodic
  // wave packet as the displacement. Mips progressively narrow its spread.
  const world=positionWorld.xz
  const ray=cameraPosition.sub(positionWorld),view=normalize(ray),d=ray.length()
  const coast=texture(depth,shore(world))
  const near=coast.g.mul(63.75)
  const fetch=exposed(near)
  const bank=smoothstep(.063,.514,coast.r)
  const wash=smoothstep(6,23,near).oneMinus().mul(smoothstep(145,410,d).oneMinus())
  const sea=texture(spectrum,swell(world))
  const mid=texture(spectrum,roll(world))
  const short=texture(spectrum,chop(world))
  const weather=texture(noise,world.div(151).add(drift.mul(.0067)))
  const cap=texture(noise,world.div(6.76).sub(drift.mul(.136)))
  const angle=phase(world,near,sea.b)
  const surge=sin(angle)
  const x=texture(depth,shore(world.add(vec2(2,0)))).g
  const z=texture(depth,shore(world.add(vec2(0,2)))).g
  const face=vec2(x,z).sub(coast.g).mul(31.87).clamp(-1,1)
  const breaker=face.mul(cos(angle).mul(-.095)).mul(wash)
  const slopes=rotate(sea.rg.sub(.5),.86949,-.49393).mul(.306)
    .add(rotate(mid.rg.sub(.5),.97437,.22495).mul(.438))
    .add(rotate(short.rg.sub(.5),.74314,.66913).mul(.332))
    .add(cap.rg.sub(.5).mul(.122)).add(breaker).mul(wind).mul(mix(.41,1,fetch))
  const normal=normalize(vec3(slopes.x,1,slopes.y))
  const reflected=reflect(view.negate(),normal)
  const incidence=dot(view,normal).clamp(0,1)
  const fresnel=incidence.oneMinus().pow(5)
  // Match the dome's low-angle scattering in the direction of the eye
  // ray. A low face of a wave reflects this strip of sky, and the same
  // radiance fills the long air column towards the edge of the Baltic.
  const {solar,veil,band,source,glitter}=skyLight
  const sunward=dot(view.negate(),solar).clamp(0,1)
  const aureole=sunward.pow(4)
  const shoreLight=band.mul(aureole.mul(.8).add(.2)).mul(smoothstep(.019,.239,abs(view.y)).oneMinus())
  const pearl=horizon.add(shoreLight.add(veil.mul(aureole.mul(aureole).mul(sunward))).mul(coverage.oneMinus()))
  const shine=dot(reflected,solar).mul(source).clamp(0,1)
  // A rough surface reflects a broad solid angle. An explicit mip also
  // prevents the azimuth wrap from drawing a white vertical line across
  // the sea when adjacent microfacets straddle -π and π.
  const reflectedHeight=abs(reflected.y)
  const reflection=texture(sky,skyUV(equirectUV(vec3(reflected.x,reflectedHeight.add(.015),reflected.z))))
    .level(float(3.82)).rgb
  // Pale troughs over Dueodde's sand shoals. The northern granite shelves
  // fall off faster into cobalt water. Larger subsurface patches follow
  // the depth gradient, softly broken up by roughness rather than stripes.
  const dunes=smoothstep(6900,7960,world.y)
  const sandbar=smoothstep(.73,31,near.add(weather.b.mul(16)).sub(8)).oneMinus()
  const shallow=max(bank,sandbar.mul(dunes.mul(.265).add(.487)))
  const green=mix(vec3(.067,.186,.181),vec3(.121,.318,.286),dunes)
  const offshore=vec3(.019,.079,.119).mul(weather.b.mul(.49).add(.762))
  const body=mix(offshore,green,shallow).mul(sea.b.mul(.312).add(.827))
  const clouds=reflection.mul(reflection).mul(vec3(1.79,1.96,2.13)).mul(light)
  const reflectedLight=mix(pearl.mul(vec3(.672,.805,.881)),clouds,smoothstep(.009,.261,reflectedHeight))
  const blue=mix(body.mul(light),reflectedLight,fresnel.mul(.392).add(.036))
  const storm=grey.mul(vec3(.49,.681,.768))
    .mul(fresnel.mul(.401).add(mid.b.mul(.334)).add(.218))
  const water=mix(blue,storm,coverage.mul(.778)).mul(illumination)
  const spec=shine.pow(74).mul(.231).add(shine.pow(348).mul(1.88)).add(shine.pow(1470).mul(6.41))
  const glint=sparkle.mul(spec).mul(glitter).mul(illumination.mul(.65).add(.35))
  // The high-frequency foam dissolves in the wake of a crossing crest.
  // Two independently moving patch fields keep its outline from tracing
  // the coarse survey grid, including around a rocky headland.
  const crest=surge.mul(.5).add(.5)
  const bubbles=mid.b.mul(.453).add(cap.b.mul(.602)).add(short.a.mul(.337))
  const swash=smoothstep(.38,2.38,near.sub(crest.mul(1.49)).add(mid.b.mul(.73))).oneMinus()
  const breakage=smoothstep(.178,.832,sea.b.add(weather.b).sub(.537))
  const breakerFront=smoothstep(.72,1.058,crest.add(bubbles.sub(.66).mul(.883)))
  const front=swash.mul(.883).add(breakerFront.mul(breakage.mul(.78).add(.132))).min(1)
    .mul(smoothstep(.394,.924,bubbles)).mul(wash)
  const caps=smoothstep(.724,.98,mid.a.add(sea.a.mul(.381)).sub(.245))
    .mul(smoothstep(.32,.68,cap.b)).mul(wind.mul(.36)).mul(smoothstep(111,518,d).oneMinus())
  const foam=max(front,caps).mul(fetch).mul(smoothstep(-.01,.22,incidence).mul(.41).add(.59))
  const froth=vec3(1.02,1.11,1.14).mul(light).mul(illumination)
  const surface=mix(water.add(glint),froth,foam)
  // A thin veil over the inshore crests, then full optical thickness by
  // the clip plane. Keep the warm strip of air above colder deep water.
  const marine=pearl.mul(mix(vec3(.698,.792,.868),vec3(.957,.973,.985),smoothstep(775,3080,d)))
  const path=d.sub(33).max(0).mul(.000878).mul(skyLight.pathScale)
  const column=path.mul(path.add(1)).mul(-.48).exp().oneMinus()
  const fogSea=smoothstep(7,316,d).mul(extinction)
  mat.colorNode=mix(mix(surface,marine,column),grey,fogSea)
  mat.normalNode=cameraViewMatrix.mul(vec4(normal,0)).xyz.normalize()
  const ocean=new T.Mesh(marineGrid(high),mat)
  ocean.name='Baltic Sea'
  ocean.frustumCulled=false
  ocean.renderOrder=10
  const sectors=high?184:116,rings=high?110:74
  const indices=ocean.geometry.index!.count
  function cull(dry:number){
    // Leave the entire horizon skirt, including its inner ring. All
    // skipped triangles are below resident opaque land by at least 1 m.
    const ring=Math.min(rings-2,Math.max(0,Math.floor(Math.log1p(dry/4.7)*rings/4.44)))
    const skip=Math.max(0,ring*2-1)*sectors*3
    ocean.geometry.setDrawRange(skip,indices-skip)
  }
  return {ocean,clock,cull}
}
