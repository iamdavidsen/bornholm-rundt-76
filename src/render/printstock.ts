import * as T from 'three/webgpu'
import {texture3D,log2,dot,vec2,vec3,screenUV,screenCoordinate,fract,luminance} from 'three/tsl'

/** One interpolation on the GPU applies the original film's AgX display
 * transform and grade. The data is already in display sRGB coordinates. */
const size=41
export async function loadStock(){
  const url=new URL('./printstock.bin',import.meta.url)
  const response=await fetch(url)
  const bytes=new Uint8Array(await response.arrayBuffer())
  if(!response.ok||bytes.length!==size**3*4)throw new Error('Cannot read the Bornholm print transform.')
  const stock=new T.Data3DTexture(bytes,size,size,size)
  stock.name='Bornholm · print stock'
  stock.minFilter=stock.magFilter=T.LinearFilter
  stock.needsUpdate=true
  return stock
}

export function print(stock:T.Data3DTexture,rgb:T.Node<'vec3'>,grainTime:T.Node<'float'>){
  // Shape the scene-linear light logarithmically, then centre it within
  // the table's texels to keep the near-black and bright endpoints exact.
  const radial=screenUV.sub(.5)
  const r2=dot(radial.mul(vec2(.73,.27)),radial).mul(4)
  const iris=r2.mul(r2.mul(-.084).sub(.151)).add(1.043)
  const light=rgb.mul(iris).mul(vec3(1.096,1.112,1.087))
  const coord=log2(light.max(0).mul(128).add(1)).mul((size-1)/(11*size)).add(.5/size)
  const colour=texture3D(stock,coord,0).rgb
  // Fine, moving grain follows density in the print, never the UI.
  const y=luminance(colour)
  const h=fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715)).add(grainTime))
  const grain=fract(h.mul(52.982)).sub(.5).mul(y.mul(y.oneMinus()).mul(.023).add(.0044))
  return colour.add(grain)
}
