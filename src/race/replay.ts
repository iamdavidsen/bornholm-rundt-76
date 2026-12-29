import {Car,type Surface} from '../drive/physics'
import {angle,clamp,mix} from '../math'
import {seatWheels} from '../render/suspension'
import {VEHICLES} from '../render/vehicles'
import type {Island} from '../world/terrain'
import type {Competitor,Session} from './session'

/** Reused on every sample. These are presentation cars with their hubs
 * already seated. Never feed them back to the solver or the prize code. */
export interface ReplayFrame {
  car:Car
  player:Competitor
  entrants:Competitor[]
  elapsed:number
  s:number
  next:number
  place:number
  lap:number
  resets:number
  cut:boolean
}

const hz=24, pageSize=32, maxBytes=32*1024*1024
const surface:Surface[]=['asphalt','gravel','grass','sand','rock']
const contact=(w:{surface:Surface,grounded:boolean})=>surface.indexOf(w.surface)+(w.grounded?0:8)
const stepped=['gear','impactStamp','impactX','impactZ','landedAfter'] as const
const pulses=['impact','landing','shiftTime'] as const
const progress=['s','timeLost','hiddenFor'] as const
const body=['x','y','z','pitch','roll','vx','vy','vz','yawRate','pitchRate','rollRate',
  'speed','forwardSpeed','sideSpeed','steer','rpm','throttle','brake','handbrake',
  'cornering','longitudinal','lateral','slip','skid','soil','dust','airTime','flightMetres','tow'] as const
const tyre=['offset','steer','slip','load','fx','fy','scrubbing','damp','rain'] as const
const headingColumn=4+stepped.length,progressColumn=headingColumn+2
const bodyColumn=progressColumn+progress.length+pulses.length
const rowSize=bodyColumn+body.length+4*(3+tyre.length)
const xColumn=bodyColumn+body.indexOf('x'),yColumn=bodyColumn+body.indexOf('y'),zColumn=bodyColumn+body.indexOf('z')
const speedColumn=bodyColumn+body.indexOf('speed'),sColumn=progressColumn+progress.indexOf('s')

/** A page only exists once the race actually reaches it. Timestamps and
 * official splits keep double precision even for a long island tour. */
class Page {
  readonly times=new Float64Array(pageSize)
  readonly data:Float32Array
  constructor(width:number){this.data=new Float32Array(pageSize*width)}
}

function write(a:Float32Array,i:number,row:Competitor){
  const c=row.car
  a[i++]=row.resets
  a[i++]=row.next
  a[i++]=contact(c)
  // The spare bits retain the actual fork choice on this frame, including
  // "open" when scrubbing back past a decision or replaying a retake.
  const branch=row.way==='gravel'?6:row.way==='tarmac'?4:row.way==='open'?2:0
  a[i++]=branch|Number(c.transmission.manual)
  for(const key of stepped)a[i++]=c[key]
  a[i++]=c.heading
  a[i++]=c.transmission.boost
  for(const key of progress)a[i++]=row[key]
  for(const key of pulses)a[i++]=c[key]
  for(const key of body)a[i++]=c[key]
  for(const w of c.wheels){
    a[i++]=contact(w)
    a[i++]=w.spin
    a[i++]=w.omega
    for(const key of tyre)a[i++]=w[key]
  }
}

class Track {
  readonly pose:Competitor
  readonly splits:number[]=[]
  resets=0
  next=0
  way?:Competitor['way']
  finish=0
  constructor(row:Competitor){
    this.pose={id:row.id,car:new Car(row.car.body,row.car.spec),s:0,next:0,finish:0,timeLost:0,resets:0,hiddenFor:0,gateTimes:[]}
  }
  capture(row:Competitor){
    this.resets=row.resets
    this.next=row.next
    this.way=row.way
    this.finish=row.finish
    while(this.splits.length<row.gateTimes.length)this.splits.push(row.gateTimes[this.splits.length])
  }
  read(a:Float32Array,i:number,b:Float32Array,j:number,start:number,end:number,t:number,island:Island){
    const row=this.pose,c=row.car
    // A finisher is frozen in the solver. Retain the fraction of a tick
    // that settled the order, then let Fleet carry the car past the line.
    const dt=(this.finish>0&&this.finish>start?Math.min(end,this.finish):end)-start
    const frozen=this.finish>0&&this.finish<=start
    const u=frozen||a[i]!==b[j]||dt<=0?0:Math.min(1,(t-start)/dt)
    const keyframe=u===1?b:a
    let k=u===1?j:i
    row.resets=keyframe[k++]
    row.next=keyframe[k++]
    row.finish=this.finish<=t?this.finish:0
    // Two cars can finish on the same solver tick. The tape ends at the
    // player's exact crossing, so a later rival has yet to clear that gate.
    if(row.next>0&&this.finish&&!row.finish&&row.next===this.next)row.next--
    row.gateTimes.length=Math.min(row.next,this.splits.length)
    for(let n=0;n<row.gateTimes.length;n++)row.gateTimes[n]=this.splits[n]
    const ground=keyframe[k++]
    c.surface=surface[ground&7]
    c.grounded=ground<8
    const flags=keyframe[k++]
    c.transmission.manual=!!(flags&1)
    if(flags>=2)row.way=flags>=6?'gravel':flags>=4?'tarmac':'open'
    for(const key of stepped)c[key]=keyframe[k++]
    i+=headingColumn;j+=headingColumn
    c.heading=a[i]+angle(b[j]-a[i])*u
    i++;j++
    c.transmission.boost=mix(a[i++],b[j++],u)
    for(const key of progress)row[key]=mix(a[i++],b[j++],u)
    // Let pulses decay smoothly, but never start a spark, a camera kick
    // or a gearshift sound before the physics tick that caused it.
    for(const key of pulses){
      c[key]=b[j]>a[i]&&u<1?a[i]:mix(a[i],b[j],u)
      i++;j++
    }
    for(const key of body)c[key]=mix(a[i++],b[j++],u)
    c.transmission.gear=c.gear
    c.transmission.rpm=c.rpm
    c.transmission.shiftTime=c.shiftTime
    for(const w of c.wheels){
      const state=u===1?b[j]:a[i]
      w.surface=surface[state&7]
      w.grounded=state<8
      i++;j++
      // Spin is unwrapped in the solver. Hermite interpolation with the
      // signed axle speeds preserves several turns per sample and lockup.
      const from=a[i++],to=b[j++],delta=to-from
      const startRate=-a[i]*dt,endRate=-b[j]*dt
      w.spin=mix(from,to,u)+u*(1-u)*((1-u)*(startRate-delta)+u*(delta-endRate))
      w.omega=mix(a[i++],b[j++],u)
      w.tread=w.omega*c.spec.radius
      for(const key of tyre)w[key]=mix(a[i++],b[j++],u)
    }
    seatWheels(c,island,VEHICLES[row.id].wheels)
  }
}

/** Transient full-field instant replay. Record once after each race tick,
 * including the result tick. A paged ring retains about three minutes on
 * a 20-car grid and proportionally longer on smaller grids. */
export class RaceTape {
  private readonly pages:Page[]=[]
  private readonly tracks:Track[]
  private readonly width:number
  private readonly capacity:number
  private readonly playerOffset:number
  private readonly frame:ReplayFrame
  private oldest=0
  private last=-1
  private next=-Infinity
  private complete=false
  private gear=1
  private grounded=true
  private impactStamp=0
  constructor(private readonly session:Session,private readonly island:Island){
    this.tracks=session.entrants.map(row=>new Track(row))
    this.width=rowSize*this.tracks.length
    this.capacity=pageSize*Math.floor(maxBytes/(pageSize*(8+4*this.width)))
    const entrants=this.tracks.map(track=>track.pose)
    const index=session.entrants.indexOf(session.player)
    const player=entrants[index]
    this.playerOffset=index*rowSize
    this.frame={car:player.car,player,entrants,elapsed:NaN,s:0,next:0,place:1,lap:1,resets:0,cut:true}
    this.record()
  }
  private page(n:number){return Math.floor(n%this.capacity/pageSize)}
  private time(n:number){return this.pages[this.page(n)].times[n%pageSize]}
  private get first(){return Math.max(this.oldest,this.last+1-this.capacity)}
  get start(){return this.time(this.first)}
  get end(){return this.time(this.last)}
  get duration(){return this.end-this.start}
  get jetFinish(){return this.session.mako?.finish}
  get ready(){return this.last>0}
  get bytes(){return this.pages.length*pageSize*(8+4*this.width)}

  record(){
    if(this.complete)return
    const s=this.session,c=s.player.car,t=s.result?.time??s.elapsed
    // Even between regular samples, preserve the exact tick of a rescue,
    // a gate and the player's impacts, gear changes and jumps.
    const action=c.gear!==this.gear||c.grounded!==this.grounded||c.impactStamp!==this.impactStamp
    if(!s.result&&!action&&t+1e-8<this.next){
      let changed=false
      for(let n=0;n<this.tracks.length;n++){
        const row=s.entrants[n],track=this.tracks[n]
        if(row.resets!==track.resets||row.next!==track.next||row.finish!==track.finish||row.way!==track.way){
          changed=true
          break
        }
      }
      if(!changed)return
    }
    if(this.last<0||t>this.end)this.last++
    else if(t<this.end)return
    const page=this.pages[this.page(this.last)]??=new Page(this.width)
    const slot=this.last%pageSize
    page.times[slot]=t
    for(let n=0;n<this.tracks.length;n++){
      const row=s.entrants[n]
      this.tracks[n].capture(row)
      write(page.data,slot*this.width+n*rowSize,row)
    }
    this.gear=c.gear
    this.grounded=c.grounded
    this.impactStamp=c.impactStamp
    this.next=t+1/hz
    this.complete=!!s.result
  }

  /** A retake replaces the abandoned future. Remember the high-water mark
   * of the ring so a backwards seek cannot resurrect overwritten frames. */
  branch(){
    const t=this.session.elapsed
    if(this.complete||this.session.result||t<this.start||t>this.end+.2)return false
    this.oldest=this.first
    this.last=this.lower(t)
    for(let i=0;i<this.tracks.length;i++){
      const row=this.session.entrants[i],track=this.tracks[i]
      track.splits.length=0
      track.capture(row)
    }
    this.next=-Infinity
    this.frame.elapsed=NaN
    this.record()
    return true
  }

  private bounded(time:number){return Number.isNaN(time)?this.start:clamp(time,this.start,this.end)}
  private lower(t:number){
    let lo=this.first,hi=this.last
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(this.time(mid)<=t)lo=mid
      else hi=mid-1
    }
    return lo
  }

  /** Scout camera positions without sampling the field, seating wheels or
   * changing playback history. Each result can be kept by the director. */
  peek(time:number){
    const t=this.bounded(time),lo=this.lower(t),hi=Math.min(lo+1,this.last)
    const a=this.pages[this.page(lo)].data,b=this.pages[this.page(hi)].data
    const i=lo%pageSize*this.width+this.playerOffset,j=hi%pageSize*this.width+this.playerOffset
    const from=this.time(lo)
    const u=lo===hi||a[i]!==b[j]?0:(t-from)/(this.time(hi)-from)
    const heading=a[i+headingColumn]
    return {
      x:mix(a[i+xColumn],b[j+xColumn],u),
      y:mix(a[i+yColumn],b[j+yColumn],u),
      z:mix(a[i+zColumn],b[j+zColumn],u),
      heading:heading+angle(b[j+headingColumn]-heading)*u,
      speed:mix(a[i+speedColumn],b[j+speedColumn],u),
      resets:a[i],
      s:mix(a[i+sColumn],b[j+sColumn],u)
    }
  }

  /** Absolute race seconds, including the negative grid countdown. */
  sample(time:number):ReplayFrame{
    const t=this.bounded(time),lo=this.lower(t),hi=Math.min(lo+1,this.last)
    const a=this.pages[this.page(lo)].data,b=this.pages[this.page(hi)].data
    const from=this.time(lo),to=this.time(hi)
    for(let n=0;n<this.tracks.length;n++){
      this.tracks[n].read(a,lo%pageSize*this.width+n*rowSize,b,hi%pageSize*this.width+n*rowSize,from,to,t,this.island)
    }
    const f=this.frame,p=f.player,event=this.session.event
    f.cut=!Number.isFinite(f.elapsed)||Math.abs(t-f.elapsed)>.25||p.resets!==f.resets
    f.elapsed=t
    f.s=p.s
    f.next=p.next
    f.resets=p.resets
    f.lap=Math.min(event.laps??1,1+Math.floor(p.s/event.lapLength))
    // Same order as Session.standings, including stable grid-order ties.
    f.place=1
    let before=true
    for(const row of f.entrants){
      if(row===p){before=false;continue}
      const diff=row.finish&&p.finish?row.finish-p.finish:
        row.finish?-1:p.finish?1:p.next-row.next||
        (this.session.split?this.session.fraction(p)-this.session.fraction(row):p.s-row.s)
      if(diff<0||(!diff&&before))f.place++
    }
    return f
  }
}
