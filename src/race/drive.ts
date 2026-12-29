import {setupSpec,setups,type Setup} from '../drive/setups'
import type {Career,Location} from '../profile'
import {Car,FIXED_DT,type DriveInput} from '../drive/physics'
import type {Island} from '../world/terrain'
import type {Network,Snap} from '../world/network'
import type {Obstacles} from '../world/obstacles'
import {angle,distance,type XZ} from '../math'
import {project,sample,type RouteSample} from './line'
import {makeEvents,thirdLight,type Event as RaceEvent} from './events'
import {Challenges,challengeDestination,type Challenge} from './challenges'
import {currentRound} from './championship'
import {Stopwatch,type GhostRun} from './ghost'
import {Session} from './session'
import {SkillChain} from './skillChain'
import {makoEvent} from './mako'
import {splitEvent} from './split'
import {crossringEvent} from './crossring'
import {Jumps} from './jumps'
import {Practice} from './practice'
import {sights,type Sight} from './sights'
import {makeTrips,tripDestination,tripRoad,type Trip} from './trips'
import {airfield} from '../world/airfield'
import {playground,playgroundSpawn} from '../world/playground'
import {VEHICLES} from '../render/vehicles'

export const testAreas=[
  {name:'Skidpad',pose:airfield.spawn},
  {name:'Runway',pose:airfield.strip},
  {name:'Dirt jumps',pose:playgroundSpawn}
]
interface Trial {
  id:number
  setup:Setup
  area:number
  time:number
  roadCar:Car
  guide:Guidance|null
  damage:number
}

export interface Destination extends XZ {name:string;id?:string;spot?:string;trip?:string;challenge?:string;runUp?:boolean;via?:XZ}
export interface Guidance {
  target:Destination
  line:RouteSample[]
  s:number
  remaining:number
  roadEnd:number
}
export class Drive {
  readonly events:RaceEvent[]
  /** Selectable road starts include the exhibitions. The championship
   * and time trial calendar remains the same on an existing save. */
  readonly starts:RaceEvent[]
  readonly eclipse:RaceEvent
  readonly split:RaceEvent
  readonly exhibition:RaceEvent
  readonly crossring=crossringEvent()
  readonly places:Sight[]
  private itineraries?:Trip[]
  readonly jumps=new Jumps()
  readonly chain=new SkillChain()
  chainAward={best:false,bonus:0}
  readonly challenges:Challenges
  readonly meters=new Practice()
  car:Car
  session:Session|null=null
  watch:Stopwatch|null=null
  trial:Trial|null=null
  closest:RaceEvent
  nearby:RaceEvent|null=null
  guide:Guidance|null=null
  snap:Snap
  notice:{label:string,detail:string,time:number,paintAward?:string,visit?:{trip:string,index:number,paid:boolean}}|null=null
  town=''
  playerChanged=0
  atAirfield=false
  atJumps=false
  private onRunway=false
  private lastSafe:Location
  private navigateTimer=0
  private saveTimer=0
  private depthTimer=0
  private movingTime=0
  private scan=0
  private travelled=0
  constructor(readonly island:Island,readonly net:Network,readonly obstacles:Obstacles,readonly career:Career){
    this.events=makeEvents(net)
    this.eclipse={...makeEvents(net,[thirdLight])[0],special:{kind:'eclipse'}}
    this.split=splitEvent(net)
    this.starts=[...this.events,this.eclipse,this.split]
    this.exhibition=makoEvent(net)
    this.challenges=new Challenges(net)
    this.places=sights(net)
    const start=this.events[0]
    this.closest=start
    this.car=new Car(career.car.body,setupSpec(career.car.body,career.tune()))
    const saved=career.data.position
    const location=saved&&island.height(saved.x,saved.z)>island.waterline(saved.x,saved.z)+.7&&!obstacles.at(saved.x,saved.z,2.4)?saved:this.spawn(start,19)
    this.lastSafe={...location}
    this.onRunway=distance(location,airfield.strip)<15
    this.car.reset(location.x,location.z,location.heading,island.ground)
    this.car.controls.parked=true
    this.meters.reset(this.car)
    this.snap=net.nearest(location.x,location.z)
    this.checkSurroundings(false)
    this.resumeTrip()
  }
  get trips(){return this.itineraries??=makeTrips(this.net,this.places)}
  tripFor(spot:Sight){return this.trips.find(t=>t.stops.includes(spot))!}
  get trip(){
    const id=this.career.data.activeTrip
    if(!id||this.session||this.trial)return null
    return this.trips.find(t=>t.id===id)??null
  }
  get tripNext(){
    const trip=this.trip
    return trip?this.career.data.trips[trip.id]!.next:0
  }
  private resumeTrip(){
    const trip=this.trip
    if(trip)this.setDestination(tripDestination(trip,this.tripNext))
  }
  startTrip(trip:Trip,restart=false){
    if(this.trial||this.session||!this.trips.includes(trip))return false
    const data=this.career.data
    const bookmark=data.trips[trip.id]??={next:0,done:false}
    if(restart||bookmark.next===trip.stops.length)bookmark.next=0
    data.activeTrip=trip.id
    this.resumeTrip()
    this.save()
    return true
  }
  pauseTrip(){
    if(!this.trip)return false
    delete this.career.data.activeTrip
    this.guide=null
    this.save()
    return true
  }
  private reachedStop(trip:Trip,paid:boolean){
    const bookmark=this.career.data.trips[trip.id]!
    const index=bookmark.next++,complete=bookmark.next===trip.stops.length
    const newPaint=complete&&!bookmark.done
    if(complete){
      bookmark.done=true
      delete this.career.data.activeTrip
      this.guide=null
    }else this.resumeTrip()
    this.save()
    const status=complete?' complete':'   '+bookmark.next+' / '+trip.stops.length
    this.notice={label:trip.stops[index].name,detail:trip.name+status+(paid?'   +450 kr':''),time:newPaint?5:3.6,paintAward:newPaint?trip.id:undefined,
      visit:{trip:trip.id,index,paid}}
  }
  get atCrossring(){
    return !this.session&&!this.trial&&this.atJumps&&this.car.speed<11&&
      (distance(this.car,this.crossring.marker)<30||distance(this.car,playgroundSpawn)<12)
  }
  get atExhibition(){
    return !this.session&&!this.trial&&this.atAirfield&&this.car.speed<11&&distance(this.car,this.exhibition.marker)<48
  }
  spawn(event:RaceEvent,before=14){
    if(event.special?.kind==='mako'||event.special?.kind==='crossring')return sample(event.line,3)
    const p=event.marker,dx=Math.sin(p.heading),dz=-Math.cos(p.heading)
    const near=this.net.nearest(p.x-before*dx,p.z-before*dz)
    const heading=near.heading+(Math.cos(near.heading-p.heading)<0?Math.PI:0)
    return {x:near.x+Math.cos(heading)*1.57,z:near.z+Math.sin(heading)*1.57,heading}
  }
  message(label:string,detail='',time=3){this.notice={label,detail,time}}
  private checkSurroundings(save=true){
    const c=this.car
    this.snap=this.net.nearest(c.x,c.z)
    const q=playground.uv(c.x,c.z)
    this.atJumps=!this.session&&q.u>playground.west-56&&q.u<playground.east+98&&q.v>-163&&q.v<-54
    this.atAirfield=this.atJumps||!this.session&&airfield.contains(c.x,c.z)
    this.town=this.atAirfield?airfield.name:this.net.town(c).name
    let best=Infinity
    for(const e of this.starts){
      const d=distance(c,e.marker)
      if(d<best){best=d;this.closest=e}
    }
    this.nearby=best<39?this.closest:null
    if(!this.session&&!this.trial&&this.snap.distance<this.snap.road.width*.42&&c.grounded&&c.y>.78&&!this.obstacles.at(c.x,c.z,2.5)){
      this.lastSafe={x:c.x,z:c.z,heading:this.snap.heading+(Math.cos(this.snap.heading-c.heading)<0?Math.PI:0)}
    }
    if(this.trial){this.nearby=null;return}
    if(!save)return
    if(best<62&&!this.career.data.visited.includes(this.closest.id)){
      this.career.data.visited.push(this.closest.id)
      this.career.save()
      if(!this.session)this.message('Fast travel unlocked',this.closest.name,2.6)
    }
    if(!this.session){
      const trip=this.trip,stop=trip?.stops[this.tripNext]
      for(const p of this.places){
        const fresh=!this.career.data.spots.includes(p.id)
        if(!fresh&&p!==stop)continue
        if(!(distance(c,p)<p.r))continue
        if(fresh){
          this.career.data.spots.push(p.id)
          this.career.data.cash+=450
          this.career.data.total+=450
        }
        if(trip&&p===stop)this.reachedStop(trip,fresh)
        else{
          this.career.save()
          this.message(p.name,'Landmark '+this.career.data.spots.length+' / '+this.places.length+'   +450 kr')
        }
      }
    }
  }
  setDestination(target:Destination|null){
    const trip=this.trip
    if(trip&&target?.trip!==trip.id)this.pauseTrip()
    if(!target){this.guide=null;return}
    const line=trip&&target.trip===trip.id?tripRoad(this.net,this.car,trip,this.tripNext):this.net.navigate(this.car,target.via??target)
    const p=line.at(-1)!
    const roadEnd=p.s
    const off=distance(p,target)
    // The last metres can be on a beach or among the fields. A dashed
    // bearing takes over from navigation once the public road runs out.
    if(!target.id&&off>7){
      const steps=Math.ceil(off/4)
      for(let i=1;i<=steps;i++){
        const f=i/steps
        line.push({x:p.x+(target.x-p.x)*f,z:p.z+(target.z-p.z)*f,s:p.s+off*f,surface:'gravel',width:5})
      }
    }
    const d=line.length>1?line[line.length-1].s:distance(this.car,target)
    this.guide={target,line,s:0,remaining:d,roadEnd}
    this.navigateTimer=0
  }
  challengeTarget(site:Challenge,ready=false):Destination{
    const car=this.car,entry=site.approach
    // Once on the run-up and heading towards a beam, guide the driver to
    // the beam. Even a player coming from the opposite end can qualify.
    const facing=site.route===this.snap.road&&this.snap.distance<site.route.width&&
      (site.x-car.x)*Math.sin(car.heading)-(site.z-car.z)*Math.cos(car.heading)>0
    if(ready||distance(car,entry)<20||facing&&distance(car,site)<distance(site,entry)+18)
      return {x:site.x,z:site.z,challenge:site.id,name:site.name}
    return {...challengeDestination(site),runUp:true}
  }
  retryChallenge(site:Challenge){
    if(this.trial||this.session||!site||!this.career.data.challenges[site.id])return false
    const {x,z,heading}=site.approach
    const lane=Math.min(1.47,site.route.width*.19)
    const p={x:x+Math.cos(heading)*lane,z:z+Math.sin(heading)*lane,heading}
    this.arrive(this.obstacles.at(p.x,p.z,2.4)?{x,z,heading}:p)
    this.setDestination(this.challengeTarget(site,true))
    return true
  }
  routeTo(event:RaceEvent){
    this.setDestination({...event.marker,id:event.id,name:event.name})
  }
  private navigate(){
    const g=this.guide
    if(!g)return
    if(!g.target.trip&&distance(g.target,this.car)<(g.target.id?30:14)){
      if(g.target.runUp){
        const site=this.challenges.sites.find(s=>s.id===g.target.challenge)
        if(site){this.setDestination(this.challengeTarget(site,true));return}
      }
      if(!g.target.id&&!g.target.spot&&!g.target.challenge)this.message('Waypoint reached',g.target.name)
      this.guide=null;return
    }
    const route=g.line
    if(route.length<2){g.remaining=distance(this.car,g.target);if(g.remaining>24)this.setDestination(g.target);return}
    if(g.roadEnd<route.at(-1)!.s&&g.s>=g.roadEnd-9&&this.snap.distance>8){
      g.remaining=distance(this.car,g.target);g.s=Math.max(g.roadEnd,route.at(-1)!.s-g.remaining);return
    }
    const p=project(route,this.car.x,this.car.z,g.s,145)
    const nearStart=p.s<3&&p.distance>12
    if(p.distance>41||nearStart){
      if(this.snap.distance<16)this.setDestination(g.target)
      return
    }
    g.s=p.s
    g.remaining=route[route.length-1].s-p.s
  }
  /** Score only final wheel and traffic contacts. Calling before the other
   * cars have moved would turn a collision into a paid close pass. */
  tickChain(traffic:readonly {id:number,car:Car}[]){
    const points=this.chain.tick(this,traffic,this.career.options.skills)
    if(!points)return false
    this.chainAward=this.career.recordChain(points)
    return this.chainAward.best
  }
  private clearMeters(){
    this.chain.clear()
    this.jumps.clear()
    this.challenges.clear()
    this.meters.reset(this.car)
  }
  /** A test drive never changes the purchased car, saved position or
   * personal records. Restore the exact free-roam car on return. */
  tryVehicle(id:number,area?:number,setup?:Setup){
    if(this.session||this.trial||!VEHICLES[id]||setup!==undefined&&!setups.includes(setup))return false
    const body=VEHICLES[id].body,tune=setup??this.career.tune(body)
    // The garage and workshop both start at the area for the kit actually fitted.
    area??=tune==='slide'?0:tune==='gravel'?2:tune==='tarmac'?1:body==='dune'||body==='pickup'?2:
      body==='arrow'||body==='wedge'||body==='estate'?1:0
    if(!testAreas[area])return false
    this.trial={id,area,setup:tune,time:120,guide:this.guide,roadCar:this.car,damage:this.obstacles.breakables.down.length}
    this.car=new Car(body,setupSpec(body,tune))
    this.guide=null
    this.testStart(area)
    return true
  }
  testStart(area:number){
    if(!this.trial||!testAreas[area])return
    const {pose:p}=testAreas[area]
    this.trial.area=area
    this.obstacles.breakables.restore(this.trial.damage)
    this.car.reset(p.x,p.z,p.heading,this.island.ground)
    this.car.controls.parked=true
    this.depthTimer=0
    this.clearMeters()
    this.playerChanged++
    this.checkSurroundings(false)
    const kit=this.trial.setup
    this.message(VEHICLES[this.trial.id].model,this.car.spec.drive+'   /   '+kit[0].toUpperCase()+kit.slice(1)+' setup',2.6)
  }
  returnVehicle(){
    if(!this.trial)return
    const {roadCar,guide,damage,id}=this.trial
    this.obstacles.breakables.restore(damage)
    this.trial=null;this.car=roadCar;this.guide=guide
    this.depthTimer=0
    this.notice=null
    this.clearMeters()
    this.playerChanged++
    this.checkSurroundings(false)
    return id
  }
  /** Recovery stays on the apron until the driver leaves the airfield. */
  practice(runway:boolean|'jumps'=false,recovering=false){
    if(this.session||this.trial)return false
    this.onRunway=runway===true
    const p=runway==='jumps'?playgroundSpawn:runway?airfield.strip:airfield.spawn
    this.car.reset(p.x,p.z,p.heading,this.island.ground)
    this.car.controls.parked=true
    this.lastSafe={...p}
    this.depthTimer=0
    this.guide=null
    if(recovering)this.resumeTrip()
    else delete this.career.data.activeTrip
    this.checkSurroundings(false)
    this.clearMeters()
    this.playerChanged++
    this.save()
    this.message(airfield.name,runway==='jumps'?'Dirt jumps   /   Take the left split for height':runway?'Runway 11   /   Timed 400 m':'Skidpad   /   Turn left at the painted mark',2.55)
    return true
  }
  travel(event:RaceEvent){
    if(this.session||this.trial||!this.career.data.visited.includes(event.id))return false
    return this.arrive(this.spawn(event))
  }
  visit(spot:Sight){
    if(this.session||this.trial||!spot||!this.career.data.spots.includes(spot.id))return false
    const {x,z,heading,road}=spot.approach
    // Set down facing the right way for the turn into a sight, clear of
    // the actual buildings and deep water. Travel never grants a reward.
    const delta=Math.atan2(spot.x-x,z-spot.z)
    const facing=heading+(Math.sin(delta-heading)<0?Math.PI:0)
    const shift=Math.min(1.34,road.width*.21)
    const u=x+Math.cos(facing)*shift,v=z+Math.sin(facing)*shift
    const place=this.obstacles.at(u,v,2.4)?{x,z}:{x:u,z:v}
    this.message(spot.name,road.name)
    return this.arrive({...place,heading:facing})
  }
  private arrive(p:Location){
    this.car.reset(p.x,p.z,p.heading,this.island.ground)
    this.car.controls.parked=true
    this.lastSafe=p
    this.depthTimer=0
    this.guide=null
    delete this.career.data.activeTrip
    this.checkSurroundings(false)
    this.clearMeters()
    this.playerChanged++
    this.save()
    return true
  }
  switchVehicle(id:number,setup?:Setup){
    if(this.session||this.trial||!this.career.select(id,setup))return false
    const c=this.car
    const parked=c.y<this.island.waterline(c.x,c.z)+.45||this.obstacles.at(c.x,c.z,2.41)?this.lastSafe:c
    const body=this.career.car.body
    this.car=new Car(body,setupSpec(body,this.career.tune())).reset(parked.x,parked.z,parked.heading,this.island.ground)
    this.car.controls.parked=true
    this.clearMeters()
    this.playerChanged++
    this.checkSurroundings(false)
    this.save()
    return true
  }
  begin(event:RaceEvent,against?:GhostRun|null,guest=false){
    const special=event.special
    if(this.trial||!special&&!this.session&&distance(this.car,event.marker)>42)return false
    const driver=this.career.data.current
    const live=currentRound(this.career.data.season,event,driver)
    if(special?.kind==='cup'&&!live)return false
    if(against&&against.course!==event.id)return false
    this.watch=special?.kind==='solo'?new Stopwatch(against??null,guest):null
    this.save()
    this.obstacles.breakables.restore()
    this.session=new Session(event,this.career,this.island,this.obstacles)
    this.car=this.session.player.car
    this.notice=null
    this.guide=null
    this.depthTimer=0
    this.clearMeters()
    this.playerChanged++
    return true
  }
  end(backToStart=false){
    if(!this.session)return
    const event=this.session.event
    const p=this.session.result&&!backToStart?sample(event.line,event.length-2,1.9):this.spawn(event)
    this.session=null
    if(this.watch&&this.career.tune()!=='factory'){
      // Time trials are homologated. Refit the player's free-roam car on exit.
      const body=this.car.body
      this.car=new Car(body,setupSpec(body,this.career.tune()))
    }
    this.watch=null
    this.car.reset(p.x,p.z,p.heading,this.island.ground)
    this.car.controls.parked=true
    this.lastSafe=p
    this.checkSurroundings(false)
    this.resumeTrip()
    this.clearMeters()
    this.playerChanged++
    this.save()
  }
  reset(){
    if(this.trial){this.testStart(this.trial.area);return}
    if(this.session){this.session.recover();return}
    if(this.atAirfield||(distance(this.car,airfield.pad)<170&&this.snap.distance>35)){
      this.practice(this.atJumps?'jumps':this.onRunway,true)
      return
    }
    const n=this.net.nearest(this.car.x,this.car.z)
    const heading=n.heading+(Math.cos(n.heading-this.car.heading)<0?Math.PI:0)
    const p=n.distance<270?{x:n.x,z:n.z,heading}:this.lastSafe
    this.car.reset(p.x,p.z,p.heading,this.island.ground)
    this.car.controls.parked=true
    this.lastSafe=p
    this.clearMeters()
    this.playerChanged++
    this.depthTimer=0
    if(this.guide)this.setDestination(this.guide.target)
    this.message('Back on the road',n.road.name,1.55)
    this.checkSurroundings(false)
  }
  save(){
    if(!this.session&&!this.trial)this.career.data.position={x:this.lastSafe.x,z:this.lastSafe.z,heading:this.lastSafe.heading}
    this.career.save()
    this.saveTimer=0
  }
  /** Fixed 120 Hz, independent of render resolution and frame rate. */
  tick(cmd:DriveInput){
    const dt=FIXED_DT
    this.obstacles.tick(dt)
    const c=this.car
    if(this.session){
      this.session.tick(cmd)
      this.watch?.update(this.session)
    }
    else {
      c.step(cmd,this.island.ground,dt)
      this.obstacles.solve(c)
      const dry=c.y-this.island.waterline(c.x,c.z)
      this.depthTimer=dry<.03?this.depthTimer+dt:0
      if(dry<-.54||this.depthTimer>.77)this.reset()
      else {
        this.jumps.tick(c,dry,this.trial?null:this.career)
        if(!this.trial){
          const scored=this.challenges.tick(c)
          if(scored){
            const {best,bonus}=this.career.recordChallenge(scored.site,scored.score)
            this.challenges.award(best,bonus)
          }
          if(this.challenges.phase==='live'&&this.guide?.target.challenge===this.challenges.site?.id)this.guide=null
        }
        if(this.atAirfield||this.meters.state!=='idle')this.meters.tick(c,cmd.throttle)
      }
      this.navigateTimer+=dt
      if(this.guide&&this.navigateTimer>.23){this.navigateTimer=0;this.navigate()}
    }
    if(this.trial)this.trial.time=Math.max(0,this.trial.time-dt)
    else this.career.data.mileage+=dt*c.speed
    if(!this.trial)this.career.data.topSpeed=Math.max(this.career.data.topSpeed,c.speed)
    this.scan+=dt
    if(this.scan>.126){this.scan=0;this.checkSurroundings()}
    if(this.notice){this.notice.time-=dt;if(this.notice.time<=0)this.notice=null}
    if((this.saveTimer+=dt)>5)this.save()
  }
}
