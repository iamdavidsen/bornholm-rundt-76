import {distSq,type XZ} from '../math'
import type {Side} from './battleTypes'
import type {Actor} from './combat'
import type {Group} from './movement'
import type {Sectors} from './sectors'
import {alive} from './armature'
import {advance} from './shelter'

export interface Report extends XZ {side:Side;at:number;reach:number;burst?:2|3}

/** The patrol hears a patch of ground. It never has a reference to the
 * source after the report. Cover and sight still control whether it fires. */
export function report(side:Side,p:XZ,weapon:string,at:number,previous?:Report):Report{
  const reach=weapon==='pistol'?64:weapon==='rifle'||weapon==='pulse'?117:153
  const noise:Report={x:Math.round(p.x/9)*9,z:Math.round(p.z/9)*9,side,at,reach}
  // Three shots from the same patch distinguish sustained fire from
  // a passing shooter. Allow a step across the sound grid boundary.
  if(previous?.side===side&&at>previous.at&&at-previous.at<.55&&distSq(noise,previous)<13**2)
    noise.burst=previous.burst?3:2
  return noise
}

/** Scouts flank either side of the sound. Leave the support weapon and
 * the rest of the group at the rally. They cover the advance and keep a
 * single noisy distraction from emptying a whole post. */
export function search(land:Sectors,units:Actor[],u:Actor,g:Group,noise:Report,now:number,patrol:boolean,engaged=false){
  if(g.escort||u.side===noise.side||u.born>noise.at||now-noise.at>(patrol?18:8)||
      distSq(u,noise)>noise.reach**2||u.kind==='heavy'||u.kind==='brute')return false
  const flag=land.points[g.point]
  const range=distSq(noise,flag)
  const flank=!patrol&&noise.burst===3&&range>flag.radius**2
  if(flank?now-noise.at>=5:engaged)return false
  if(!patrol&&(range>(flag.radius+(flank?42:12))**2||distSq(u,flag)>(flag.radius+30)**2))return false
  let i=-1,scouts=0,live=0,cover=0,nearest:Actor|undefined
  for(const id of g.members){
    const a=units[id]
    if(a.squad!==g.id||a.vehicle||!alive(a))continue
    live++
    if(flank){
      if(a.target===-1)return false
      if(a!==u&&distSq(a,flag)<flag.radius**2)cover++
    }
    if(a.kind==='heavy'||a.kind==='brute')continue
    if(flank&&a.born<=noise.at&&distSq(a,flag)<=(flag.radius+30)**2&&
        (!nearest||distSq(a,noise)<distSq(nearest,noise)))nearest=a
    if(a===u)i=scouts
    scouts++
  }
  // On the outer verge release just the closest scout, with a live
  // teammate still on the flag. Adjacent squads take opposite flanks.
  if(flank){
    if(!cover||nearest!==u)return false
    i=g.id%2
  }else if(i<0||i>1||!patrol&&i>=live-1)return false
  const dx=noise.x-u.x,dz=noise.z-u.z,d=Math.hypot(dx,dz)
  if(d<6)return false
  // Reuse a short waypoint until the actor can see around the corner.
  // Never perform an entire path search for each frame or each shot.
  if(u.post>now&&u.post<now+1.6&&(u.x-u.toX)**2+(u.z-u.toZ)**2>1.5)return true
  const wing=(i?1:-1)*Math.min(.48,Math.max(0,d-8)*.012)
  const step=Math.min(13,d-3)/d
  const goal={x:u.x+(dx+wing*dz)*step,z:u.z+(dz-wing*dx)*step}
  advance(land,u,goal,now)
  u.post=now+.79+.21*(u.id%4)
  u.watch.run=d>20
  u.stopAt=u.wantDuck=0
  return true
}
