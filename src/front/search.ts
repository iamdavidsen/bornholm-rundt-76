import {distSq,type XZ} from '../math'
import type {Side} from './battleTypes'
import type {Actor} from './combat'
import type {Group} from './movement'
import type {Sectors} from './sectors'
import {kit} from './armature'

export interface Report extends XZ {side:Side;at:number;reach:number}

/** The patrol hears a patch of ground. It never has a reference to the
 * source after the report. Cover and sight still control whether it fires. */
export function report(side:Side,p:XZ,weapon:string,at:number):Report{
  const reach=weapon==='pistol'?64:weapon==='rifle'||weapon==='pulse'?117:153
  return {x:Math.round(p.x/9)*9,z:Math.round(p.z/9)*9,side,at,reach}
}

/** Scouts flank either side of the sound. Leave the support weapon and
 * the rest of the group at the rally. They cover the advance and keep a
 * single noisy distraction from emptying a whole post. */
export function search(land:Sectors,u:Actor,g:Group,noise:Report,now:number){
  if(g.escort||u.side===noise.side||u.born>noise.at||now-noise.at>18||
      distSq(u,noise)>noise.reach**2||u.kind==='heavy'||u.kind==='brute')return false
  const i=g.members.indexOf(u.id)
  if(i<0||i>2)return false
  const dx=noise.x-u.x,dz=noise.z-u.z,d=Math.hypot(dx,dz)
  if(d<6)return false
  // Reuse a short waypoint until the actor can see around the corner.
  // Never perform an entire path search for each frame or each shot.
  if(u.post>now&&u.post<now+1.6&&(u.x-u.toX)**2+(u.z-u.toZ)**2>1.5)return true
  const wing=(i===2?1:-1)*Math.min(.31,Math.max(0,d-8)*.008)
  const step=Math.min(13,d-3)/d
  const goal={x:u.x+(dx+wing*dz)*step,z:u.z+(dz-wing*dx)*step}
  const via=land.footDetour(u,goal,kit[u.kind].radius)??goal
  u.post=now+.79+.21*(u.id%4)
  u.toX=via.x;u.toZ=via.z
  u.stopAt=u.wantDuck=0
  return true
}
