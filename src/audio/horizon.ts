import { clamp, distSq, ease, random, sat } from '../math'
import type { BattleEvent } from '../front/battleTypes'
import type { CombatAudioFrame } from '../front/combatAudio'
import { soundSpeed, travel } from './acoustics'
import { blast, report, shadow, spatial, type Arsenal, type Ear } from './arsenal'
import { CivilDefence, type AlarmHistory } from './alarms'
import type { Reflectors } from './street'
import { move } from './voices'

interface Salvo {
  first:BattleEvent
  second?:BattleEvent
  last?:BattleEvent
  count:number
  reach:number
  rank:number
  tail:boolean
}

/** At a distance a formation is heard as a short volley. Keep real
 * report times and bearings, independent of the local gunfire queue.
 * The listener may travel a kilometre before a shell is heard. */
export class Horizon {
  private pending:Salvo[]=[]
  private random=random(48771)
  private alarms:CivilDefence
  private shots=0
  private thunder=0
  private ringing=0
  private duck=1
  constructor(private audio:Arsenal,history?:AlarmHistory){
    this.alarms=new CivilDefence(audio,history)
  }
  get front(){return this.alarms.front}
  arrival(e:BattleEvent){this.alarms.arrival(e)}
  concussion(at:number){this.ringing=at+.39}

  /** True when the local mixer can skip the individual report. */
  collect(e:BattleEvent,d:number){
    const shell=e.kind==='explosion'
    const tail=shell&&d<336
    if(shell){
      if(e.size<1.6||tail&&e.size<4.1)return false
    }else if(d<204||e.target===-1&&d<455)return false
    // Only the heaviest detonations cross the island's central ridge
    // to the quiet east coast. Smaller fire stays local to the fight.
    const reach=shell?(e.size>=4.1?5320:3140):
      e.size>=2?3100:(e.weapon==='heavy'||e.weapon==='brute'?2300:1810)
    if(d>reach*1.13)return true
    // Thin out competing formations before they fill the travel history.
    const queue=this.pending,rank=d/Math.sqrt(reach)
    let stronger=0
    for(let i=queue.length-1;i>=0;i--){
      const s=queue[i],a=s.first,dt=e.time-a.time
      if(dt>.43)break
      if(dt<.31&&a.kind===e.kind&&s.rank<=rank)stronger++
      if(a.kind!==e.kind||s.reach!==reach||s.tail!==tail||
          !shell&&(a.side!==e.side||dt>.29)||distSq(e,a)>102**2)continue
      s.count++
      if(!shell&&dt>=.061){
        if(!s.second)s.second=e
        else if(e.time-s.second.time>=.058)s.last=e
      }
      return !tail
    }
    if(stronger>=3)return !tail
    if(queue.length>=192){
      let weakest=0
      for(let i=1;i<queue.length;i++)if(queue[i].rank>queue[weakest].rank)weakest=i
      if(queue[weakest].rank<=rank)return !tail
      queue.splice(weakest,1)
    }
    queue.push({first:e,count:1,reach,rank,tail})
    return !tail
  }

  private sound(at:number,s:Salvo,d:number,f:CombatAudioFrame,ear:Ear,field?:Reflectors){
    const e=s.first,r=this.random
    const shell=e.kind==='explosion',heavy=s.reach>3000
    const {side,behind}=spatial(e,ear,d)
    const shade=shadow(f,ear,e,d,field)
    // The west wind carries a report farther downwind. Rain takes
    // the edge off the first crack while the lower thud carries.
    const wind=sat(f.wind??0)*clamp((ear.x-e.x)/d,-1,1)
    const night=sat(f.night??0),rain=sat(f.rain??0)
    const weather=1+.14*wind+.11*night-.12*rain
    const far=1-ease((d/s.reach-.72)/.28)
    const screen=shell?.46-.18*ease(d/2240):.46
    const strength=weather*far*(1-screen*shade)*(1-.18*behind)*(1+.39*sat((s.count-1)/7))
    const hz=352+2670*(1-.65*shade)*(1-.34*rain)*(1-.43*behind)/(1+(d/638)**1.46)
    const pan=side*(1-.23*ease(d/1630))
    const t=at+Math.max(0,e.time+d/soundSpeed-f.battle.time)
    if(shell){
      const wave=blast(e.size,e.id%2)
      const level=strength*(heavy?.385:.306)*wave.level/(1+(d/(heavy?1270:903))**1.08)
      if(!s.tail){
        if(!this.audio.play(t,wave.clip,level,wave.pitch*(.72+.21*r()),pan,hz,'horizon'))return
      }
      // A low, broad return follows the sharp front. Nearby detonations
      // already have their direct transient on the local effects bus.
      if(e.size>=2.7){
        const delay=s.tail?0:.238+.184*r()+.071*sat(d/1600)
        const clip=e.id%2?'blast0':'blast1'
        this.audio.play(t+delay,clip,level*(s.tail?.58:.76),.493+.183*r(),
          pan*.48,Math.min(369,hz*.59),'horizon',false,pan*.22+.41*(r()-.5))
      }
      this.thunder=t+.39+.42*r()+.28*sat(d/1700)
    }else{
      const level=strength*(heavy?.24:.174)/(1+(d/(heavy?1290:990))**1.16)
      const fire=(shot:BattleEvent,trim:number)=>{
        const airPulse=shot.weapon==='pulse'&&f.battle.extra.some(a=>a.airborne&&a.id===shot.source)
        const g=airPulse?report('vulcan','fighter'):report(shot.weapon,undefined,shot.side)
        const clip=g.clips[Math.floor(r()*g.clips.length)]
        const range=shot===e?d:Math.max(1,travel(shot,ear))
        const delta=shot.time-e.time+(range-d)/soundSpeed
        const bearing=shot===e?pan:spatial(shot,ear,range).side*(1-.23*ease(range/1630))
        return this.audio.play(t+Math.max(0,delta),clip,level*g.level*trim,
          g.pitch*(.806+.195*r()),bearing,hz,'horizon')
      }
      if(!fire(e,1))return
      if(s.second)fire(s.second,.79)
      if(s.last)fire(s.last,.69)
      this.shots=t+.238+.28*r()+.208*sat(d/1120)
    }
  }

  frame(at:number,f:CombatAudioFrame,ear:Ear,priority:boolean,field?:Reflectors){
    const time=f.battle.time
    const level=priority?.37:at<this.ringing?.52:this.audio.pressure>.52?.69:1
    if(level!==this.duck){
      move(this.audio.far.gain,level,at,level<this.duck?.032:.48)
      this.duck=level
    }
    this.alarms.frame(at,f,ear,field)
    let keep=0,roll:Salvo|undefined,volley:Salvo|undefined
    let nearest=Infinity,loudest=0
    for(const s of this.pending){
      const e=s.first,age=time-e.time
      if(age>s.reach/soundSpeed+.24)continue
      const d=Math.max(1,travel(e,ear)),wait=d/soundSpeed-age+(s.tail?.249+.19*(e.id*.618%1):0)
      if(wait>.023){this.pending[keep++]=s;continue}
      if(wait<-.19||d>=s.reach||!this.audio.available('horizon'))continue
      if(e.kind==='explosion'){
        const energy=e.size/(1+d/528)
        if(at>=this.thunder&&energy>loudest){roll=s;loudest=energy}
      }else if(at>=this.shots&&d<nearest){
        nearest=d;volley=s
      }
    }
    this.pending.length=keep
    if(roll)this.sound(at,roll,Math.max(1,travel(roll.first,ear)),f,ear,field)
    if(volley)this.sound(at,volley,nearest,f,ear,field)
  }

  clear(at:number){
    this.pending.length=0
    this.alarms.clear(at)
  }
}
