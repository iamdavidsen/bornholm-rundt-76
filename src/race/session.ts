import type {Event as RaceEvent} from './events'
import {lightPlan,type LightPlan} from './thirdLight'
import {makoPlan,makoSplits,type MakoPlan} from './makoFlight'
import {sample,project,type Projection} from './line'
import {Car,collideCars,FIXED_DT,type DriveInput} from '../drive/physics'
import {chassisHeightGap} from '../drive/collision'
import {updateTow} from '../drive/slipstream'
import {setupSpec} from '../drive/setups'
import type {Body} from '../drive/spec'
import {angle,clamp,distance,random,shuffled} from '../math'
import {VEHICLES} from '../render/vehicles'
import {Career,difficulty,type Winnings} from '../profile'
import {Driver} from './ai'
import {highLine} from './crossring'
import {splitGrid,splitPace,splitSide,splitSpacing,station,type SplitChoice,type SplitPlan} from './split'
import {prepareCrests} from './pace'
import {currentRound,entrants as cupEntries,grid as cupGrid} from './championship'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'

export interface Competitor{
  id:number
  car:Car
  s:number
  next:number
  finish:number
  timeLost:number
  resets:number
  hiddenFor:number
  pace?:Driver
  gateTimes:number[]
  way?:SplitChoice
}
export type Signal='count'|'go'|'gate'|'finish'|'return'
const stopped:DriveInput={steer:0,throttle:0,brake:0,handbrake:1}
const noop=()=>{}

/** Match invitations to the actual route. Several nominal road events use
 * gravel, while the island lap has a short quarry section on a fast road run. */
function invitations(event:RaceEvent):readonly Body[]{
  if(event.kind==='cross')return ['dune','pickup','rally','estate']
  if(event.kind==='rally')return ['dune','pickup','rally','estate','rs','sprint']
  if(event.kind==='tour')return ['gt','rs','wedge','rally','muscle','estate','arrow']
  if(event.line.some(p=>p.surface==='gravel'))return ['gt','rs','rally','estate','sprint']
  if(event.id==='fyr'||(event.laps??1)>1)return ['gt','rs','rally','estate','sprint','wedge']
  return ['gt','rs','wedge','muscle','estate','arrow']
}

export function entryList(event:RaceEvent,player:number){
  // Vang and Holm are both front runners. When the driver chooses one
  // of their actual cars, put another entrant on that chassis in the grid.
  if(event.special?.kind==='eclipse')return player===0?[1,4,0]:player===1?[0,6,1]:[0,1,player]
  if(event.special?.kind==='split')return splitGrid(player)
  if(event.field===1)return [player]
  const paired=event.field===20
  const headliner=event.rival??1
  const opponent=headliner===player?(player===0?1:0):headliner
  if(event.field===2)return [opponent,player]
  const rival=event.id==='fyr'||paired||event.rival!==undefined?opponent:undefined
  const eligible=invitations(event)
  const rng=random(event.length*2039)
  const deck=shuffled(VEHICLES.filter(v=>eligible.includes(v.body)),rng)
  const selected=new Set<number>()
  const count=new Map<Body,number>()
  function invite(id:number){
    if(selected.has(id))return
    const car=VEHICLES[id]
    selected.add(id)
    if(paired)selected.add(car.teammate)
    count.set(car.body,(count.get(car.body)??0)+1)
  }
  invite(player)
  if(rival!==undefined)invite(rival)
  if(paired)invite(0)
  // Give each suitable chassis a place before repeating a model. Prefer
  // a different team on repeats. The seed decides otherwise equal choices.
  while(selected.size<event.field){
    let best=-1,score=Infinity
    for(const v of deck){
      if(selected.has(v.id))continue
      const cost=2*(count.get(v.body)??0)+Number(selected.has(v.teammate))
      if(cost<score){score=cost;best=v.id}
    }
    if(best<0)throw Error('Insufficient eligible cars for '+event.id)
    invite(best)
  }
  // Team membership determines entry, never starting position or pace.
  selected.delete(player)
  if(rival!==undefined)selected.delete(rival)
  // The player's team is invited first. Decouple that insertion order
  // from the grid or their teammate always lands in the same slot.
  const qualifiers=[...selected]
  if(paired)qualifiers.sort((a,b)=>a-b)
  const ids=shuffled(qualifiers,rng)
  if(rival!==undefined)ids.unshift(rival)
  const slot=Math.floor(event.field*.52)
  ids.splice(slot,0,player)
  return ids
}
export class Session {
  /** One contest clock, fixed before the grid. The pilot never reads the car. */
  readonly mako?:MakoPlan
  readonly split?:SplitPlan
  private corrected?:boolean
  readonly light?:LightPlan
  readonly outside?:RaceEvent['line']
  readonly ids:number[]
  readonly entrants:Competitor[]
  readonly player:Competitor
  /** Active traffic for driver perception. Finishers stay in entrants for scoring. */
  readonly cars:Car[]
  private readonly commands:DriveInput[]=[]
  private readonly beforeGate:number[]=[]
  private readonly beforeSide:number[]=[]
  elapsed=-3.19
  signals:Signal[]=[]
  result:Winnings|null=null
  wrongWay=0
  missed=false
  gateFlash=0
  impact=0
  resets=0
  private count=4
  private prevAngle=0
  constructor(readonly event:RaceEvent,private career:Career,private island:Island,
      private obstacles:Obstacles,ids?:number[]){
    if(event.kind!=='cross')prepareCrests(event.line,island)
    const round=currentRound(career.data.season??{},event,career.data.current)
    if(event.special?.kind==='eclipse')this.light=lightPlan(event.line,island)
    if(event.special?.kind==='crossring'){
      this.outside=highLine(event)
      prepareCrests(this.outside,island)
    }
    if(event.special?.kind==='split'){
      this.split=event.special.plan
      this.corrected=false
      prepareCrests(this.split.gravel.line,island)
    }
    if(event.special?.kind==='mako'){
      this.mako=makoPlan(career.car.body,career.tune(),career.options.difficulty,island.damp,island.rain)
    }
    this.ids=ids??(round?cupGrid(round.cup,round.entry):entryList(event,career.data.current))
    // A reverse grid changes track position. The original opponent keeps
    // their skill even if winning the previous round put them at the back.
    const rival=round?cupEntries(round.cup,round.entry.driver)[0]:this.ids[0]
    const dif=difficulty[event.special?.kind==='cup'?event.special.difficulty:career.options.difficulty].value
    // Holm fits the same Tarmac kit available in the garage when a faster
    // GT class takes on The Long Way Home. The choice is fixed on the grid.
    const quickDuel=event.id==='duel'&&!event.special&&dif>0&&
      (['gt','wedge','arrow','estate'] as Body[]).includes(career.car.body)
    this.entrants=this.ids.map((id,i)=>{
      const s=3+(event.field-i-1)*(this.split?splitSpacing:3.94)
      const offset=event.field===1?0:event.field===2?1.95:1.75
      const p=sample(event.line,s,(i%2===0?-1:1)*offset)
      const body=VEHICLES[id].body
      const preparedRS=quickDuel&&id===1
      // The time-trial leaderboard always uses the factory chassis.
      const spec=id===career.data.current&&event.special?.kind!=='solo'?
        setupSpec(body,career.data.setups?.[body]??'factory'):preparedRS?setupSpec(body,'tarmac'):undefined
      const car=new Car(body,spec).reset(p.x,p.z,p.heading,island.ground)
      const way:SplitChoice|undefined=this.split?(id===career.data.current?'open':i%2?'tarmac':'gravel'):undefined
      const guide=way==='gravel'?this.split!.gravel.line:i===0&&this.outside?this.outside:event.line
      const front=id===rival||event.special?.kind==='eclipse'||!!this.split&&i===1
      const factor=way?splitPace(way,career.options.difficulty,island.ground.conditions?.mist??0):1
      const pace=id===career.data.current?undefined:new Driver(guide,i,dif,island.ground,id,front,preparedRS,factor)
      const row:Competitor={id,s,car,pace,next:0,finish:0,timeLost:0,resets:0,hiddenFor:0,gateTimes:[]}
      if(way)row.way=way
      return row
    })
    this.player=this.entrants.find(e=>e.id===career.data.current)!
    this.cars=this.entrants.map(t=>t.car)
    if(!this.player)throw new Error('No player on the starting grid')
    this.player.car.controls.parked=true
  }
  routeFor(entry=this.player):Pick<RaceEvent,'line'|'length'|'gates'>{
    return this.split?(entry.way==='gravel'?this.split.gravel:this.split.tarmac):this.event
  }
  fraction(entry=this.player){
    return (this.split?station(this.split,entry.s,entry.way):entry.s)/this.event.length
  }
  /** Allow one late correction after a slide, only inside the fork and
   * before either timing beam. Reversing back to the approach reopens
   * the choice. Crossing the first gate binds the rest of the route. */
  private chooseRoad(plan:SplitPlan){
    const row=this.player,{s,car}=row
    if(row.next!==plan.first)return
    if(s<plan.fork-5){row.way='open';this.corrected=false;return}
    const limit=Math.min(plan.tarmac.gates[row.next].s,plan.gravel.gates[row.next].s)-3
    const chosen=row.way!=='open'
    if(chosen&&(this.corrected||s>=limit))return
    const range=limit-plan.fork+8
    const a=project(plan.tarmac.line,car.x,car.z,plan.fork,range)
    const b=project(plan.gravel.line,car.x,car.z,plan.fork,range)
    const pick=a.distance<=b.distance?a:b
    const way=pick===a?'tarmac':'gravel'
    if(way===row.way||pick.s<plan.fork+8)return
    // On the sharp left, distance along the straight can almost stop
    // advancing. Follow a car already aligned with the gravel promptly,
    // but leave space for one that slides wide before turning in.
    if(pick.s<plan.fork+15&&(chosen||way!=='gravel'||pick.distance>4||
        Math.cos(car.heading-pick.heading)<.8||car.controls.reverse))return
    const margin=Math.abs(a.distance-b.distance)
    if(chosen){
      if(pick.s>=limit||margin<7||pick.distance>plan[way].line[pick.index].width*.5||
          car.controls.reverse||Math.cos(car.heading-pick.heading)<.4)return
      this.corrected=true
    }else if(pick.s<plan.fork+23&&margin<1.5)return
    row.way=way
    row.s=pick.s
  }
  /** Follow the lane the player chose. Either lane still scores on the
   * same centreline, so a change of line cannot earn extra distance. */
  get guidance(){
    if(this.outside){
      const {car,s}=this.player
      // Only switch after committing to the second lane. The two
      // guides are nearly coincident at the split and merge.
      const offset=distance(car,sample(this.event.line,s))
      if(offset>8&&distance(car,sample(this.outside,s))+1.4<offset)return this.outside
    }
    return this.routeFor().line
  }
  get gate(){
    const {gates}=this.routeFor()
    return gates[this.player.next]??gates[gates.length-1]
  }
  /** One timing beam covers both jumps. Keep the HUD over the chosen
   * gravel ramp as the lanes separate and come back together. */
  get gateMarker(){
    const gate=this.gate
    return this.outside&&gate.width>24?sample(this.guidance,gate.s):gate
  }
  get remaining(){return Math.max(0,this.routeFor().length-this.player.s)}
  get lap(){return Math.min(this.event.laps??1,1+Math.floor(this.player.s/this.event.lapLength))}
  get standings(){
    return this.entrants.slice().sort((a,b)=>{
      if(a.finish&&b.finish)return a.finish-b.finish
      if(a.finish||b.finish)return a.finish?-1:1
      return b.next-a.next||(this.split?station(this.split,b.s,b.way)-station(this.split,a.s,a.way):b.s-a.s)
    })
  }
  get position(){
    // Same one-millisecond precision as the timing board. A dead heat
    // goes to the driver. Only the player's crossing can end the race.
    if(this.mako)return Math.round((this.player.finish||this.elapsed)*1000)<=Math.round(this.mako.finish*1000)?1:2
    return this.standings.indexOf(this.player)+1
  }
  get grid(){return this.elapsed<0}
  get go(){return this.elapsed>=0&&this.elapsed<1.09}
  get offCourse(){return this.player.timeLost}
  get checkpointDelta(){
    const n=this.player.next-1
    if(n<0)return null
    if(this.mako){
      const s=this.event.gates[n].s
      const t=Math.abs(s-makoSplits[0])<.1?this.mako.first:Math.abs(s-makoSplits[1])<.1?this.mako.second:0
      return t?this.player.gateTimes[n]-t:null
    }
    let best=Infinity
    // Different roads use distinct timing beams. Compare only opponents
    // who crossed this one until the common clock at the merge.
    const paired=this.split&&n>=this.split.first&&n<this.split.shared
    for(const entry of this.entrants)if(entry!==this.player&&entry.gateTimes[n]>0&&(!paired||entry.way===this.player.way))
      best=Math.min(best,entry.gateTimes[n])
    return best<Infinity?this.player.gateTimes[n]-best:null
  }
  /** Never drop a car past a missed gate or into an oncoming train of rivals. */
  recover(entry=this.player){
    if(this.grid||this.result||entry.finish)return
    const {line,gates,length}=this.routeFor(entry)
    const cap=gates[entry.next]?.s??length
    const prev=gates[entry.next-1]?.s??0
    const here=clamp(entry.s-3,prev+2,cap-29)
    let target=here,best=-Infinity
    for(let i=0;i<14;i++){
      const s=Math.max(.5,here-4.1*i)
      const p=sample(line,s)
      const ahead=sample(line,s+16)
      const behind=sample(line,s-9)
      const kink=Math.abs(angle(ahead.heading-p.heading))+Math.abs(angle(p.heading-behind.heading))
      const clear=this.entrants.every(other=>other===entry||other.finish||distance(other.car,p)>11)
      const score=(clear?65:0)-Math.min(kink,2)*16-i
      if(score>best){best=score;target=s}
      if(clear&&kink<.23)break
    }
    const p=sample(line,target)
    entry.s=target
    entry.car.reset(p.x,p.z,p.heading,this.island.ground,entry.pace?7:0)
    entry.car.controls.parked=entry===this.player
    entry.timeLost=0
    entry.hiddenFor=1.2
    entry.pace?.reset(target)
    entry.resets++
    if(entry===this.player){
      this.missed=false
      this.wrongWay=0
      this.resets++
      this.signals.push('return')
    }
  }
  /** A pack can travel more than 60 m during a recovery. Never restore
   * contact while another car still occupies the returning chassis. */
  private canRejoin(entry:Competitor){
    const c=entry.car,sin=Math.sin(c.heading),cos=Math.cos(c.heading)
    for(const other of this.entrants){
      if(other===entry||other.finish)continue
      const b=other.car,x=b.x-c.x,z=b.z-c.z
      if(x*x+z*z>36||chassisHeightGap(c,b)>1.16)continue
      const angle=b.heading-c.heading
      const along=Math.abs(Math.cos(angle)),across=Math.abs(Math.sin(angle))
      const width=(c.spec.width+b.spec.width*along+b.spec.length*across)*.5
      const length=(c.spec.length+b.spec.length*along+b.spec.width*across)*.5
      if(Math.abs(x*cos+z*sin)<width+.14&&Math.abs(x*sin-z*cos)<length+.25)return false
    }
    return true
  }
  // A slow car can be wedged against the seaward face of a guardrail
  // while still inside the normal checkpoint allowance. Look for an
  // actual barrier beside the car and continuing along its route.
  private trapped(near:Projection){
    const c=this.player.car,{kind}=this.event,{line}=this.routeFor(),road=line[near.index]
    if(kind==='cross'||kind==='rally'||road.surface!=='asphalt'||road.offRoad||
        !c.grounded||c.surface==='asphalt'||c.controls.reverse||c.speed>14&&!this.offCourse)return false
    const verge=Math.abs(near.offset)-road.width*.5
    if(verge<1.7||verge>3.7)return false
    const cs=Math.cos(near.heading),sn=Math.sin(near.heading),side=Math.sign(near.offset)
    if((c.vx*cs+c.vz*sn)*side>1.3||c.vx*sn-c.vz*cs<-1)return false
    // Probe just past the inboard tyre. A gap ahead leaves the exit open.
    const reach=side*(c.spec.width*.5+.24)
    const rail=this.obstacles.at(c.x-cs*reach,c.z-sn*reach,.48)
    if(rail?.kind!=='rail'||c.y>rail.top||c.y+1.6<rail.y-.8||
        Math.abs(sn*rail.cos+cs*rail.sin)<.9)return false
    for(let d=4.5;d<=18;d+=4.5){
      const ahead=sample(line,near.s+d,near.offset-reach)
      if(ahead.surface!=='asphalt'||ahead.offRoad||this.obstacles.at(ahead.x,ahead.z,.68)?.kind!=='rail')return false
    }
    return true
  }
  private locate(entry:Competitor,dt:number,previousNormal:number,previousSide:number){
    const c=entry.car
    const {line,gates,length}=this.routeFor(entry)
    const gate=gates[entry.next]
    const before=entry.s
    const near=project(line,c.x,c.z,before,48)
    entry.s=clamp(near.s,before-Math.max(4,dt*c.speed*3),before+Math.max(4,dt*c.speed*3))
    const dx=c.x-gate.x,dz=c.z-gate.z
    const normal=dx*Math.sin(gate.heading)-dz*Math.cos(gate.heading)
    const lateral=dx*Math.cos(gate.heading)+dz*Math.sin(gate.heading)
    // Sweep the transponder across the timing beam. The instant of
    // intersection determines both the side clearance and the split.
    // Entering from the side beyond a flag or reversing over the stripe
    // cannot count, even if a car finishes its tick between the posts.
    const crossed=previousNormal<=0&&normal>=0&&normal>previousNormal
    const u=crossed?-previousNormal/(normal-previousNormal):0
    const side=previousSide+(lateral-previousSide)*u
    const trapped=entry===this.player&&this.trapped(near)
    if(crossed&&!trapped&&entry.s>gate.s-Math.max(3.1,gate.radius)&&Math.abs(side)<=gate.radius){
      const split=this.elapsed-dt*(1-u)
      entry.next++
      entry.gateTimes.push(split)
      if(entry===this.player){
        this.gateFlash=.85
        this.missed=false
        if(!gate.finish)this.signals.push('gate')
      }
      entry.timeLost=0
      if(gate.finish){
        entry.finish=split
        entry.s=length
        // The renderer handles the run-out. Stop exposing a frozen
        // transponder to the drivers that still need to cross.
        this.cars.splice(this.cars.indexOf(c),1)
        return
      }
    }
    // Projection onto an open route saturates exactly at the finish.
    // Keep measuring along the terminal tangent for missed flags.
    const missed=entry.next<gates.length&&(entry.s>gates[entry.next].s+7||
      gate.finish&&entry.s>gate.s-gate.radius&&normal>7)
    // Across open ground the flags define the course. Drivers can choose
    // their approach to the next gate, including a wider entry to a bend.
    const corridor=this.event.kind==='cross'&&!entry.pace?68:25
    const dry=c.y-this.island.waterline(c.x,c.z)
    const off=missed||trapped||near.distance>corridor||dry<-.12
    if(entry===this.player){
      this.missed=missed
      const wrong=Math.abs(angle(c.heading-near.heading))>1.92&&c.speed>4&&c.forwardSpeed>0
      this.wrongWay=wrong?this.wrongWay+dt:Math.max(0,this.wrongWay-3*dt)
      this.prevAngle=near.heading
    }
    entry.timeLost=off?entry.timeLost+dt:0
    if(entry.timeLost>(missed?1.5:3.3)||dry<-.65||entry.pace?.needsReset)this.recover(entry)
  }
  tick(input:DriveInput,dt=FIXED_DT){
    if(this.result)return
    const start=this.elapsed
    this.elapsed+=dt
    this.gateFlash=Math.max(0,this.gateFlash-dt)
    this.impact=Math.max(0,this.impact-16*dt)
    if(start<0){
      const count=Math.ceil(-this.elapsed)
      if(count!==this.count){
        this.count=count
        this.signals.push(count>0?'count':'go')
      }
      for(const row of this.entrants){
        const c=row.car
        c.throttle=row===this.player?input.throttle:.35+.21*Math.sin(this.elapsed*11+row.id*2.7)
        c.rpm=c.transmission.stage(dt,c.throttle)
        c.brake=1
      }
      return
    }
    const player=this.player,list=this.entrants
    if(this.split)this.chooseRoad(this.split)
    // Everyone observes the same instant. At 200 km/h integrating one
    // car before its neighbour would move it almost half a metre ahead.
    for(let i=0;i<list.length;i++){
      const entry=list[i]
      if(entry.finish)continue
      if(entry.hiddenFor>0){
        entry.hiddenFor=Math.max(0,entry.hiddenFor-dt)
        if(!entry.hiddenFor&&!this.canRejoin(entry))entry.hiddenFor=.12
      }
      const gate=this.routeFor(entry).gates[entry.next]
      const dx=entry.car.x-gate.x,dz=entry.car.z-gate.z
      const sn=Math.sin(gate.heading),cs=Math.cos(gate.heading)
      this.beforeGate[i]=dx*sn-dz*cs
      this.beforeSide[i]=dx*cs+dz*sn
      const reference=this.split?station(this.split,player.s,player.way,entry.way):player.s
      const side=this.split?splitSide(this.split,entry.way,entry.s):0
      this.commands[i]=entry===player?input:entry.pace?.update(entry.car,entry.s,this.cars,reference,dt,side)??stopped
    }
    updateTow(list,dt)
    for(let i=0;i<list.length;i++){
      const entry=list[i]
      if(entry.finish)continue
      entry.car.step(this.commands[i],this.island.ground,dt)
      const impact=this.obstacles.solve(entry.car)
      if(entry===player)this.impact=Math.max(this.impact,impact)
    }
    for(let i=0;i<list.length;i++){
      const a=list[i]
      if(a.finish||a.hiddenFor>0)continue
      for(let j=i+1;j<list.length;j++){
        const b=list[j]
        if(b.finish||b.hiddenFor>0)continue
        const hit=collideCars(a.car,b.car)
        if(a===player||b===player)this.impact=Math.max(this.impact,hit)
      }
    }
    for(let i=0;i<list.length;i++)if(!list[i].finish)this.locate(list[i],dt,this.beforeGate[i],this.beforeSide[i])
    if(this.player.finish){
      this.signals.push('finish')
      const order=this.event.special?.kind==='cup'?this.standings.map(row=>row.id):undefined
      this.result=this.career.record(this.event,this.position,this.player.finish,order,this.player.way)
    }
  }
}
