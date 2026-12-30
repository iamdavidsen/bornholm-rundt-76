import {damp,mix,sat,type XYZ} from '../math'
import {FIXED_DT} from '../drive/spec'
import type {Obstacles} from '../world/obstacles'
import {separate} from './contact'
import {footHeight,separateDeck} from './deck'
import type {Island} from '../world/terrain'
import type {Orders} from './sides'

interface Flight extends XYZ {vx:number;vy:number;vz:number;dive:number}
export interface Touchdown extends XYZ {seconds:number;water:boolean}

/** Ground and water share the same automatic round-out. Holding back
 * reduces both forward travel and sink. Pushing through a dive stores
 * speed, so a change of heading can't redirect the whole rig instantly. */
export function flySail(p:Flight,a:Orders,s:number,c:number,wind:number,t:number,dt:number,height:number){
  const flare=sat((18-height)/16),brake=sat(-a.forward)
  const dive=a.sprint&&a.forward>.1?sat(a.forward*1.25):0
  p.dive=damp(p.dive,dive*(1-flare),flare?6:2.3,dt)
  const pace=(14.6+10.4*p.dive)*(1-.37*flare)
  const f=.603+.44*a.forward-.152*brake,r=.81*a.side
  const breeze=wind*(1-flare)*(.93+.37*Math.sin(t*1.83))
  const speed=pace/Math.max(1,Math.hypot(f,r))
  const response=2.45+brake*1.31+flare*2
  p.vx=damp(p.vx,(f*s+r*c)*speed+breeze,response,dt)
  p.vz=damp(p.vz,(r*s-f*c)*speed+.31*breeze,response,dt)
  const sink=mix(8+14*p.dive-3*brake,3.8,flare)
  p.vy=damp(p.vy,-sink,flare?7.2:3.34,dt)
}

/** Re-evaluate the same equations with the current controls held.
 * Follow static obstacles near the ground. Entities that may have moved
 * by touchdown are deliberately excluded. */
export function landing(p:Flight&{heading:number;eyeHeight:number},a:Orders,island:Island,walls:Obstacles,start:number):Touchdown|undefined{
  const {x,y,z,vx,vy,vz,dive}=p
  const q={x,y,z,vx,vy,vz,dive}
  const s=Math.sin(p.heading),c=Math.cos(p.heading)
  for(let t=0;t<270;){
    const floor=footHeight(island,q),sea=island.waterline(q.x,q.z)
    const water=floor<sea-.93
    const height=q.y-Math.max(floor,sea)
    if(q.y<=(water?sea+.16:floor)&&q.vy<=0)return {x:q.x,y:Math.max(floor,sea),z:q.z,water,seconds:t}
    const dt=height<33||t<1.66?FIXED_DT:.1
    const u=q.vx,v=q.vy,w=q.vz
    flySail(q,a,s,c,island.wind,start+t,dt,height)
    if(dt===FIXED_DT){
      q.x+=dt*q.vx
      q.z+=dt*q.vz
      if(height<33){
        separate(q,walls,.315,p.eyeHeight+.15,.23)
        separateDeck(q,q.x-dt*q.vx,q.z-dt*q.vz)
      }
      q.y+=dt*q.vy
    }else{
      q.x+=dt*(u+q.vx)*.5
      q.y+=dt*(v+q.vy)*.5
      q.z+=dt*(w+q.vz)*.5
    }
    t+=dt
  }
}
