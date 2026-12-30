import {separate} from './contact'
import type {XZ} from '../math'
import {clamp,damp,distSq,mix,sat} from '../math'
import {footHeight,separateDeck} from './deck'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {flySail} from './glide'
import type {Arsenal} from './arsenal'
import {penetration} from '../world/footprint'
import type {BattlePlayer,BattlePoint,BattlePose,BattleView,Ride,Side} from './battleTypes'
import {armour,enemy,floorRig,seatHealth,type Kit,type Orders} from './sides'
import {district,openTo} from './lines'

const normal={x:0,z:0}

/** Place the insertion behind the chosen foothold. A squad at a road
 * junction can be looking along a boundary, so simply stepping backwards
 * may start the player in a third, hostile sector. Rotate the offset
 * around the destination once. Flight and glide stay free after launch. */
export function alignEntry(front:XZ,at:XZ,side:Side,margin:number,war?:Pick<BattleView,'points'>){
  if(!war)return false
  const allowed=(q:BattlePoint)=>q.owner!==enemy(side)&&openTo(q,side)
  const source=district(war.points.filter(allowed),front)
  if(!source)return false
  const closed=war.points.filter(q=>!allowed(q))
  const dx=at.x-front.x,dz=at.z-front.z
  // The difference of squared distances is linear along the route.
  // Keeping the aircraft on our side of every hostile bisector also
  // protects the approach, including a narrow wedge between two roads.
  for(let i=0;i<128;i++){
    if(i){
      const a=((i+1)>>1)*(i%2?1:-1)*Math.PI/64,c=Math.cos(a),s=Math.sin(a)
      at.x=front.x+dx*c-dz*s;at.z=front.z+dz*c+dx*s
    }
    const r=distSq(at,source)
    if(closed.every(q=>distSq(at,q)-r>=2*margin*Math.sqrt(distSq(q,source))))return i!==0
  }
  // A full-radius circle around a very small pocket may not fit.
  at.x=source.x;at.z=source.z
  return true
}

export class Operator implements BattlePlayer {
  side:Side='human'
  kit:Kit='line'
  ride:Ride='foot'
  x=0;y=0;z=0
  vx=0;vy=0;vz=0
  /** Body angles. Aim can traverse independently in a vehicle. */
  heading=0;pitch=0;roll=0
  aimHeading=0;aimPitch=0
  airborne=false
  invulnerable=false
  hp=0
  maxHp=100
  personal=100
  protectedFor=0
  lastDamage=-100
  damagePulse=0
  damageFrom?:XZ
  crouch=0
  sprint=0
  gait=0
  lean=0
  land=0
  jumpWindow=0
  grace=0
  glide=false
  swim=false
  stride=0
  ads=0
  sailTime=0
  dive=0
  private heldJump=false
  get standing(){return this.side==='alien'?105:100}
  get living(){return this.hp>0}
  get speed(){return Math.hypot(this.vx,this.vz)}
  get eyeHeight(){
    const stance=this.side==='alien'?1.675:1.605
    return this.swim?.48:stance-.604*this.crouch
  }
  get eye(){return {x:this.x,y:this.y+this.eyeHeight,z:this.z}}
  deploy(side:Side,kit:Kit,p:BattlePose){
    this.side=side
    this.kit=kit
    this.ride='foot'
    this.hp=this.personal=this.maxHp=this.standing
    this.lastDamage=-100
    this.damageFrom=undefined
    this.damagePulse=0
    this.stop(p)
    this.grace=.1
    this.protect(3.2)
  }
  stop(p:BattlePose){
    this.x=p.x;this.y=p.y;this.z=p.z
    this.heading=this.aimHeading=p.heading
    this.vx=this.vy=this.vz=this.aimPitch=this.pitch=this.roll=0
    this.crouch=this.sprint=this.lean=this.ads=this.land=this.stride=0
    this.jumpWindow=this.grace=0
    this.glide=this.airborne=this.swim=this.heldJump=false
    this.sailTime=this.dive=0
  }
  protect(time:number){
    this.protectedFor=time
    this.invulnerable=time>0
  }
  board(ride:Exclude<Ride,'foot'>,pose:BattlePose,hp=seatHealth[ride]){
    this.personal=this.hp
    this.stop(pose)
    this.ride=ride
    this.maxHp=seatHealth[ride]
    this.hp=clamp(hp,1,this.maxHp)
  }
  dismount(p:BattlePose,glide:boolean){
    this.stop(p)
    this.ride='foot'
    this.hp=this.personal
    this.maxHp=this.standing
    this.glide=this.airborne=glide
    this.protect(glide?1.5:.6)
  }
  /** A drop is tied to an existing foothold. Neutral input glides onto
   * the approach. Steering or braking trades reach for placement. */
  drop(island:Island,heading:number,war?:Pick<BattleView,'points'>){
    const at={x:this.x-Math.sin(heading)*119,z:this.z+Math.cos(heading)*119}
    if(alignEntry(this,at,this.side,6,war))heading=Math.atan2(this.x-at.x,at.z-this.z)
    this.x=at.x;this.z=at.z
    this.y=Math.max(this.y,footHeight(island,this),island.waterline(this.x,this.z))+136
    this.vx=Math.sin(heading)*9;this.vz=-Math.cos(heading)*9;this.vy=-4
    this.heading=this.aimHeading=heading;this.aimPitch=-.46
    this.glide=this.airborne=true
    this.grace=0
  }
  registerDamage(time:number,n:number,from?:XZ){
    if(n<=0)return
    this.lastDamage=time
    this.damageFrom=from?{x:from.x,z:from.z}:undefined
    this.damagePulse=clamp(this.damagePulse+.35+n/this.maxHp,0,1)
  }
  hurt(time:number,n:number){
    if(n<=0||this.invulnerable||this.hp<=0)return
    this.registerDamage(time,n)
    this.hp=Math.max(0,this.hp-n)
  }
  vitals(time:number,dt:number){
    if(!this.living)return
    if(this.protectedFor>0)this.protect(Math.max(0,this.protectedFor-dt))
    this.damagePulse=Math.max(0,this.damagePulse-dt*1.6)
    if(this.ride==='foot'&&time-this.lastDamage>5.3)this.hp=Math.min(this.maxHp,this.hp+22*dt)
  }
  /** Independent height, ground grace, buffered jump, short land compression. */
  walk(a:Orders,dt:number,island:Island,walls:Obstacles,war:BattleView,weapons:Arsenal){
    weapons.steer(this,a,dt)
    const sprint=a.sprint&&a.forward>.1&&!a.aim&&!a.fire&&!a.crouch&&!this.swim&&!this.glide
    this.sprint=damp(this.sprint,Number(sprint),sprint?10:17,dt)
    this.crouch=damp(this.crouch,Number(a.crouch&&!this.airborne&&!this.swim),14,dt)
    const alien=this.side==='alien'
    const sprintK=alien?9.8:8.45
    const prev=footHeight(island,this)
    const s=Math.sin(this.heading),c=Math.cos(this.heading)
    if(this.glide){
      this.sailTime+=dt
      flySail(this,a,s,c,island.wind,war.time,dt,this.y-Math.max(prev,island.waterline(this.x,this.z)))
    }else{
      const f=a.forward*(a.forward>=0?1:.75),r=a.side*.914
      const pace=(this.swim?3.5:mix(alien?5.95:5.54,sprintK,this.sprint))*
        (1-this.crouch*.48)*(1-this.ads*.38)
      const speed=pace/Math.max(1,Math.hypot(f,r))
      const response=this.airborne?3.55:a.forward||a.side?16:21
      this.vx=damp(this.vx,(f*s+r*c)*speed,response,dt)
      this.vz=damp(this.vz,(r*s-f*c)*speed,response,dt)
    }
    this.lean=damp(this.lean,(this.vx*c+this.vz*s)*.14,10,dt)
    if(a.jump&&!this.heldJump)this.jumpWindow=.125
    this.heldJump=a.jump
    if(this.jumpWindow>0&&this.grace>0&&!this.swim){
      this.vy=alien?6.6:5.85
      this.airborne=true
      this.jumpWindow=this.grace=0
    }
    this.jumpWindow=Math.max(0,this.jumpWindow-dt)
    this.grace=Math.max(0,this.grace-dt)
    const x=this.x,z=this.z
    this.x+=this.vx*dt;this.z+=this.vz*dt
    // A cliff cannot act as a staircase. Remove the uphill component
    // of the attempted motion while leaving the contour traversable.
    const next=footHeight(island,this)
    if(next-prev>.92*Math.hypot(this.x-x,this.z-z)+.002&&next>this.y-.015){
      const gx=island.height(x+.17,z)-island.height(x-.17,z)
      const gz=island.height(x,z+.17)-island.height(x,z-.17)
      const climb=Math.max(0,(gx*this.vx+gz*this.vz)/(gx*gx+gz*gz+1e-6))
      this.vx-=gx*climb;this.vz-=gz*climb
      this.x=x+dt*this.vx;this.z=z+dt*this.vz
    }
    separate(this,walls,.315,this.eyeHeight+.15,.23)
    for(const u of war.units){
      if(!u.vehicle||u.hp<=0||u.state==='mounted'||distSq(u,this)>30||this.y>u.y+2.7||this.y<u.y-2||!armour(u.kind))continue
      const b=floorRig[u.kind]
      const a={x:u.x,z:u.z,hx:b.width*.5,hz:b.length*.5,cos:Math.cos(u.heading),sin:-Math.sin(u.heading)}
      const n=penetration(a,this.x,this.z,.34,normal)
      if(n){this.x+=normal.x*n;this.z+=normal.z*n}
    }
    separateDeck(this,x,z)
    const floor=footHeight(island,this),water=island.waterline(this.x,this.z)
    this.swim=floor<water-.93&&this.y<water+.16
    this.land=damp(this.land,0,11,dt)
    if(this.swim){
      this.y=water-.2;this.vy=0
      this.glide=this.airborne=false
    }else{
      const threshold=this.airborne?0:.32
      if(!this.glide)this.vy-=14.9*dt
      this.y+=this.vy*dt
      if(this.y<=floor+threshold&&this.vy<=0){
        if(this.airborne){
          this.land=sat((-this.vy-2)/9)
          if(!this.glide&&this.vy<-12.7)this.hurt(war.time,(-this.vy-12.7)*10)
        }
        this.grace=.102;this.y=floor;this.vy=0
        this.glide=this.airborne=false
      }else this.airborne=true
    }
    const stride=this.airborne?0:this.speed
    this.stride=damp(this.stride,sat(stride*.2),13,dt)
    this.gait+=stride*dt*3.48
  }
}
