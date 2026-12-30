import {clamp,distSq,type XYZ,type XZ} from '../math'
import {alive,kit} from './armature'
import type {Actor} from './combat'
import type {Group} from './movement'
import type {Sectors} from './sectors'
import type {Sight} from './sight'

/** A firing step must be reachable now, without walking through the wall
 * we want to use. Ordinary travel still uses the road and detour planner. */
function reachable(land:Sectors,u:Actor,x:number,z:number,r:number){
  const n=Math.ceil(Math.hypot(x-u.x,z-u.z)/.61)
  let last=u.y
  for(let i=1;i<=n;i++){
    const a=u.x+(x-u.x)*i/n,b=u.z+(z-u.z)*i/n
    if(!land.open(a,b,r))return false
    const y=land.island.height(a,b)
    if(Math.abs(y-last)>.52)return false
    last=y
  }
  return true
}

/** Try the sheltered edges of actual nearby objects. A low stone wall
 * that can be fired over when standing beats a long trip behind a house.
 * Foliage, loose props and a teammate's body are never hard cover. */
export function shelter(land:Sectors,sight:Sight,units:Actor[],g:Group,u:Actor,threat:XYZ,now:number){
  const k=kit[u.kind],pad=k.radius+.26
  const dx=threat.x-u.x,dz=threat.z-u.z,length=Math.hypot(dx,dz)
  if(length<5||!k.duck)return false
  let best=Infinity,tries=0
  const check=(x:number,z:number)=>{
    const d=(x-u.x)**2+(z-u.z)**2
    if(d>8.5**2||d>best+15||!land.open(x,z,pad-.15))return
    for(const id of g.members){
      const f=units[id]
      if(f===u||f.squad!==g.id||!alive(f))continue
      if((x-f.x)**2+(z-f.z)**2<(f.vehicle?4.7:1.55)**2||
        f.coverUntil>now&&(x-f.coverX)**2+(z-f.coverZ)**2<1.6**2)return
    }
    const p={x,z,y:land.island.height(x,z)+k.height*.62-k.duck}
    tries++
    if(sight.clear(p,threat)||!reachable(land,u,x,z,k.radius+.04))return
    p.y+=k.up-k.height*.62+k.duck
    const cost=d-(sight.clear(p,threat)?15:0)
    if(cost<best){best=cost;u.coverX=x;u.coverZ=z}
  }
  // Prefer a quick knee at the near side of a parapet. Then fit
  // a body at each plausible shoulder of a trunk, boulder or rotated wall.
  check(u.x,u.z)
  const left=(u.x-8)>>5,right=(u.x+8)>>5,top=(u.z-8)>>5,bottom=(u.z+8)>>5
  const bins=land.obstacles.bins
  outer:for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
    const cell=bins.get(i+j*1024)
    if(!cell)continue
    for(const o of cell){
      if(best<1||tries>=6)break outer
      if(o.light||o.asset?.motion||o.top<u.y+.58||distSq(o,u)>(o.radius+8.8)**2)continue
      if(!o.hz){
        const scale=(o.hx+pad)/length
        check(o.x-dx*scale,o.z-dz*scale)
        continue
      }
      const {cos:c,sin:s,hx,hz}=o
      const x=(u.x-o.x)*c-(u.z-o.z)*s,z=(u.x-o.x)*s+(u.z-o.z)*c
      const face=(dx*c-dz*s>0?-1:1)*(hx+pad)
      const side=(dx*s+dz*c>0?-1:1)*(hz+pad)
      // Leave space for the shoulder and the final footstep at an edge.
      const wide=Math.max(0,hx-k.radius-.28),deep=Math.max(0,hz-k.radius-.28)
      const a=clamp(x,-wide,wide),b=clamp(z,-deep,deep)
      if(Math.abs(face-x)<8.6)check(o.x+face*c+b*s,o.z+b*c-face*s)
      if(Math.abs(side-z)<8.6)check(o.x+a*c+side*s,o.z+side*c-a*s)
    }
  }
  // Folds of bare ground and the edge of a bank have no collider.
  if(!Number.isFinite(best)){
    const sign=u.id%2?1:-1
    for(const n of [sign,-sign]){
      check(u.x+(n*dz*4.4-dx*1.6)/length,u.z+(-n*dx*4.4-dz*1.6)/length)
      if(Number.isFinite(best))break
    }
  }
  if(!Number.isFinite(best))return false
  const travel=Math.sqrt((u.x-u.coverX)**2+(u.z-u.coverZ)**2)
  u.coverUntil=now+travel/k.pace+1.48+u.id%4*.19
  u.stopAt=u.divertUntil=0
  return true
}

/** A straight line is cheap to verify. Use a short diagonal around a
 * corner first. Only a genuinely blocked join warrants a grid search. */
export function advance(land:Sectors,u:Actor,to:XZ,now:number){
  const x=to.x-u.x,z=to.z-u.z,d=Math.hypot(x,z),r=kit[u.kind].radius
  u.toX=to.x;u.toZ=to.z
  if(d<1.4||u.post< -now)return
  const distance=Math.min(8,d),step=distance/d
  if(reachable(land,u,u.x+x*step,u.z+z*step,r))return
  const first=u.id%2?1:-1
  for(const s of [first,-first]){
    const a=u.x+(.50*x+.56*z*s)*step,b=u.z+(.50*z-.56*x*s)*step
    if(!reachable(land,u,a,b,r+.02))continue
    u.toX=a;u.toZ=b;return
  }
  const via=land.footDetour(u,to,r)
  if(via){u.toX=via.x;u.toZ=via.z}
  u.post=-now-1.53
}
