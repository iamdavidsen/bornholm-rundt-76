import {clamp,type XZ} from '../math'

interface Footprint extends XZ {hx:number;hz:number;cos:number;sin:number}

/** Project a circle off a round or oriented rectangular footprint.
 * The returned distance is along the outward world-space normal. */
export function penetration(o:Footprint,x:number,z:number,r:number,normal:XZ){
  const dx=x-o.x,dz=z-o.z
  if(o.hz===0){
    const d2=dx*dx+dz*dz
    if(d2>=(r+o.hx)**2)return 0
    const d=Math.sqrt(d2)||1e-6
    normal.x=dx/d
    normal.z=dz/d
    return r+o.hx-d
  }
  const u=o.cos*dx-o.sin*dz,v=o.sin*dx+o.cos*dz
  if(Math.abs(u)>o.hx+r||Math.abs(v)>o.hz+r)return 0
  const a=u-clamp(u,-o.hx,o.hx),b=v-clamp(v,-o.hz,o.hz)
  const d2=a*a+b*b
  if(d2>=r*r)return 0
  let lu=0,lv=0,depth=0
  if(d2<1e-9){
    const xface=o.hx-Math.abs(u),zface=o.hz-Math.abs(v)
    if(xface<zface)lu=u>=0?1:-1
    else lv=v>=0?1:-1
    depth=r+Math.min(xface,zface)
  }else{
    const d=Math.sqrt(d2)
    lu=a/d;lv=b/d;depth=r-d
  }
  normal.x=lu*o.cos+lv*o.sin
  normal.z=-lu*o.sin+lv*o.cos
  return depth
}
