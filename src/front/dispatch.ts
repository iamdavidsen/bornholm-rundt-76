import type {GameAudio} from '../audio'
import {dispatchBank,dispatchEnd,type DispatchCue} from '../audio/dispatchBank'
import type {Campaign} from './gameplay'
import type {BattleCommand,BattleScore,Side} from './battleTypes'
import {enemy,flying} from './sides'
import {countdown} from './victory'
import {distSq} from '../math'

type Comms=Pick<GameAudio,'preloadSquad'|'squadCall'|'stopSquad'>
type Call={cue:DispatchCue,until:number,priority:number}

const cooldown:Record<DispatchCue,number>={
  deploy:38,move:4,hold:4,regroup:4,secured:13,lost:24,defend:25,
  incoming:28,low:30,danger:17,lead:53,push:120,win:0,defeat:0
}
const ack:Record<BattleCommand['mode'],DispatchCue>={advance:'move',guard:'hold',assist:'regroup'}
const urgent=4

function low(c:Campaign){
  const primary=c.weapons.belt[0]
  return c.onFoot&&primary.loaded+primary.reserve<=primary.profile.clip
}
function incoming(c:Campaign,lead:number){
  const {p,war,time}=c
  for(const d of war.drops)
    if(d.side!==p.side&&d.eta-time<7&&d.eta-time>lead&&distSq(p,d.destination)<290**2)return true
  return false
}
function defending(c:Campaign){
  const q=c.objective??c.order,{p}=c
  return !!q&&q.owner===p.side&&q[enemy(p.side)]>0&&distSq(q,p)<450**2
}

/** A call can wait behind another transmission. A refill, intercept or
 * lost squad can change the situation before the radio is free. */
function relevant(c:Campaign,cue:DispatchCue){
  const {command,score}=c.war,side=c.p.side
  switch(cue){
    case 'move':case 'hold':case 'regroup':return command?.side===side&&ack[command.mode]===cue
    case 'incoming':return incoming(c,0)
    case 'defend':return defending(c)
    case 'low':return low(c)
    case 'lead':return score[side]>score[enemy(side)]
    default:return true
  }
}

/** The map freezes the simulation clock. Calls expire on that clock
 * and only advance in live play. A long pause discards any phrase in
 * progress. Playback and captions share the exact same selected take. */
export class Dispatch {
  private battle?:Campaign
  private side?:Side
  private pending?:Call
  private until=0
  private last=0
  private event=-1
  private command?:BattleCommand
  private control?:BattleScore['control']
  private ahead=false
  private late=false
  private check=0
  private dry=false
  private active?:DispatchCue
  private next=new Map<DispatchCue,number>()
  private take=new Map<DispatchCue,number>()
  private end=0
  private subtitle=''
  constructor(private audio:Comms){}
  prepare(mode:number){
    if(mode<2)void this.audio.preloadSquad(dispatchEnd)
  }
  private silence(){
    this.audio.stopSquad()
    this.until=this.end=0
    this.subtitle=''
    this.active=undefined
  }
  clear(){
    this.silence()
    this.pending=undefined
  }
  get text(){return this.subtitle}

  start(c:Campaign){
    this.clear()
    const {war,time,p:{side}}=c
    if(this.battle!==c||this.side!==side){
      this.battle=c;this.side=side
      this.last=-12
      this.next.clear()
      this.take.clear()
    }
    const s=war.score
    this.event=war.events.at(-1)?.id??-1
    this.command=war.command
    this.control=s.control
    this.ahead=s[side]>=s[enemy(side)]
    this.late=Math.max(s.human,s.alien)>=s.limit*.91
    this.dry=false
    this.check=time+.44
    this.queue('deploy',1,time,1.8)
  }
  private queue(cue:DispatchCue,priority:number,t:number,ttl=2.2){
    if((this.next.get(cue)??0)>t)return
    if(this.pending&&this.pending.priority>priority&&this.pending.until>t)return
    this.pending={cue,priority,until:t+ttl}
  }

  private survey(c:Campaign){
    const {time,war,p}=c,side=p.side,other=enemy(side),s=war.score
    if(!s.winner){
      const margin=s[side]-s[other]
      if(margin< -8)this.ahead=false
      if(margin>8&&!this.ahead){
        this.ahead=true
        if(!s.control)this.queue('lead',1,time)
      }
      if(!this.late&&Math.max(s.human,s.alien)>=s.limit*.91){
        this.late=true
        if(!s.control)this.queue('push',2,time,3.8)
      }
      // Both sides have a last push. Leave room for an urgent live
      // warning, then retry while the countdown still applies.
      if(s.control&&countdown(s,time)<=18)this.queue('push',2,time)
    }
    const dry=low(c)
    if(dry&&!this.dry)this.queue('low',2,time,3)
    this.dry=dry
    if(incoming(c,3))this.queue('incoming',3,time,.8)
    if(defending(c))this.queue('defend',2,time,2)
  }

  private say(c:Campaign,mode:number,cue:DispatchCue,interrupt:boolean){
    const samples=dispatchBank[c.p.side][cue]
    const n=this.take.get(cue)??0
    const [offset,length,words]=samples[n%samples.length]
    if(mode<2)this.audio.squadCall(offset,length,interrupt)
    this.take.set(cue,n+1)
    this.next.set(cue,c.time+cooldown[cue])
    this.subtitle=mode===0||mode===2?words:''
    this.end=c.time+Math.max(1.63,length+.33,words.length*.047)
    this.until=c.time+length+.4
    this.last=c.time
    this.active=cue
    this.pending=undefined
  }
  result(c:Campaign,mode:number){
    this.clear()
    if(mode!==3)this.say(c,mode,c.war.score.winner===c.p.side?'win':'defeat',true)
  }
  update(c:Campaign,mode:number){
    if(!c.alive||c.result)return
    const {time,war,p}=c
    if(time>=this.end)this.subtitle=''
    if(this.pending&&time>this.pending.until)this.pending=undefined
    // A hold keeps its identity as the vulnerable junction moves. A
    // broken hold or a new leader invalidates only the score reports.
    if(this.control!==war.score.control){
      this.control=war.score.control
      if(this.control)this.next.delete('push')
      if(this.pending?.cue==='lead'||this.pending?.cue==='push')this.pending=undefined
      if((this.active==='lead'||this.active==='push')&&(time<this.end||time<this.until))this.silence()
    }
    const events=war.events
    let i=events.length
    while(i&&events[i-1].id>this.event)i--
    for(;i<events.length;i++){
      const e=events[i]
      this.event=e.id
      if(e.kind==='capture'&&e.side===p.side&&(e.source===-1||e.point===c.order?.id||distSq(e,p)<390**2))
        this.queue('secured',e.source===-1?3:2,time,3)
      if(e.kind==='neutral'&&e.side!==p.side&&
        (e.point===c.order?.id||distSq(e,p)<540**2||e.point===war.priority(p.side)?.id))
        this.queue('lost',2,time)
    }
    if(this.command!==war.command){
      this.command=war.command
      if(this.command?.side===p.side)this.queue(ack[this.command.mode],3,time,1.85)
    }
    if(time>=this.check){
      this.survey(c)
      this.check=time+.23
    }
    const danger=flying(p.ride)&&c.air.danger>0
    if(danger)this.queue('danger',urgent,time,.24)
    if(this.pending?.cue==='danger'&&!danger)this.pending=undefined
    const call=this.pending
    if(!call||time<c.lastDeployAt+.34)return
    if(mode===3){this.pending=undefined;return}
    const critical=call.priority===urgent
    if(!critical&&(time<this.until||time-this.last<(call.priority===3?2.45:5.7)))return
    if(critical&&this.active==='danger'&&time<this.until)return
    if(!relevant(c,call.cue)){this.pending=undefined;return}
    this.say(c,mode,call.cue,critical)
  }
}
