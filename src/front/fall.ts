import type {XYZ} from '../math'
import type {Campaign} from './gameplay'
import {footHeight} from './deck'

/** The simulation stops the operator at the fatal hit. Sample the same
 * short trajectory for the camera and the skin, including on a replay
 * cut. Never move the operator, its hit box or the redeployment site. */
export function fallRoot<T extends XYZ>(c:Campaign,out:T):T{
  const {p,island,walls}=c
  out.x=p.x;out.y=p.y;out.z=p.z
  if(p.ride!=='foot'||c.died<0||c.time<=c.died)return out
  const elapsed=Math.min(4,c.time-c.died)
  const airborne=p.airborne||p.glide
  if(!airborne&&Math.abs(p.vx)+Math.abs(p.vz)<.012)return out
  // Carry a little momentum through a stumble. In the air the released
  // harness no longer holds the wearer up. Use the same gravity as a jump.
  const drag=airborne?.51:p.swim?2.45:12
  const duration=airborne?elapsed:Math.min(elapsed,.48)
  for(let i=1;i<=Math.ceil(duration*30);i++){
    const t=Math.min(duration,i/30)
    const travel=-Math.expm1(-drag*t)/drag
    const x=p.x+p.vx*travel,z=p.z+p.vz*travel
    const y=airborne?p.y+p.vy*t-7.45*t*t:p.y
    // A trunk collider extends to canopy height. It is not a platform
    // for a parachutist, but should still stop a stumble on the ground.
    const obstacle=walls.at(x,z,.29,airborne)
    if(obstacle&&obstacle.top>y){
      if(airborne&&out.y>=obstacle.top){
        out.x=x;out.y=obstacle.top;out.z=z
        break
      }
      if(!airborne)break
    }else{
      out.x=x;out.z=z
    }
    const floor=footHeight(island,out),water=island.waterline(out.x,out.z)
    const ground=floor<water-.93?water-.18:floor
    if(!airborne&&Math.abs(out.y-ground)>.29)break
    out.y=airborne?Math.max(ground,y):ground
    if(airborne&&y<=ground)break
  }
  return out
}

/** When the back is against a wall choose the clearer shoulder to
 * roll onto. Sample once per life, so nearby movement cannot spin a
 * settled body. */
export function fallTurn(c:Campaign){
  const {p,walls}=c
  if(p.airborne||p.glide)return 0
  for(const turn of [0,.48,-.48,.93,-.93,1.31,-1.31,1.57,-1.57]){
    const h=p.heading+turn
    const x=Math.sin(h),z=-Math.cos(h)
    if(!walls.at(p.x-x*.89,p.z-z*.89,.27)&&!walls.at(p.x+x*.84,p.z+z*.84,.23))return turn
  }
  return 0
}
