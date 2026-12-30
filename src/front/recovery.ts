import {angle,clamp,damp,distSq,ease,mix,sat,type XYZ} from '../math'
import {service,stations,type Craft} from '../race/airspace'
import {airfield} from '../world/airfield'
import {carrier,deckHeight,shipMark} from '../world/flotilla'
import {onDeck} from './deck'
import type {Obstacles} from '../world/obstacles'
import type {BattleView} from './battleTypes'
import type {Sortie} from './flights'
import type {Operator} from './operator'
import type {Orders} from './sides'

export type RecoveryPhase='flight'|'armed'|'final'|'rollout'|'hover'|'descent'|'service'|'ready'|'lift'
export type RecoverySite='ronne'|'deck'|'ground'|'portal'
export type StandSite=Exclude<RecoverySite,'portal'>
export const talonClearance=2.36
export const approachSpeed=(units:'km/h'|'mph')=>units==='mph'?'242 mph':'390 km/h'
type Base='ronne'|'deck'
interface Lane {x:number;z:number;heading:number;site:Base}
const strips:Lane[]=[
  {...airfield.pos(airfield.left+64,airfield.center),heading:airfield.strip.heading,site:'ronne'},
  {...airfield.pos(airfield.right-64,airfield.center),heading:airfield.strip.heading-Math.PI,site:'ronne'},
  // Follow the painted angled deck, clear of the parked flight on both sides.
  {...shipMark(carrier,-7.2,-112,deckHeight,8.5),site:'deck'}
]
const entry=605,glide=.143
const taxi=shipMark(carrier,9.4,42,deckHeight)
const point=()=>({x:0,y:0,z:0})
const height=(a:Sortie,x:number,z:number)=>Math.max(a.island.height(x,z),a.island.waterline(x,z))

/** A coupled approach starts with the aircraft's exact position and
 * velocity. The runway tangent at the other end becomes the wheel roll.
 * The same interpolation steers the taxi turn onto the launch rail. */
class Leg {
  private readonly start=point()
  private readonly initial=point()
  private readonly end=point()
  private readonly final=point()
  private seconds=0
  private time=0
  begin(f:Craft,x:number,y:number,z:number,heading:number,speed:number,vy:number,seconds:number){
    const a=this.start,b=this.end,v=this.initial,w=this.final
    a.x=f.x;a.y=f.y;a.z=f.z
    b.x=x;b.y=y;b.z=z
    v.x=f.vx;v.y=f.vy;v.z=f.vz
    w.x=Math.sin(heading)*speed;w.y=vy;w.z=-Math.cos(heading)*speed
    this.seconds=seconds;this.time=0
  }
  sample(q:XYZ,u:number){
    const a=this.start,b=this.end,v=this.initial,w=this.final
    const t=ease(u),k=this.seconds*u*(1-u)
    q.x=mix(a.x,b.x,t)+k*mix(v.x,-w.x,u)
    q.y=mix(a.y,b.y,t)+k*mix(v.y,-w.y,u)
    q.z=mix(a.z,b.z,t)+k*mix(v.z,-w.z,u)
  }
  fly(f:Craft,dt:number){
    const a=this.start,b=this.end,v=this.initial,w=this.final
    const u=sat((this.time+=dt)/this.seconds),k=6*u*(1-u)/this.seconds
    const left=(1-u)*(1-3*u),right=u*(3*u-2)
    this.sample(f,u)
    f.vx=k*(b.x-a.x)+left*v.x+right*w.x
    f.vy=k*(b.y-a.y)+left*v.y+right*w.y
    f.vz=k*(b.z-a.z)+left*v.z+right*w.z
    f.speed=Math.hypot(f.vx,f.vy,f.vz)
    return u
  }
}

/** Owned by Sortie only. Idle flight doesn't survey landing sites or
 * maintain another simulation clock. Distances are in world metres. */
export class Recovery {
  phase:RecoveryPhase='flight'
  site:RecoverySite='ronne'
  readonly touchdown=point()
  x=0;y=0;z=0
  heading=0
  distance=0
  aligning=false
  cross=0
  slope=0
  altitude=0
  progress=0
  hint=''
  private readonly leg=new Leg()
  private readonly probe=point()
  private lane?:Lane
  private stage=0
  private hold=0
  private launchX=0
  private launchZ=0
  private gateSerial=0
  private released=false
  private yaw=0
  private trim=0
  private blocked=''
  private surveyAt=0
  private suggestAt=0
  private slide=0
  private surface=0
  constructor(private readonly air:Sortie){}
  reset(){
    this.phase='flight';this.site='ronne';this.lane=undefined
    this.aligning=false
    this.hint=this.blocked=''
    this.x=this.y=this.z=this.heading=this.distance=this.cross=this.slope=this.altitude=this.progress=0
    this.touchdown.x=this.touchdown.y=this.touchdown.z=0
    this.hold=this.stage=this.gateSerial=this.yaw=this.trim=this.surveyAt=this.surface=0
    this.slide=this.suggestAt=0
  }
  get grounded(){
    return this.phase==='rollout'||(this.phase==='service'||this.phase==='ready')&&this.site!=='portal'
  }
  get canFire(){
    return this.phase==='flight'||this.phase==='armed'||this.phase==='hover'||this.phase==='descent'
  }
  /** The carrier and hangar share a queue with ambient jets. Keep the
   * standby off the occupied lane and the blast deflector folded for taxi. */
  private reserve(base:Base){
    this.air.ready[base]=this.air.time+service[base]-(base==='deck'?1.5:0)
  }
  reserveBay(){
    if(this.site==='ronne'||this.site==='deck')this.reserve(this.site)
  }
  /** A cold start uses the same wheel position, instruments and release
   * as a serviced landing. No taxi or approach is synthesised. */
  stand(f:Craft,site:StandSite){
    this.reset()
    this.site=site;this.heading=f.heading
    const t=this.touchdown
    t.x=f.x;t.z=f.z;t.y=f.y-(site==='ground'?talonClearance:stations[site].stand)
    this.aim(f,t.x,t.y,t.z)
    this.park(f)
    this.progress=1;this.phase='ready';this.hint='Ready to launch'
    this.reserveBay()
  }
  private aim(f:Craft,x:number,y:number,z:number){
    this.x=x;this.y=y;this.z=z
    this.distance=Math.hypot(x-f.x,z-f.z)
  }
  private alignment(f:Craft){
    const h=this.heading,dx=f.x-this.touchdown.x,dz=f.z-this.touchdown.z
    const along=dz*Math.cos(h)-dx*Math.sin(h)
    this.cross=dx*Math.cos(h)+dz*Math.sin(h)
    this.slope=f.y-this.touchdown.y-(this.site==='deck'?stations.deck:stations.ronne).stand-glide*Math.max(0,along)
    return along
  }
  private traffic(base:Base,time:number){
    const roll=2*stations[base].run/(base==='deck'?82:78)
    for(const o of this.air.aircraft)if(o.origin===base&&o.phase==='launch'&&
      this.air.time-o.since+time<roll+1.6)return true
    return false
  }
  private approach(f:Craft,input:Orders,walls:Obstacles){
    let best=Infinity,chosen=strips[0]
    for(const l of strips){
      const u=l.x-entry*Math.sin(l.heading)-f.x,v=l.z+entry*Math.cos(l.heading)-f.z
      const cost=Math.hypot(u,v)-(this.lane===l?85:0)
      if(cost<best){best=cost;chosen=l}
    }
    if(this.lane!==chosen)this.aligning=false
    this.lane=chosen
    const {x,z,heading:h,site:base}=chosen,t=this.touchdown
    this.site=base;this.heading=h
    t.x=x;t.z=z;t.y=base==='deck'?deckHeight:this.air.island.height(x,z)
    const level=t.y+stations[base].stand
    this.aim(f,x-entry*Math.sin(h),level+entry*glide,z+entry*Math.cos(h))
    const along=this.alignment(f),yaw=angle(f.heading-h)
    // At circuit speed the entry gate passes under the nose before a
    // returning pilot can finish the turn. Lead the turn by roughly 1.4 s
    // and keep pointing down the strip until a go-around or a wide miss.
    // This only changes the navigation cue. Coupling still requires every
    // clearance, speed and alignment check below.
    this.aligning=this.distance<115||
      this.aligning&&along>=162&&along<790&&Math.abs(this.cross)<210
    if(this.aligning)this.aim(f,x,level,z)
    // Scale the entry window with the room left to settle the aircraft.
    // Reject a late, steep, fast or crosswise pass without moving it.
    if(along<162){this.hint=Math.abs(yaw)<1.6?'Go around':'Fly to approach';return}
    if(along>610||Math.abs(this.cross)>Math.min(96,along*.21)){this.hint='Fly to approach';return}
    if(Math.abs(yaw)>.46||Math.abs(f.bank)>.92){this.hint=base==='deck'?'Align with deck':'Align with strip';return}
    if(f.speed>109){this.hint='Reduce thrust';return}
    if(input.forward>.32||input.sprint){this.hint='Release thrust';return}
    if(f.pitch<-.37||f.pitch>.23){this.hint='Level the nose';return}
    const band=Math.min(36,along*.101)
    if(this.slope>band){this.hint='Above glide';return}
    if(this.slope<-band){this.hint='Below glide';return}
    const speed=base==='deck'?49:53,sink=2.5
    const time=2*along/(f.speed*Math.cos(yaw)*Math.cos(f.pitch)+speed)
    if(this.traffic(base,time)){this.hint='Traffic on strip';return}
    this.leg.begin(f,x,level,z,h,speed,-sink,time)
    if(base==='deck'){
      // Check the whole curve above the deck. Substituting t=u/(1-u)
      // into the Hermite height gives (gap + b*t + time*sink*t²)/(1+t)³.
      // A low, fast dive can cross the surface even with both ends clear.
      const gap=f.y-level,b=3*gap+time*f.vy
      if(b<0&&b*b>4*gap*time*sink){this.hint='Below glide';return}
    }else{
      const q=this.probe
      // Check the swept wing over the approach trees, including the
      // elevated ground beyond the east threshold. Keep bad passes manual.
      for(let u=0;u<1;u+=5/along){
        this.leg.sample(q,u)
        if(q.y<this.air.island.height(q.x,q.z)+1.9){this.hint='Below glide';return}
        if(q.y>46)continue
        for(let i=-1;i<=1;i++){
          const o=walls.at(q.x+i*4.5*Math.cos(h),q.z+i*4.5*Math.sin(h),3.7)
          if(o&&q.y<o.top+2.35){this.hint='Clear approach trees';return}
        }
      }
    }
    this.phase='final';this.hint='Final approach'
    this.aim(f,x,t.y,z)
  }
  private final(f:Craft,dt:number){
    const u=this.leg.fly(f,dt),h=this.heading
    const yaw=Math.atan2(f.vx,-f.vz)
    const roll=Math.atan2(angle(yaw-f.heading)*f.speed,dt*29)*.67
    f.heading=yaw
    f.bank=damp(f.bank,roll,6,dt)*(1-ease((u-.83)/.17))
    f.pitch=Math.atan2(f.vy,Math.hypot(f.vx,f.vz))+.075*ease((u-.76)/.24)
    f.gear=Math.min(1,f.gear+dt*1.6)
    f.power=damp(f.power,.35,3,dt)
    this.alignment(f)
    if(u<1)return
    const deck=this.site==='deck'
    f.phase='launch';f.bank=0;f.heading=h;f.vy=0
    this.phase='rollout';this.stage=0
    this.hint=deck?'Arresting':'Braking'
    const stop=deck?20:0,run=deck?79:132
    this.leg.begin(f,f.x+Math.sin(h)*run,f.y,f.z-Math.cos(h)*run,h,stop,0,2*run/(f.speed+stop))
  }
  private rollout(f:Craft,dt:number){
    const u=this.leg.fly(f,dt),deck=this.site==='deck'
    if(f.speed>.03)f.heading=Math.atan2(f.vx,-f.vz)
    f.pitch=damp(f.pitch,0,7,dt)
    f.power=damp(f.power,this.stage===1?.36:.18,4,dt)
    if(!deck)f.y=this.air.island.height(f.x,f.z)+stations.ronne.stand
    if(u<1)return
    if(deck&&this.stage===0){
      this.stage=1;this.hint='Taxi to launch bar'
      this.leg.begin(f,taxi.x,f.y,taxi.z,taxi.heading,16,0,4.35)
    }else if(deck&&this.stage===1){
      const a=stations.deck
      this.stage=2
      this.leg.begin(f,a.x,f.y,a.z,a.heading,0,0,2*11/16)
    }else{
      if(deck)this.heading=stations.deck.heading
      this.park(f)
    }
  }
  private stabilise(f:Craft){
    const g=this.air.gate,t=this.touchdown
    const dx=g.x-f.x,dz=g.z-f.z,dy=g.y-f.y,d=Math.hypot(dx,dy,dz)
    const alignment=dx*Math.sin(f.heading)-dz*Math.cos(f.heading)
    if(!g.closing&&g.radius>.95&&d<185&&Math.abs(dy)<64&&
      (d<17||alignment>d*.68)&&f.speed<134){
      // Moor just outside the active face so a new breach still has
      // space at the centre, then turn outward during the charge.
      this.site='portal';this.phase='final';this.gateSerial=g.serial
      this.heading=angle(g.heading+(dx*Math.sin(g.heading)-dz*Math.cos(g.heading)>0?Math.PI:0))
      t.x=g.x+Math.sin(this.heading)*14;t.z=g.z-Math.cos(this.heading)*14;t.y=g.y
      this.leg.begin(f,t.x,t.y,t.z,this.heading,0,0,clamp(2*d/Math.max(58,f.speed),.76,2.4))
      this.aim(f,t.x,t.y,t.z);this.hint='Gateway linked'
      g.pulse=1.1
      return
    }
    this.site='ground';this.phase='hover';this.yaw=0;this.trim=f.pitch
    this.surveyAt=0;this.heading=f.heading
  }
  /** The Talon's wingtips span 21 m. Query several local bins instead
   * of assuming a single centre probe can see a tree in the next bin. */
  private inspect(at:XYZ,war:BattleView,walls:Obstacles,record:boolean){
    let high=-Infinity,low=Infinity,top=-Infinity
    let blocked=''
    const island=this.air.island
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
      if(i*i+j*j>5)continue
      const x=at.x+i*4.45,z=at.z+j*4.45,y=island.height(x,z),sea=island.waterline(x,z)
      const o=walls.at(x,z,3.3)
      if(y<sea+.25)blocked='Open water'
      if(onDeck(x,z)){blocked='Carrier deck';top=Math.max(top,deckHeight)}
      if(o){blocked='Obstructed';top=Math.max(top,o.top)}
      if(!record&&blocked)return blocked
      high=Math.max(high,y,sea);low=Math.min(low,y)
    }
    if(record){
      const t=this.touchdown
      t.x=at.x;t.z=at.z;t.y=high
      this.surface=Math.max(high,top)
    }
    if(blocked)return blocked
    if(high-low>1.82)return 'Uneven ground'
    for(const u of war.units){
      if(u.hp>0&&u.state!=='aboard'&&u.state!=='mounted'&&distSq(u,at)<(u.vehicle?15:11)**2)
        return 'Zone occupied'
    }
    for(const o of war.extra)if(!o.airborne&&o.radius>0&&distSq(o,at)<(o.radius+11)**2)return 'Zone occupied'
    return ''
  }
  private survey(f:Craft,war:BattleView,walls:Obstacles){
    if(war.time<this.surveyAt&&distSq(this.touchdown,f)<.36)return
    this.surveyAt=war.time+.14
    this.blocked=this.inspect(f,war,walls,true)
    if(!this.blocked){this.slide=0;return}
    // Sample along the actual strafe axis, so the pilot can follow a
    // left/right cue without turning or being dragged to a safe spot.
    if(war.time<this.suggestAt)return
    this.suggestAt=war.time+.37
    const c=Math.cos(f.heading),s=Math.sin(f.heading),q=this.probe
    this.slide=0
    for(let d=9;d<=90;d+=9)for(let sign=-1;sign<=1;sign+=2){
      q.x=f.x+sign*d*c;q.z=f.z+sign*d*s
      if(!this.inspect(q,war,walls,false)){this.slide=sign;return}
    }
  }
  private hover(f:Craft,p:Operator,input:Orders,war:BattleView,walls:Obstacles,dt:number){
    const att=1-.5*p.ads
    this.yaw=clamp(this.yaw+input.yaw*att,-1.47,1.47)
    this.trim=clamp(this.trim+input.pitch*att,-1.22,1.23)
    const turn=clamp(this.yaw*5.7,-2.36,2.36)*dt
    this.yaw-=turn;f.heading=angle(f.heading+turn)
    const floor=height(this.air,f.x,f.z),clearance=f.y-floor
    const down=input.forward<-.24,bank=input.side*ease((clearance-3)/9)
    const speed=bank*17
    f.vx=damp(f.vx,Math.cos(f.heading)*speed,2.67,dt)
    f.vz=damp(f.vz,Math.sin(f.heading)*speed,2.67,dt)
    const x=f.x+dt*f.vx,z=f.z+dt*f.vz
    if(clearance<42&&height(this.air,x,z)>f.y-2.15){
      f.vx=f.vz=0
    }else{
      f.x=x;f.z=z
    }
    this.survey(f,war,walls)
    const t=this.touchdown
    this.aim(f,t.x,t.y,t.z)
    this.heading=f.heading
    const canLand=!this.blocked&&Math.hypot(f.vx,f.vz)<2.8
    const cushion=canLand?talonClearance:11
    const remaining=f.y-this.surface-cushion
    const descend=down&&remaining>0
    this.phase=descend?'descent':'hover'
    this.hint=this.slide?(this.slide>0?'Clear land right':'Clear land left'):
      this.blocked||(down?(canLand?'Descending':'Stabilise'):'Hover')
    // At low height lower the nose and level the wings before contact.
    const freedom=ease((clearance-3.1)/10)
    f.pitch=damp(f.pitch,this.trim*freedom,7.65,dt)
    f.bank=damp(f.bank,bank*.19,6,dt)
    const limit=Math.min(32,Math.max(1.3,remaining*1.52))
    const rate=remaining<-.1?Math.min(16,-remaining*3):descend?-limit:0
    f.vy=damp(f.vy,rate,6.8,dt)
    if(f.vy<0)f.vy=Math.max(f.vy,-Math.max(0,remaining)/dt)
    f.y+=f.vy*dt
    f.speed=Math.hypot(f.vx,f.vy,f.vz)
    f.power=damp(f.power,.53+Math.min(.31,Math.abs(f.vy)*.011),5,dt)
    if(canLand&&down&&f.y<=this.surface+cushion+.018&&!this.inspect(f,war,walls,true)){
      f.y=this.surface+cushion;this.park(f)
    }
  }
  private park(f:Craft){
    const portal=this.site==='portal'
    if(!portal)f.phase='launch'
    f.moving(0,f.heading)
    f.bank=0;this.phase='service';this.progress=this.hold=0
    this.hint=f.alien?'Recharging':'Servicing'
    this.launchX=f.x;this.launchZ=f.z
    if(portal){this.air.gate.pulse=1.65;this.yaw=f.heading}
  }
  private maintain(f:Craft,p:Operator,input:Orders,dt:number){
    const portal=this.site==='portal'
    const duration=portal?2.1:f.alien?3.7:3.25
    f.power=damp(f.power,portal?.62:f.alien?.24:.12,3,dt)
    if(this.phase==='service'){
      const tick=dt/duration
      this.progress=Math.min(1,this.progress+tick)
      if(portal)f.heading=angle(this.yaw+angle(this.heading-this.yaw)*ease(this.progress))
      this.air.boost=Math.min(1,this.air.boost+tick)
      this.air.flare=Math.max(0,this.air.flare-tick*6.75)
      if(p.living)p.hp=Math.min(p.maxHp,p.hp+tick*p.maxHp)
      if(this.progress===1){this.phase='ready';this.hint='Ready to launch'}
      return
    }
    if(input.forward<=.32)return
    this.phase='lift';this.hint='Launching';this.hold=0
    if(f.alien){
      f.start('climb',this.air.time)
      if(portal)this.air.gate.pulse=1.8
    }else{
      const base=this.site==='deck'?'deck':'ronne'
      f.origin=base
      f.start('launch',this.air.time);f.gear=1
      this.air.ready[base]=this.air.time+service[base]
      this.air.stats[base]++
    }
  }
  /** Reuse the normal Mako acceleration and rotation curve, referenced
   * to the place the wheels stopped and the actual direction of arrival. */
  runway(f:Craft){
    if(this.phase!=='lift'||this.site!=='ronne')return
    const a=stations.ronne,h=this.heading
    const d=(f.x-a.x)*Math.sin(a.heading)-(f.z-a.z)*Math.cos(a.heading)
    const track=Math.min(a.run,d),island=this.air.island
    f.y+=island.height(this.launchX+Math.sin(h)*track,this.launchZ-Math.cos(h)*track)-
      island.height(a.x+Math.sin(a.heading)*track,a.z-Math.cos(a.heading)*track)
    f.x=this.launchX+Math.sin(h)*d;f.z=this.launchZ-Math.cos(h)*d
    f.moving(f.speed,h,f.pitch)
  }
  private rise(f:Craft,dt:number){
    this.hold+=dt
    const portal=this.site==='portal'
    const thrust=ease((this.hold-(portal?0:.53))/.9)
    f.power=damp(f.power,1,6,dt)
    f.moving(thrust*82,f.heading,.115*thrust)
    if(!portal)f.vy+=Math.sin(Math.PI*sat(this.hold/1.43))*26
    f.x+=f.vx*dt;f.y+=f.vy*dt;f.z+=f.vz*dt
    f.speed=Math.hypot(f.vx,f.vy,f.vz)
    if(thrust===1){f.phase='combat';f.since=this.air.time;this.reset()}
  }
  /** True while the recovery system owns movement for this tick. */
  step(f:Craft,p:Operator,input:Orders,war:BattleView,walls:Obstacles,dt:number){
    if(this.phase==='flight'){
      if(!input.grenade)return false
      this.released=input.forward<=.32
      if(f.alien)this.stabilise(f)
      else this.phase='armed'
    }else if((this.phase==='armed'||this.phase==='final'||this.phase==='hover'||this.phase==='descent')&&
      (input.grenade||this.released&&input.forward>.32&&this.phase!=='armed')){
      this.reset()
      return false
    }
    if(input.forward<=.32)this.released=true
    if(this.phase==='armed'){
      this.approach(f,input,walls)
      if(this.phase==='armed')return false
    }
    this.reserveBay()
    if(this.site==='portal'){
      const g=this.air.gate
      if(g.serial!==this.gateSerial||g.closing){this.reset();return false}
      // A linked Talon holds this aperture open through recharge.
      g.age=Math.min(g.age,6)
    }
    if(this.phase==='final'){
      if(this.site==='portal'){
        const u=this.leg.fly(f,dt)
        f.bank=damp(f.bank,0,6,dt);f.pitch=damp(f.pitch,0,6,dt)
        if(u===1)this.park(f)
      }else this.final(f,dt)
    }else if(this.phase==='rollout')this.rollout(f,dt)
    else if(this.phase==='hover'||this.phase==='descent')this.hover(f,p,input,war,walls,dt)
    else if(this.phase==='service'||this.phase==='ready')this.maintain(f,p,input,dt)
    else if(this.phase==='lift')this.rise(f,dt)
    this.distance=Math.hypot(this.x-f.x,this.z-f.z)
    return true
  }
}
