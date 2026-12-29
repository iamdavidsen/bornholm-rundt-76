import {angle,mix} from '../math'
import type {Island} from '../world/terrain'
import {Airspace,type AirCue,type AirMode,type CueKind,type FlightKind,type Impact,
  type Phase,type Shot,type Wake,type Weapon} from './airspace'

// Keep more of a quiet drive than a busy one. Each frame has 15 poses
// followed by only the live projectiles. Page boundaries never split a frame.
const hz=12,pageWords=16384,pageCount=192,slots=8192
const stats=['ronne','deck','killed','jetsLost','breaches','rockets','bursts'] as const
// Frame header: clock/mode/segment/event index/round count, twelve portal
// fields, two service timers, then the director counters (including paint).
const header=19+stats.length
const phases:Phase[]=['hangar','launch','climb','inbound','breach','combat']
const species:FlightKind[]=['lark','mako','needle','talon','anvil']
const weapons:Weapon[]=['aaa','tank','sam','missile','gun','plasma','pulse']
const sounds:CueKind[]=[...weapons,'jet','rupture','detonation','breach','takeoff','flare','awaken','cross','collapse']
const motion=['x','y','z','vx','vy','vz','speed'] as const
const flight=[...motion,'pitch','bank','turn','power','gear','size'] as const
const trail=8+flight.length,wing=trail+7,ordnance=header+15*wing,round=10+motion.length
// Journal word 8 distinguishes audio, impact, expiry and slot handoff.
const event={cue:0,impact:1,expiry:2,handoff:3}
const events=22528,eventSize=13

class Page {
  last=-1
  readonly data=new Float32Array(pageWords)
}

// Wake.at(0) is the newest point. Walk the recording backwards straight
// into the existing cyclic buffer, including the smoke of spent rockets.
function older(w:Wake,t:number,x:number,y:number,z:number){
  if(w.count===w.length||w.count&&t>=w.data[w.at(w.count-1)+3])return
  const i=w.at(w.count)
  w.count++
  w.data[i]=x;w.data[i+1]=y;w.data[i+2]=z;w.data[i+3]=t
}

// Position and velocity are adjacent on both tracks. Match tangents as
// well as positions so a bank filmed in slow motion has no polygonal turns.
function move(p:Pick<Shot,typeof motion[number]>,
    a:Float32Array,i:number,b:Float32Array,j:number,u:number,dt:number){
  let k=0
  for(const key of motion){
    const from=a[i+k],to=b[j+k],delta=to-from
    let value=mix(from,to,u)
    if(k<3&&dt>0&&dt<.2){
      value+=u*(1-u)*((1-u)*(a[i+k+3]*dt-delta)+u*(delta-b[j+k+3]*dt))
    }
    p[key]=value
    k++
  }
}

function write(data:Float32Array,i:number,a:Airspace,segment:number,tail:number,count:number){
  const g=a.gate
  data[i++]=a.time;data[i++]=a.mode;data[i++]=segment;data[i++]=tail;data[i++]=count
  data[i++]=g.x;data[i++]=g.y;data[i++]=g.z;data[i++]=g.heading;data[i++]=g.tilt
  data[i++]=g.radius;data[i++]=g.pulse;data[i++]=g.age;data[i++]=+g.closing;data[i++]=g.serial
  data[i++]=g.showcase;data[i++]=+g.finale
  data[i++]=a.ready.ronne;data[i++]=a.ready.deck
  for(const key of stats)data[i++]=a.stats[key]
  for(const f of a.aircraft){
    data[i++]=f.epoch;data[i++]=f.number;data[i++]=phases.indexOf(f.phase)
    data[i++]=f.born;data[i++]=f.since;data[i++]=f.fireAt;data[i++]=f.health;data[i++]=f.heading
    for(const key of flight)data[i++]=f[key]
    // Record the real wing emitters so rig changes need no matching playback math.
    const l=f.left,r=f.right
    if(!l.count||!r.count){data[i]=-1;i+=7;continue}
    const x=l.at(0),y=r.at(0)
    data[i++]=l.data[x+3]
    for(let k=0;k<3;k++)data[i++]=l.data[x+k]
    for(let k=0;k<3;k++)data[i++]=r.data[y+k]
  }
  for(let n=0;n<a.shots.length;n++){
    const s=a.shots[n]
    if(!s.live)continue
    data[i++]=n;data[i++]=weapons.indexOf(s.kind);data[i++]=s.target.id
    data[i++]=s.epoch;data[i++]=s.born;data[i++]=s.end;data[i++]=+s.spent
    data[i++]=s.muzzle.x;data[i++]=s.muzzle.y;data[i++]=s.muzzle.z
    for(const key of motion)data[i++]=s[key]
  }
  return i
}

function readShot(out:Airspace,s:Shot,data:Float32Array,i:number){
  s.kind=weapons[data[i+1]];s.target=out.aircraft[data[i+2]]
  s.epoch=data[i+3];s.born=data[i+4];s.end=data[i+5];s.spent=!!data[i+6]
  s.muzzle.x=data[i+7];s.muzzle.y=data[i+8];s.muzzle.z=data[i+9]
  i+=10
  for(const key of motion)s[key]=data[i++]
}

/** Race seconds index the tape. Airspace has its own clock, which can
 * already be running on the grid, or restart after travel or a mode change.
 * Sampling never calls the director or mutates a live vehicle or weapon. */
export class SkyReplay {
  private readonly pages:Page[]=[]
  private readonly times=new Float64Array(slots)
  private readonly addresses=new Uint32Array(slots)
  private readonly nextShot=new Int32Array(96)
  private readonly ended=new Int32Array(96)
  private readonly born=new Float64Array(96).fill(-1)
  private journal?:Float32Array
  private tail=0
  private hitId=0
  private cueId=0
  private segment=0
  private page=0
  private cursor=0
  private first=0
  private last=-1
  private next=-Infinity
  private pending=false
  private output?:Airspace
  private readonly impacts:Impact[]=[]
  private played=-Infinity
  private playedSegment=-1
  constructor(private readonly island:Island){}
  get start(){return this.last<0?Infinity:this.times[this.first%slots]}
  get end(){return this.last<0?-Infinity:this.times[this.last%slots]}
  get bytes(){return this.pages.length*pageWords*4+this.times.byteLength+this.addresses.byteLength+
    this.nextShot.byteLength+this.ended.byteLength+this.born.byteLength+(this.journal?.byteLength??0)}
  private data(n:number){return this.pages[Math.floor(this.addresses[n%slots]/pageWords)].data}
  private offset(n:number){return this.addresses[n%slots]%pageWords}

  // Sound cues last one rendered frame, while impacts persist for seconds.
  // Log both at source cadence, even between pose samples.
  private signal(e:AirCue,hit?:Impact){
    const data=this.journal??=new Float32Array(events*eventSize)
    let i=(this.tail++%events)*eventSize
    data[i++]=this.segment;data[i++]=e.time;data[i++]=e.id;data[i++]=sounds.indexOf(e.kind)
    data[i++]=e.size;data[i++]=e.x;data[i++]=e.y;data[i++]=e.z;data[i++]=hit?event.impact:event.cue
    data[i++]=hit?.vx??0;data[i++]=hit?.vy??0;data[i++]=hit?.vz??0
    data[i]=hit?.species?species.indexOf(hit.species):-1
  }
  // Fast tracers can die and their pool slot may be reassigned before
  // the next pose. Record the observed endpoint, or just the handoff time
  // if the new round already owns the slot.
  private release(n:number,s:Shot,time:number){
    const data=this.journal??=new Float32Array(events*eventSize)
    const i=(this.tail++%events)*eventSize,reused=s.born!==this.born[n]
    data[i]=this.segment;data[i+1]=reused?s.born:time;data[i+2]=n;data[i+4]=this.born[n]
    data[i+5]=s.x;data[i+6]=s.y;data[i+7]=s.z;data[i+8]=reused?event.handoff:event.expiry
  }
  record(elapsed:number,a:Airspace,branch=false){
    if(!Number.isFinite(elapsed)||elapsed<this.end)return
    const last=this.last,i=last<0?0:this.offset(last),prev=last<0?undefined:this.data(last)
    const mode=prev?.[i+1]??0
    if(!a.mode&&!mode)return
    const reset=branch||!prev||a.mode!==mode||a.time+1e-4<prev[i]
    if(!reset&&elapsed===this.end)return
    let changed=reset
    if(reset){this.segment++;this.hitId=this.cueId=0;this.born.fill(-1)}
    else if(prev){
      changed=a.gate.serial!==prev[i+14]
      for(let n=0;!changed&&n<a.aircraft.length;n++){
        const f=a.aircraft[n],k=i+header+n*wing
        changed=f.epoch!==prev[k]||f.phase!==phases[prev[k+2]]
      }
    }
    for(const hit of a.hits)if(hit.id>this.hitId){this.signal(hit,hit);this.hitId=hit.id}
    for(const cue of a.cues)if(cue.id>this.cueId){this.signal(cue);this.cueId=cue.id}
    let count=0
    for(let n=0;n<a.shots.length;n++){
      const s=a.shots[n]
      if(this.born[n]>=0&&(!s.live||this.born[n]!==s.born)){
        // Even a tracer that lived for only one refresh gets a keyframe.
        if(this.pending&&!changed&&this.born[n]>this.data(last-1)[this.offset(last-1)])changed=true
        this.release(n,s,a.time)
      }
      this.born[n]=s.live?s.born:-1
      if(s.live)count++
    }
    // Keep an exact final frame without storing every refresh. Never erase
    // the frame immediately before an aircraft dies or a new life begins.
    if(this.pending&&!changed){
      this.cursor=i
      this.pages[this.page].last=--this.last
    }
    if(this.cursor+ordnance+round*count>pageWords){
      this.cursor=0
      this.page=(this.page+1)%pageCount
      const old=this.pages[this.page]
      if(old)this.first=Math.max(this.first,old.last+1)
    }
    const page=this.pages[this.page]??=new Page()
    const slot=(++this.last)%slots
    page.last=this.last
    this.times[slot]=elapsed
    this.addresses[slot]=this.page*pageWords+this.cursor
    this.cursor=write(page.data,this.cursor,a,this.segment,this.tail,count)
    this.pending=!changed&&elapsed+1e-8<this.next
    if(!this.pending)this.next=elapsed+1/hz
  }

  /** Cut back to the last frame before a retake. Leave the journal
   * monotone, so removed sound and impact events cannot acquire a second
   * life when recording catches up. The next frame starts a new segment. */
  branch(elapsed:number,a:Airspace){
    if(!Number.isFinite(elapsed))return
    const old=this.last
    while(this.last>=this.first&&this.times[this.last%slots]>=elapsed)this.last--
    for(let n=this.last+1;n<=old;n++){
      const page=this.pages[Math.floor(this.addresses[n%slots]/pageWords)]
      // These pages will be overwritten as the new take grows. Their
      // previous end no longer owns any frames. Only the page containing
      // the retained prefix gets a new watermark below.
      page.last=-1
    }
    if(this.last<this.first){
      this.last=-1;this.first=this.page=this.cursor=0
      for(const page of this.pages)page.last=-1
    }else{
      const k=this.offset(this.last)
      this.page=Math.floor(this.addresses[this.last%slots]/pageWords)
      this.cursor=k+ordnance+round*this.data(this.last)[k+4]
      this.pages[this.page].last=this.last
    }
    this.pending=false
    this.next=this.played=-Infinity
    this.playedSegment=-1
    this.record(elapsed,a,true)
  }

  private poses(out:Airspace,a:Float32Array,i:number,b:Float32Array,j:number,u:number){
    out.mode=a[i+1] as AirMode
    const dt=b[j]-a[i]
    out.time=mix(a[i],b[j],u)
    const g=out.gate
    const v=a[i+14]===b[j+14]?u:0
    g.x=mix(a[i+5],b[j+5],v);g.y=mix(a[i+6],b[j+6],v);g.z=mix(a[i+7],b[j+7],v)
    g.heading=a[i+8]+angle(b[j+8]-a[i+8])*v;g.tilt=mix(a[i+9],b[j+9],v)
    g.radius=mix(a[i+10],b[j+10],v)
    g.pulse=b[j+11]>a[i+11]?a[i+11]:mix(a[i+11],b[j+11],v)
    g.age=a[i+13]===b[j+13]?mix(a[i+12],b[j+12],v):a[i+12]
    g.closing=!!a[i+13];g.serial=a[i+14]
    g.showcase=a[i+15];g.finale=!!a[i+16]
    out.ready.ronne=a[i+17];out.ready.deck=a[i+18]
    let k=i+19
    for(const key of stats)out.stats[key]=a[k++]
    out.targets.length=0
    i+=header;j+=header
    for(const f of out.aircraft){
      f.left.clear();f.right.clear()
      f.epoch=a[i];f.number=a[i+1] as 1|2;f.phase=phases[a[i+2]]
      f.born=a[i+3];f.since=a[i+4];f.health=a[i+6]
      const same=a[i]===b[j]&&f.active
      const t=same?u:0
      f.fireAt=same&&b[j+5]<=out.time?b[j+5]:a[i+5]
      f.heading=a[i+7]+angle(b[j+7]-a[i+7])*t
      move(f,a,i+8,b,j+8,t,dt)
      for(k=motion.length;k<flight.length;k++)f[flight[k]]=mix(a[i+8+k],b[j+8+k],t)
      if(f.alien&&f.engaged)out.targets.push(f)
      i+=wing;j+=wing
    }
  }
  private projectiles(out:Airspace,a:Float32Array,i:number,b:Float32Array,j:number,u:number){
    for(const s of out.shots){s.live=false;s.born=-1;s.wake.clear()}
    const next=this.nextShot,d=this.journal,ended=this.ended
    next.fill(-1);ended.fill(-1)
    if(d)for(let n=Math.max(a[i+3],this.tail-events);n<b[j+3];n++){
      const k=n%events*eventSize,id=d[k+2]
      if(d[k+8]>=event.expiry&&ended[id]<0)ended[id]=k
    }
    const epsilon=Math.max(.00001,out.time*1.3e-7)
    const end=j+ordnance+round*b[j+4]
    for(let k=j+ordnance;k<end;k+=round)next[b[k]]=k
    const stop=i+ordnance+round*a[i+4]
    for(let k=i+ordnance;k<stop;k+=round){
      const id=a[k],s=out.shots[id],n=next[id]
      readShot(out,s,a,k)
      s.live=true
      if(n>=0&&b[n+4]===s.born){
        move(s,a,k+10,b,n+10,u,b[j]-a[i])
        continue
      }
      const e=ended[id],dt=out.time-a[i]
      if(d&&e>=0&&d[e+4]===s.born){
        if(out.time+epsilon>=d[e+1]){s.live=false;continue}
        if(d[e+8]===event.expiry){
          const v=dt/Math.max(.00001,d[e+1]-a[i])
          s.x=mix(s.x,d[e+5],v);s.y=mix(s.y,d[e+6],v);s.z=mix(s.z,d[e+7],v)
          continue
        }
      }
      s.x+=dt*s.vx;s.y+=dt*s.vy;s.z+=dt*s.vz
    }
    // At birth, airborne shots have already moved one physics step.
    // Integrate back from the first observation to avoid a one-step lag.
    for(let k=j+ordnance;k<end;k+=round){
      const s=out.shots[b[k]]
      if(b[k+4]>out.time+epsilon||b[k+4]===s.born)continue
      readShot(out,s,b,k)
      const dt=b[j]-out.time
      s.live=true
      s.x-=dt*s.vx;s.y-=dt*s.vy;s.z-=dt*s.vz
    }
  }

  private wakes(out:Airspace,frame:number,segment:number){
    for(let n=frame;n>=this.first;n--){
      const d=this.data(n),i=this.offset(n),t=d[i],age=out.time-t
      if(d[i+2]!==segment||age>2.24)break
      if(age<=1.05)for(const f of out.aircraft){
        const k=i+header+f.id*wing,r=k+trail,time=d[r]
        if(!f.inAir||d[k]!==f.epoch||time<0||out.time-time>1.05)continue
        older(f.left,time,d[r+1],d[r+2],d[r+3])
        older(f.right,time,d[r+4],d[r+5],d[r+6])
      }
      const stop=i+ordnance+round*d[i+4]
      for(let k=i+ordnance;k<stop;k+=round){
        const s=out.shots[d[k]]
        if(s.born<0)readShot(out,s,d,k)
        if(s.born!==d[k+4]||!(s.guided||s.kind==='tank'||s.kind==='pulse'))continue
        older(s.wake,t,d[k+10],d[k+11],d[k+12])
      }
    }
  }
  private effects(out:Airspace,end:number,segment:number,cut:boolean){
    const data=this.journal,t=out.time
    out.cues.length=out.hits.length=0
    if(!data)return
    const from=Math.max(0,this.tail-events)
    let first=end
    while(first>from){
      const i=((first-1)%events)*eventSize
      if(data[i]!==segment||t-data[i+1]>4.12)break
      first--
    }
    const sound=!cut&&segment===this.playedSegment&&t>=this.played&&t-this.played<.72
    for(let n=first;n<end;n++){
      const i=n%events*eventSize,time=data[i+1],id=data[i+2]
      if(data[i+8]>=event.expiry||time>t||t-time>4.1)continue
      const kind=sounds[data[i+3]],size=data[i+4],x=data[i+5],y=data[i+6],z=data[i+7]
      if(data[i+8]===event.impact){
        if(out.hits.length>=48)continue
        const h=this.impacts[out.hits.length]??={} as Impact
        h.x=x;h.y=y;h.z=z;h.id=id;h.time=time;h.kind=kind;h.size=size
        h.vx=data[i+9];h.vy=data[i+10];h.vz=data[i+11];h.species=species[data[i+12]]
        out.hits.push(h)
      }else if(sound&&time>this.played){
        // Audio retains each event until its wavefront reaches the player.
        out.cues.push({x,y,z,kind,size,id,time})
      }
    }
  }

  sample(elapsed:number,cut:boolean):Airspace|undefined{
    // The race clock starts on a physics tick. Let the first rendered
    // frame cover that fraction of the grid countdown, never lost history.
    if(!this.first&&this.start<0&&elapsed<this.start&&elapsed>=this.start-.17)elapsed=this.start
    if(!Number.isFinite(elapsed)||elapsed<this.start||elapsed>this.end+.17){
      this.playedSegment=-1
      return
    }
    let lo=this.first,hi=this.last
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(this.times[mid%slots]<=elapsed)lo=mid
      else hi=mid-1
    }
    const a=this.data(lo),i=this.offset(lo)
    if(!a[i+1]){this.playedSegment=-1;return}
    hi=Math.min(lo+1,this.last)
    const b=this.data(hi),j=this.offset(hi),segment=a[i+2]
    const joined=b[j+2]===segment&&hi!==lo
    const t=this.times[lo%slots]
    const u=joined?(elapsed-t)/(this.times[hi%slots]-t):0
    const out=this.output??=new Airspace(this.island)
    this.poses(out,a,i,joined?b:a,joined?j:i,u)
    this.projectiles(out,a,i,joined?b:a,joined?j:i,u)
    this.wakes(out,lo,segment)
    this.effects(out,joined?b[j+3]:a[i+3],segment,cut)
    this.playedSegment=segment;this.played=out.time
    return out
  }
}
