import {angle,clamp,distSq,TAU,type XZ} from '../math'
import {sample,project,type RouteSample} from '../race/line'
import type {BattlePlayer,BattleSquad,Side} from './battleTypes'
import {alive,kit} from './armature'
import type {Actor} from './combat'
import type {Sectors} from './sectors'

export interface Group extends BattleSquad {
  from:number;previous:number;mobile:boolean;transport:number;readyAt:number;boardAt:number
  reconsider:number;arrived:number;escort:boolean
}
export const turn=(from:number,to:number,limit:number)=>from+clamp(angle(to-from),-limit,limit)
export const bearing=(from:XZ,to:XZ)=>Math.atan2(to.x-from.x,from.z-to.z)

/** The player's unoccupied car has a road footprint but no AI crew. */
export interface ParkedCar extends XZ {
  kind:'car';state:'parked';vehicle:true;side:Side
  heading:number;radius:number;length:number;pace:number
}
type Body=Actor|ParkedCar
type Obstruction=Body|BattlePlayer
const size=(a:Obstruction)=>{
  if('kind' in a)return a.kind==='car'?a:kit[a.kind]
  const k=a.ride
  return kit[k==='tank'||k==='skimmer'?k:k==='car'||k==='aa'?'aa':'rifle']
}
const stopped=(a:Obstruction)=>!('kind' in a)||a.state==='parked'
const solid=(a:Body)=>a.kind==='car'||alive(a)

function overlap(u:Actor,x:number,z:number,h:number,b:Body|BattlePlayer){
  const dx=b.x-x,dz=b.z-z
  if(dx*dx+dz*dz>106)return false
  const p=kit[u.kind]
  const kind='kind' in b?b.kind:b.ride
  if(kind==='jet'||kind==='fighter')return false
  const q=size(b)
  const r=p.radius+.08
  if(!p.length&&!q.length)return dx*dx+dz*dz<(r+q.radius)**2
  const ax=Math.cos(h),az=Math.sin(h),bx=Math.cos(b.heading),bz=Math.sin(b.heading)
  if(!p.length)return Math.abs(dx*bx+dz*bz)<q.radius+r&&Math.abs(dx*bz-dz*bx)<q.length*.5+r
  if(!q.length)return Math.abs(dx*ax+dz*az)<r+q.radius&&Math.abs(dx*az-dz*ax)<p.length*.5+q.radius
  const c=Math.abs(ax*bx+az*bz),s=Math.abs(az*bx-ax*bz)
  return Math.abs(dx*ax+dz*az)<r+c*q.radius+s*q.length*.5&&
    Math.abs(dx*az-dz*ax)<p.length*.5+s*q.radius+c*q.length*.5&&
    Math.abs(dx*bx+dz*bz)<q.radius+c*r+s*p.length*.5&&
    Math.abs(dx*bz-dz*bx)<q.length*.5+s*r+c*p.length*.5
}

/** Navigation tests against live bodies as well as solid world geometry.
 * Leave a way out if the player has driven into an already occupied space. */
export function occupied(all:Body[],player:BattlePlayer|undefined,u:Actor,x:number,z:number,h:number){
  for(const a of all){
    if(a===u||Math.abs(x-a.x)>10.5||Math.abs(z-a.z)>10.5||!solid(a))continue
    if(overlap(u,x,z,h,a)&&(!overlap(u,u.x,u.z,u.heading,a)||
        (x-a.x)**2+(z-a.z)**2<=distSq(u,a)))return true
  }
  return !!player&&player.hp>0&&!player.airborne&&Math.abs(player.y-u.y)<4&&
    overlap(u,x,z,h,player)&&(x-player.x)**2+(z-player.z)**2<distSq(player,u)
}

export function approach(path:RouteSample[],u:Actor,range:number,offset=1.9){
  const snap=project(path,u.x,u.z,u.routeS,35)
  u.routeS=snap.s
  const goal=sample(path,snap.s+range,offset)
  // On the inside of a hairpin the next offset sample can fold back
  // under the hull. Aim beyond the bend instead of spinning on the spot.
  return u.vehicle&&distSq(goal,u)<2**2?sample(path,goal.s+5,offset):goal
}

/** A vehicle can be abandoned at any angle across the road. */
function parkedSpan(a:Obstruction,heading:number){
  const k=size(a),yaw=a.heading-heading
  return k.length?Math.abs(Math.cos(yaw))*k.radius+Math.abs(Math.sin(yaw))*k.length*.5:k.radius
}

/** Two hulls on their usual 1.9 m offsets can meet track to track.
 * Ease right while they pass, choosing only a driveable shoulder.
 * Keep the offset until the rear of the other hull has gone by. */
function meet(land:Sectors,u:Actor,path:RouteSample[],along:number){
  const end=u.routeS+Math.min(along+10,31)
  for(const lane of [2.57,2.18]){
    let open=true
    for(let s=u.routeS+2;s<=end;s+=2){
      const q=sample(path,s,lane)
      if(!land.fits(q,u.kind,q.heading,.06)){open=false;break}
    }
    if(open){u.divertX=lane;u.divertZ=end;return}
  }
}

/** Find enough clearance beside a stationary hull to get past it. Never
 * reserve space through a shoulder wall or an approaching column. */
function pass(land:Sectors,all:Body[],player:BattlePlayer|undefined,u:Actor,
    a:Obstruction,path:RouteSample[],time:number){
  const p=project(path,a.x,a.z,u.routeS,35)
  const parked=stopped(a)
  // A parked hull at the tip of a hairpin can fill both lane offsets.
  // Take the inside of that junction only with a clear line to the exit.
  const exit=sample(path,p.s+19,1.9)
  if(parked&&Math.cos(exit.heading-u.heading)<-.24){
    const h=bearing(u,exit),n=Math.ceil(Math.sqrt(distSq(u,exit)))
    let clear=n>4&&n<=26
    for(let i=0;clear&&i<=n;i++){
      const q={x:u.x+(exit.x-u.x)*i/n,z:u.z+(exit.z-u.z)*i/n}
      clear=land.fits(q,u.kind,h,.08)&&!occupied(all,player,u,q.x,q.z,h)
    }
    if(clear){u.post=time+8;u.toX=exit.x;u.toZ=exit.z;return}
  }
  const span=parked?parkedSpan(a,p.heading):size(a).radius
  const width=kit[u.kind].radius+span+.97
  for(const lane of [p.offset-width,p.offset+width,p.offset-width-1.6,p.offset+width+1.6]){
    let clear=true
    for(let d=-10;d<=12;d+=2){
      const q=sample(path,p.s+d,lane)
      if(!land.fits(q,u.kind,q.heading,.08)||occupied(all,player,u,q.x,q.z,q.heading)){clear=false;break}
    }
    if(!clear)continue
    u.divertX=lane;u.divertZ=p.s+12
    // On a clear approach there is already room to move out. Reverse
    // only when the hull had to stop close behind the obstruction.
    u.divertUntil=time+(parked?clamp((20-p.s+u.routeS)/3,0,3.4):3.4)
    break
  }
}

/** The hull steers toward a lookahead on the real road, independently
 * from the turret. Reducing the lookahead lets a column handle town turns
 * without following a smoothed chord across houses. */
export function roll(land:Sectors,all:Body[],player:BattlePlayer|undefined,u:Actor,
    path:RouteSample[],time:number,dt:number,halt:boolean){
  const k=kit[u.kind],end=path.at(-1)!.s
  const stop=end-12-(u.id%3)*10
  if(u.divertUntil>time&&!halt){
    // Leave room for another turn when the hull is boxed into a wall.
    const reverse=Math.min(3.2,(u.divertUntil-time)*7)*dt
    const x=u.x-Math.sin(u.heading)*reverse,z=u.z+Math.cos(u.heading)*reverse
    const clear=land.open(x,z,k.radius,u.heading,k.length*.5)
    if(clear&&!occupied(all,player,u,x,z,u.heading)){
      u.x=x;u.z=z;u.pace=0;return
    }
    // At a junction the yielding hull can be pinned by its own column.
    // Pass the same retreat deadline back to a slow tail vehicle. Each
    // driver still checks the road, other vehicles and the player.
    if(clear&&u.stopAt>u.divertUntil)for(const a of all){
      if(a===u||a.kind==='car'||!a.vehicle||a.side!==u.side||!solid(a)||a.state==='parked'||
          a.target!==-2||a.pace>3||Math.cos(a.heading-u.heading)<.79||!overlap(u,x,z,u.heading,a))continue
      if((a.x-u.x)*Math.sin(u.heading)-(a.z-u.z)*Math.cos(u.heading)>=0)continue
      a.divertUntil=Math.max(a.divertUntil,u.divertUntil)
      a.stopAt=Math.max(a.stopAt,u.stopAt+.6)
      u.pace=0;return
    }
    u.divertUntil=u.stopAt=0
  }
  if(u.stopAt>time)return
  if(u.divertX&&u.routeS>=u.divertZ)u.divertX=0
  const goal=approach(path,u,clamp(5+u.pace*.45,5,16),u.divertX||1.9)
  const left=stop-u.routeS
  const ahead=sample(path,u.routeS+Math.max(14,u.pace*1.35))
  const curve=Math.abs(angle(ahead.heading-goal.heading))
  if(u.post>time&&(u.x-u.toX)**2+(u.z-u.toZ)**2<4**2)u.post=0
  const crossing=u.post>time
  const h=crossing?Math.atan2(u.toX-u.x,u.z-u.toZ):bearing(u,goal),delta=Math.abs(angle(h-u.heading))
  const rush=left>110?1:clamp(.24+left/160,.22,1)
  const limit=(u.divertX||crossing?8:k.pace)*rush/(1+(crossing?0:curve*1.82)+delta*delta*3.2)
  // Leave the lead hull enough space to pivot into a new street. Contact
  // with a following vehicle can otherwise lock both ends of a column.
  let room=left,front:Obstruction|undefined
  const forward=Math.sin(u.heading),right=Math.cos(u.heading)
  if(!u.divertX&&!crossing)for(const a of all){
    if(!a.vehicle||a===u||!solid(a))continue
    const seek=a.state==='parked'?66:49
    if(Math.abs(a.x-u.x)>seek||Math.abs(a.z-u.z)>seek)continue
    const x=a.x-u.x,z=a.z-u.z,along=x*forward-z*right
    if(along<0)continue
    const across=Math.abs(x*right+z*forward)
    if(a.state==='parked'){
      if(across>k.radius+parkedSpan(a,u.heading))continue
    }else{
      const alignment=Math.cos(a.heading-u.heading)
      if(!halt&&!u.divertX&&alignment<-.86&&along<38&&across<5.2)meet(land,u,path,along)
      if(across>3.72||alignment<.79)continue
    }
    const gap=along-(a.state==='parked'?10.5:1.6)-(k.length+size(a).length)*.5+a.pace*a.pace/16
    if(gap<room){room=gap;front=a}
  }
  // The occupied player seat is separate from the AI and parked bodies.
  // Leave room to pass a stopped driver or a soldier holding the road.
  if(!halt&&!u.divertX&&!crossing&&player&&player.hp>0&&!player.airborne&&
      player.ride!=='jet'&&player.ride!=='fighter'&&distSq(player,u)<66**2){
    const x=player.x-u.x,z=player.z-u.z,along=x*forward-z*right
    const across=Math.abs(x*right+z*forward)
    if(along>0&&across<7){
      if(Math.hypot(player.vx??0,player.vz??0)<1.6){
        const gap=along-10.5-(k.length+size(player).length)*.5
        if(gap<room&&across<k.radius+parkedSpan(player,u.heading)+.25){room=gap;front=player}
      }else if(along<38&&across<5.2&&size(player).length&&Math.cos(player.heading-u.heading)<-.86){
        meet(land,u,path,along)
      }
    }
  }
  const target=halt||room<.85||delta>1.3?0:Math.min(limit,Math.sqrt(room*12))
  u.pace+=clamp(target-u.pace,-dt*9,dt*4.85)
  if(u.pace<.01&&target===0&&delta<1.3){
    u.pace=0
    u.blocked=halt||left<18?0:u.blocked+dt
    if(front&&u.blocked>(stopped(front)?.46:2.65)){
      pass(land,all,player,u,front,path,time)
      u.blocked=0
    }
    return
  }
  const heading=turn(u.heading,h,dt*(1.3-.58*clamp(u.pace/14,0,1)))
  const n=Math.max(1,Math.ceil(u.pace*dt/1.1))
  const step=u.pace*dt/n
  for(let i=0;i<n;i++){
    const x=u.x+Math.sin(heading)*step,z=u.z-Math.cos(heading)*step
    if(!land.open(x,z,k.radius,heading,k.length*.5)||occupied(all,player,u,x,z,heading)){
      // A turning tail sweeps out more room than a straight track.
      // Inch clear before trying the turn again when another hull is close.
      const offset=dt*1.35,x0=u.x+forward*offset,z0=u.z-right*offset
      const backedIn=!land.open(u.x-forward*.5,u.z+right*.5,k.radius,u.heading,k.length*.5)
      const straight=land.open(x0,z0,k.radius,u.heading,k.length*.5)
      if((delta<.82||backedIn)&&straight&&!occupied(all,player,u,x0,z0,u.heading)){
        u.x=x0;u.z=z0;u.blocked=0;u.pace=1.35;return
      }
      u.pace=0;u.blocked+=dt
      // When both ends touch a wall, steering toward the road can swing
      // the rear into it. Unwind a little to free the tail before driving.
      if(backedIn&&!straight&&!halt&&left>.85&&delta>.01&&u.blocked>.2){
        const pivot=u.heading-Math.sign(angle(h-u.heading))*Math.min(.13,dt*1.16)
        if(land.fits(u,u.kind,pivot)&&!occupied(all,player,u,u.x,u.z,pivot)){
          u.heading=pivot;u.blocked=0;return
        }
      }
      if(u.blocked>1.76&&left>.85&&!halt){
        // Near a town stop give the departing column room to turn. Two
        // short reverse manoeuvres alone can loop at a narrow junction.
        // On hairpins the two approaches can point almost the same way.
        // Break a symmetric reverse/retry loop with stable right of way.
        const yielding=all.some(a=>a!==u&&a.vehicle&&a.side===u.side&&solid(a)&&
          distSq(a,u)<10**2&&(left<10?Math.cos(a.heading-u.heading)<.35:
            a.state!=='parked'&&a.id<u.id&&Math.cos(a.heading-u.heading)<.79))
        u.divertUntil=time+(yielding?3.7:1.65)+u.id%3*.38
        u.stopAt=yielding?u.divertUntil+3:0
        u.blocked=0
      }
      return
    }
    u.x=x;u.z=z;u.heading=heading;u.blocked=0
  }
}

/** Short local detours remember a side for long enough to get round a
 * rock, wall or parked vehicle. Avoid jitter from swapping every frame. */
export function walk(land:Sectors,all:Body[],player:BattlePlayer|undefined,u:Actor,time:number,dt:number,sprint=0,committed=false){
  const k=kit[u.kind],r=k.radius
  const x=u.toX-u.x,z=u.toZ-u.z,d=Math.sqrt(x*x+z*z)
  const speed=clamp(sprint,k.pace,k.pace*1.52)
  // Reach the checked shelter point before braking. Even one metre
  // short can leave the soldier standing clear of a wall's corner.
  const shelter=u.coverUntil>time
  const moving=Math.min(speed,d*(shelter?4.65:2.35))
  const pace=moving*(1-.46*u.crouch)*(!shelter&&!committed&&u.target!==-2&&d<9?.52:1)
  u.pace+=clamp(pace-u.pace,-dt*14,dt*10)
  if(d<.22||u.pace<.005){u.pace=0;return}
  const divert=u.divertUntil>time
  const h=divert?Math.atan2(u.divertX,-u.divertZ):Math.atan2(x,-z)
  const step=Math.min(d,u.pace*dt)
  const parity=u.id%2?1:-1
  // Very narrow alleys can sit entirely between two ordinary probes.
  // Only spend the extra angle tests once a walker is actually trapped.
  const rays=u.blocked>.2?72:12
  for(let i=0;i<rays;i++){
    const side=parity*(i%2?1:-1)
    const a=h+side*((i+1)>>1)*TAU/rays
    const sx=Math.sin(a),sz=-Math.cos(a),px=u.x+sx*step,pz=u.z+sz*step
    if(!land.open(px,pz,r)||occupied(all,player,u,px,pz,u.heading))continue
    // A distant sprint can cover a metre per simulation step. Check
    // the middle too, especially across a thin gate or a building corner.
    if(step>.5&&!land.open((u.x+px)*.5,(u.z+pz)*.5,r))continue
    if(i>0){
      const look=Math.max(step,.92-u.blocked)
      if(!land.open(u.x+sx*look,u.z+sz*look,r))continue
      u.divertX=sx;u.divertZ=sz;u.divertUntil=time+.26+u.id%5*.08
    }
    if(Math.abs(land.island.height(px,pz)-u.y)>step*.86+.04)continue
    u.x=px;u.z=pz;u.blocked=0
    return
  }
  u.blocked+=dt
  u.divertUntil=0
  if(u.blocked>1.6)u.stopAt=0
}
