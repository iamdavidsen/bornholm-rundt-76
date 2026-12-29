import type {Drive} from './drive'
import type {IslandClock} from './sky'
import type {Airspace,Impact,Wake} from './airspace'
import type {RaceTape} from './replay'
import type {SkyReplay} from './skyReplay'
import type {Strike} from '../world/breakaway'
import type {Session} from './session'

/** These are real, resumable solver states. Interpolated broadcast frames
 * are only used to preview them. All references stay inside this race. */
const slots=81,interval=.1
type Root=Record<string,unknown>
interface Group {
  owner:Root
  numbers:string[]
  flags:string[]
  links:string[]
}

/** Bind scalar fields once, including private tyre, clutch, rack and AI
 * integrators. No graph traversal or object cloning on the hot path.
 * Typed pages retain double precision across repeated branches. The few
 * reference columns are immutable labels or links to existing cars/targets. */
class StateStrip{
  private readonly groups:Group[]=[]
  private width=0
  private links=0
  private readonly pages:{values:Float64Array,refs:unknown[]}[]=[]
  add(element:object,links:string[]=[]){
    const owner=element as Root,numbers:string[]=[],flags:string[]=[]
    for(const key of Object.keys(owner)){
      if(links.includes(key))continue
      switch(typeof owner[key]){
        case 'number':numbers.push(key);break
        case 'boolean':flags.push(key);break
        case 'string':links.push(key);break
      }
    }
    this.groups.push({owner,numbers,flags,links})
    this.width+=numbers.length+flags.length
    this.links+=links.length
  }
  get bytes(){return this.pages.length*(this.width+this.links)*8}
  write(slot:number){
    const page=this.pages[slot]??={values:new Float64Array(this.width),refs:new Array(this.links)}
    const {values,refs}=page
    let i=0,j=0
    for(const g of this.groups){
      for(const k of g.numbers)values[i++]=g.owner[k] as number
      for(const k of g.flags)values[i++]=g.owner[k]?1:0
      for(const k of g.links)refs[j++]=g.owner[k]
    }
  }
  read(slot:number){
    const {values,refs}=this.pages[slot]
    let i=0,j=0
    for(const g of this.groups){
      for(const k of g.numbers)g.owner[k]=values[i++]
      for(const k of g.flags)g.owner[k]=!!values[i++]
      for(const k of g.links)g.owner[k]=refs[j++]
    }
  }
}

interface Moment {
  elapsed:number
  time:number
  seconds:number
  mileage:number
  top:number
  damage:number
  active:Strike[]
  hits:Impact[]
  hazard:boolean
  gate:number
}
function copyWake(live:Wake,ghost?:Wake){
  live.clear()
  if(!ghost)return
  live.head=ghost.head;live.count=ghost.count
  live.next=ghost.count?ghost.data[ghost.at(0)+3]:0
  live.data.set(ghost.data)
}

/** A short film strip, captured on completed physics ticks at 10 Hz.
 * Empty on the grid, disabled in time trials and sealed at the finish. */
export class Retakes{
  private first=0
  private last=-1
  private readonly strip=new StateStrip()
  private readonly frames:Moment[]=[]
  private readonly session:Session
  constructor(private drive:Drive,private clock:IslandClock,private air?:Airspace){
    const session=this.session=drive.session!
    const strip=this.strip
    strip.add(session)
    strip.add(clock.live)
    for(const entry of session.entrants){
      const car=entry.car
      strip.add(entry)
      strip.add(car)
      strip.add(car.controls)
      strip.add(car.transmission)
      strip.add(car.transmission.torque)
      for(const w of car.wheels)strip.add(w)
      if(entry.pace)strip.add(entry.pace,['opponent'])
    }
    // The exhibition jet is sampled directly from the race clock.
    if(!air)return
    for(const object of [air,air.gate,air.ready,air.stats,...air.cursors])strip.add(object)
    for(const craft of air.aircraft)strip.add(craft,['goal','pursuit'])
    for(const shot of air.shots){
      strip.add(shot,['target'])
      strip.add(shot.muzzle)
    }
  }
  get bytes(){return this.strip.bytes}
  get length(){return this.last-this.first+1}
  at(index:number){return this.frames[(this.first+index)%slots]}
  get start(){return this.length?this.at(0).elapsed:0}
  get end(){return this.length?this.at(this.length-1).elapsed:0}
  get enabled(){
    return this.session===this.drive.session&&!this.session.result&&this.session.event.special?.kind!=='solo'
  }
  get ready(){return this.enabled&&this.length>1&&this.end-this.start>=.5}
  capture(time:number){
    const s=this.session
    if(!this.enabled||s.grid||this.length&&s.elapsed-this.end<interval-1e-8)return
    const slot=++this.last%slots
    this.first=Math.max(this.first,this.last+1-slots)
    this.strip.write(slot)
    const b=this.drive.obstacles.breakables,p=this.drive.career.data
    const f=this.frames[slot]??={} as Moment
    f.elapsed=s.elapsed
    f.time=time
    f.seconds=this.clock.seconds
    f.mileage=p.mileage
    f.top=p.topSpeed
    f.damage=b.down.length
    f.active=b.active.map(strike=>({...strike}))
    f.hits=this.air?.hits.slice()??[]
    f.hazard=s.missed||s.offCourse>.25||s.wrongWay>.35||s.impact>2.8
    f.gate=s.player.next
  }
  /** Map the preview time to the last complete solver state before it. */
  indexAt(elapsed:number){
    let i=this.length-1
    while(i>0&&this.at(i).elapsed>elapsed+1e-8)i--
    return i
  }
  resume(index:number,tape:RaceTape,sky?:SkyReplay){
    if(!this.ready||!Number.isInteger(index)||index<0||index>=this.length)return
    const d=this.drive,r=this.session,frame=this.at(index)
    if(frame.elapsed<tape.start||frame.elapsed>tape.end+.2)return
    if(this.air&&!sky)return
    const previous=sky?.sample(frame.elapsed,true),a=this.air
    this.last=this.first+index
    this.strip.read(this.last%slots)
    // An AI finisher may be back on the road. Preserve the original
    // perception order and discard every split after this instant.
    r.cars.length=r.signals.length=0
    for(const row of r.entrants){
      row.gateTimes.length=row.next
      if(!row.finish)r.cars.push(row.car)
    }
    d.obstacles.breakables.resume(frame.damage,frame.active)
    d.career.data.mileage=frame.mileage
    d.career.data.topSpeed=frame.top
    d.playerChanged++
    d.notice=null
    this.clock.seconds=frame.seconds
    d.island.setConditions(this.clock.sample())
    if(!a){tape.branch();return frame.time}
    a.hits.length=a.cues.length=a.targets.length=0
    a.hits.push(...frame.hits)
    for(const craft of a.aircraft){
      const before=previous?.aircraft[craft.id]
      const same=before?.epoch===craft.epoch?before:undefined
      copyWake(craft.left,same?.left)
      copyWake(craft.right,same?.right)
      if(craft.alien&&craft.engaged)a.targets.push(craft)
    }
    for(let i=0;i<a.shots.length;i++){
      const s=a.shots[i],old=previous?.shots[i]
      copyWake(s.wake,old&&Math.abs(old.born-s.born)<.002?old.wake:undefined)
    }
    tape.branch()
    sky!.branch(frame.elapsed,a)
    return frame.time
  }
}
