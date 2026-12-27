import * as T from 'three/webgpu'
import {dot,float,mix,positionWorldDirection,smoothstep,texture,uniform,vec2,vec3} from 'three/tsl'
import {random} from '../math'

/** One mipmapped, stereographic sky plate. Stars stay over fixed bearings
 * when the player rounds a bend. The dim tail avoids subpixel sparkle. */
function nightPlate(){
  const n=1536,a=new Uint8Array(n*n),rnd=random(73197)
  for(let k=0;k<4280;k++){
    const x=2+Math.floor(rnd()*(n-4)),y=2+Math.floor(rnd()*(n-4))
    const bright=.057+.943*rnd()**6
    const i=x+y*n
    a[i]=Math.round(255*bright)
    if(bright>.533){
      const edge=Math.round(41*bright)
      a[i-1]=a[i+1]=a[i+n]=a[i-n]=edge
    }
  }
  const plate=new T.DataTexture(a,n,n,T.RedFormat)
  plate.name='Baltic night stars'
  plate.generateMipmaps=true
  plate.magFilter=T.LinearFilter
  plate.minFilter=T.LinearMipmapLinearFilter
  plate.needsUpdate=true
  return plate
}

/** Two windborne layers follow the same sky direction in the main view,
 * mirror and vehicle probes. Independent of camera height on the island. */
export function firmament(stratus:T.Texture){
  const sun=uniform(new T.Vector3())
  const moon=uniform(new T.Vector3(0,-1,0))
  const grey=uniform(new T.Vector3())
  const coverage=uniform(0),extinction=uniform(0)
  const moonlight=uniform(0),stars=uniform(0),drift=uniform(0)
  const ray=positionWorldDirection,y=ray.y
  const plane=ray.xz.div(y.max(0).add(.146)).mul(.167)
  const trail=vec2(drift,drift.mul(-.61))
  // Diffuse underside, column opacity and sun transmission through
  // eighteen density layers are pre-integrated in the weather map.
  const cell=texture(stratus,plane.add(trail).add(vec2(.26,.17))).rgb
  const fleck=texture(stratus,plane.mul(2.73).add(trail.mul(1.94))).rgb
  const bank=cell.g.mul(.678).add(fleck.g.mul(.322))
  const height=smoothstep(.005,.252,y)
  const veil=smoothstep(.52,.983,bank.mul(.608).add(coverage.mul(.939)))
  const clouds=mix(coverage,veil,coverage.mul(3).mul(coverage.oneMinus()))
  const backlight=dot(ray,sun).clamp(0,1).pow(7)
  const diffuse=cell.r.mul(.802).add(fleck.r.mul(.482)).add(.098)
    .mul(float(1).sub(bank.mul(.263)))
  const rim=backlight.mul(cell.b.mul(.34).add(.12)).mul(float(1).sub(coverage.mul(.62)))
  const deck=grey.mul(mix(float(1),diffuse.add(rim),height))
  const moonCos=dot(ray,moon).clamp(0,1)
  const moonGlow=moonCos.pow(82).mul(.056).add(moonCos.pow(1190).mul(.169))
  const moonFace=smoothstep(.999918,.999948,moonCos).mul(2.68)
  const lunar=vec3(.764,.864,1).mul(moonGlow.add(moonFace)).mul(moonlight)
  const chart=ray.xz.div(y.max(0).add(1)).mul(.49).add(.5)
  const points=texture(nightPlate(),chart).r
  const glimmer=vec3(.842,.914,1).mul(points.mul(points).mul(.471).add(points.mul(.087)))
    .mul(stars).mul(smoothstep(.043,.266,y))
  function composite(sky:T.Node<'vec3'>,opacity:T.Node<'float'>){
    const conceal=extinction.mul(float(1).sub(height.mul(.882)))
    const bank=smoothstep(.252,.499,opacity)
    const lights=lunar.mul(float(1).sub(bank.mul(.635))).add(glimmer.mul(bank.oneMinus()))
    return mix(mix(sky.add(lights),deck,clouds),grey,conceal)
  }
  return {sun,moon,grey,coverage,extinction,moonlight,stars,drift,composite}
}
