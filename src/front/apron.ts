import type {BattleExtra,BattlePose,BattleView,Side} from './battleTypes'
import type {Sortie} from './flights'
import type {Operator} from './operator'
import type {Seat,Transport} from './transport'
import type {Obstacles} from '../world/obstacles'
import {distSq} from '../math'
import {service,stations} from '../race/airspace'
import {airfield} from '../world/airfield'
import {deckHeight} from '../world/flotilla'
import {penetration} from '../world/footprint'
import {clearDeck,wings} from './deck'
import {talonClearance,type StandSite} from './recovery'
import {armour,floorRig,seatHealth,type CraftKind} from './sides'

export const parkedJet=11001
const normal={x:0,z:0}

/** Shared hull for preflight aircraft and the one a pilot leaves on foot.
 * Its proxy owns the hit points until the cockpit takes them back. */
class Hull {
  hp=0
  private bounds={x:0,z:0,hx:0,hz:0,cos:1,sin:0}
  private wing={...this.bounds}
  readonly body:BattleExtra
  constructor(readonly id:number,war:BattleView,destroyed:()=>void){
    this.body={id,x:0,y:0,z:0,side:'human',radius:0,epoch:0,
      hit:(power,_at,source)=>{
        if(this.hp<=0||!this.body.radius)return false
        this.hp-=power
        if(this.hp>0)return false
        this.body.radius=0
        destroyed()
        war.blast(this.body,6,0,'cannon',source)
        return true
      }}
  }
  get x(){return this.body.x}
  get y(){return this.body.y}
  get z(){return this.body.z}
  get heading(){return this.body.box!.heading}
  get side(){return this.body.side}
  get kind():CraftKind{return this.side==='alien'?'fighter':'jet'}
  place(f:BattlePose,side:Side,hp:number){
    const a=this.body,c=Math.cos(f.heading),s=Math.sin(f.heading),alien=side==='alien'
    this.hp=hp
    a.x=f.x;a.z=f.z;a.y=f.y;a.epoch=(a.epoch??0)+1;a.side=side
    a.radius=alien?6.7:5.46
    a.box={width:alien?9.8:4.29,length:alien?14.1:15.5,height:alien?3.11:2.72,
      heading:f.heading,pitch:0,roll:0}
    this.bounds={x:f.x,z:f.z,hx:a.box.width/2,hz:a.box.length/2,cos:c,sin:-s}
    const [aft,halfSpan,halfChord,lo,hi]=wings[alien?'talon':'mako'][0]
    a.wing={aft,halfSpan,halfChord,up:(lo+hi)*.5-(alien?talonClearance:1.947),halfHeight:(hi-lo)*.5}
    this.wing={x:f.x-s*aft,z:f.z+c*aft,hx:halfSpan,hz:halfChord,cos:c,sin:-s}
  }
  reachable(p:Operator){
    return this.hp>0&&p.side===this.side&&Math.abs(p.y-this.y)<=4.5&&
      distSq(p,this)<=(this.kind==='fighter'?12.42:10.45)**2
  }
  separate(p:Operator|Transport['car'],h:number,rig?:{width:number;length:number},car?:Transport['car']){
    if(distSq(p,this)>(rig?19:13)**2||Math.abs(p.y-this.y)>4.8)return
    const q=this.body.wing!
    const r=rig?rig.width*.48:.35
    const wing=p.y<this.y+q.up+q.halfHeight&&p.y+h>this.y+q.up-q.halfHeight
    const dx=Math.sin(p.heading),dz=-Math.cos(p.heading)
    // Three contacts along a vehicle's length keep a bumper or track
    // out of the wing even at an oblique angle. One circle for a walker.
    for(let i=rig?-1:0;i<=(rig?1:0);i++){
      const offset=rig?i*(rig.length*.5-r):0
      for(let j=wing?0:1;j<2;j++){
        const x=p.x+dx*offset,z=p.z+dz*offset
        const d=penetration(j?this.bounds:this.wing,x,z,r,normal)
        if(!d)continue
        if(car){
          car.contact(normal.x,normal.z,d,x,z,.12)
          p.x=car.x;p.z=car.z;p.vx=car.vx;p.vz=car.vz
        }else{
          p.x+=normal.x*d;p.z+=normal.z*d
          if(rig){
            const speed=Math.min(0,p.vx*normal.x+p.vz*normal.z)
            p.vx-=speed*normal.x;p.vz-=speed*normal.z
          }
        }
      }
    }
  }
}

class Stand extends Hull {
  available=true
  active=false
  private returnAt=0
  constructor(id:number,war:BattleView,readonly site:StandSite,pose:BattlePose,readonly number:1|2){
    super(id,war,()=>this.vacate(war.time))
    this.body.stand=true
    const alien=site==='ground'
    this.place(pose,alien?'alien':'human',alien?seatHealth.fighter:seatHealth.jet)
  }
  vacate(time:number){
    this.active=this.available=false
    this.body.radius=0
    this.returnAt=time+32
  }
  replenish(){
    this.returnAt=0
    this.hp=seatHealth[this.kind]
    this.body.radius=this.kind==='fighter'?6.7:5.46
    this.body.epoch=(this.body.epoch??0)+1
  }
  populate(p:Operator,air:Sortie,time:number,list:BattleExtra[]){
    const d=distSq(this,p)
    if(this.returnAt&&time>=this.returnAt&&d>75**2)this.replenish()
    this.available=!this.returnAt&&!air.pilot&&!air.parked&&this.side===p.side
    // Keep the catapult running for observers on the nearest headland
    // (344 m). The ordinary queue is visible out there. Reserve only
    // when the player approaches the ship or sets foot on its deck.
    const range=this.site==='deck'?(this.active?320:285):(this.active?1020:920)
    this.active=this.available&&p.living&&d<range*range
    if(!this.active)return
    // Rønne has two parallel lanes. Only the carrier shares its exact
    // catapult with an ambient jet, so let any underway launch finish.
    if(this.site==='deck'){
      air.ready.deck=air.time+service.deck
      for(const f of air.aircraft)if(f.origin==='deck'&&f.phase==='launch'){
        this.active=this.available=false
        return
      }
    }
    list.push(this.body)
  }
}

export class Apron {
  private readonly personal:Hull
  readonly stands:readonly Stand[]
  get body(){return this.personal.body}
  constructor(private air:Sortie,private war:BattleView,private walls:Obstacles){
    this.personal=new Hull(parkedJet,war,()=>air.release())
    const {island}=air,deck=stations.deck
    const r=airfield.pos(-90,airfield.center+10)
    // Open meadow southwest of Svaneke. Use the same footprint and
    // terrain clearance as the Talon's vertical landing.
    const x=7710,z=4816
    let high=-Infinity
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)if(i*i+j*j<=5){
      high=Math.max(high,island.height(x+i*4.45,z+j*4.45))
    }
    this.stands=[
      new Stand(11002,war,'ronne',{...r,y:island.height(r.x,r.z)+stations.ronne.stand,heading:stations.ronne.heading},1),
      new Stand(11003,war,'deck',{...deck,y:deckHeight+deck.stand},2),
      new Stand(11004,war,'ground',{x,y:high+talonClearance,z,heading:-Math.PI/2},1)
    ]
  }
  deckSpawn(){
    const f=this.stands[1],s=Math.sin(f.heading),c=Math.cos(f.heading)
    f.replenish()
    this.air.ready.deck=this.air.time+service.deck
    // Even in the middle of a departure this mark is well outboard of
    // the moving wing, within reach of the cockpit once the lane clears.
    const x=f.x+c*8.2+s*6.14,z=f.z+s*8.2-c*6.14
    // Look toward the canopy to frame both the probe and the near wing.
    return {x,z,y:deckHeight,heading:Math.atan2(f.x+s*1.25-x,z-f.z+c*1.25)}
  }
  populate(p:Operator,list:BattleExtra[]){
    if(this.air.parked)list.push(this.body)
    else this.body.radius=0
    for(const stand of this.stands)stand.populate(p,this.air,this.war.time,list)
  }
  leave(p:Operator){
    const {air}=this,f=air.pilot
    if(!f||air.recovery.phase!=='ready'||air.recovery.site==='portal')return false
    const c=Math.cos(f.heading),s=Math.sin(f.heading),deck=air.recovery.site==='deck'
    const goal=f.alien?talonClearance:1.947
    for(const [lead,side] of (f.alien?
      [[8.9,3.8],[8.9,-3.8],[10.4,0],[0,11.3],[0,-11.3]]:
      [[5.85,3.76],[5.85,-3.76],[9.46,2],[9.46,-2],[0,7.88],[0,-7.88]])){
      const x=f.x+c*side+s*lead,z=f.z+s*side-c*lead
      const y=deck?deckHeight:air.island.height(x,z)
      const pose={x,y,z,heading:Math.atan2(f.x-x,z-f.z)}
      if(deck?!clearDeck(pose):y<air.island.waterline(x,z)||Math.abs(y+goal-f.y)>1.65||this.walls.at(x,z,.58))continue
      if(this.war.units.some(u=>u.hp>0&&u.state!=='aboard'&&distSq(pose,u)<(u.vehicle?22:1)))continue
      if(!air.park())return false
      this.personal.place(f,p.side,p.hp)
      p.dismount(pose,false)
      return true
    }
    return false
  }
  private get hull(){
    if(this.air.parked)return this.personal
    for(const f of this.stands)if(f.active)return f
  }
  separate(p:Operator){this.hull?.separate(p,p.eyeHeight+.19)}
  separateVehicle(p:Operator,road:Transport){
    const f=this.hull
    if(!f)return
    const {car,parked}=road
    if(armour(p.ride))f.separate(p,3.1,floorRig[p.ride])
    if(p.ride==='car')f.separate(p,1.42,car.spec,car)
    else if(road.hasCar&&distSq(car,f)<19**2){
      // The parking brake still allows a car to coast after a moving exit.
      f.separate(car,1.42,car.spec,car)
      parked.x=car.x;parked.z=car.z;parked.vx=car.vx;parked.vz=car.vz
    }
  }
  private reachable(p:Operator){
    const f=this.hull
    return f?.reachable(p)?f:undefined
  }
  near(p:Operator,other?:Seat):Seat|undefined{
    const f=this.reachable(p)
    if(!f)return other
    // At a wing or nose the closest vehicle centre can be the car the
    // player just left. Allow looking at the aircraft to select it.
    if(other&&distSq(p,other)<distSq(p,f)*.61){
      const plane=Math.cos(p.aimHeading-Math.atan2(f.x-p.x,p.z-f.z))
      const vehicle=Math.cos(p.aimHeading-Math.atan2(other.x-p.x,p.z-other.z))
      if(plane<.85||plane-vehicle<.38)return other
    }
    return {id:parkedJet,x:f.x,y:f.y,z:f.z,heading:f.heading,kind:f.kind}
  }
  board(p:Operator){
    const f=this.reachable(p)
    if(f instanceof Stand){
      if(!this.air.boardStand(p,f,f.hp))return false
      f.vacate(this.war.time)
      return true
    }
    return !!f&&!!this.air.parked&&this.air.embark(p,this.air.parked,f.hp)
  }
}
