/** Arc-length queries for a single continuous piece of road or a concatenated course. */
export interface RouteSample {
  x: number
  z: number
  s: number
  width: number
  surface: 'asphalt' | 'gravel'
  /** Optional pace note for an open-country stage. Tyres sample the terrain. */
  offRoad?:'sand'|'grass'
}
export type RoutePoint = RouteSample & {heading:number, index:number}
export interface Projection {
  s:number
  index:number
  offset:number
  distance:number
  heading:number
}
export function lineIndex(line:readonly RouteSample[], s:number) {
  let lo=0, hi=line.length-1
  while (hi-lo>1) {
    const k=(lo+hi)>>1
    if(line[k].s<=s) lo=k
    else hi=k
  }
  return lo
}
/** Heading in radians clockwise from grid north. Positive lateral offsets to the right. */
export function sample(line:readonly RouteSample[], s:number, offset=0):RoutePoint {
  s=Math.min(line[line.length-1].s,Math.max(line[0].s,s))
  const index=lineIndex(line,s), a=line[index], b=line[index+1]
  const u=(s-a.s)/(b.s-a.s || 1), dx=b.x-a.x, dz=b.z-a.z
  const side=offset/(Math.hypot(dx,dz)||1)
  return {x:a.x+dx*u-dz*side,z:a.z+dz*u+dx*side,s,index,heading:Math.atan2(dx,-dz),
    width:a.width+(b.width-a.width)*u,surface:u>.5?b.surface:a.surface,offRoad:u>.5?b.offRoad:a.offRoad}
}
/** Search locally. A near pass on a hairpin cannot skip half the route or a lap. */
export function project(line:readonly RouteSample[],x:number,z:number,nearS:number,range=65):Projection {
  let k=lineIndex(line,nearS-range), end=lineIndex(line,nearS+range)
  let best=Infinity,index=k,t=0
  for (;k<=end;k++) {
    const a=line[k],b=line[k+1],dx=b.x-a.x,dz=b.z-a.z
    const u=Math.min(1,Math.max(0,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)))
    const rx=x-a.x-u*dx, rz=z-a.z-u*dz, d=rx*rx+rz*rz
    if (d<best) {best=d;index=k;t=u}
  }
  const a=line[index], b=line[index+1],dx=b.x-a.x,dz=b.z-a.z
  return {s:a.s+t*(b.s-a.s),index,offset:((z-a.z)*dx-(x-a.x)*dz)/(Math.hypot(dx,dz)||1),distance:Math.sqrt(best),heading:Math.atan2(dx,-dz)}
}
