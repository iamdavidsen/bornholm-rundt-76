import type {BattlePose,BattleView,Side,VehicleKind} from './battleTypes'
import type {Transport} from './transport'
import {floorRig} from './sides'
import {angle,distSq} from '../math'
import {sample} from '../race/line'

export type Cargo='car'|VehicleKind
export const inventory:Record<Side,readonly Cargo[]>={
  human:['car','tank','aa'],alien:['car','skimmer']
}
export const turnaround:Record<Cargo,number>={car:32,tank:78,aa:61,skimmer:68}
export const approachSeconds=6
export interface Delivery extends BattlePose{
  id:number
  side:Side
  kind:Cargo
  born:number
  eta:number
  landed:boolean
  resolved:boolean
}

const envelope=(road:Transport,kind:Cargo)=>kind==='car'?road.car.spec:floorRig[kind]

/** The sling comes down vertically, not along the aim ray. Retest the
 * actual bay at release to prevent dropping on an advancing crew. */
export function occupied(q:BattlePose,kind:Cargo,road:Transport,war:BattleView,player:BattlePose){
  const rig=envelope(road,kind),c=Math.cos(q.heading),s=Math.sin(q.heading)
  const inside=(at:BattlePose,r:number)=>{
    const x=at.x-q.x,z=at.z-q.z
    return Math.abs(x*c+z*s)<rig.width*.5+r&&Math.abs(z*c-x*s)<rig.length*.5+r
  }
  if(inside(player,1.56)||road.hasCar&&inside(road.car,2.77))return true
  // The winch has to clear a wing, including on the last approach tick.
  for(const slot of war.extra)if(slot.wing&&slot.radius>0&&distSq(slot,q)<(slot.wing.halfSpan+7.5)**2)return true
  for(const u of war.units){
    if(u.hp<=0||u.state==='aboard'||u.state==='mounted')continue
    if(inside(u,u.vehicle?4.94:1.04))return true
  }
  return false
}

/** Prefer a drivable shoulder in the player's field of view.
 * In open country the driver can aim the nose with the camera. Reject
 * crests, trees and buildings under the corners of the cargo as well. */
export function deliverySite(road:Transport,war:BattleView,p:BattlePose,kind:Cargo){
  const {island,walls}=road,rig=envelope(road,kind)
  const dir=p.heading,fx=Math.sin(dir),fz=-Math.cos(dir)
  const cx=p.x+17*fx,cz=p.z+17*fz
  const lane=road.roads.nearest(cx,cz)
  const r=rig.width*.52+.39,l=rig.length*.5+.51
  const secure=war.points.some(q=>q.owner!=='neutral'&&!q.contested&&distSq(p,q)<q.radius*q.radius)
  // Crews may be stationary when a sector first opens. Reserve some space
  // in front of them even before their measured velocity picks up.
  const traffic:{x:number,z:number,vx:number,vz:number,reach:number,margin:number}[]=[]
  for(const u of war.units){
    if(u.hp<=0||u.state==='aboard'||u.state==='mounted'||u.state==='parked')continue
    const speed=Math.hypot(u.vx,u.vz)
    const reach=Math.max(u.vehicle?16:21,speed*approachSeconds+4)
    if(distSq(p,u)>(reach+39)**2)continue
    const vx=speed>.85?u.vx/speed:Math.sin(u.heading)
    const vz=speed>.85?u.vz/speed:-Math.cos(u.heading)
    traffic.push({x:u.x,z:u.z,vx,vz,reach,margin:u.vehicle?5.8:3})
  }
  let best:BattlePose|undefined,grade=-Infinity,boxed=false
  function test(x:number,z:number,heading:number,access:number){
    const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz),fwd=dx*fx+dz*fz
    if(d<10.8||d>26||fwd<10||fwd<.66*d)return
    const base=access-Math.abs(d-17)-24*(1-fwd/d)-Math.abs(angle(heading-dir))*1.68
    if(base<=grade)return
    const y=island.height(x,z)
    if(Math.abs(y-p.y)>5||island.waterline(x,z)+.4>y)return
    const q={x,y,z,heading}
    if(occupied(q,kind,road,war,p))return
    const s=Math.sin(heading),c=Math.cos(heading)
    let slope=0
    for(const n of [0,l-r*.63,-l+r*.63]){
      const ax=x+n*s,az=z-n*c
      if(walls.at(ax,az,r))return
      for(const sign of [-1,1]){
        const bx=ax+sign*r*c,bz=az+sign*r*s
        const height=island.height(bx,bz)
        slope=Math.max(slope,Math.abs(height-y))
        if(slope>.84||island.waterline(bx,bz)+.21>height)return
      }
    }
    let score=base-slope*5,blocked=false
    // The hull fits between trunks more easily than a descending vehicle
    // fits between crowns. Prefer open sky over the centre and both ends.
    if(walls.at(x,z,6)?.kind==='tree')score-=18
    for(const n of [-l*.6,l*.6])if(walls.at(x+n*s,z-n*c,4)?.kind==='tree')score-=8
    let risk=0
    for(const u of traffic){
      const rx=x-u.x,rz=z-u.z
      const t=Math.max(0,Math.min(u.reach,rx*u.vx+rz*u.vz))
      const cross=Math.hypot(rx-t*u.vx,rz-t*u.vz)
      const gap=r+(l-r)*Math.abs(c*u.vx+s*u.vz)+u.margin+3
      if(cross<gap)risk+=(1-cross/gap)**2
    }
    score-=Math.sqrt(risk)*(secure?21:33)
    if(score<=grade)return
    // Check enough road to pull away, and the walk from the caller to the
    // seat. Keep a fallback when a tight town only has a turning bay.
    for(let n=l+.75;n<=l+10.5;n+=1.35){
      const tx=x+n*s,tz=z-n*c
      if(walls.at(tx,tz,r)||island.height(tx,tz)<island.waterline(tx,tz)+.3){
        blocked=true
        score-=50-(n-l)
        break
      }
    }
    if(score<=grade)return
    for(let n=1.5;n<d-r;n+=.9){
      const tx=p.x+dx*n/d,tz=p.z+dz*n/d
      if(walls.at(tx,tz,.51)||island.height(tx,tz)<island.waterline(tx,tz)+.18){
        blocked=true
        score-=55
        break
      }
    }
    if(score<=grade)return
    const hidden=war.trace({x:p.x,y:p.y+1.55,z:p.z},{x,y:y+1.35,z})
    if(hidden)score-=hidden.material==='unit'?6:32
    if(score>grade){best=q;grade=score;boxed=blocked}
  }
  if(lane.distance<23){
    for(let i=0;i<15;i++){
      const q=sample(lane.road.line,lane.s+Math.ceil(i*.5)*(i%2?1:-1)*3)
      const yaw=Math.cos(q.heading-dir)<0?angle(q.heading+Math.PI):q.heading
      const half=q.width*.5,c=Math.cos(yaw),s=Math.sin(yaw)
      for(const k of [1,-1]){
        const inner=k*Math.max(.65,half-r),outer=k*(half+r),wide=k*(half+r+4.4)
        // After capture, favour a ready exit along the next stretch of road.
        test(q.x+inner*c,q.z+inner*s,yaw,secure?11:4)
        test(q.x+outer*c,q.z+outer*s,yaw,secure?8:6)
        test(q.x+wide*c,q.z+wide*s,yaw,3)
      }
      test(q.x,q.z,yaw,3)
    }
  }
  for(const d of [17,14.2,20,11.3,23.7]){
    for(let i=0;i<15;i++){
      const yaw=dir+Math.ceil(i*.5)*(i%2?1:-1)*.119
      const x=p.x+d*Math.sin(yaw),z=p.z-d*Math.cos(yaw)
      test(x,z,yaw,0)
      if(i>2)test(x,z,dir,0)
    }
  }
  // In a narrow courtyard the right approach and the right departure
  // can be at an angle to one another. Only search cross streets if needed.
  if(!best||boxed){
    for(const d of [17,13,22])for(let i=-6;i<=6;i++){
      const az=dir+i*.134,x=p.x+d*Math.sin(az),z=p.z-d*Math.cos(az)
      for(const turn of [-.57,.57,-1.13,1.13])test(x,z,dir+turn,0)
    }
  }
  return best
}

export function cargoIssue(road:Transport,p:BattlePose,side:Side,kind:Cargo){
  if(!inventory[side].includes(kind))return 'Unavailable for your faction'
  if(kind==='car'&&road.hasCar&&distSq(p,road.car)<54**2)return 'Your car is already nearby'
  return ''
}
