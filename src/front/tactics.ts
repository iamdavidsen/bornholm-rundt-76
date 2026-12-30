import {angle,distSq,type XYZ,type XZ} from '../math'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {BattlePoint,BattleExtra,BattlePlayer,BattlePose,BattleUnit} from './battleTypes'
import {alive,kit,mid} from './armature'
import {member,Combat,nobody,type Actor} from './combat'
import {Sectors} from './sectors'
import {report,search,type Report} from './search'
import {Sight} from './sight'
import {contact,occupy,push} from './fireteam'
import {advance,shelter} from './shelter'
import {intercept} from './ballistics'
import {approach,bearing,occupied,roll,turn,walk,type Group,type ParkedCar} from './movement'

type Target=BattleExtra|BattlePlayer|BattleUnit
const altitude=(a:Target)=>'hit' in a?a.y:mid(a)
const airborne=(a:Target)=>'hit' in a?a.airborne:'ride' in a&&(a.ride==='jet'||a.ride==='fighter')&&a.airborne
const live=(u:Target)=>'hit' in u?u.radius>0:'kind' in u?alive(u)&&u.state!=='parked':u.hp>0

// Dense interior of each tree and shrub in world/grove.json order.
// Bottom, top and radius in local metres, sampled from the leaf meshes.
// Leave space under high pine boughs and around sparse outer twigs.
const crowns=[
  [5.5,11.4,2.4],[5.5,12.5,2.3],[6.5,15,1.9],[4.3,10.5,2.4],
  [3.15,10.8,1.8],[.68,8.5,2.65],[6.5,11,2.2],
  [.22,1.57,.82],[.19,1.15,.58],[.21,1.4,.74]
]

/** Local decisions, with the same terrain, physical shot and health model
 * away from the player. Only perception and movement cadence change. */
export class Tactics extends Combat {
  readonly land:Sectors
  readonly squads:Group[]=[]
  protected readonly rallies=new Map<number,Pick<BattlePoint,'owner'|'radius'|'x'|'y'|'z'|'contested'>>()
  protected heard?:Report
  private focus={x:0,y:0,z:0}
  private readonly traffic:Actor[]=[]
  private readonly obstructions:(Actor|ParkedCar)[]=[]
  private readonly scan:Actor[]=[]
  private attention=0
  private readonly car:ParkedCar={kind:'car',state:'parked',vehicle:true,side:'human',
    heading:0,radius:0,length:0,pace:0,x:0,z:0}
  constructor(island:Island,net:Network,obstacles:Obstacles,seed:number){
    super(new Sight(island,obstacles),seed)
    this.land=new Sectors(island,net,obstacles)
  }
  get points(){return this.land.points}

  /** Refresh the coasting car's footprint without making it a combatant,
   * changing unit ids or saving a second copy of the player's vehicle. */
  private bodies(u:Actor){
    const {traffic,car}=this
    const units=this.indexed?this.grid.near(u.x,u.z,u.vehicle?86:25,traffic):this.units
    const a=this.extra.find(v=>v.box&&!v.airborne&&v.radius>0)
    if(!a?.box)return units
    car.x=a.x;car.z=a.z;car.heading=a.box.heading;car.side=a.side
    car.radius=a.box.width*.5;car.length=a.box.length
    const bodies:(Actor|ParkedCar)[]=this.indexed?units:units.slice()
    bodies.push(car)
    return bodies
  }

  override emit(kind:'fire'|'reload',at:XYZ,weapon:string,end?:XYZ,size=1,source=-1){
    super.emit(kind,at,weapon,end,size,source)
    if(kind==='fire'&&source===-1&&this.player?.ride==='foot')
      this.heard=report(this.player.side,at,weapon,this.time,this.heard)
  }

  protected bring(u:Actor,p:BattlePose){
    const epoch=u.epoch+1
    Object.assign(u,member(u.id,u.kind,u.side,u.squad))
    u.epoch=epoch;u.x=p.x;u.y=p.y;u.z=p.z;u.heading=u.aimHeading=p.heading
    u.toX=u.x;u.toZ=u.z;u.hp=u.maxHp;u.state='idle';u.born=this.time
    u.readAt=this.time+this.random()*.24;u.nextShot=this.time+.67+this.random()*.81
    u.moveAt=this.time-this.random()*.08
    this.land.conform(u,u.kind)
  }
  protected ride(u:Actor,carrier:Actor){
    u.post=u.stopAt=u.coverUntil=u.wantDuck=0
    u.watch.run=false
    u.carrier=carrier.id;u.state='aboard';u.target=nobody
    u.x=carrier.x;u.y=carrier.y;u.z=carrier.z;u.heading=carrier.heading
    u.vx=carrier.vx;u.vy=carrier.vy;u.vz=carrier.vz;u.moveAt=this.time
  }
  protected unload(lead:Actor,bodies?:(Actor|ParkedCar)[]){
    const group=this.squads[lead.squad]
    if(!group)return
    for(const id of group.members){
      const u=this.units[id]
      if(u.carrier!==lead.id||u.hp<=0)continue
      bodies??=this.bodies(lead)
      const side=id%2?1:-1
      const wanted=lead.heading+side*(1.73+.33*(id%3))
      for(let j=0;j<12;j++){
        const s=this.land.stand(lead,4.6+j*.61,wanted+j*.54,kit[u.kind].radius+.09,lead.heading)
        if(!this.land.fits(s,u.kind,lead.heading)||occupied(bodies,this.player,u,s.x,s.z,lead.heading))continue
        u.x=s.x;u.z=s.z;u.y=s.y;break
      }
      u.state='moving';u.carrier=nobody;u.target=nobody;u.routeS=lead.routeS
      u.toX=u.x;u.toZ=u.z;u.pace=u.vx=u.vy=u.vz=0
      u.nextShot=this.time+.59+this.random()*.46;u.stopAt=0;u.readAt=this.time;u.moveAt=this.time
    }
  }

  private target(u:Actor,t:Target){
    const d=distSq(u,t),k=kit[u.kind]
    const range=Math.sqrt(d),y=altitude(t),flier=airborne(t)
    if(flier&&u.kind==='skimmer'){
      const {x,z,vx=0,vy=0,vz=0}=t
      return intercept({x:u.x,y:u.y+k.up,z:u.z},{x,y,z,vx,vy,vz},k.speed,1.58)
    }
    const delay=Math.min(1.64,range/k.speed)*(flier?.95:u.target===-1?this.opposition.lead:.63)
    const focus=this.focus
    focus.x=t.x+(t.vx??0)*delay
    focus.y=y+(t.vy??0)*delay
    focus.z=t.z+(t.vz??0)*delay
    return focus
  }

  /** Foliage affects distant sight. A soldier hit by the shooter can pick
   * out repeated flashes through one layer. Two layers, silence or moving
   * off the reported patch hide the shooter again. Solid cover always wins. */
  private screened(u:Actor,p:BattlePlayer,flash=false){
    const flora=this.land.obstacles.flora
    if(!flora||p.ride!=='foot')return false
    const dx=u.x-p.x,dz=u.z-p.z,len=Math.sqrt(dx*dx+dz*dz)
    if(len<22)return false
    const x=dx/len,z=dz/len
    const y=p.y+(p.eyeHeight??1.6-.6*(p.crouch??0))
    const slope=(mid(u)-y)/len
    const left=(Math.min(u.x,p.x)-5)>>6,right=(Math.max(u.x,p.x)+5)>>6
    const first=(Math.min(u.z,p.z)-5)>>6,last=(Math.max(u.z,p.z)+5)>>6
    for(let j=first;j<=last;j++)for(let i=left;i<=right;i++){
      const cell=flora.get(i+j*128)
      if(!cell)continue
      for(const tree of cell.items){
        if(tree.motion)continue
        const a=tree.x-p.x,b=tree.z-p.z,off=Math.abs(a*z-b*x)
        const shape=crowns[tree.index]
        if(off>shape[2]*tree.scale*(.92+.19*tree.warmth))continue
        const along=a*x+b*z
        // The first-person lens already parts the closest leaves.
        if(along<2.6||along>len-.2)continue
        const h=y+slope*along-tree.y,scale=tree.scale*(1.09-.15*tree.warmth)
        if(h>=shape[0]*scale&&h<=shape[1]*scale){
          if(!flash)return true
          flash=false
        }
      }
    }
    return false
  }

  private observe(u:Actor,near:boolean){
    const k=kit[u.kind],eye={x:u.x,y:u.y+k.up-u.crouch*k.duck,z:u.z}
    const aa=u.kind==='aa',manta=u.kind==='skimmer',vision=k.range*(1-.35*(this.land.island.ground.conditions?.mist??0))
    const player=this.player?.invulnerable?undefined:this.player
    let enemy=nobody,best=Infinity,epoch=0
    const inspect=(a:Target,id:number)=>{
      if(u.side===a.side||!live(a))return
      const flying=airborne(a)
      const rise=altitude(a)-eye.y,d=distSq(u,a)+rise**2
      if(d>(flying&&aa?520**2:vision**2))return
      // The Manta can contest a low pass but its slow bolts cannot
      // follow a jet overhead or chase one pulling away at speed.
      if(flying&&manta){
        const receding=(a.x-u.x)*(a.vx??0)+rise*(a.vy??0)+(a.z-u.z)*(a.vz??0)
        if(rise*rise>d*.8||receding>Math.sqrt(d)*40)return
      }
      const rescuing=this.player?.side===u.side&&'target' in a&&a.target===-1
      const recent=id===u.attacker&&this.time-u.hitAt<4
      const noise=this.heard
      const flash=id===-1&&player?.ride==='foot'&&!u.vehicle&&recent&&this.time-u.hitAt<1.6&&noise?.side===a.side&&
        noise.burst===3&&this.time-noise.at<.42&&distSq(noise,a)<7**2
      const favour=flash?.31:id===u.target?.62:recent?.70:1
      // Return fire against nearby armour that has us in its sights or
      // just hit us. A passing vehicle must not distract the gun crew.
      const kind='kind' in a?a.kind:'ride' in a?a.ride:undefined
      const duel=(u.kind==='tank'||manta)&&d<76**2&&(kind==='tank'||kind==='skimmer')
      const returning=duel&&(recent||'target' in a&&a.target===u.id)
      // Distribute fire across the fighting line. An exposed player
      // without backup is still a valid target for the entire squad.
      const pressure=id!==-1||recent?1:player?.ride==='foot'?1+Math.max(0,this.attention-2)*1.8:
        player?.ride==='car'?3.5+this.attention*4:
        kind==='tank'||kind==='skimmer'||kind==='aa'?1+Math.max(0,this.attention-3)*.65:1
      const rank=d*favour*(returning?.28:1)*(flying?.061:rescuing?.45:1)*pressure*(id===-1?this.opposition.priority:1)
      if(rank>=best)return
      const point=this.focus;point.x=a.x;point.z=a.z;point.y=altitude(a)
      if(!this.clearLine(eye,point,u.id,id))return
      if(id===-1&&player&&this.screened(u,player,flash))return
      best=rank;enemy=id;epoch='epoch' in a?a.epoch??0:0
    }
    for(const a of this.grid.near(u.x,u.z,vision,this.scan)){
      if(a.side===u.side||Math.abs(a.x-u.x)>vision||Math.abs(a.z-u.z)>vision)continue
      inspect(a,a.id)
    }
    const pilot=player&&airborne(player)
    if(player&&!pilot)inspect(player,-1)
    // AA can break off to engage a plane. Mantas screen their troops first.
    if(aa||manta&&enemy===nobody){
      if(player&&pilot)inspect(player,-1)
      // Interceptors take priority over a passing supply flight. A
      // pilot or infantry rocket can draw supporting fire onto a lift.
      for(const e of this.extra)if(e.airborne&&(!e.transport||(e.defence?.hull??1)<.7))inspect(e,e.id)
    }
    if(enemy!==nobody){
      if(enemy!==u.target||u.seenEpoch!==epoch){
        // A crew rounding a blind corner needs a moment to pick out a
        // soldier. Renewed peeks and crews already under fire stay fast.
        const surprise=u.vehicle&&enemy===-1&&player?.ride==='foot'&&distSq(u,player)<52**2&&
          this.time-u.lastSeen>1&&this.time-u.hitAt>.8
        // Track the crossing path of a speeding car before opening
        // fire. Taking cover or breaking contact forces a fresh lead.
        const crossing=enemy===-1&&player?.ride==='car'&&Math.hypot(player.vx??0,player.vz??0)>12
        const reaction=enemy===-1&&!crossing?this.opposition.reaction:1
        u.nextShot=Math.max(u.nextShot,this.time+(crossing?1.18:surprise?.98:u.vehicle?.42:.25)*reaction+this.random()*.45*reaction)
        u.exposed=this.time
      }
      const seen=this.actor(enemy)!
      if(airborne(seen)){
        u.watch.x=u.watch.y=u.watch.z=0
      }else{
        u.watch.x=Math.round(seen.x*2)*.5
        u.watch.y=Math.round(altitude(seen)*4)*.25
        u.watch.z=Math.round(seen.z*2)*.5
      }
      u.seenEpoch=epoch;u.lastSeen=this.time
    }
    if(u.target===-1)this.attention--
    if(enemy===-1)this.attention++
    u.target=enemy
    u.readAt=this.time+(near?.13:.34)*(1+this.random()*.65)
  }

  /** A temporary objective for this leg. Keep the final destination and
   * route on the group so the column can resume as soon as the road opens. */
  protected station(g:Group){return this.rallies.get(g.id)}
  private movement(u:Actor,group:Group,target:Target|undefined,running:boolean){
    const camp=this.station(group)
    const goal=camp??this.points[group.point],d=distSq(u,goal),now=this.time
    const vehicle=this.units[group.transport]
    if(group.boardAt>now&&vehicle?.hp>0&&vehicle.squad===group.id){
      if(distSq(u,vehicle)<5.9**2){this.ride(u,vehicle);return}
      u.toX=vehicle.x;u.toZ=vehicle.z;u.wantDuck=0;u.watch.run=true;return
    }

    const report=contact(this.units,group,u,now)
    const underFire=u.watch.pinned>now||now-u.hitAt<1.4
    if(report&&underFire&&(!u.coverUntil||now-u.coverUntil>2.45)&&u.kind!=='drone'){
      // Cool down a failed search too. On open ground the soldier must
      // use the next bound, not re-sample the hillside every frame.
      if(!shelter(this.land,this.sight,this.units,group,u,report,now)){
        u.coverUntil=now;u.coverX=u.coverZ=0
      }
    }
    if(u.coverUntil>now){
      u.toX=u.coverX;u.toZ=u.coverZ
      const moving=(u.x-u.toX)**2+(u.z-u.toZ)**2>.72**2
      u.wantDuck=moving?0:1;u.watch.run=moving;u.stopAt=0
      return
    }
    // Let the muzzle clear the parapet and reacquire a target before
    // leaving a usable firing position. A high wall gives no free shot.
    if(report&&now-u.coverUntil<1.22&&(u.x-u.coverX)**2+(u.z-u.coverZ)**2<1.7**2){
      u.toX=u.x;u.toZ=u.z;u.watch.run=false
      u.wantDuck=u.reloadEnd>now?1:0
      return
    }
    const a=group.escort&&this.player?.side===group.side&&this.player
    if(a&&a.hp>0&&distSq(u,a)<145**2&&(!target||running)){
      // A moving escort holds both shoulders of its leader. With the
      // leader stationary, let scouts investigate a shared contact.
      if(!report||running||distSq(u,a)>21**2){
        const h=running?Math.atan2(a.vx??0,-(a.vz??0)):a.heading
        const az=h+(running?1.17:2.2)*(u.id%2?1:-1),r=running?4+u.id%4:5+u.id%5
        const flank={x:a.x+r*Math.sin(az),z:a.z-r*Math.cos(az)}
        if(running&&distSq(u,a)>9**2)advance(this.land,u,flank,now)
        else{u.toX=flank.x;u.toZ=flank.z}
        u.watch.run=running&&distSq(u,a)>8**2;u.stopAt=0;u.wantDuck=0;return
      }
    }
    const noise=this.heard
    if(noise){
      // Repeated fire beyond the perimeter can draw a scout even while
      // the section is engaged. A close threat or direct sight takes priority.
      const distant=target&&u.target>=0&&distSq(u,target)>25**2
      if((!report||(camp?distant:noise.burst===3&&(!target||distant)))&&
          search(this.land,this.units,u,group,noise,now,!!camp,!!report&&!camp))return
    }
    const far=group.from!==group.point&&d>104**2
    if(far&&!report){
      // If the transport catches its own lead infantry on an open road,
      // board again instead of walking in front of the hull for kilometres.
      if(!target&&d>134**2&&vehicle?.hp>0&&vehicle.squad===group.id&&
        vehicle.target===nobody&&distSq(u,vehicle)<7**2){
        this.ride(u,vehicle);return
      }
      u.watch.run=d<238**2&&(goal.owner!==u.side||goal.contested)
      u.stopAt=u.wantDuck=0
      if(u.post>now&&(u.x-u.toX)**2+(u.z-u.toZ)**2>1.6)return
      const line=this.land.path(group.from,group.point,group.previous)
      // Stagger the files along both verges. Keep the centre available
      // to passing armour and narrow to the road at a tight town turn.
      const rank=group.members.indexOf(u.id)
      const q=approach(line,u,12+rank%2*.65,0)
      const side=(rank+group.id)%2?1:-1
      const offset=side*Math.min(6.7,q.width*.5+(rank<2?.62:1.75))
      const x=q.x+Math.cos(q.heading)*offset,z=q.z+Math.sin(q.heading)*offset
      // At a hairpin the inner shoulder of the outgoing street can
      // land exactly on the incoming lane. Follow the centre through
      // the turn if the shoulder would lose most of the forward step.
      const progress=(x-u.x)*(q.x-u.x)+(z-u.z)*(q.z-u.z)
      let waypoint:XZ=progress>distSq(u,q)*.52&&this.land.open(x,z,kit[u.kind].radius+.09)?{x,z}:q
      if(distSq(waypoint,u)>14**2&&now>=-u.post){
        const detour=this.land.footDetour(u,waypoint,kit[u.kind].radius)
        u.post=detour?now+3.1:-now-1.6
        if(detour)waypoint=detour
      }
      u.toX=waypoint.x;u.toZ=waypoint.z;return
    }
    if(report){
      const travel=(u.x-u.toX)**2+(u.z-u.toZ)**2
      if(now<u.stopAt&&(u.watch.run&&travel>1.4||!u.watch.run&&target&&travel<.1))return
      const lane=far?approach(this.land.path(group.from,group.point,group.previous),u,17):undefined
      push(this.land,this.units,group,u,goal,report,now,lane,!!camp)
    }else if(now>=u.stopAt){
      occupy(this.land,group,u,goal,now,!!camp)
    }
  }

  /** A stopped tank across a narrow street can seal both shoulders.
   * Plan around the buildings and the tank together after a failed
   * step, ignoring fast traffic and the usual passing infantry. */
  private bypass(u:Actor,g:Group,bodies:(Actor|ParkedCar)[]){
    const now=this.time
    const continuing=u.post>0&&now-u.post<.75
    if(u.coverUntil>now||u.post>now||!continuing&&(u.divertUntil<=0||now-u.divertUntil>1)||
        (u.x-u.toX)**2+(u.z-u.toZ)**2<2**2)return
    const hulls=this.obstructions
    hulls.length=0
    for(const a of bodies){
      if(!a.vehicle||a.pace>1.5||distSq(a,u)>16**2||a.kind!=='car'&&!alive(a))continue
      hulls.push(a)
    }
    const p=this.player
    const driver=p&&p.ride&&p.ride!=='foot'&&p.ride!=='jet'&&p.ride!=='fighter'&&
      distSq(p,u)<16**2&&Math.hypot(p.vx??0,p.vz??0)<1.5?p:undefined
    if(!hulls.length&&!driver)return
    const k=kit[u.kind],flag=this.station(g)??this.points[g.point],d=distSq(flag,u)
    const to=!g.escort&&u.target===nobody&&d>flag.radius**2&&d<105**2?flag:{x:u.toX,z:u.toZ}
    const via=this.land.footDetour(u,to,k.radius,
      (x,z)=>occupied(hulls,driver,u,x,z,u.heading))
    if(!via)return
    u.toX=via.x;u.toZ=via.z;u.divertUntil=0
    u.post=u.stopAt=now+Math.min(3.2,.35+Math.sqrt(distSq(u,via))/k.pace)
  }

  protected stepUnits(){
    const units=this.units,time=this.time,player=this.player
    this.attention=0
    for(const a of units)if(a.target===-1&&alive(a))this.attention++
    const pace=player?.ride==='foot'&&player.hp>0?Math.hypot(player.vx??0,player.vz??0):0
    for(const u of units){
      if(u.hp<=0||u.state==='parked'||u.state==='mounted')continue
      if(u.state==='aboard'){this.ride(u,units[u.carrier]);continue}
      const d=player?distSq(player,u):Infinity
      const near=d<260**2
      const dt=time-u.moveAt
      if(dt<1e-7||!near&&dt<(d<620**2?.047:.103))continue
      u.moveAt=time
      const bodies=this.bodies(u)
      const scan=u.readAt<=time
      if(scan)this.observe(u,near)
      const a=this.actor(u.target)
      const target=a&&live(a)&&a.side!==u.side&&('epoch' in a?a.epoch??0:0)===u.seenEpoch?a:undefined
      const group=this.squads[u.squad],k=kit[u.kind]
      const x=u.x,y=u.y,z=u.z
      let relay
      if(u.vehicle){
        if(group&&!target)relay=contact(units,group,u,time)
        if(group&&group.from!==group.point){
          const line=this.land.path(group.from,group.point,group.previous)
          const ground=target&&!airborne(target)?target:undefined
          const camp=this.station(group)
          const remaining=camp?Math.sqrt(distSq(u,camp)):line.at(-1)!.s-u.routeS
          if(remaining<112||ground&&distSq(u,ground)<109**2)this.unload(u,bodies)
          // A 30 m gap leaves the lead soldier alone around a blind bend.
          // Near a hostile flag keep 10 m plus braking distance at 9 m/s².
          const point=this.points[group.point]
          const pushing=group.escort&&player?.side===u.side&&player.hp>0&&player.ride==='foot'&&
            (point.owner!==u.side||point.contested)&&distSq(player,point)<(point.radius+20)**2
          const gap=pushing?10+u.pace*u.pace/18:30
          // Brake on contact, give the dismounts a firing window, then
          // roll forward during the reload instead of outrunning them.
          const supporting=!!ground&&distSq(u,ground)<93**2&&(time-u.exposed<2.8||
            !pushing&&remaining>34&&time-u.lastShot<1.25&&u.reloadEnd<=time)
          const stopping=!!camp&&remaining<24||group.boardAt>time||group.escort&&player?.side===u.side&&d<gap**2||supporting
          roll(this.land,bodies,player,u,line,time,dt,stopping)
        }
      }else if(group){
        const running=pace>6.2&&group.escort&&player?.side===u.side&&group.boardAt<=time&&
          (!target||u.kind!=='heavy'&&u.kind!=='brute'&&d>10**2&&distSq(u,target)>19**2)&&
          u.coverUntil<=time&&d<145**2
        if(scan||group.boardAt>time)this.movement(u,group,target,running)
        if(u.carrier!==nobody)continue
        if(scan&&group.boardAt<=time)this.bypass(u,group,bodies)
        const committed=u.watch.run
        walk(this.land,bodies,player,u,time,dt,running&&d>8**2?pace:committed?k.pace*1.29:0,committed)
      }
      this.land.conform(u,u.kind)
      u.vx=(u.x-x)/dt;u.vy=(u.y-y)/dt;u.vz=(u.z-z)/dt
      const travel=Math.hypot(u.x-x,u.z-z)
      u.gait+=travel
      const moving=travel>.15*dt
      const sentry=!target&&!moving&&!u.vehicle&&group?.order==='guard'&&u.stopAt>time&&time-u.lastSeen>2.4
      const duck=!target&&k.duck&&!u.watch.run&&(u.watch.pinned>time||sentry&&u.id%3===0)?1:u.wantDuck
      u.crouch+=(duck-u.crouch)*Math.min(1,dt*6.8)
      const aim=target?this.target(u,target):undefined
      const facing=moving?Math.atan2(u.vx,-u.vz):u.heading
      const memory=relay??(!u.vehicle&&time-u.lastSeen<2.4&&!u.watch.run?u.watch:undefined)
      // When a guard reaches its post, face out from the flag and scan
      // its sector instead of staring at the last corner it rounded.
      const yaw=aim?bearing(u,aim):memory?bearing(u,memory):
        sentry?bearing(this.points[group.point],u)+.57*Math.sin(time*.83+u.id):u.vehicle?u.heading:facing
      const pitch=aim?Math.atan2(aim.y-u.y-k.up+u.crouch*k.duck,Math.sqrt(distSq(aim,u))):.01
      const elevated=u.kind==='skimmer'&&pitch>1.15
      const tracking=u.target===-1&&player?.ride==='car'
      u.aimHeading=turn(u.aimHeading,yaw,(u.kind==='tank'?1.45:u.vehicle?3.1:tracking?2.45:5.7)*dt)
      u.aimPitch=turn(u.aimPitch,elevated?1.15:pitch,dt*(u.vehicle?1.85:5))
      if(!u.vehicle)u.heading=turn(u.heading,aim||memory||sentry?u.aimHeading:facing,dt*5.2)
      if(aim&&!elevated&&Math.abs(angle(u.aimHeading-yaw))<.08&&Math.abs(pitch-u.aimPitch)<.09){
        // A player can slip behind a branch between two scans. Recheck
        // just before a scheduled shot, leaving rounds in flight alone.
        if(!scan&&u.target===-1&&player&&u.nextShot<=time&&u.reloadEnd<=time&&this.screened(u,player))
          u.readAt=time
        else this.fire(u,aim)
      }
      u.state=u.reloadEnd>time?'reload':u.coverUntil>time?'cover':target||sentry?'aiming':moving?'moving':'idle'
    }
  }
}
