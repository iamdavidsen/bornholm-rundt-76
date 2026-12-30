import {angle,clamp,damp,distSq,mix,sat,type XZ} from '../math'
import {Car,SPECS,type DriveInput} from '../drive/physics'
import {sample} from '../race/line'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {penetration} from '../world/footprint'
import type {BattleExtra,BattlePose,BattleUnit,BattleView,Ride,Side,VehicleKind} from './battleTypes'
import {Operator} from './operator'
import {separate} from './contact'
import {armour,floorRig,seatHealth,type Orders} from './sides'

const stop:DriveInput={steer:0,throttle:0,brake:0,handbrake:1}
const carId=11000
const normal={x:0,z:0}
const boardingReach=3.1
function hullDistance(p:XZ,u:BattlePose,width:number,length:number){
  const x=p.x-u.x,z=p.z-u.z,c=Math.cos(u.heading),s=Math.sin(u.heading)
  return Math.hypot(Math.max(0,Math.abs(x*c+z*s)-width*.5),Math.max(0,Math.abs(x*s-z*c)-length*.5))
}
const nose=(p:BattlePose,right:number,ahead:number)=>({
  x:p.x+Math.cos(p.heading)*right+Math.sin(p.heading)*ahead,
  z:p.z+Math.sin(p.heading)*right-Math.cos(p.heading)*ahead
})
const mass={tank:12400,aa:8500,skimmer:5250}
const speed={tank:24,aa:28,skimmer:34}
const axis=(heading:number,forward:number)=>({x:Math.sin(heading)*forward,z:-Math.cos(heading)*forward})
const bumper=(kind:VehicleKind)=>{
  const rig=floorRig[kind]
  return new Car('pickup',{...SPECS.pickup,mass:mass[kind],length:rig.length,width:rig.width})
}
export interface Seat extends BattlePose {id:number;kind:Ride}

export class Transport {
  private hitTimes=new Map<number,number>()
  private armoured={tank:bumper('tank'),aa:bumper('aa'),skimmer:bumper('skimmer')}
  private turn=0
  private traverse=0
  private elevation=0
  private parkedHp=0
  private parkTimer=0
  private driver:Pick<DriveInput,'steerResponse'|'cornerHelp'|'stability'>={}
  private immersion=0
  private centreTime=0
  private hullFollow=1
  parked:BattleExtra
  power=0
  turbo=1
  boosted=false
  lamps=false
  carAngle=0
  carPitch=0
  constructor(readonly island:Island,readonly roads:Network,readonly walls:Obstacles,readonly car:Car){
    this.parked={
      id:carId,side:'human',x:0,y:0,z:0,epoch:0,radius:1.55,
      hit:power=>{
        if(this.parkedHp<=0)return false
        this.parkedHp-=power
        if(this.parkedHp<=0)this.parked.radius=0
        return this.parkedHp<=0
      }
    }
  }
  get hasCar(){return this.parkedHp>0}
  get water(){return this.immersion}
  assists(settings:typeof this.driver){this.driver=settings}
  private footprint(p:BattlePose,l:number,r:number){
    const s=Math.sin(p.heading),c=Math.cos(p.heading)
    for(let i=-1;i<=1;i++){
      const n=(l*.5-r)*i
      const x=p.x+s*n,z=p.z-c*n
      if(this.walls.at(x,z,r)||this.island.height(x,z)<=this.island.waterline(x,z)+.2)return false
    }
    return true
  }
  /** Prefer an unoccupied road bay, with a radial fallback for a field.
   * Check both ends of a long vehicle and leave room to drive out. */
  bay(war:BattleView,where:BattlePose,kind:VehicleKind|'car',side:Side,beside=false,path?:XZ){
    const rig=kind==='car'?this.car.spec:floorRig[kind]
    const len=rig.length,r=rig.width*.51
    const spare=beside&&kind==='car'
    const lane=this.roads.nearest(where.x,where.z)
    const route=path?Math.atan2(path.x-where.x,where.z-path.z):0
    // A clear patch at the wheels can still leave the camera in a
    // canopy and the barrel facing a birch. Look along the exit lane and
    // over the rear deck. A spare seat for infantry should be reachable
    // but off the direct line between the player and the objective.
    const hostiles=war.units.filter(u=>u.hp>0&&u.side!==side&&u.state!=='parked'&&u.state!=='aboard')
    const minimum=Math.min(27,...hostiles.map(u=>Math.sqrt(distSq(u,where))))
    let top=-Infinity,best:BattlePose|undefined
    const check=(x:number,z:number,heading:number,isRoad=false)=>{
      const distance=Math.hypot(x-where.x,z-where.z)
      if(beside&&distance<len*.46+.9)return
      const y=this.island.height(x,z)
      const close=Math.abs(angle(heading-where.heading))>Math.PI*.5?angle(heading+Math.PI):heading
      if(path){
        // Leave the walk to the flight stand clear. A tank parked at
        // an angle can still jut across the path with one corner.
        const along=(x-where.x)*Math.sin(route)-(z-where.z)*Math.cos(route)
        const across=(x-where.x)*Math.cos(route)+(z-where.z)*Math.sin(route)
        const extent=len*.5*Math.abs(Math.sin(close-route))+r*Math.abs(Math.cos(close-route))
        if(along>0&&Math.abs(across)<extent+.85)return
      }
      const at={x,z,y,heading:close}
      const angleCost=Math.abs(angle(close-where.heading))
      if(isRoad&&distance>(beside?17:39))return
      const relative=(x-where.x)*Math.sin(where.heading)-(z-where.z)*Math.cos(where.heading)
      const across=Math.abs((x-where.x)*Math.cos(where.heading)+(z-where.z)*Math.sin(where.heading))
      const blockPlayer=beside&&relative>0&&across<r+1.79
      // Test the whole rotated body against the first stride and firing
      // lane. Leave an unobstructed shoulder even in a tight road bay.
      if(spare&&relative>-(len*.5+.7)&&across<r*Math.cos(angleCost)+len*.5*Math.sin(angleCost)+1.55)return
      const cost=beside?Math.abs(distance-5)+(blockPlayer?16:0):
        .36*distance+Math.max(0,distance-24)*.56+Math.max(0,relative-9)*.74
      const reachable=spare&&distance<8&&Math.abs(where.y-y)<2.6&&hullDistance(where,at,rig.width,len)<boardingReach-.06
      const rank=(isRoad?(beside?3.9:15):0)-cost-angleCost*2.7+(reachable?14:0)
      if(rank<=top||!this.footprint(at,len,r))return
      if(this.hasCar&&kind!=='car'&&distSq(this.car,at)<(len*.5+2.55)**2)return
      let penalty=0
      if(reachable){
        const hit=war.trace({x:where.x,y:where.y+1.6,z:where.z},{x,y:y+1,z})
        if(hit&&hit.target!==carId)penalty+=14
      }
      for(const u of war.units){
        if(u.hp<=0||u.state==='aboard'||u.state==='mounted')continue
        const d=distSq(u,at)
        if(d<(len*.5+(u.vehicle?4.7:1.15))**2)return
        if(beside)continue
        if(u.side!==side&&u.state!=='parked'&&d<minimum**2)penalty+=28+(minimum-Math.sqrt(d))*2
        if(d>18**2)continue
        const cross=Math.abs((u.x-x)*Math.cos(close)+(u.z-z)*Math.sin(close))
        const lead=(u.x-x)*Math.sin(close)-(u.z-z)*Math.cos(close)
        // The hull can fit even when a squadmate would be framed in
        // the sight on the first trigger pull. Keep a clear departure
        // lane, allowing for the initial turret traverse and a short run.
        if(u.vehicle){
          if(cross<r+1.97&&lead>-8)penalty+=lead>0?13:5
        }else if(u.side===side&&lead>0&&lead<14&&cross<r+.51+lead*.14){
          penalty+=cross<1.38+lead*.11?14:3.1
        }
      }
      if(!beside){
        for(let l=-8;l<=19;l+=3){
          const q=nose(at,0,l)
          const block=this.walls.at(q.x,q.z,Math.max(2.26,r+.64))
          if(block&&block.top>y+(l<0?2.45:.66))penalty+=(l<0?6:l>12?3.5:7)
          else if(l>2&&this.island.height(q.x,q.z)<=this.island.waterline(q.x,q.z)+.21)penalty+=18
        }
      }
      const forward=nose(at,0,len*.5+3.4)
      const block=this.walls.at(forward.x,forward.z,r)
      const score=rank-penalty-Math.abs(y-this.island.height(forward.x,forward.z))*2-(block?13:0)
      if(score>top){top=score;best=at}
    }
    // Sample both doors before the road grid. The driver can board at
    // once, and the car is already pointed down the approach.
    if(spare)for(const ahead of [1.8,0,-1.8])for(const side of [-1,1]){
      const q=nose(where,side*(r+2.65),ahead)
      check(q.x,q.z,where.heading)
    }
    for(let i=0;i<32;i++){
      const q=sample(lane.road.line,lane.s+Math.ceil(i*.5)*(i%2?1:-1)*3)
      check(q.x,q.z,q.heading,true)
      for(const sign of [-1,1]){
        const shift=sign*Math.max(.7,lane.road.width*.5-r-.3)
        check(q.x+Math.cos(q.heading)*shift,q.z+Math.sin(q.heading)*shift,q.heading,true)
      }
    }
    for(let i=0;i<90;i++){
      const a=i*2.399963+where.heading
      const d=(beside?4:0)+Math.floor(i/9)*3.2
      check(where.x+Math.sin(a)*d,where.z-Math.cos(a)*d,where.heading)
    }
    // A wall or another crew may occupy both door positions. Try a
    // reachable corner of the car before sending the player up the road.
    if(spare&&top<9)for(const ahead of [0,3.55,-3.55])for(const offset of [2.2,-2.2,2.9,-2.9]){
      const q=nose(where,Math.sign(offset)*r+offset,ahead)
      check(q.x,q.z,where.heading)
    }
    return best
  }
  park(pose:BattlePose,side:Side){
    this.car.reset(pose.x,pose.z,pose.heading,this.island.ground)
    this.parkedHp=seatHealth.car
    this.parkTimer=0
    this.parked.side=side
    this.parked.epoch=(this.parked.epoch??0)+1
    this.parkPose()
  }
  private parkPose(){
    const a=this.parked,c=this.car
    a.x=c.x;a.y=c.y+.87;a.z=c.z
    a.radius=1.55
    const box=a.box??={width:c.spec.width,length:c.spec.length,height:1.34,heading:c.heading,pitch:c.pitch,roll:c.roll}
    box.heading=c.heading;box.pitch=c.pitch;box.roll=c.roll
    a.vx=c.vx;a.vy=c.vy;a.vz=c.vz
  }
  coasting(dt:number){
    if(!this.hasCar)return
    if(this.parkTimer>0||this.car.speed>.24){
      this.parkTimer-=dt
      this.car.step(stop,this.island.ground,dt)
      this.walls.solve(this.car)
      this.parkPose()
      if(this.car.y<this.island.waterline(this.car.x,this.car.z)-.8)this.parkedHp=0
    }
  }
  private mountReady(p:Operator){
    this.traverse=p.aimHeading;this.elevation=p.aimPitch
    this.hitTimes.clear()
    this.turn=this.immersion=this.carAngle=this.carPitch=this.centreTime=0
    // A fresh hull can be driven with just WASD. Keep a gun inherited
    // from a squad member on its existing bearing until the driver moves.
    const sighted=armour(p.ride)&&(Math.abs(angle(p.aimHeading-p.heading))>.25||Math.abs(p.aimPitch)>.1)
    this.hullFollow=sighted?0:1
    if(sighted)this.centreTime=1.5
    this.boosted=false;this.turbo=1;this.power=0
  }
  boardCar(p:Operator){
    p.board('car',this.car,this.parkedHp)
    this.parkedHp=0
    this.mountReady(p)
    this.pose(p)
  }
  mount(p:Operator,war:BattleView,id:number){
    if(id===carId&&this.hasCar){this.boardCar(p);return true}
    const u=war.units[id]
    if(!u||!armour(u.kind)||!war.mount(id))return false
    p.board(u.kind,u,u.hp)
    p.vx=u.vx;p.vy=u.vy;p.vz=u.vz;p.pitch=u.pitch;p.roll=u.roll
    p.aimHeading=u.aimHeading;p.aimPitch=u.aimPitch
    this.mountReady(p)
    return true
  }
  release(p:Operator,war:BattleView){
    if(p.ride==='car'){
      this.parkedHp=p.hp
      this.parkTimer=1.6
      this.parked.side=p.side
      this.parked.epoch=(this.parked.epoch??0)+1
      this.parkPose()
    }else if(armour(p.ride))war.leave(p)
    this.immersion=this.power=0
  }
  separateCar(p:Operator){
    const c=this.car
    if(!this.hasCar||distSq(c,p)>18||p.y>c.y+1.43||p.y<c.y-1.6)return
    const depth=penetration({x:c.x,z:c.z,hx:c.spec.width*.5,hz:c.spec.length*.5,
      cos:Math.cos(c.heading),sin:-Math.sin(c.heading)},p.x,p.z,.335,normal)
    if(!depth)return
    p.x+=normal.x*(depth+.001);p.z+=normal.z*(depth+.001)
    const v=Math.min(0,p.vx*normal.x+p.vz*normal.z)
    p.vx-=normal.x*v;p.vz-=normal.z*v
    separate(p,this.walls,.315,p.eyeHeight+.15,.23)
  }
  closest(p:Operator,war:BattleView){
    let best=Infinity,seat:Seat|undefined
    const test=(u:BattlePose,id:number,kind:VehicleKind|'car')=>{
      const rig=kind==='car'?this.car.spec:floorRig[kind]
      if(distSq(p,u)>64||Math.abs(p.y-u.y)>2.7)return
      const margin=hullDistance(p,u,rig.width,rig.length)
      const score=margin-.6*Math.cos(angle(p.aimHeading-Math.atan2(u.x-p.x,p.z-u.z)))
      if(margin>boardingReach||score>=best)return
      const hit=war.trace(p.eye,{x:u.x,y:u.y+1,z:u.z})
      if(hit&&hit.target!==id)return
      best=score;seat={id,x:u.x,y:u.y,z:u.z,heading:u.heading,kind}
    }
    if(this.hasCar)test(this.car,carId,'car')
    for(const u of war.units){
      if(u.hp<=0||!u.vehicle||u.state==='mounted'||!armour(u.kind))continue
      if(u.side!==p.side&&u.state!=='parked')continue
      test(u,u.id,u.kind)
    }
    return seat
  }
  /** Place feet on the first reachable side, rejecting a wall or a
   * neighbouring hull. Never leave the player pinned inside a building. */
  exit(p:Operator,war:BattleView){
    const rig=armour(p.ride)?floorRig[p.ride]:this.car.spec
    const side=rig.width/2+.92,back=rig.length/2+1.12
    for(const [x,z] of [[-side,0],[side,0],[-side,-1.7],[side,-1.7],[0,-back],[0,back],[-side,1.73],[side,1.73]]){
      const offset=nose(p,x,z)
      if(this.walls.at(offset.x,offset.z,.44))continue
      const land=this.island.height(offset.x,offset.z),y=Math.max(land,this.island.waterline(offset.x,offset.z)-.2)
      if(y>p.y+1.39)continue
      if(war.units.some(u=>u.vehicle&&u.state!=='mounted'&&u.hp>0&&distSq(u,offset)<15))continue
      const pose={...offset,y:Math.max(p.y-.38,y),heading:p.aimHeading}
      const hit=war.trace({x:p.x,y:p.y+1.2,z:p.z},{...pose,y:pose.y+1.22})
      if(!hit||hit.material==='unit'&&hit.target===war.mounted?.id)return pose
    }
    return undefined
  }
  private pose(p:Operator){
    const c=this.car
    p.x=c.x;p.y=c.y;p.z=c.z;p.heading=c.heading;p.pitch=c.pitch;p.roll=c.roll
    p.vx=c.vx;p.vy=c.vy;p.vz=c.vz;p.airborne=!c.grounded
    p.aimHeading=angle(c.heading+this.carAngle);p.aimPitch=this.carPitch
  }
  drive(p:Operator,a:Orders,war:BattleView,dt:number){
    const c=this.car
    c.step({steer:a.side,throttle:Math.max(0,a.forward),brake:Math.max(0,-a.forward),
      handbrake:a.brake||a.jump,...this.driver},this.island.ground,dt)
    const impact=this.walls.solve(c)
    if(impact>13)p.hurt(war.time,(impact-13)*1.84)
    if(a.yaw||a.pitch){
      this.carAngle=angle(this.carAngle+a.yaw)
      this.carPitch=clamp(this.carPitch+a.pitch,-.88,.5)
      this.centreTime=.79
    }
    this.centreTime=Math.max(0,this.centreTime-dt)
    if(this.centreTime===0&&c.speed>4){
      this.carAngle=damp(this.carAngle,0,4.76,dt)
      this.carPitch=damp(this.carPitch,0,4.63,dt)
    }
    this.power=c.throttle
    this.pose(p)
    this.ram(p,war,c.spec.length,c.spec.width)
    this.flood(p,war,dt)
  }
  private flood(p:Operator,war:BattleView,dt:number){
    const water=this.island.waterline(p.x,p.z)
    const submerged=p.y<water-(p.ride==='car'?.43:1.28)
    this.immersion=submerged?this.immersion+dt:0
    if(this.immersion>1.82)p.hurt(war.time,dt*p.maxHp*.72)
  }
  private ram(p:Operator,war:BattleView,length:number,width:number){
    const c=Math.cos(p.heading),s=Math.sin(p.heading)
    for(const u of war.units){
      if(u.hp<=0||u.state==='mounted'||u.state==='aboard'||distSq(p,u)>121||Math.abs(p.y-u.y)>2.85)continue
      const x=u.x-p.x,z=u.z-p.z,fore=x*s-z*c,right=x*c+z*s
      if(Math.abs(fore)>length*.5+(u.vehicle?4.65:.69)||Math.abs(right)>width*.5+(u.vehicle?4.65:.47))continue
      const a=armour(u.kind)?floorRig[u.kind]:undefined
      const dx=p.vx-u.vx,dz=p.vz-u.vz
      let speed:number
      if(a){
        const box={x:u.x,z:u.z,hx:a.width/2,hz:a.length/2,cos:Math.cos(u.heading),sin:-Math.sin(u.heading)}
        const extent=clamp(fore,-length/2+width*.46,length/2-width*.46)
        const depth=penetration(box,p.x+s*extent,p.z-c*extent,width*.47,normal)
        if(!depth)continue
        // Measure the closing speed before separation removes it. Skimming
        // along another hull should carry on without repeated ram damage.
        speed=-dx*normal.x-dz*normal.z
        if(p.ride==='car'){
          this.car.contact(normal.x,normal.z,depth,p.x+s*extent,p.z-c*extent,.12)
          this.pose(p)
        }else{
          // A short recoil on hard contacts gives the driver room to turn
          // away. Never cancel existing motion away from the contact.
          const rebound=clamp((speed-6)*.115,0,3.1)
          const n=Math.min(0,normal.x*p.vx+normal.z*p.vz-rebound)
          p.x+=normal.x*depth;p.z+=normal.z*depth
          p.vx-=normal.x*n;p.vz-=normal.z*n
        }
      }else speed=Math.hypot(dx,dz)
      if(u.side===p.side)continue
      const last=this.hitTimes.get(u.id)??-10
      if(speed>4.5&&war.time-last>.87){
        this.hitTimes.set(u.id,war.time)
        war.hit(u.id,(speed-3)*(u.vehicle?2.16:11.2),'ram')
      }
    }
  }

  private sweep(p:Operator,kind:VehicleKind){
    const c=this.armoured[kind]
    c.x=p.x;c.y=p.y;c.z=p.z;c.heading=p.heading
    c.vx=p.vx;c.vz=p.vz;c.yawRate=this.turn
    c.gear=this.power<0?-1:1;c.throttle=Math.abs(this.power)
    c.refreshVelocity()
    const rig=floorRig[kind],r=rig.width*.48,l=rig.length*.5-r
    const list=this.walls.bins.get((p.x>>5)+1024*(p.z>>5))
    if(list)for(const obstacle of list){
      if(!obstacle.asset||obstacle.asset.motion||obstacle.top<p.y+(kind==='skimmer'?.83:.27))continue
      for(let j=0;j<4;j++){
        const d=axis(p.heading,(j/1.5-1)*l),x=p.x+d.x,z=p.z+d.z
        if(!penetration(obstacle,x,z,r,normal))continue
        this.walls.breakables.hit(obstacle,c,normal.x,normal.z,x-normal.x*r,z-normal.z*r)
        break
      }
    }
    p.vx=c.vx;p.vz=c.vz
    for(let i=0;i<4;i++)separate(p,this.walls,r,3.05,kind==='skimmer'?.83:.28,
      axis(p.heading,(i/1.5-1)*l))
  }
  track(p:Operator,a:Orders,war:BattleView,dt:number){
    const kind=p.ride
    if(!armour(kind))return
    const skimmer=kind==='skimmer',aa=kind==='aa',rig=floorRig[kind]
    const terrain=this.island
    p.ads=damp(p.ads,Number(a.aim),13.3,dt)
    const gain=1-p.ads*.59
    const rate=skimmer?3.9:aa?3.11:2.07
    this.traverse=angle(this.traverse+a.yaw*gain)
    this.elevation=clamp(this.elevation+a.pitch*gain,-(skimmer?.59:.31),aa?1.46:skimmer?1.15:.66)
    this.boosted=a.sprint&&a.forward>.2&&this.turbo>.005
    this.turbo=clamp(this.turbo+dt*(this.boosted?-.203:a.sprint?0:.119),0,1)
    this.power=damp(this.power,a.forward,skimmer?6:4,dt)
    const maxTurn=(skimmer?1.92:aa?1.52:1.39)*mix(1,.53,sat(p.speed/31))
    // Braking must not swap left and right while still travelling forward.
    // Blend back to the requested gear only at walking pace for pivot turns.
    const travel=p.vx*Math.sin(p.heading)-p.vz*Math.cos(p.heading)
    const direction=mix(a.forward<-.1?-1:1,Math.sign(travel),sat(Math.abs(travel)))
    this.turn=damp(this.turn,a.side*maxTurn*direction,skimmer?8.7:6.16,dt)
    // Follow steering only while driving ahead. Manual aim takes priority
    // on this very tick. Pause the return while engaged or backing away.
    const firing=a.fire||a.jump||a.ping
    if(firing||a.yaw||a.pitch||a.aim||a.reload||war.time-p.lastDamage<3.5||
        this.hullFollow<.999&&war.units.some(u=>u.target===-1&&u.hp>0&&u.side!==p.side)){
      this.centreTime=Math.max(this.centreTime,firing?3.2:1.5)
      this.hullFollow=0
    }else if(travel>.65&&a.forward>=0||this.hullFollow>=.999&&a.forward>.2&&travel>-.65){
      this.centreTime=Math.max(0,this.centreTime-dt)
      if(!this.centreTime){
        this.hullFollow=damp(this.hullFollow,1,6.2,dt)
        const offset=angle(p.heading-this.traverse)
        const follow=this.turn+clamp(offset*2.65,-1.15,1.15)
        this.traverse=angle(this.traverse+clamp(follow,-rate,rate)*dt*this.hullFollow)
        this.elevation-=clamp(this.elevation*2.4,-.64,.64)*dt*this.hullFollow
      }
    }
    p.aimHeading=angle(p.aimHeading+clamp(angle(this.traverse-p.aimHeading),-rate*dt,rate*dt))
    p.aimPitch+=clamp(this.elevation-p.aimPitch,-rate*dt,rate*dt)
    p.heading=angle(p.heading+this.turn*dt)
    const c=Math.cos(p.heading),s=Math.sin(p.heading)
    const forward=p.vx*s-p.vz*c,lateral=p.vx*c+p.vz*s
    const brake=this.power*forward<0
    const flex=skimmer?1:terrain.surface(p.x,p.z)==='asphalt'?1:.86
    const max=speed[kind]*flex*(this.boosted?1.4:1)*(this.power<0?.57:1)
    const drive=skimmer?14.1:aa?9.8:8.1
    const accel=(brake?18:drive)*(this.boosted?1.43:1)
    const slope=skimmer?0:Math.sin(p.pitch)*8.35
    const request=this.power*max
    const longitudinal=clamp((request-forward)*(skimmer?2.45:1.61),-accel,accel)
    const f=forward+(longitudinal-slope)*dt
    const side=damp(lateral,0,skimmer?4.7:14.2,dt)
    p.vx=s*f+c*side;p.vz=-c*f+s*side
    const origin={x:p.x,z:p.z}
    p.x+=p.vx*dt;p.z+=p.vz*dt
    this.sweep(p,kind)
    this.ram(p,war,rig.length,rig.width)
    // Four corners share the same island height field as the cars.
    // The alien skirt can skate across inlets and move between beaches.
    const h=(dx:number,dz:number)=>{
      const x=p.x+c*dx+s*dz,z=p.z+s*dx-c*dz
      const floor=terrain.height(x,z)
      return skimmer?Math.max(floor,terrain.waterline(x,z)):floor
    }
    const l=rig.length*.39,r=rig.width*.42
    const fl=h(-r,l),fr=h(r,l),rl=h(-r,-l),rr=h(r,-l)
    const pitch=Math.atan2(fl+fr-rl-rr,4*l),roll=Math.atan2(fr+rr-fl-rl,4*r)
    const y=Math.max(h(0,0)-.12,(fl+fr+rl+rr)*.25)
    if(y-p.y>1.17&&y>this.island.height(origin.x,origin.z)+.9&&!skimmer){
      p.x=origin.x;p.z=origin.z;p.vx*=.1;p.vz*=.1
      return
    }
    const goal=skimmer?y+.095*Math.sin(war.time*3.1)+.08:y
    const prior=p.y
    p.y=damp(p.y,goal,skimmer?8.6:22,dt)
    p.vy=(p.y-prior)/dt
    p.pitch=damp(p.pitch,clamp(pitch-(skimmer?.13:.003)*longitudinal/accel,-.64,.64),9,dt)
    p.roll=damp(p.roll,clamp(roll-this.turn*(skimmer?.17:.012),-.65,.65),10,dt)
    this.flood(p,war,dt)
  }
}
