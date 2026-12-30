import {angle,clamp,damp,distance,distSq,mix,sat,type XYZ} from '../math'
import {Airspace,Craft,Shot,stations,localPoint,type AirMode,type Listener} from '../race/airspace'
import {DEPTH,WIDTH,type Island} from '../world/terrain'
import {deckHeight} from '../world/flotilla'
import type {Obstacles} from '../world/obstacles'
import type {BattleExtra,BattlePose,BattleView} from './battleTypes'
import {alignEntry,type Operator} from './operator'
import {flying,look,range,type Orders} from './sides'
import {Recovery,type StandSite} from './recovery'
import {onDeck} from './deck'
import {assemble,reserves,Wingman} from './wings'
import {intercept} from './ballistics'
import {regular,type Opposition} from './opposition'

export type Entry='front'|'ronne'|'deck'|'portal'
export const aircraftId=10000
const altitude=(island:Island,x:number,z:number)=>onDeck(x,z)?deckHeight:Math.max(island.height(x,z),island.waterline(x,z))
const radius=(f:Craft)=>f.kind==='anvil'?31:f.alien?6.7:5.46

/** The ambient air fight becomes part of the shared damage model. The
 * pilot has a separate craft so a battle never consumes one of the
 * recording slots, nor does the racing replay need a player-aircraft id. */
export class Sortie extends Airspace {
  opposition:Opposition=regular
  readonly bodies:BattleExtra[]
  readonly interceptor=new Craft(-1,'mako')
  readonly vesper=new Craft(-1,'talon')
  readonly recovery=new Recovery(this)
  pilot?:Craft
  private operator?:Operator
  private parkedCraft?:Craft
  private parkedHp=0
  private war?:BattleView
  private readonly reserve=this.aircraft.length
  private readonly watches:Wingman[]
  private readonly sources=new WeakMap<Shot,{id:number,epoch:number}>()
  private centre!:Listener
  private attacker?:Craft
  private escort?:Craft
  private assignAt=0
  private pressure=0
  private guidedAt=0
  private readonly mount={x:0,y:0,z:0}
  private yaw=0
  private tilt=0
  private trim=0
  private turn=0
  private out=0
  private warning=0
  private burst=0
  private front=0
  private velocity=0
  private entry:Entry='front'
  flare=0
  boost=1
  boosting=false
  altitude=0
  agl=0
  direction=0
  danger=0
  damageFrom?:XYZ
  constructor(readonly island:Island){
    super(island)
    for(const k of reserves)this.aircraft.push(new Craft(this.aircraft.length,k))
    this.watches=this.aircraft.map(f=>new Wingman(this,f))
    this.bodies=this.aircraft.map(f=>({
      x:0,y:0,z:0,id:aircraftId+f.id,side:f.alien?'alien':'human',
      airborne:true,radius:radius(f),epoch:0,vx:0,vy:0,vz:0,
      defence:this.watches[f.id],
      hit:(power:number)=>{
        if(!f.engaged)return false
        this.strike(f,power/(f.kind==='anvil'?150:119),false)
        if(f.active)return false
        this.bodies[f.id].epoch=-1
        this.bodies[f.id].radius=0
        return true
      }
    }))
  }
  get gear(){return this.pilot?.gear??0}
  get rolling(){
    return !!this.pilot&&!this.pilot.alien&&!this.recovery.grounded&&
      (this.pilot.phase==='launch'||this.pilot.phase==='climb')
  }
  get parked(){return this.parkedCraft}
  get canEject(){return !!this.pilot&&!this.rolling&&!this.recovery.grounded}
  get canFire(){return !!this.pilot&&!this.rolling&&this.recovery.canFire}
  get launchSite(){return this.entry}
  get headingError(){return this.yaw}
  get pitchError(){return this.tilt}
  get returning(){return this.out>0}
  get pullUp(){return this.warning>0}
  get speed(){return this.velocity}
  get charge(){return this.pilot?.power??0}

  override reset(p:Listener,mode:AirMode){
    super.reset(p,mode)
    if(mode===2)assemble(this,p,this.reserve)
    for(const w of this.watches)w.reset()
    this.centre=p
    this.pressure=this.assignAt=0
    this.guidedAt=5.1
    this.attacker=this.escort=undefined
  }
  protected override scramble(f:Craft,p:Listener){
    if(f.id<this.reserve||f.alien||this.mode!==2)return super.scramble(f,p)
    if(f.respawn>this.time)return
    const yaw=p.heading+Math.sin(f.id*41+this.time)*1.61
    const q=localPoint(p,yaw,0,1860,134)
    f.start('inbound',this.time)
    f.x=q.x;f.z=q.z;f.y=Math.max(q.y,this.island.height(q.x,q.z)+86)
    f.moving(274,yaw+Math.PI,-.04)
  }
  /** One interceptor and an escort contest a pilot's tail. Give the
   * assignment time to develop before another pair takes over. */
  private assignCover(){
    const p=this.pilot
    this.attacker=this.escort=undefined
    if(!p?.engaged||this.time-p.since<2.8||!this.recovery.canFire)return
    let best=850,cover=850
    for(const f of this.aircraft){
      if(!f.engaged||f.kind==='anvil'||f.evadeAt>this.time)continue
      const d=range(f,p)
      const cos=((p.x-f.x)*f.vx+(p.y-f.y)*f.vy+(p.z-f.z)*f.vz)/Math.max(1,d*f.speed)
      const cost=Math.abs(d-272)+173*(1-cos)
      if(p.alien!==f.alien){
        if(cost<best){best=cost;this.attacker=f}
      }else if(cost<cover){cover=cost;this.escort=f}
    }
    this.assignAt=this.time+2.94
  }
  protected override fly(f:Craft,dt:number){
    if(this.mode!==2||!f.engaged||f.kind==='anvil')return super.fly(f,dt)
    const w=this.watches[f.id]
    if(w.respond()){
      this.impact(f,'flare',f.alien?.86:1.08,f)
      for(const s of this.shots)if(s.live&&s.target===f&&s.epoch===f.epoch&&(s.guided||s.kind==='pulse'))s.spent=true
    }
    if(this.time<Math.min(f.turnAt,3.8)&&f.id<this.reserve&&f.evadeAt<=this.time)return super.fly(f,dt)
    w.guide(this.centre,f===this.attacker?this.pilot:f===this.escort?this.attacker:undefined)
    this.steer(f,dt,w.yaw,w.altitude,w.speed,0,distance(f,this.centre))
  }
  protected override weapons(f:Craft){
    if(f.evadeAt>this.time){f.remaining=0;return}
    const p=this.pilot,t=this.time
    if(p?.engaged&&f.alien!==p.alien&&f.kind!=='anvil'&&this.recovery.canFire&&
        !f.remaining&&t>=f.nextFire&&t>=this.guidedAt&&t>=this.pressure&&t>=this.burst&&t-p.since>4.5){
      const d=range(p,f)
      if(d>233&&d<632&&(f.vx*(p.x-f.x)+f.vy*(p.y-f.y)+f.vz*(p.z-f.z))>.79*f.speed*d){
        const from=f.alien?f.mark(0,4.3,0,this.mount):f.mark(f.id%2?3.11:-3.11,-1.7,-.51,this.mount)
        this.fire(f.alien?'pulse':'missile',from,p,f)
        f.nextFire=t+2.86
        return
      }
    }
    // The pilot has a dedicated guided attack window above. Other
    // fighters can still make a gun pass while countermeasures recycle.
    super.weapons(f,p)
  }
  protected override find(f:Craft,limit:number,min:number){
    const picked=super.find(f,limit,min)
    const p=this.pilot
    if(!p?.engaged||p.alien===f.alien||f.kind==='anvil'||this.time-p.since<3.2||this.time<this.pressure||
      !this.recovery.canFire)return picked
    const l=range(f,p)
    if(l<min||l>limit)return picked
    const sight=((p.x-f.x)*f.vx+(p.y-f.y)*f.vy+(p.z-f.z)*f.vz)/(l*f.speed)
    if(sight<(f===this.attacker?.67:.82))return picked
    if(f!==this.attacker&&picked&&range(f,picked)<l*.75)return picked
    return p
  }
  protected override launched(s:Shot,source?:Craft){
    if(source)this.sources.set(s,{id:source.id,epoch:source.epoch})
    else this.sources.delete(s)
    const guided=s.guided||s.kind==='pulse'
    if(s.target===this.pilot){
      this.pressure=this.time+(guided?3.05:this.opposition.gunDelay)
      if(guided)this.guidedAt=this.time+this.opposition.missileDelay
    }else if(guided){
      const watch=this.watches[s.target.id]
      if(watch.decoy)s.spent=true
      else watch.warn(s.muzzle,true)
    }
    if(s.kind==='plasma'&&source){
      // Choir fighters trade the Mako's long burst for three faster
      // plasma bolts. A break can still spoil the predicted intercept.
      const aim=intercept(s,s.target,518)
      const offset=source.id*31.171+this.time*11
      const dx=aim.x-s.x+Math.sin(offset)*4,dy=aim.y-s.y+Math.cos(offset*2.7)*3.2,dz=aim.z-s.z
      const t=Math.max(.001,Math.hypot(dx,dy,dz)/518)
      s.speed=518;s.vx=dx/t;s.vy=dy/t;s.vz=dz/t;s.end=this.time+t+.09
    }
  }
  protected override damage(f:Craft,s:Shot){
    // Attribute the actual firing airframe. A late shot may finish a
    // dogfight, but a new life cannot inherit the old one's kill.
    const source=this.sources.get(s),b=this.war
    const emitter=source&&this.bodies[source.id]
    const live=emitter&&emitter.epoch===source.epoch&&emitter.radius>0&&
      this.aircraft[source.id].engaged&&b?.extra.includes(emitter)
    if(f!==this.pilot){
      const power=s.kind==='sam'?168:s.kind==='pulse'?146:s.guided?116:s.alien?35:15
      if(live&&b&&this.bodies[f.id].epoch===f.epoch){
        b.hit(aircraftId+f.id,power,s.kind,emitter.id)
      }else this.strike(f,power/(f.kind==='anvil'?150:119),false)
    }else if(live&&b){
      if(this.time<this.burst&&(s.guided||s.kind==='pulse'))return
      b.hit(-1,s.kind==='pulse'?96:s.guided?91:s.alien?17:10,s.kind,emitter.id)
      this.damageFrom=s.muzzle
      this.impact(f,'detonation',s.guided||s.kind==='pulse'?.85:.22)
    }
  }
  private assignPilot(p:Operator,entry:Entry){
    this.operator=p
    this.entry=entry
    this.yaw=this.tilt=this.turn=this.trim=this.danger=this.out=this.warning=this.flare=0
    this.velocity=this.burst=0
    this.boost=1;this.boosting=false
    this.pilot=p.side==='human'?this.interceptor:this.vesper
    return this.pilot
  }
  private departPilot(p:Operator,front:BattlePose,entry:Entry,war?:Pick<BattleView,'points'>){
    if(this.parkedCraft)this.release()
    this.recovery.reset()
    const blue=p.side==='human',f=this.assignPilot(p,entry),h=front.heading
    if(entry==='ronne'||entry==='deck'){
      const at=stations[entry]
      this.reset({...at,y:altitude(this.island,at.x,at.z),vx:0,vz:0},2)
      f.origin=entry
      this.depart(f,entry)
      this.trim=.26
    }else{
      this.velocity=blue?103:82
      // Aim from behind the friendly line. For the Choir the opening
      // frame can instead look straight out through the actual rift.
      const gate=entry==='portal'
      this.reset({...front,vx:0,vz:0,heading:h+Math.PI},2)
      const g=this.gate,at=gate?g:localPoint(front,h,0,-410,0)
      const adjusted=alignEntry(front,at,p.side,gate?91:12,war)
      at.y=Math.max(altitude(this.island,at.x,at.z),front.y)+(gate?138:137)
      const yaw=Math.atan2(front.x-at.x,at.z-front.z)
      if(gate){
        // Move the entire aperture with the Talon. Recheck its rim over
        // the new terrain and keep the normal opposite the departure.
        if(adjusted)g.heading=angle(yaw+Math.PI)
        for(let j=0;j<8;j++){
          const a=j*Math.PI/4
          g.y=Math.max(g.y,altitude(this.island,g.x+Math.sin(a)*87,g.z+Math.cos(a)*87)+132)
        }
        g.pulse=1
      }
      f.start('combat',this.time);f.x=at.x;f.y=at.y;f.z=at.z
      f.moving(this.velocity,yaw,-.084)
      if(gate)this.impact(at,'breach',1)
      this.trim=f.pitch
    }
    this.front=this.time
    p.board(blue?'jet':'fighter',f)
    p.airborne=f.inAir
    p.protect(3.2)
    this.sync(p,f)
  }
  deploy(p:Operator,pose:BattlePose,entry:Entry,war?:Pick<BattleView,'points'>){
    this.departPilot(p,pose,p.side==='human'?entry==='portal'?'front':entry:
      entry==='portal'?'portal':'front',war)
  }
  /** Transfer a ground hull to the pilot in place. The active squadrons,
   * incoming fire, gate and director clock all survive the boarding. */
  boardStand(p:Operator,at:BattlePose&{site:StandSite;number:1|2},hp:number){
    const alien=at.site==='ground'
    if(this.pilot||this.parkedCraft||p.ride!=='foot'||!p.living||p.glide||
      alien!==(p.side==='alien')||!(hp>0))return false
    const f=this.assignPilot(p,at.site==='ground'?'front':at.site)
    this.front=this.time
    f.origin=at.site==='ground'?'gate':at.site
    f.number=at.number
    f.start('launch',this.time)
    f.x=at.x;f.y=at.y;f.z=at.z;f.heading=at.heading
    f.gear=alien?0:1;f.power=alien?.24:.12
    this.recovery.stand(f,at.site)
    p.board(alien?'fighter':'jet',f,hp)
    this.sync(p,f)
    return true
  }
  /** A serviced aircraft keeps its physical launch slot while the pilot
   * is on foot. The parked proxy owns any damage until the pilot returns. */
  park(){
    const f=this.pilot,p=this.operator
    if(!f||!p?.living||this.recovery.phase!=='ready'||this.recovery.site==='portal')return
    this.parkedCraft=f;this.parkedHp=p.hp
    f.epoch++
    this.attacker=this.escort=undefined
    this.pilot=this.operator=undefined
    this.danger=0;this.boosting=false
    return f
  }
  embark(p:Operator,craft:Craft,hp=this.parkedHp){
    if(craft!==this.parkedCraft||!p.living||p.ride!=='foot'||!(hp>0)||
      this.recovery.phase!=='ready'||this.recovery.site==='portal'||craft.alien!==(p.side==='alien'))return false
    this.pilot=craft;this.parkedCraft=undefined;this.operator=p
    p.board(craft.alien?'fighter':'jet',craft,hp)
    this.sync(p,craft)
    return true
  }
  release(explode=false){
    const f=this.pilot
    if(f){
      const airborne=f.inAir
      f.phase='hangar'
      // The ejected pilot has separated. The airframe goes down and
      // incoming locks still refer to that life until their next step.
      if(explode&&this.operator?.living){
        // The hull carries on downrange beneath the released canopy.
        // Keep the fireball outside the pilot's line of sight.
        const at={x:f.x+f.vx*.57,y:f.y-10+Math.min(0,f.vy*.42),z:f.z+f.vz*.57}
        this.impact(at,f.alien?'rupture':'jet',.64,f)
      }else if(explode||airborne||this.velocity>5)this.impact(f,f.alien?'rupture':'jet',1.17,f)
      this.pilot=undefined
    }
    if(this.parkedCraft)this.parkedCraft.phase='hangar'
    this.attacker=this.escort=undefined
    this.parkedCraft=this.operator=undefined
    this.recovery.reset()
    this.danger=0;this.boosting=false
  }
  /** Refresh collision proxies once, after flight has advanced. Each
   * callback closes over its own hull and is invalid at its next epoch. */
  populate(extra:BattleExtra[]){
    for(const f of this.aircraft){
      if(!f.engaged)continue
      const a=this.bodies[f.id]
      a.x=f.x;a.y=f.y;a.z=f.z;a.epoch=f.epoch;a.radius=radius(f)
      a.vx=f.vx;a.vy=f.vy;a.vz=f.vz
      extra.push(a)
    }
  }
  private sync(p:Operator,f:Craft){
    p.x=f.x;p.y=f.y;p.z=f.z;p.vx=f.vx;p.vy=f.vy;p.vz=f.vz
    p.heading=p.aimHeading=f.heading
    p.pitch=p.aimPitch=f.pitch
    p.roll=-f.bank
    this.altitude=f.y;this.agl=f.y-altitude(this.island,f.x,f.z)
    this.recovery.altitude=this.agl
    this.direction=f.heading
  }
  private counter(f:Craft){
    if(this.flare>0)return
    this.burst=this.time+1.25
    this.impact(f,'flare',f.alien?.79:1.04,f)
    this.flare=6.75
    for(const s of this.shots){
      if(s.live&&s.target===f&&(s.guided||s.kind==='pulse')){
        s.spent=true;s.epoch=-1
      }
    }
  }
  /** Mouse adds a desired deflection. Bank limits turn rate, so a quick
   * sweep moves the flight director ahead of the actual nose. Releasing
   * the keys centres the bank, independent of chase-camera lag. */
  pilotStep(war:BattleView,p:Operator,input:Orders,dt:number,walls:Obstacles){
    const f=this.pilot
    if(!f||!flying(p.ride))return
    const alien=f.alien
    p.ads=damp(p.ads,Number(input.aim),12,dt)
    this.flare=Math.max(0,this.flare-dt)
    this.danger=Math.max(0,this.danger-dt)
    if(input.counter||input.ping)this.counter(f)
    for(const s of this.shots)if(s.live&&s.target===f&&f.epoch===s.epoch&&(s.guided||s.kind==='pulse'))this.danger=.15
    if(this.rolling){
      this.takeoff(f)
      this.recovery.runway(f)
      this.velocity=f.speed
      // Release to the pilot once the main gear clears the edge.
      if(f.phase==='climb'&&this.time-this.front>(this.entry==='deck'?3.74:9.85)){
        f.phase='combat';f.since=this.time;this.trim=.106
        this.recovery.reset()
      }
      p.airborne=f.inAir
      this.sync(p,f)
      return
    }
    const recovery=this.recovery,phase=recovery.phase
    if(recovery.step(f,p,input,war,walls,dt)){
      this.velocity=f.speed;this.boosting=false
      this.out=this.warning=this.yaw=this.tilt=this.turn=0
      this.trim=f.pitch
      if(phase==='ready'&&recovery.phase==='lift'){
        this.front=this.time
        if(!alien)this.entry=f.origin==='deck'?'deck':'ronne'
        this.impact(f,alien?'breach':'takeoff',alien||f.origin==='deck'?1:.72)
      }
      if(recovery.grounded)this.danger=0
      p.airborne=f.inAir
      this.sync(p,f)
      return
    }
    if(phase==='final'||phase==='hover'||phase==='descent'){
      this.trim=Math.max(f.pitch,this.agl<25?.25:.035)
      f.phase='combat'
    }
    this.boosting=input.sprint&&this.boost>.01
    this.boost=clamp(this.boost+(input.sprint?(this.boosting?-.181:0):.102)*dt,0,1)
    const slow=alien?0:47,cruise=alien?68:98,fast=alien?125:152
    const request=this.boosting?alien?182:216:
      recovery.phase==='armed'&&recovery.distance<820&&input.forward===0?81:
      mix(cruise,input.forward>0?fast:slow,Math.abs(input.forward))
    const turnCost=sat(Math.abs(f.bank)*.41)*(alien?5:13)
    this.velocity=damp(this.velocity,Math.max(slow,request-turnCost),alien?1.66:this.boosting?1.29:.94,dt)
    const att=1-.5*p.ads
    this.yaw=clamp(this.yaw+input.yaw*att,-1.47,1.47)
    this.trim=clamp(this.trim+input.pitch*att,-1.22,1.23)
    const v=this.velocity
    const limit=(alien?2.16:1.67)*clamp(120/(v+1),.57,1.14)
    let signal=clamp(this.yaw*4.48+input.side*limit,-limit,limit)
    const beyond=Math.max(-f.x,f.x-WIDTH,-f.z,f.z-DEPTH)
    this.out=beyond>375?this.out+dt:0
    if(this.out>0){
      const inward=angle(Math.atan2(WIDTH*.5-f.x,f.z-DEPTH*.5)-f.heading)
      if(Math.abs(inward)>.26){signal=clamp(inward*2.35,-limit,limit);this.yaw=0}
    }
    this.turn=damp(this.turn,signal,alien?10.3:7.02,dt)
    const yawStep=this.turn*dt
    if(Math.sign(this.yaw)===Math.sign(yawStep))this.yaw-=Math.sign(yawStep)*Math.min(Math.abs(yawStep),Math.abs(this.yaw))
    f.bank=damp(f.bank,Math.atan2(this.turn*Math.max(44,v),alien?62:46)*.91,alien?7.2:5.42,dt)
    const h=angle(f.heading+yawStep)
    // A soft flight envelope guides new pilots away from cliffs. Full
    // dives and sustained collisions are still dangerous.
    let safe=-1.52
    for(let i=1;i<=5;i++){
      const ahead=Math.max(5,v*.19*i)
      const x=f.x+Math.sin(h)*ahead,z=f.z-Math.cos(h)*ahead
      const height=altitude(this.island,x,z)
      safe=Math.max(safe,Math.atan2(height+(alien?7:13)-f.y,ahead))
    }
    this.warning=Math.max(0,this.warning-dt)
    let tilt=this.trim
    if(safe>tilt&&tilt<.42){
      this.warning=.165
      const pull=mix(.92,.56,sat(-tilt-.18))
      tilt=mix(tilt,Math.min(.88,safe+.06),pull)
      this.trim=damp(this.trim,Math.max(.018,tilt),2.33,dt)
    }
    if(f.y>490){this.trim=Math.min(this.trim,.1);tilt=Math.min(tilt,(504-f.y)*.021)}
    const pitch=f.pitch+clamp((tilt-f.pitch)*(1-Math.exp(-dt*(alien?7.65:5.92))),-1.42*dt,1.45*dt)
    this.tilt=tilt-pitch
    f.power=damp(f.power,this.boosting?1:sat(.28+.61*v/fast),5.8,dt)
    f.gear=recovery.phase==='armed'?Math.min(1,f.gear+dt*1.4):Math.max(0,f.gear-dt*1.4)
    f.moving(v,h,pitch)
    f.x+=f.vx*dt;f.y+=f.vy*dt;f.z+=f.vz*dt
    const floor=altitude(this.island,f.x,f.z),clearance=f.y-floor
    const obstruction=clearance<45?walls.at(f.x,f.z,1.35):undefined
    if(clearance< -1&&onDeck(f.x,f.z)){
      // Reaching the vertical side of the ship isn't a touchdown.
      p.hurt(war.time,p.maxHp)
    }else if(clearance<1.6||obstruction&&f.y<obstruction.top+1.24&&f.y>obstruction.y-1){
      f.y=Math.max(floor+1.64,(obstruction?.top??0)+1.28)
      this.trim=.54
      p.hurt(war.time,Math.max(31,Math.abs(f.vy)*7+v*.78))
    }
    this.vapor(f)
    this.sync(p,f)
  }
  stepSky(war:BattleView,p:Operator,dt:number){
    this.war=war
    this.damageFrom=undefined
    if(this.parkedCraft)this.recovery.reserveBay()
    // Let an inbound Talon fly the last seconds of an approach before
    // the local sky director closes this portal and places the next one.
    const f=this.pilot,g=this.gate
    if(f?.alien&&g.age>6&&!g.closing&&Math.abs(f.y-g.y)<68&&distSq(f,g)<194**2&&
      (g.x-f.x)*f.vx+(g.z-f.z)*f.vz>80)g.age=6
    // The local aerial director follows the fight on the ground, including
    // when the pilot is several hundred metres above the objective.
    this.centre={x:p.x,y:Math.min(p.y,altitude(this.island,p.x,p.z)+76),z:p.z,
      vx:p.vx,vz:p.vz,heading:p.heading}
    if(f&&this.time>=this.assignAt)this.assignCover()
    this.advance(dt,this.centre,2)
  }
}
