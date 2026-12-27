import type {Camera,Vector3} from 'three/webgpu'

/** Cull only outside a conservative horizontal sector. Pitch widens the
 * diagonal, and the margin covers eye travel until the next batch update.
 * This also preserves grass casting shadows from just outside the picture. */
export function grassView(camera:Camera,dir:Vector3,reach:number,radius:number,travel:number){
  const flat=Math.hypot(dir.x,dir.z)
  const x=dir.x/Math.max(.0001,flat),z=dir.z/Math.max(.0001,flat)
  const m=camera.projectionMatrix.elements
  const side=(1+Math.abs(m[8]))/Math.abs(m[0])
  const down=(1+Math.abs(m[9]))/Math.abs(m[5])
  const half=Math.atan2(side,flat-Math.abs(dir.y)*down)+.174
  const sn=Math.sin(half),cs=Math.cos(half)
  const omni=flat<.35||half>1.55
  const pad=travel+radius+2
  const far=(reach+pad)**2
  return (dx:number,dz:number)=>{
    const d2=dx*dx+dz*dz
    if(d2>far)return false
    if(omni)return true
    const front=dx*x+dz*z
    return front>=-pad&&Math.abs(dz*x-dx*z)*cs-front*sn<=pad
  }
}
