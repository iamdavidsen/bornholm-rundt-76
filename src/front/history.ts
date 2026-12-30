import type {Battle} from './battle'
import type {BattleEvent,BattlePoint,Side} from './battleTypes'
import {distSq} from '../math'
import {controlSeconds,lateBreak} from './victory'

const changes=['start','checkpoint','capture','neutral','relay','secured','control','broken','victory','current'] as const
const limit=768
export interface Moment {
  time:number
  kind:typeof changes[number]
  human:number
  alien:number
  guard:number
  choir:number
  supplied:number
  side:Side
  point:number
  personal:boolean
  cut:number
  restored:number
  stopped?:number
  x:number
  z:number
  road?:number
}

function moment(b:Battle,kind:Moment['kind'],event?:BattleEvent):Moment{
  let guard=0,choir=0,supplied=0
  for(const p of b.points){
    if(p.owner==='human')guard|=1<<p.id
    if(p.owner==='alien')choir|=1<<p.id
    if(p.supplied)supplied|=1<<p.id
  }
  const road=kind==='relay'&&event?b.crossings.find(q=>distSq(event,q)<5)?.key:undefined
  return {time:b.time,kind,guard,choir,supplied,
    human:Math.floor(b.score.human),alien:Math.floor(b.score.alien),
    side:event?.side??b.score.winner??'human',point:event?.point??-1,
    personal:event?.source===-1||kind==='secured',cut:event?.cut??0,restored:event?.restored??0,
    stopped:event?.stopped,x:Math.round(event?.x??0),z:Math.round(event?.z??0),road}
}
export function past(points:BattlePoint[],m:Moment):BattlePoint[]{
  return points.map(p=>({...p,owner:m.guard&1<<p.id?'human':m.choir&1<<p.id?'alien':'neutral',
    supplied:!!(m.supplied&1<<p.id)}))
}
export function income(m:Moment,side:Side){
  let bits=m.supplied&(side==='human'?m.guard:m.choir)
  let count=0
  for(;bits;bits&=bits-1)count++
  return count
}

/** Select the last state in effect at a time on the strip. A short
 * action can be less than a pixel wide in a long campaign, so give
 * the visible gold tick a small hit target. */
export function momentAt(list:readonly Moment[],fraction:number,width:number){
  const first=list[0].time,duration=list.at(-1)!.time-first
  if(duration<=0||width<=0)return list.length-1
  const time=first+Math.max(0,Math.min(1,fraction))*duration
  let nearest=3*duration/width,pin=-1,at=0
  for(let i=0;i<list.length;i++){
    const m=list[i],delta=Math.abs(m.time-time)
    if(m.time<=time)at=i
    if(m.personal&&delta<=nearest){nearest=delta;pin=i}
    if(m.time-time>nearest)break
  }
  return pin<0?at:pin
}

/** Captures are remembered at the quarter-second ownership tick. Keep
 * strategic outcomes, not a second simulation or a log of every shot. */
export class BattleHistory{
  private events:Moment[]
  constructor(private war:Battle){this.events=[moment(war,'start')]}
  record(e:BattleEvent){
    const kind=e.kind
    if(kind!=='neutral'&&kind!=='capture'&&kind!=='victory'&&kind!=='secured'&&kind!=='control'&&kind!=='broken'&&!(kind==='relay'&&e.source===-1))return
    if(this.events.at(-1)?.kind==='victory')return
    this.events.push(moment(this.war,kind,e))
    if(this.events.length>limit)this.events.shift()
  }
  series():readonly Moment[]{
    const last=this.events.at(-1)!
    return last.kind==='victory'||last.time===this.war.time?this.events:this.events.concat(moment(this.war,'current'))
  }
  /** Pick a player's recorded contribution, never an AI capture.
   * Prefer a last stand, then the largest change to supply or longest hold.
   * Walk backwards so a temporary supply outage pauses credit and a
   * neutralisation ends it, even when the same side later retook the post. */
  highlight(side:Side){
    const list=this.series(),held=new Float64Array(this.war.points.length)
    let top:{index:number;moment:Moment;seconds:number}|undefined
    for(let i=list.length-1;i>=0;i--){
      const m=list[i],owner=side==='human'?m.guard:m.choir
      const elapsed=i+1<list.length?list[i+1].time-m.time:0
      for(let j=0;j<held.length;j++){
        if(!(owner&1<<j))held[j]=0
        else if(m.supplied&1<<j)held[j]+=elapsed
      }
      if(!m.personal||m.side!==side)continue
      if(m.kind!=='capture'&&m.kind!=='neutral'&&m.kind!=='secured'&&m.kind!=='relay')continue
      if(m.point<0&&m.kind!=='relay')continue
      const seconds=m.kind==='capture'||m.kind==='secured'?Math.floor(held[m.point]):0
      const links=m.cut+m.restored,prior=top?top.moment.cut+top.moment.restored:-1
      const lastStand=lateBreak(m.stopped),previous=lateBreak(top?.moment.stopped)
      if(!top||lastStand&&!previous||lastStand===previous&&(links>prior||links===prior&&seconds>top.seconds)){
        top={index:i,moment:m,seconds}
      }
    }
    return top
  }
  snapshot(){return structuredClone(this.events)}
  restore(data:unknown){
    // A previous release had no timeline. The current battle stays
    // playable even when the optional history is missing or malformed.
    const b=this.war
    this.events=[moment(b,b.score.winner?'victory':'checkpoint')]
    if(!Array.isArray(data)||!data.length||data.length>limit)return
    const n=b.points.length,mask=(1<<n)-1
    const index=(v:number,lo:number,hi:number)=>Number.isInteger(v)&&v>=lo&&v<=hi
    let time=0
    for(const m of data){
      if(!m||!changes.includes(m.kind)||!Number.isFinite(m.time)||m.time<time||m.time>b.time||
        m.side!=='human'&&m.side!=='alien'||typeof m.personal!=='boolean'||
        !index(m.point,-1,n-1)||!index(m.cut,0,n)||!index(m.restored,0,n)||
        !index(m.x,-20000,20000)||!index(m.z,-20000,20000)||
        m.road!==undefined&&!index(m.road,0,(n-1)*101)||
        m.stopped!==undefined&&(m.kind!=='neutral'||!index(m.stopped,1,controlSeconds))||
        !index(m.human,0,b.score.limit)||!index(m.alien,0,b.score.limit)||
        !index(m.guard,0,mask)||!index(m.choir,0,mask)||!index(m.supplied,0,mask)||
        m.guard&m.choir||m.supplied&~(m.guard|m.choir))return
      time=m.time
    }
    this.events=structuredClone(data)
  }
}
