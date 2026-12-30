import {angle,clamp,distSq,random,sat,type XYZ} from '../math'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {Car,FIXED_DT} from '../drive/physics'
import {Battle} from './battle'
import {approachTo} from './orders'
import {BattleHistory} from './history'
import {district,linked,openTo} from './lines'
import {lateBreak} from './victory'
import {LastShot} from './lastShot'
import {level,opposition} from './opposition'
import {Airbridge,transportId,transportName} from './airbridge'
import {activity,bulletin,type Contact} from './intelligence'
import {approachSeconds,cargoIssue,deliverySite,occupied,turnaround,type Delivery,type Cargo} from './delivery'
import {sample} from '../race/line'
import {AirSupport} from './support'
import type {BattleEvent,BattlePoint,BattlePose,BattleUnit,Ride,Side,UnitKind} from './battleTypes'
import {armour,enemy,flying,fronts,look,range,title,type Kit,type Orders} from './sides'
import {Ballistics,spotContact,target,type Weapon} from './ballistics'
import {Arsenal,Turret,arms} from './arsenal'
import {Operator} from './operator'
import {landing,type Touchdown} from './glide'
import {Transport,type Seat} from './transport'
import {Sortie,type Entry,aircraftId} from './flights'
import {Apron,parkedJet} from './apron'
import {onDeck} from './deck'
import {shock} from './shock'

export interface Deployment {
  side:Side
  kit:Kit
  ride:Ride
  point?:number
  entry?:Entry
  airdrop?:boolean
}
export interface PushOrder {goal:number;stamp:string}
export const onCarrier=(p:Deployment)=>p.side==='human'&&p.entry==='deck'&&
  (p.ride==='jet'||p.ride==='foot'&&!p.airdrop)
/** Keep the proposed destination separate from the legal deployment.
 * A slot can acquire a different relay as the front moves, so include
 * the actual road, route and current order in the confirmation. */
export function planPush(w:Battle,side:Side,goal?:BattlePoint){
  if(!goal)return
  const path=approachTo(w,side,goal)
  if(!path)return
  const current=w.priority(side)?w.directive:undefined
  const resume=!!current&&current.goal===goal.id&&current.road===undefined
  const road=w.crossings.find(q=>q===path.site)?.key
  const stamp=[side,goal.id,path.site.id,road,current?.goal,current?.road,...path.route].join('/')
  return {...path,goal,stamp,resume,replace:!!current&&!resume}
}
export const initialPlan=():Deployment=>({side:'human',kit:'line',ride:'foot'})
export interface Award {text:string;points:number;time:number;count:number}
export interface Package extends XYZ {id:number;born:number;med:boolean}
export interface Spot extends XYZ {target:number;epoch:number;end:number;name:string}
const captionDuration=2.55
export const unitNames:Record<UnitKind,string>={
  rifle:'Ranger',heavy:'Vanguard',drone:'Scout',hunter:'Hunter',brute:'Sentinel',
  tank:title.tank,aa:title.aa,skimmer:title.skimmer
}
// Squad projectiles carry a unit kind, handheld and air hits a weapon id.
const squadGuns:Partial<Record<UnitKind,string>>={
  hunter:arms.alien.pulse,drone:'Light pulse',brute:'Plasma cannon',
  heavy:'Grenade launcher',tank:arms.human.cannon,aa:arms.human.flak,skimmer:arms.alien.plasma
}
export const rankNames=['Volunteer','Pathfinder','Outrider','Sentinel','Vanguard','Ace','Commander','Island legend']
export const rankAt=(value:number)=>clamp(Math.floor(Math.sqrt(Math.max(0,value)/345)),0,rankNames.length-1)
const stats=()=>({kills:0,assists:0,air:0,armour:0,captures:0,deaths:0,points:0,streak:0,longest:0})
const parked=(u:BattleUnit)=>u.state==='parked'||u.state==='mounted'||u.state==='aboard'||u.hp<=0

/** Player controller, score, resupply, inputs and vehicles share a single
 * simulation tick. Menus can suspend it without losing any state. */
export class Campaign {
  readonly p=new Operator()
  readonly lastShot=new LastShot()
  readonly ball=new Ballistics()
  readonly weapons=new Arsenal()
  turret=new Turret()
  private seats=new Map<number,{epoch:number,time:number,gun:Turret}>()
  private seatReady=0
  readonly war:Battle
  readonly history:BattleHistory
  readonly road:Transport
  readonly support:AirSupport
  readonly air:Sortie
  readonly apron:Apron
  readonly supplies:Package[]=[]
  readonly awards:Award[]=[]
  readonly feed:BattleEvent[]=[]
  readonly totals={human:stats(),alien:stats()}
  private hits=new Map<number,number>()
  private pick:()=>number
  private eventId=0
  private nextLanding=0
  private nextScan=0
  dispatch?:Delivery
  private nextDelivery={human:0,alien:0}
  private nextSupply=0
  private nextOrder=0
  private followingCommand=false
  private insertionRoad?:number
  district?:BattlePoint
  crossedAt=-20
  private critical=-10
  private flashId=-1
  private battleStarted=false
  private lives=0
  private serial=0
  private readonly shuttleTargets=new Airbridge()
  contact?:Contact
  private healing=0
  private team:Side='human'
  private lastDeploy=initialPlan()
  lastKill=-10
  lastHit=-10
  lastDamage=0
  lastCapture=-10
  lastTarget=-2
  lastSpot=-10
  lastRank=-10
  lastSupply=-10
  lastDeployAt=-10
  died=-10
  damageCause=''
  caption=''
  captionAt=-10
  private orderAt=-10
  landing?:Touchdown
  objective?:BattlePoint
  order?:BattlePoint
  spot?:Spot
  near?:Seat
  seated=false
  firstPerson=false
  victorySeen=false
  cut=0
  constructor(readonly island:Island,readonly roads:Network,readonly walls:Obstacles,
    readonly car:Car=new Car(),readonly seed=76){
    this.war=new Battle(island,roads,walls,seed)
    this.history=new BattleHistory(this.war)
    this.air=new Sortie(island)
    this.apron=new Apron(this.air,this.war,walls)
    this.support=new AirSupport(this.war,this.air)
    this.road=new Transport(island,roads,walls,car)
    this.pick=random(seed^1066)
  }
  difficulty(value:number){this.war.opposition=this.air.opposition=opposition[level(value)]}
  get time(){return this.war.time}
  get started(){return this.battleStarted}
  /** A checkpoint resumes on the deployment map. Return any occupied
   * armour to a parked state in the copy, without leaving the live seat. */
  checkpoint(){
    const save=this.war.snapshot()
    if(save.mounted!==-1){
      const u=save.units[save.mounted]
      u.state='parked'
      u.vx=u.vy=u.vz=u.pace=0
      u.target=-2
      save.mounted=-1
    }
    return {version:1,seed:this.seed,plan:this.plan,totals:structuredClone(this.totals),
      nextDelivery:{...this.nextDelivery},nextSupport:this.support.checkpoint(),
      victorySeen:this.victorySeen,battle:save,history:this.history.snapshot()}
  }
  restore(data:unknown){
    if(this.started)return false
    const a=data as ReturnType<Campaign['checkpoint']>
    if(!a||a.version!==1||!a.plan||!a.totals||a.battle?.mounted!==-1||!Number.isSafeInteger(a.seed))return false
    const {side,kit,ride,point,entry,airdrop}=a.plan
    if(side!=='human'&&side!=='alien'||!['line','breach','recon'].includes(kit)||
      !(fronts[side] as readonly Ride[]).includes(ride)||
      point!==undefined&&(!Number.isInteger(point)||!this.war.points[point])||
      airdrop!==undefined&&typeof airdrop!=='boolean'||
      entry!==undefined&&!['front','deck','ronne','portal'].includes(entry))return false
    for(const t of ['human','alien'] as const){
      const val=a.totals[t]
      if(!val||Object.keys(stats()).some(key=>{
        const n=val[key as keyof typeof val]
        return !Number.isSafeInteger(n)||n<0||n>1e9
      }))return false
    }
    if(!this.war.restore(a.battle))return false
    this.history.restore(a.history)
    for(const t of ['human','alien'] as const){
      for(const k of Object.keys(stats()) as (keyof ReturnType<typeof stats>)[])this.totals[t][k]=a.totals[t][k]
    }
    this.lastDeploy={side,kit,ride,point,entry}
    if(airdrop!==undefined)this.lastDeploy.airdrop=airdrop
    this.p.side=this.team=side
    for(const side of ['human','alien'] as const){
      const t=a.nextDelivery?.[side]
      this.nextDelivery[side]=Number.isFinite(t)?clamp(t,0,this.time+90):0
    }
    this.support.restore(a.nextSupport)
    this.victorySeen=a.victorySeen===true
    this.battleStarted=true
    this.war.update(0,this.p)
    return true
  }
  get plan(){return {...this.lastDeploy}}
  get alive(){return this.p.living}
  get onFoot(){return this.p.ride==='foot'}
  get armed(){return this.p.ride!=='car'}
  get gun():Weapon{return this.onFoot?this.weapons.weapon:this.turret.weapon}
  get power(){return flying(this.p.ride)?this.air.charge:Math.abs(this.road.power)}
  get stats(){return this.totals[this.team]}
  get rank(){return rankAt(this.stats.points)}
  get headshot(){return this.critical===this.lastHit}
  get respawnIn(){return this.alive?0:Math.max(0,this.died+3.1-this.time)}
  get nextCommand(){return Math.max(0,this.nextOrder-this.time)}
  get result(){return !!this.war.score.winner&&!this.victorySeen}
  get streak(){return this.stats.streak}
  get confirmed(){return this.time-this.lastKill<.315}
  get centre(){return this.onFoot?this.p.eye:this.turret.origin(this.p)}
  get aim(){return this.onFoot?this.weapons.aim(this.p):this.turret.aim(this.p)}
  get inFight(){return this.time-this.p.lastDamage<3.5||this.time-this.lastHit<3.4}
  get level(){return rankNames[this.rank]}
  get viewHeading(){return this.p.aimHeading+(this.onFoot?this.weapons.recoilX:0)}
  get viewPitch(){return this.p.aimPitch+(this.onFoot?this.weapons.recoil:0)}
  get directionHit(){
    const a=this.p.damageFrom,p=this.p
    return a?angle(Math.atan2(a.x-p.x,p.z-a.z)-p.aimHeading):undefined
  }
  name(id:number){
    if(id===-1)return 'You'
    if(id>=transportId){
      const g=this.war.squads[id-transportId]
      return g?transportName(g.side):'Transport'
    }
    if(id===parkedJet)return title[this.apron.body.side==='human'?'jet':'fighter']
    if(id>parkedJet){
      const stand=this.apron.stands.find(s=>s.id===id)
      if(stand)return title[stand.kind]
    }
    if(id>=aircraftId){
      const f=this.air.aircraft[id-aircraftId]
      if(!f)return title.car
      return {anvil:'Anvil',talon:'Talon',needle:'Needle',lark:'Lark V',mako:'Mako V'}[f.kind]
    }
    const u=this.war.units[id]
    return u?unitNames[u.kind]:'Unknown'
  }
  /** Answer direct actions immediately. A nearby assault merits the
   * full banner too, but yields to a new route. Automatic pickups and
   * distant reports can arrive on the same tick as either of them. */
  say(text:string,kind:'action'|'order'|'report'|'routine'='action'){
    if((kind==='routine'||kind==='report')&&this.time-this.orderAt<captionDuration)return
    if(kind==='order'||kind==='report')this.orderAt=this.time
    this.caption=text;this.captionAt=this.time
  }
  get announcement(){return this.time-this.captionAt<captionDuration?this.caption:''}
  get promoted(){
    // A promotion earned at the flag follows the next objective.
    if(this.lastRank<this.orderAt)return false
    const show=Math.max(this.lastRank,this.orderAt+captionDuration)
    return this.time>=show&&this.time-show<2.8
  }
  private award(text:string,points:number){
    const rank=this.rank
    this.stats.points+=points
    if(this.rank>rank)this.lastRank=this.time
    const prev=this.awards[0]
    if(prev&&prev.text===text&&this.time-prev.time<.72){
      prev.count++;prev.points+=points;prev.time=this.time
    }else{
      this.awards.unshift({text,points,time:this.time,count:1})
      if(this.awards.length>5)this.awards.pop()
    }
  }
  /** AI and players use the same persistent theatre after redeployment. */
  deploy(plan:Deployment,operation?:PushOrder){
    const {war,p,road,air}=this
    const side=plan.side
    // Revalidate before retiring the player or spending any reserves.
    const push=operation&&planPush(war,side,war.points[operation.goal])
    if(operation&&(!push||push.stamp!==operation.stamp||push.site.id!==plan.point||
        onCarrier(plan)||flying(plan.ride)&&plan.entry!=='front'))return false
    if(this.alive)this.retire()
    const selected:readonly Ride[]=fronts[side]
    const ride=selected.includes(plan.ride)?plan.ride:'foot'
    const spawn=war.spawn(side,plan.point)
    this.team=side
    this.lastDeploy={...plan,ride,point:plan.point===undefined?undefined:spawn.point}
    this.battleStarted=true
    this.lives++
    p.deploy(side,plan.kit,spawn)
    war.update(0,p)
    this.weapons.reset(side,plan.kit)
    this.ball.clear()
    this.support.clear()
    this.hits.clear()
    this.awards.length=this.feed.length=0
    this.stats.streak=0
    this.spot=this.near=undefined
    this.objective=this.order=undefined
    this.damageCause=this.caption=''
    this.lastShot.clear()
    this.nextSupply=this.nextScan=this.nextOrder=this.nextLanding=0
    this.landing=this.dispatch=undefined
    this.lastKill=this.lastHit=this.lastSupply=this.lastRank=this.lastCapture=this.critical=this.captionAt=this.orderAt=-10
    this.died=-10
    this.healing=0
    this.eventId=war.events.at(-1)?.id??0
    this.firstPerson=false
    const goal=war.points[spawn.point]
    const crossing=war.crossings.find(q=>q.id===spawn.crossing)
    this.insertionRoad=crossing?.key
    this.district=undefined
    this.crossedAt=-20
    const interest=crossing?war.points[crossing.source[enemy(side)]]:this.frontFor({...goal,side},goal)
    // Choosing another active post sends the player there. The squad can
    // finish its earlier mission independently. An automatic deployment
    // still follows that mission, including after loading a checkpoint.
    if(push&&!push.resume)war.order(push.goal.id)
    const local=plan.point!==undefined&&!push
    const assignment=war.command
    const priority=war.priority(side)
    const samePost=crossing?crossing===war.orderedRelay(side):
      (goal.owner!==side||goal.contested)&&(priority?.id??assignment?.point)===goal.id
    this.followingCommand=!!(priority||assignment&&assignment.point>=0)&&(!local||samePost)
    this.order=this.followingCommand&&priority?priority:interest.base&&interest.base!==side?this.frontFor(p,goal):interest
    const toward=this.facing(spawn,crossing??this.order)
    const face=ride==='foot'&&!plan.airdrop?this.approach(spawn,toward):toward
    spawn.heading=p.heading=p.aimHeading=face
    if(flying(ride)){
      air.deploy(p,spawn,plan.entry??(side==='alien'?'portal':'front'),war)
    }else{
      air.release()
      if(ride==='car'||armour(ride)){
        const at=road.bay(war,spawn,ride,side)
        if(at){
          if(ride==='car'){road.park(at,side);road.boardCar(p)}
          else{
            const heading=this.facing(at,crossing??this.order)
            const u=war.spawnVehicle(ride,side,at)
            // Start looking down the same gap the tracks are in. The
            // turret can rotate independently as soon as the player aims.
            const turn=angle(heading-at.heading)
            u.aimHeading=angle(at.heading+clamp(turn,-.22,.22))
            road.mount(p,war,u.id)
          }
        }else this.say('No clear vehicle bay • on foot')
      }
      if(p.ride==='foot'&&onCarrier(plan)){
        p.stop(this.apron.deckSpawn())
      }else if(p.ride==='foot'){
        const path=this.apron.stands.find(s=>s.side===side&&distSq(spawn,s)<245**2)
        const bay=road.bay(war,spawn,'car',side,true,path)
        if(bay)road.park(bay,side)
        this.stageArmour(spawn,path)
        if(plan.airdrop&&ride==='foot')p.drop(this.island,face,war)
      }
      if(air.mode!==2||this.lives===1)air.reset(p,2)
      else air.stepSky(war,p,0)
    }
    this.turret=new Turret()
    this.turret.reset(p)
    this.seated=p.ride!=='foot'
    this.seatReady=0
    this.lastDeployAt=this.time
    this.cut++
    this.updateExtras()
    war.update(0,p)
    this.scan()
    if(push)this.acknowledge(push.goal,war.priority(side),assignment&&war.squads[assignment.squad]?.name)
    return true
  }
  get deliveryWait(){
    return Math.max(0,this.nextDelivery[this.p.side]-this.time,(this.dispatch?.eta??-4)+4-this.time)
  }
  deliveryIssue(kind:Cargo){
    const {p}=this
    if(!this.alive||!this.onFoot||p.airborne||p.swim||p.glide)return 'Request a drop while standing on land'
    if(onDeck(p.x,p.z))return 'Flight deck reserved for aircraft'
    if(!this.war.inRange(p.side,p))return 'No supply route • reconnect to headquarters'
    if(this.dispatch&&this.time<this.dispatch.eta)return 'Transport already inbound'
    if(this.deliveryWait>0)return 'Next vehicle in '+Math.ceil(this.deliveryWait)+' s'
    return cargoIssue(this.road,p,p.side,kind)
  }
  deliver(kind:Cargo){
    const {p,road,war}=this
    const error=this.deliveryIssue(kind)
    if(error)return error
    const at=deliverySite(road,war,p,kind)
    if(!at)return 'No clear drop zone ahead. Face a road or open ground.'
    if(!war.inRange(p.side,at))return 'Landing zone beyond the supply line'
    this.dispatch={...at,id:++this.serial,side:p.side,kind,born:this.time,eta:this.time+approachSeconds,landed:false,resolved:false}
    this.say(title[kind]+' inbound')
    return ''
  }
  private cargo(){
    const {dispatch:d,p,war,road}=this
    if(!d)return
    if(this.time>=d.eta+4){this.dispatch=undefined;return}
    if(!d.resolved&&this.time>=d.eta){
      d.resolved=true
      if(!war.inRange(d.side,d)){
        this.say('Transport recalled • supply line lost')
        return
      }
      if(!p.living||p.ride!=='foot'||occupied(d,d.kind,road,war,p)){
        this.say('Drop waved off • landing zone blocked')
        return
      }
      if(d.kind==='car')road.park(d,d.side)
      else war.spawnVehicle(d.kind,d.side,d)
      d.landed=true
      this.nextDelivery[d.side]=this.time+turnaround[d.kind]
      this.say(title[d.kind]+' delivered')
    }
  }
  private stageArmour(at:BattlePose,path?:XYZ){
    const {p,war,road}=this
    if(war.units.some(u=>u.hp>0&&u.side===p.side&&u.vehicle&&distSq(at,u)<22**2))return
    const kind=p.side==='human'?(this.lives%2===1?'tank':'aa'):'skimmer'
    const bay=road.bay(war,at,kind,p.side,true,path)
    if(bay)war.spawnVehicle(kind,p.side,bay)
  }
  /** Keep the squad's exact deployment point. Look for an open first
   * stride around a wall or tree instead of staring into it at eye level. */
  private approach(at:BattlePose,target:number){
    let best=target,cost=Infinity
    for(const delta of [0,.16,-.16,.33,-.33,.54,-.54,.79,-.79,1.05,-1.05,1.32,-1.32,1.65,-1.65,2.1,-2.1,2.65,-2.65,Math.PI]){
      const h=target+delta,s=Math.sin(h),c=Math.cos(h)
      let effort=Math.abs(delta)*2.62
      if(!this.war.land.open(at.x+.65*s,at.z-.65*c,.64))effort+=17
      for(let d=1.5;d<18;d+=2){
        const x=at.x+d*s,z=at.z-d*c
        const margin=d<5?.78:d<10?1.52:2.17
        const hit=this.walls.at(x,z,margin)
        if(hit&&hit.top>at.y+.94)effort+=d<5?11:d<10?3.5:1.55
        if(d<9&&this.island.height(x,z)<=this.island.waterline(x,z))effort+=6
        if(effort>=cost)break
      }
      if(effort<cost){best=h;cost=effort}
      if(cost<.2)break
    }
    return angle(best)
  }
  private facing(spawn:BattlePose,goal:BattlePoint){
    const axis=Math.atan2(goal.x-spawn.x,spawn.z-goal.z)
    const forward=goal.owner==='neutral'||'source' in goal
    let h=axis,best=145**2
    for(const u of this.war.units){
      if(u.side===this.p.side||parked(u))continue
      const d=distSq(spawn,u)
      if(d<best){
        const bearing=Math.atan2(u.x-spawn.x,spawn.z-u.z)
        // Do not turn a new arrival around to face distant gunfire
        // behind their own column. An immediate threat still takes priority.
        if(forward&&d>36**2&&Math.cos(bearing-axis)<.83)continue
        const hit=this.war.trace({x:spawn.x,y:spawn.y+1.6,z:spawn.z},{x:u.x,y:u.y+1.32,z:u.z})
        if(!hit||hit.target===u.id){h=bearing;best=d}
      }
    }
    // At a wooded approach the direct heading to the point may lead
    // through a hedge. Frame the verge and lead squad along the road.
    if(best>42**2){
      const road=this.roads.nearest(spawn.x,spawn.z)
      const now=sample(road.road.line,road.s)
      const sign=Math.cos(now.heading-h)>=0?1:-1
      const lane=sample(road.road.line,clamp(road.s+sign*24,0,road.road.length))
      const face=Math.atan2(lane.x-spawn.x,spawn.z-lane.z)
      if(road.distance<15&&Math.cos(face-h)>.41&&(!forward||Math.cos(face-axis)>.88)&&distSq(lane,spawn)>12**2)h=angle(h+.89*angle(face-h))
    }
    return h
  }
  /** From a rear sector the next fight can be kilometres away. Share the
   * objective selection with the map without moving or spawning the player. */
  frontFor(p:Pick<Operator,'side'|'x'|'z'>,goal?:BattlePoint){
    const {war}=this
    if(goal&&goal.id>=war.points.length)goal=undefined
    if(goal&&!openTo(goal,p.side)){
      const recover=war.lines.next(p.side,goal.id)
      if(recover)return recover
    }
    if(goal&&!goal.base&&(goal.owner!==p.side||goal.contested))return goal
    // When the last defender is gone, contested stays false until we
    // enter the circle. Keep the rescue on the map and on the compass.
    const sector=goal??district(war.points,p)
    if(!sector.base&&linked(sector,p.side)&&distSq(p,sector)<(sector.radius+60)**2&&
        activity(war,sector,sector.radius+64)[enemy(p.side)])return sector
    const push=this.war.offensive
    if(push){
      const q=this.war.points[push.point]
      if(openTo(q,p.side)&&distSq(p,q)<550**2)return q
    }
    let best=Infinity,at=sector
    for(const q of this.war.points){
      if(q.base||!openTo(q,p.side))continue
      if(!q.contested&&q.owner===p.side)continue
      // Prefer a nearby junction over a dead end, especially one
      // that lets the player open an isolated pocket in a single move.
      const {cut,restore}=war.lines.stakes(q,q.owner===p.side?enemy(p.side):p.side)
      const importance=1+Math.min(3,cut+restore*1.4)*.55
      const d=distSq(p,q)*(q.contested?.55:1)*(sector.links.includes(q.id)?.52:1)/importance
      if(d<best){best=d;at=q}
    }
    return at
  }
  private updateExtras(){
    const list=this.war.extra
    list.length=0
    this.air.populate(list)
    if(this.road.hasCar)list.push(this.road.parked)
    this.apron.populate(this.p,list)
    this.shuttleTargets.populate(this)
  }
  private stow(){
    const u=this.war.mounted
    if(u)this.seats.set(u.id,{epoch:u.epoch,time:this.time,gun:this.turret})
  }
  private swap(){
    if(this.time<this.seatReady)return
    const {p,war,road,air}=this
    if(p.ride==='foot'){
      if(p.glide)return
      const seat=this.apron.near(p,road.closest(p,war))
      if(!seat||!(seat.id===parkedJet?this.apron.board(p):road.mount(p,war,seat.id))){
        this.say('Approach a friendly or empty vehicle')
        return
      }
      this.seated=true
      this.weapons.holster()
      const u=war.mounted,s=u?this.seats.get(u.id):undefined
      if(s&&u&&s.epoch===u.epoch){
        this.turret=s.gun
        this.turret.idle(this.time-s.time)
        this.seats.delete(u.id)
      }else{
        this.turret=new Turret()
        this.turret.reset(p)
      }
      p.protect(0)
      this.near=undefined
      this.say(title[p.ride])
    }else{
      if(flying(p.ride)){
        if(air.recovery.phase==='ready'&&air.recovery.grounded){
          if(!this.apron.leave(p)){this.say('Exit blocked • launch to move clear');return}
        }else{
          if(!air.canEject){this.say(air.rolling?'Clear the runway first':'Wait for ground crew');return}
          const pose={x:p.x,y:p.y+2.7,z:p.z,heading:p.heading},vx=p.vx,vz=p.vz
          air.release(true)
          p.dismount(pose,true)
          p.vx=vx*.12;p.vz=vz*.12;p.vy=2.46
          this.say('Canopy open')
        }
      }else{
        const at=road.exit(p,war)
        if(!at){this.say('Exit blocked • move clear');return}
        const vx=p.vx,vz=p.vz
        this.stow()
        road.release(p,war)
        p.dismount(at,false);p.vx=vx*.37;p.vz=vz*.37
      }
      this.seated=false
      this.weapons.drawn=.26
      this.weapons.actions.push({kind:'equip',weapon:this.weapons.weapon})
    }
    this.seatReady=this.time+.34
    this.firstPerson=false
    this.ball.tracker.clear()
    this.cut++
    this.updateExtras()
    war.update(0,p)
  }
  retire(){
    if(!this.p.living)return
    this.stow()
    this.road.release(this.p,this.war)
    this.air.release()
    this.p.hp=0
    this.war.update(0,this.p)
    this.seated=false;this.died=-10
    this.ball.clear()
    this.support.clear()
    this.cut++
  }

  /** Orders shows the whole operation, even when the compass is pointing
   * to the first open link. A deliberate local deployment stays local. */
  get orderedDestination(){
    const {war,p}=this,d=war.directive
    if(this.followingCommand&&d&&war.priority(p.side))
      return war.orderedRelay(p.side)??war.points[d.goal]
  }
  get orderFocus(){return (this.orderedDestination??this.waypoint)?.id??-1}

  /** A road order resolves to the next sector as the column takes the
   * transmitter. Keep the underlying strategic destination intact. */
  get waypoint(){
    const {p,war}=this
    // Pilots can also cover a selected transmitter. The order ends
    // there if the opposite end is a permanent enemy headquarters.
    const marked=this.followingCommand&&war.orderedRelay(p.side)
    if(marked&&(marked.owner!==p.side||marked.contested||war.points[marked.source[enemy(p.side)]].base))return marked
    if(!flying(p.ride)){
      for(const q of war.crossings){
        if(q.owner===p.side&&!q.contested)continue
        if(this.insertionRoad===q.key||!this.followingCommand&&distSq(p,q)<170**2)return q
      }
    }
    return this.order
  }
  private scan(){
    const {p,war}=this
    const area=district(war.points,p)
    // The sea outside the coast is not a land sector. A small crossing
    // margin also keeps a driver on the road from flickering between towns.
    if(this.island.height(p.x,p.z)<this.island.waterline(p.x,p.z)-.8)this.district=undefined
    else if(!this.district||this.district!==area&&Math.sqrt(distSq(p,area))+13<Math.sqrt(distSq(p,this.district))){
      this.district=area;this.crossedAt=this.time
    }
    this.objective=war.points.find(q=>distSq(p,q)<=q.radius**2&&p.y-q.y<26)??
      war.crossings.find(q=>distSq(p,q)<=q.radius**2&&Math.abs(p.y-q.y)<19)
    this.near=this.onFoot&&!p.glide?this.apron.near(p,this.road.closest(p,war)):undefined
    if(this.insertionRoad!==undefined&&!war.crossings.some(q=>q.key===this.insertionRoad&&
        (q.owner!==p.side||q.contested)&&(p.glide||distSq(p,q)<310**2)))this.insertionRoad=undefined
    this.contact=bulletin(war,p)
    const priority=this.followingCommand&&war.priority(p.side)
    const assignment=this.followingCommand&&war.command
    if(priority){
      // Losing an approach can block an assault without cutting off
      // any owned sector, so the global cutoff count can still be zero.
      if(this.order&&priority!==this.order&&!openTo(this.order,p.side))
        this.say('Supply lost • Retake '+priority.label+' '+priority.name,'order')
      this.order=priority
    }
    else if(assignment&&assignment.side===p.side&&assignment.point>=0&&assignment.until>this.time&&openTo(war.points[assignment.point],p.side))
      this.order=war.points[assignment.point]
    else if(this.followingCommand||!this.order||!openTo(this.order,p.side)||this.order.owner===p.side&&!this.order.contested||
        war.offensive&&distSq(p,war.points[war.offensive.point])<380**2){
      // Re-evaluate the local fight once when the order times out or the
      // assigned squad falls, even if its old target is still hostile.
      this.followingCommand=false
      this.order=this.frontFor(p,this.objective)
    }
    this.nextScan=this.time+.104
  }
  private cutMessage(point:BattlePoint,attacker:Side){
    const link=this.war.lines.next(attacker,point.id)
    return this.p.side!==attacker?point.name+' • Enemy assault cut off':
      link?'Supply lost • Retake '+link.label+' '+link.name:point.name+' • Supply lost'
  }
  /** The next call is about the actual marked sector. A successful
   * capture does not issue orders on the player's behalf. */
  private followUp(point:BattlePoint){
    const {p,war}=this
    this.order=this.frontFor(p,point)
    this.nextScan=0
    const q=this.waypoint
    if(!q||q.base||!linked(point,p.side))return point.name+' • Secured'
    const outlook=war.lines.outlook(q,p.side)
    if(q===point)return point.name+' secured • Hold the line'
    const head=point.label+' secured • '
    if(outlook?.action==='cut')return head+'Take '+q.label+' to cut off '+outlook.labels
    if(outlook?.action==='restore')return head+'Take '+q.label+' to reconnect '+outlook.labels
    return head+(q.owner===p.side?'Defend ':'Push ')+q.label+' '+q.name
  }
  private readEvents(){
    const {p,war}=this
    if(!war.events.length||war.events.at(-1)!.id===this.eventId)return
    let i=war.events.length
    while(i&&war.events[i-1].id>this.eventId)i--
    for(;i<war.events.length;i++){
      const e=war.events[i]
      this.eventId=e.id
      this.history.record(e)
      if(e.kind==='explosion')shock(war.sight,e,e.size)
      if(e.kind==='control'&&this.time-this.orderAt>1)this.say(e.side===p.side?
        'Hold nine sectors for 90s to win':'Break their hold • cut a supply road','order')
      if(e.kind==='broken'&&this.time-this.orderAt>1)this.say(e.side===p.side?'Hold broken • the island is still in play':
        'Hold lost • reconnect nine sectors','order')
      if(e.kind==='secured'&&e.side===p.side)this.say(war.points[e.point].name+' • Objective complete','order')
      if(e.kind==='relay'){
        if(e.source===-1)this.award('Forward relay secured',225)
        const road=war.orderedRelay(p.side)
        const ordered=road&&distSq(road,e)<1
        if(ordered||distSq(p,e)<460**2)this.say(e.side!==p.side?'Enemy controls the relay':
          e.weapon==='column'?'Relay online • armour inbound':'Relay secured',ordered||e.source===-1?'order':'routine')
      }
      if(e.kind==='attack'){
        const point=war.points[e.point]
        if(distSq(p,point)<700**2||point===this.order)
          this.say(point.name+(e.side===p.side?' • Assault force inbound':' • Enemy counterattack'),'report')
      }
      if(e.kind==='stalemate'||e.kind==='rally'){
        const point=war.points[e.point]
        if(distSq(p,point)<540**2||point===this.order)
          this.say(e.weapon==='cutoff'?this.cutMessage(point,e.side):e.weapon==='reserve'?
            point.name+(e.side===p.side?' • Reserves inbound':' • Enemy reserves inbound'):
            point.name+(e.kind==='stalemate'?' • Assault stalled':' • Reinforcements inbound'),
            e.weapon==='cutoff'?'order':'routine')
      }
      if(e.kind==='defence'||e.kind==='breakthrough'){
        const point=war.points[e.point]
        if(e.source===-1)this.award(e.kind==='defence'?'Counterattack repelled':'Breakthrough',400)
        if(distSq(p,point)<700**2||point===this.order){
          const held=e.kind==='defence'
          const result=e.side===p.side?(held?'Line held':'Breakthrough'):(held?'Enemy held the line':'Enemy breakthrough')
          this.say(e.weapon==='cutoff'?this.cutMessage(point,enemy(e.side)):point.name+' • '+result,
            e.weapon==='cutoff'?'order':'routine')
        }
      }
      if(e.kind==='capture'||e.kind==='neutral'){
        const point=war.points[e.point]
        if(e.source===-1){
          this.lastCapture=e.time
          if(e.kind==='capture'){this.stats.captures++;this.award('Sector secured',300)}
          else this.award('Sector neutralised',100)
          if(e.cut)this.award('Supply line cut',150*e.cut)
          if(e.restored)this.award('Supply restored',150*e.restored)
          if(lateBreak(e.stopped))this.award('Last stand',250)
          this.nextSupply=0
        }
        const local=e.source===-1||point===this.order||point===this.objective
        const next=e.kind==='capture'&&e.side===p.side&&point===this.order&&this.followingCommand&&war.priority(p.side)
        const n=e.cut||e.restored
        if(e.stopped&&e.source===-1){
          this.say(point.name+' • Hold broken with '+e.stopped+'s left','order')
        }else if(next&&next!==point){
          const state=e.restored?' reconnected':' secured'
          this.say(point.name+state+' • Push '+next.label+' '+next.name,'order')
        }else if(n){
          const team=(e.side===p.side)===!!e.restored?'Allied':'Enemy'
          this.say(point.label+' • '+team+' supply '+(e.cut?'cut':'restored')+' · '+n+(n===1?' sector':' sectors'),local?'order':'routine')
        }else if(e.kind==='capture'&&e.source===-1&&!this.followingCommand){
          this.say(this.followUp(point),'order')
        }else if(next===point&&war.directive?.assault){
          this.say(point.name+' secured • Hold for 12s','order')
        }else if(local){
          const result=e.kind==='neutral'?e.source===-1?'neutralised':'neutral':e.side===p.side?'secured':'lost'
          this.say(point.name+' • '+result,'order')
        }
      }
      if(e.kind==='impact'&&e.source===-1&&e.size>1.2)this.flashId=e.id
      if(e.kind==='hit'){
        if(e.target===-1){
          const from=e.source>=aircraftId?this.air.aircraft[e.source-aircraftId]:war.units[e.source]
          p.registerDamage(this.time,e.damage,from)
          this.lastShot.hit(war,e)
        }
        if(e.source===-1){
          this.hits.set(e.target,e.time)
          if(e.time-this.lastHit>.29||e.target!==this.lastTarget)this.lastDamage=0
          this.lastHit=e.time;this.lastDamage+=e.damage;this.lastTarget=e.target
          if(e.id===this.flashId+1)this.critical=e.time
        }
      }
      if(e.kind!=='kill')continue
      const mine=e.source===-1,wasMe=e.target===-1
      if(mine||wasMe||distSq(p,e)<184**2){
        this.feed.unshift(e)
        if(this.feed.length>6)this.feed.pop()
      }
      if(wasMe){
        const source=this.name(e.source)
        const gun=squadGuns[e.weapon as UnitKind]??arms[e.side][e.weapon as Weapon]??''
        this.damageCause=source+(gun&&gun!==source?' • '+gun:'')
        this.lastShot.finish(war,p,e)
      }else if(mine){
        const air=e.target>=aircraftId&&e.target<aircraftId+this.air.aircraft.length
        const tank=war.units[e.target]?.vehicle
        this.stats.kills++
        this.stats.streak++
        this.stats.longest=Math.max(this.stats.longest,this.stats.streak)
        this.lastKill=e.time
        if(e.target>=transportId){this.stats.air++;this.award('Airlift intercepted',320)}
        else if(air){this.stats.air++;this.award('Air intercept',220)}
        else if(tank||e.target>=aircraftId){this.stats.armour++;this.award('Vehicle destroyed',180)}
        else{
          this.award(e.weapon==='ram'?'Roadblock cleared':this.headshot?'Precision hit':'Hostile down',this.headshot?125:100)
          this.supplies.push({x:e.x,y:this.island.height(e.x,e.z),z:e.z,id:++this.serial,born:this.time,med:this.pick()<.35})
        }
        if(this.streak%5===0)this.award(this.streak+' streak',this.streak*12)
      }else if(e.side===p.side&&e.time-(this.hits.get(e.target)??-10)<6.35){
        this.stats.assists++;this.award('Squad assist',50)
      }
      this.hits.delete(e.target)
    }
  }
  private resupply(dt:number){
    const {p,objective:q,weapons:w}=this
    const safe=q&&linked(q,p.side)&&!q.contested
    if(safe&&this.time>=this.nextSupply){
      if(w.supply(false)){
        this.lastSupply=this.time
        this.say('Ammunition replenished','routine')
      }
      this.nextSupply=this.time+6.25
    }
    const last=this.time-p.lastDamage
    if(safe&&last>2.65&&p.hp<p.maxHp){
      p.hp=Math.min(p.maxHp,p.hp+dt*p.maxHp*.18)
      this.healing=this.time+.2
    }else if(p.ride!=='foot'&&last>9.2&&p.hp<p.maxHp*.57)
      p.hp=Math.min(p.maxHp*.57,p.hp+dt*p.maxHp*.026)
    for(let i=this.supplies.length-1;i>=0;i--){
      const pack=this.supplies[i]
      if(this.time-pack.born>39){this.supplies.splice(i,1);continue}
      if(!this.onFoot||distSq(p,pack)>2.38**2||Math.abs(p.y-pack.y)>2)continue
      if(pack.med&&p.hp<p.maxHp){
        p.hp=Math.min(p.maxHp,p.hp+43)
        w.actions.push({kind:'pickup',weapon:w.weapon})
        this.say('First aid','routine')
      }else if(w.supply(true))this.say('Ammunition recovered','routine')
      else continue
      this.lastSupply=this.time
      this.supplies.splice(i,1)
    }
  }
  get healingNow(){return this.time<this.healing}
  command(point?:number){
    if(!this.alive)return false
    const q=point===undefined?undefined:this.war.post(point)
    const side=this.p.side
    if(q?.base&&q.base!==side){this.say('Enemy headquarters • cannot be taken');return false}
    const squad=this.war.order(q?.id)
    const next=q&&this.war.priority(side)
    this.insertionRoad=undefined
    this.followingCommand=!!next
    this.order=next??this.frontFor(this.p,this.objective)
    this.acknowledge(q,next,squad?.name)
    return !!(squad||next)
  }
  private acknowledge(q:BattlePoint|undefined,next:BattlePoint|undefined,squad?:string){
    const side=this.p.side
    let message=this.war.squadLift?'Reinforcements inbound':'Regroup'
    if(q&&next){
      const target=this.waypoint??next
      const name='source' in target?target.name:target.label+' '+target.name
      const onward=target!==q&&!('source' in q)?' → '+q.label:''
      message=(target.owner===side?'Defend ':'Push ')+name+onward
    }
    if(squad)message=squad+' • '+message
    const help=this.war.reliefFlight
    if(help)message+=' • Relief in '+Math.ceil(help.eta-this.time)+'s'
    if(!squad&&!next)message=this.war.inRange(side,this.p)?'No squad in range':'No supply route'
    this.say(message,'order')
    this.nextOrder=this.time+(squad||next?2.45:.43)
  }
  /** Only the nearby, marked sector can be reinforced by a quick
   * order. A different destination needs a deliberate map selection. */
  get quickPost(){
    const q=this.waypoint,p=this.p
    if(!q||q===this.objective||p.ads>=.28||distSq(p,q)>=220**2)return
    const at=this.centre,dir=this.aim
    const x=q.x-at.x,y=q.y+4-at.y,z=q.z-at.z
    const cos=(x*dir.x+y*dir.y+z*dir.z)/Math.max(1,Math.hypot(x,y,z))
    if(cos>Math.cos(.155))return q
  }
  private ping(){
    const {p,war}=this
    const at=this.centre,dir=this.aim
    const t=spotContact(war,p.side,at,dir,this.ball.tracker)
    if(t){
      const id=t.id
      this.lastSpot=this.time
      this.spot={x:t.x,y:t.y,z:t.z,target:id,epoch:t.epoch,end:this.time+8.8,name:this.name(id)}
      this.say(this.spot.name+(this.support.mark(p,id)?' • requesting air support':' marked'))
      return
    }
    // Debounce repeated button taps. Explicit orders on the paused
    // map can still change immediately while the clock is stopped.
    if(this.nextCommand)return
    const post=this.quickPost,destination=post&&this.orderedDestination
    // Pinging the marked approach confirms the existing order. Reissuing
    // it here would shorten the route and reset the squad and relief flight.
    if(destination){
      this.acknowledge(destination,war.priority(p.side),war.command&&war.squads[war.command.squad].name)
    }else this.command(post?.id)
  }
  private die(){
    this.died=this.time
    this.stats.deaths++
    this.road.release(this.p,this.war)
    this.air.release(true)
    this.weapons.holster()
    this.cut++
    this.seated=false
    this.near=undefined
    if(!this.damageCause)this.damageCause=this.p.swim?'Lost at sea':this.onFoot?'Fall':'Vehicle lost'
  }
  /** One render frame may contain several input slices. Never multiply
   * a mouse displacement or send an audio cue twice on the next frame. */
  tick(a:Orders,dt=FIXED_DT){
    const {war,p,road,air,ball,weapons}=this
    if(!this.started)return
    this.walls.tick(dt)
    road.coasting(dt)
    const before=p.living
    if(before){
      p.vitals(this.time,dt)
      if(a.use)this.swap()
      if(a.camera&&!this.onFoot){this.firstPerson=!this.firstPerson;this.cut++}
      if(a.light&&p.ride==='car')road.lamps=!road.lamps
      if(this.onFoot){
        p.walk(a,dt,this.island,this.walls,war,weapons)
        road.separateCar(p);this.apron.separate(p)
      }
      else if(p.ride==='car')road.drive(p,a,war,dt)
      else if(armour(p.ride))road.track(p,a,war,dt)
      else{
        const was=air.recovery.phase
        air.pilotStep(war,p,a,dt,this.walls)
        // The rail, runway and vertical lift lock both steering and weapons.
        // Renew cover for just this step. Waiting in a parked aircraft,
        // starting a landing or taking back the controls grants no cover.
        if(air.rolling||air.recovery.phase==='lift')p.protect(Math.max(dt,p.protectedFor))
        if(was==='service'&&air.recovery.phase==='ready')this.turret.reset(p)
        if(!air.canFire)this.ball.tracker.clear()
      }
      if(p.ride==='car'||armour(p.ride)||road.hasCar)this.apron.separateVehicle(p,road)
    }
    air.stepSky(war,p,dt)
    this.updateExtras()
    if(p.living){
      if(this.onFoot)weapons.update(war,p,ball,a,dt)
      else if(this.armed&&(!flying(p.ride)||air.canFire))this.turret.update(war,p,ball,a,dt)
      if(a.ping&&!flying(p.ride))this.ping()
    }
    const pass=this.support.update(p)
    if(pass==='inbound')this.say('Air support inbound')
    if(pass==='missed')this.say('Air support • no clear run')
    ball.update(war,dt)
    war.update(dt,p)
    this.readEvents()
    this.cargo()
    if(this.spot){
      const t=target(war,this.spot.target)
      if(this.time>this.spot.end||!t||t.epoch!==this.spot.epoch)this.spot=undefined
      else {this.spot.x=t.x;this.spot.y=t.y;this.spot.z=t.z}
    }
    if(before&&!p.living)this.die()
    if(!p.living||!p.glide)this.landing=undefined
    else if(!this.landing||this.time>=this.nextLanding){
      this.landing=landing(p,a,this.island,this.walls,this.time)
      this.nextLanding=this.time+1/6
    }
    if(p.living){
      if(this.time>=this.nextScan)this.scan()
      this.resupply(dt)
    }
  }
}
