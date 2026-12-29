import type {Session} from './session'
import type {Event as RaceEvent} from './events'
import {VEHICLES} from '../render/vehicles'
import {angle,mix,sat} from '../math'

/** Pose samples stay entirely outside the physics, timing and prize code.
 * Six solver ticks between poses. Wheel rotations are unwrapped so a fast
 * wheel can turn several times without playing backwards on interpolation. */
export const framesPerSecond=20
const maxSeconds=40*60
export const maxGhostBytes=5*1024*1024
const schema='bornholm.rundt.76.ghost/1'
export const stride=22
export interface GhostRun {
  course:string
  driver:number
  time:number
  gates:number[]
  frames:Float32Array
}
export function soloEvent(event:RaceEvent):RaceEvent{
  return {...event,field:1,special:{kind:'solo'}}
}
export function signed(seconds:number,precision=2){
  return (seconds<0?'−':'+')+Math.abs(seconds).toFixed(precision)
}
const routeKey=(event:RaceEvent)=>event.gates.map(g=>Math.round(g.x*10)+','+Math.round(g.z*10)).join('/')

export class Recorder {
  private frames=new Float32Array(stride*framesPerSecond*60)
  private n=0
  private next=0
  capture(s:Session){
    if(s.elapsed<0||s.elapsed>maxSeconds||!s.result&&s.elapsed+1e-6<this.next)return
    if(this.n>=this.frames.length){
      const large=new Float32Array(this.frames.length*2)
      large.set(this.frames)
      this.frames=large
    }
    const p=s.player,c=p.car,a=this.frames
    let i=this.n
    a[i++]=s.result?s.result.time:this.n?s.elapsed:0
    a[i++]=c.x;a[i++]=c.y;a[i++]=c.z
    a[i++]=angle(c.heading);a[i++]=c.pitch;a[i++]=c.roll
    a[i++]=c.steer;a[i++]=c.brake
    a[i++]=p.s;a[i++]=c.speed;a[i++]=s.resets
    a[i++]=c.rpm;a[i++]=c.throttle
    for(const w of c.wheels){a[i++]=w.offset;a[i++]=w.spin}
    this.n=i
    this.next+=1/framesPerSecond
  }
  finish(s:Session):GhostRun|null{
    if(!s.result||s.elapsed>maxSeconds||this.n<2*stride)return null
    return {course:s.event.id,driver:s.player.id,gates:s.player.gateTimes.slice(),time:s.result.time,
      frames:this.frames.slice(0,this.n)}
  }
}
function lower(a:Float32Array,value:number,column:number){
  let low=0,high=a.length/stride-1
  while(high>low+1){
    const mid=(low+high)>>>1
    if(a[mid*stride+column]<=value)low=mid
    else high=mid
  }
  return low*stride
}
/** A recovery is a cut. Never draw a car streaking back through the
 * spectators, trees or over a cliff between two far apart frames. */
export function poseAt(run:GhostRun,t:number,out:Float32Array){
  const a=run.frames,i=lower(a,t,0),j=i+stride
  const u=a[i+11]!==a[j+11]?Number(t>=a[j]):sat((t-a[i])/(a[j]-a[i]||1))
  for(let k=0;k<stride;k++)out[k]=mix(a[i+k],a[j+k],u)
  out[4]=a[i+4]+angle(a[j+4]-a[i+4])*u
  return out
}
export class Stopwatch {
  private marks?:Float32Array
  private recorder=new Recorder()
  completed:GhostRun|null=null
  constructor(readonly opponent:GhostRun|null,readonly guest=false){
    if(!opponent)return
    const a=opponent.frames
    this.marks=new Float32Array(a.length)
    // Earliest passage of each distance, including spin-outs, reversals
    // and recoveries in the reference run. Searching this array is log N.
    for(let i=0;i<a.length;i+=stride)this.marks[i]=Math.max(a[i+9],this.marks[i-stride]??0)
  }
  update(s:Session){
    if(this.completed)return
    this.recorder.capture(s)
    if(s.result)this.completed=this.recorder.finish(s)
  }
  delta(s:Session){
    if(!this.marks||!this.opponent||s.elapsed<=0||s.player.s<=4)return null
    const m=this.marks,x=s.player.s,a=this.opponent.frames
    const i=lower(m,x,0),j=i+stride
    const ref=m[i]===m[j]?a[i]:mix(a[i],a[j],sat((x-m[i])/(m[j]-m[i])))
    return s.elapsed-ref
  }
  split(s:Session){
    const n=s.player.next-1
    return this.opponent&&n>=0?s.player.gateTimes[n]-this.opponent.gates[n]:null
  }
}

/** Local, transferable little-endian .br76 files. Only numbers and known
 * game identifiers make it across the boundary. No user-authored HTML,
 * account, URL, driving controls, money or executable data is stored. */
export function writeGhost(run:GhostRun,event:RaceEvent){
  const {course,driver,time,gates,frames}=run
  const header=new TextEncoder().encode(JSON.stringify({schema,course,driver,time,gates,key:routeKey(event)}))
  const offset=4+header.length,buffer=new ArrayBuffer(offset+frames.byteLength)
  const data=new DataView(buffer)
  data.setUint32(0,header.length,true)
  new Uint8Array(buffer,4,header.length).set(header)
  for(let i=0;i<frames.length;i++)data.setFloat32(offset+4*i,frames[i],true)
  return buffer
}
export function readGhost(buffer:ArrayBuffer,events:RaceEvent[]):GhostRun{
  const invalid=():never=>{throw Error('Invalid Bornholm time trial')}
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength>maxGhostBytes||buffer.byteLength<4)return invalid()
  const data=new DataView(buffer),size=data.getUint32(0,true),offset=size+4
  const bytes=buffer.byteLength-offset
  if(size>65536||bytes<stride*8||bytes%(4*stride))return invalid()
  const info=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)))
  if(!info||info.schema!==schema)return invalid()
  const {driver,course,time,gates}=info,event=events.find(e=>e.id===course)
  if(!event||info.key!==routeKey(event)||!Number.isInteger(driver)||!VEHICLES[driver]||
      !Number.isFinite(time)||time<=0||time>maxSeconds||Math.abs(bytes/(4*stride)-time*framesPerSecond)>2.1||
      !Array.isArray(gates)||gates.length!==event.gates.length||gates.at(-1)!==time||
      gates.some((t,i)=>!Number.isFinite(t)||t<=(gates[i-1]??0)))return invalid()
  const frames=new Float32Array(bytes/4)
  for(let i=0;i<frames.length;i++){
    const n=data.getFloat32(offset+4*i,true)
    if(!Number.isFinite(n)||Math.abs(n)>1e7)return invalid()
    frames[i]=n
  }
  const a=frames
  for(let i=0;i<a.length;i+=stride){
    if(i===0?a[i]!==0:a[i]<=a[i-stride]||a[i]-a[i-stride]>.065)return invalid()
    if(a[i+1]<-50||a[i+1]>8242||a[i+3]<-50||a[i+3]>9266||a[i+2]<-50||a[i+2]>900||
      Math.abs(a[i+4])>3.142||Math.abs(a[i+5])>1.3||Math.abs(a[i+6])>1.3||Math.abs(a[i+7])>1.6||
      a[i+8]<0||a[i+8]>1.01||a[i+9]<0||a[i+9]>event.length+.2||a[i+10]<0||a[i+10]>170||
      !Number.isInteger(a[i+11])||a[i+11]<0||a[i+12]<0||a[i+12]>50000||a[i+13]<0||a[i+13]>1.01)return invalid()
    for(let k=14;k<22;k+=2)if(Math.abs(a[i+k])>1.5)return invalid()
  }
  if(Math.abs(a[a.length-stride]-time)>.001||Math.hypot(a[1]-event.marker.x,a[3]-event.marker.z)>8)return invalid()
  return {course,driver,time,gates,frames}
}
