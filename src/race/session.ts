import type {Event as RaceEvent} from './events'
import {sample,project} from './line'
import {Car,collideCars,FIXED_DT,type DriveInput} from '../drive/physics'
import type {Body} from '../drive/spec'
import {angle,clamp,distance,random,shuffled} from '../math'
import {VEHICLES} from '../render/vehicles'
import {Career,difficulty,type Winnings} from '../profile'
import {Driver} from './ai'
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
  readonly entrants:Competitor[]
  readonly player:Competitor
  /** Active traffic for driver perception. Finishers stay in entrants for scoring. */
  readonly cars:Car[]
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
      private obstacles:Obstacles,readonly ids=entryList(event,career.data.current)){
    const dif=difficulty[career.options.difficulty].value
    this.entrants=ids.map((id,i)=>{
      const s=3+(event.field-i-1)*3.94
      const offset=event.field===2?1.95:1.75
      const p=sample(event.line,s,(i%2===0?-1:1)*offset)
      const car=new Car(VEHICLES[id].body).reset(p.x,p.z,p.heading,island.ground)
      const pace=id===career.data.current?undefined:new Driver(event.line,i,dif,island.ground)
      return {id,s,car,pace,next:0,finish:0,timeLost:0,resets:0,hiddenFor:0,gateTimes:[]}
    })
    this.player=this.entrants.find(e=>e.id===career.data.current)!
    this.cars=this.entrants.map(t=>t.car)
    if(!this.player)throw new Error('No player on the starting grid')
    this.player.car.controls.parked=true
  }
  get gate(){return this.event.gates[this.player.next]??this.event.gates[this.event.gates.length-1]}
  get remaining(){return Math.max(0,this.event.length-this.player.s)}
  get lap(){return Math.min(this.event.laps??1,1+Math.floor(this.player.s/this.event.lapLength))}
  get standings(){
    return this.entrants.slice().sort((a,b)=>{
      if(a.finish&&b.finish)return a.finish-b.finish
      if(a.finish||b.finish)return a.finish?-1:1
      return b.next-a.next||b.s-a.s
    })
  }
  get position(){return this.standings.indexOf(this.player)+1}
  get grid(){return this.elapsed<0}
  get go(){return this.elapsed>=0&&this.elapsed<1.09}
  get offCourse(){return this.player.timeLost}
  get checkpointDelta(){
    const n=this.player.next-1
    if(n<0)return null
    let best=Infinity
    for(const entry of this.entrants)if(entry!==this.player&&entry.gateTimes[n]>0)best=Math.min(best,entry.gateTimes[n])
    return best<Infinity?this.player.gateTimes[n]-best:null
  }
  /** Never drop a car past a missed gate or into an oncoming train of rivals. */
  recover(entry=this.player){
    if(this.grid||this.result||entry.finish)return
    const cap=this.event.gates[entry.next]?.s??this.event.length
    const prev=this.event.gates[entry.next-1]?.s??0
    const here=clamp(entry.s-3,prev+2,cap-29)
    let target=here,best=-Infinity
    for(let i=0;i<14;i++){
      const s=Math.max(.5,here-4.1*i)
      const p=sample(this.event.line,s)
      const ahead=sample(this.event.line,s+16)
      const behind=sample(this.event.line,s-9)
      const kink=Math.abs(angle(ahead.heading-p.heading))+Math.abs(angle(p.heading-behind.heading))
      const clear=this.entrants.every(other=>other===entry||other.finish||distance(other.car,p)>11)
      const score=(clear?65:0)-Math.min(kink,2)*16-i
      if(score>best){best=score;target=s}
      if(clear&&kink<.23)break
    }
    const p=sample(this.event.line,target)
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
  private locate(entry:Competitor,dt:number){
    const c=entry.car
    const {line,gates}=this.event
    const gate=gates[entry.next]
    const before=entry.s
    const near=project(line,c.x,c.z,before,48)
    entry.s=clamp(near.s,before-Math.max(4,dt*c.speed*3),before+Math.max(4,dt*c.speed*3))
    const dx=c.x-gate.x,dz=c.z-gate.z
    const normal=dx*Math.sin(gate.heading)-dz*Math.cos(gate.heading)
    const lateral=dx*Math.cos(gate.heading)+dz*Math.sin(gate.heading)
    // An actual gate plane crossing, in order. Overshoot allowance covers a fast fixed tick.
    if(entry.s>gate.s-3.1&&normal>=-.18&&normal<5&&Math.abs(lateral)<=gate.radius){
      entry.next++
      entry.gateTimes.push(this.elapsed)
      if(entry===this.player){
        this.gateFlash=.85
        this.missed=false
        if(!gate.finish)this.signals.push('gate')
      }
      entry.timeLost=0
      if(gate.finish){
        entry.finish=this.elapsed
        entry.s=this.event.length
        // A finisher is already invisible and collision-free. Leaving its
        // frozen pose in the avoidance list can block both lanes at the line.
        this.cars.splice(this.cars.indexOf(c),1)
        return
      }
    }
    const missed=entry.next<gates.length&&entry.s>gates[entry.next].s+7
    // Across open ground the flags define the course. Drivers can choose
    // their approach to the next gate, including a wider entry to a bend.
    const corridor=this.event.kind==='cross'&&!entry.pace?68:25
    const dry=c.y-this.island.waterline(c.x,c.z)
    const off=missed||near.distance>corridor||dry<-.12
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
    const player=this.player
    for(const entry of this.entrants){
      if(entry.finish)continue
      entry.hiddenFor=Math.max(0,entry.hiddenFor-dt)
      const cmd=entry===player?input:entry.pace?.update(entry.car,entry.s,this.cars,player.s,dt)??stopped
      entry.car.step(cmd,this.island.ground,dt)
      const impact=this.obstacles.solve(entry.car)
      if(entry===player)this.impact=Math.max(this.impact,impact)
    }
    const list=this.entrants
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
    for(const e of list)if(!e.finish)this.locate(e,dt)
    if(this.player.finish){
      this.signals.push('finish')
      this.result=this.career.record(this.event,this.position,this.player.finish)
    }
  }
}
