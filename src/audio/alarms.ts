import { distSq, ease, type XYZ } from '../math'
import type { BattleEvent, BattlePoint } from '../front/battleTypes'
import type { CombatAudioFrame } from '../front/combatAudio'
import { soundSpeed, travel } from './acoustics'
import { shadow, spatial, type Arsenal, type Ear } from './arsenal'
import type { Reflectors } from './street'
import { filter, gain, move, pan } from './voices'

/** Some town flags sit in the road verge. Check the surrounding blocks
 * once, so a fight in the forest doesn't sound an urban warning. */
function settlement(q:BattlePoint,f:CombatAudioFrame) {
  if(q.base)return true
  if(!f.island.land)return false
  let town=0
  for(let x=-60;x<=60;x+=30)for(let z=-60;z<=60;z+=30)
    if(f.island.land(q.x+x,q.z+z)==='town'&&++town>=4)return true
  return false
}

interface Schedule {warning:number;station:number}
/** Only cooldowns survive a mixer rebuild. Battle points own their
 * identity, so a new campaign never inherits an old transmission. */
export type AlarmHistory=WeakMap<BattlePoint,Schedule>
interface Post extends XYZ {
  id:number
  urban:boolean
  owner:BattlePoint['owner']
  supplied?:boolean
  contact?:number
  schedule:Schedule
  checkIn?:number
  call?:BattleEvent
}
type Signal='raid'|'guard'|'choir'
const syllable=(t:number,duration:number)=>ease(t/.052)*ease((duration-t)/.116)

/** Two port rings turn on one shaft. Keep the low mechanical beat and
 * rotating horn separate from centred, short warning tones in the HUD. */
class Horn {
  private head:StereoPannerNode
  private returnPan:StereoPannerNode
  private echo:GainNode
  private tone:BiquadFilterNode
  private amp:GainNode
  private motors:OscillatorNode[]=[]
  private shade=0
  private check=0
  constructor(bus:AudioNode,at:number,readonly post:Post,readonly start:number,readonly signal:Signal){
    this.head=pan(bus)
    this.tone=filter(this.head,1000)
    this.amp=gain(filter(this.tone,205,'highpass',.6),0)
    // A diffuse return from across the street keeps the speaker audible
    // around corners without placing the warning inside the listener's head.
    this.returnPan=pan(bus)
    this.echo=gain(this.returnPan,.247)
    const delay=bus.context.createDelay(.2)
    delay.delayTime.value=.083+.069*(post.id*.618%1)
    this.tone.connect(delay)
    delay.connect(filter(this.echo,852))
    for(let i=0;i<2;i++){
      const motor=bus.context.createOscillator()
      motor.type=signal==='choir'&&i?'triangle':'sawtooth'
      motor.frequency.value=170
      motor.connect(this.amp)
      motor.start(at)
      this.motors.push(motor)
    }
  }
  follow(at:number,f:CombatAudioFrame,ear:Ear,field?:Reflectors){
    const q=this.post,d=Math.max(1,travel(q,ear))
    const t=f.battle.time-this.start-d/soundSpeed
    const raid=this.signal==='raid',choir=this.signal==='choir'
    if(t>(raid?12.4:2.84)||d>1980)return false
    if(at>=this.check){
      this.shade=shadow(f,ear,q,d,field)
      this.check=at+.27
    }
    const {side,behind}=spatial(q,ear,d)
    // Two wind-ups with a freewheeling middle dip, or a short pair of
    // station calls from a rear garrison.
    const spin=raid?ease(t/2.39)-.46*ease((t-3.63)/2.13)+.46*ease((t-5.8)/1.84)-ease((t-8.67)/3.62):
      syllable(t-.24,.34)+syllable(t-.711,.34)+syllable(t-1.261,.79)
    const note=choir?249-49*ease((t-1.09)/.51):291-62*ease((t-1.1)/.166)
    const rate=(raid?424*(.43+.57*spin):note)*(1+.004*Math.sin(6.69*t+q.id))
    const rotation=.77+.23*Math.cos(1.74*t+q.id)
    const near=raid?556:253
    // The lower siren note should still carry between buildings under a flypast.
    const level=raid?.052*(1-.23*this.shade):.033*(1-.36*this.shade)
    const volume=level*spin*spin*rotation*(1-.21*behind)/(1+(d/near)**1.37)
    move(this.head.pan,.8*side,at,.072)
    move(this.returnPan.pan,-.48*side,at,.13)
    move(this.tone.frequency,(raid?724:634)+1150*rotation*(1-this.shade)/(1+d/528),at,.16)
    move(this.amp.gain,volume,at,raid?.077:.024)
    move(this.motors[0].frequency,rate,at,.076)
    move(this.motors[1].frequency,rate*(choir?1.412:raid?1.203:1.335),at,.086)
    return true
  }
  stop(at:number){
    move(this.amp.gain,0,at,.019)
    move(this.echo.gain,0,at,.012)
    for(const node of this.motors)node.stop(at+.115)
  }
}

/** A single local speaker wins. Warning clocks run in battle seconds,
 * including the travel time to a listener driving into or out of town. */
export class CivilDefence {
  front=0
  private posts?:Post[]
  private horn?:Horn
  private next=0
  private nextRaid=0
  private read=0
  private steer=0
  constructor(private audio:Arsenal,private history:AlarmHistory=new WeakMap()){}
  arrival(e:BattleEvent){
    const post=this.posts?.find(p=>p.id===e.point)
    if(post&&distSq(e,post)<184**2)post.call=e
  }
  /** One switch can interrupt several links. Answer only from a nearby
   * mast whose own supply changed, never from the flag just captured. */
  private link(at:number,post:Post,d:number,up:boolean,ear:Ear){
    // Reserve both halves of the signal before sounding the first.
    if(d>326||!this.audio.available('world'))return
    const side=spatial(post,ear,d).side
    const level=.208/(1+(d/123)**1.39)
    const t=at+d/soundSpeed
    if(this.audio.play(t,'signal',level,up?.79:1.04,side,1860,'distant'))
      this.audio.play(t+.24,'signal',level*.82,up?1.12:.673,side,1430,'distant')
  }
  frame(at:number,f:CombatAudioFrame,ear:Ear,field?:Reflectors){
    const {time,points,offensive}=f.battle
    if(!points||at<this.steer)return
    this.steer=at+.038
    if(this.horn&&!this.horn.follow(at,f,ear,field))this.clear(at)
    if(time<this.read)return
    this.read=time+.31
    this.posts??=points.map(q=>{
      let schedule=this.history.get(q)
      if(!schedule||time<Math.max(schedule.warning,schedule.station)){
        schedule={warning:-Infinity,station:-Infinity}
        this.history.set(q,schedule)
      }
      return {x:q.x,y:q.y+12,z:q.z,id:q.id,schedule,
        urban:settlement(q,f),owner:q.owner,supplied:q.supplied}
    })
    let best=0,chosen:Post|undefined,signal:Signal='raid'
    this.front=0
    for(const post of this.posts){
      const q=points[post.id]
      const d=travel(post,ear)
      if(q.owner!=='neutral'&&q.owner===post.owner&&post.supplied!==undefined&&
        q.supplied!==undefined&&post.supplied!==q.supplied)this.link(at,post,d,q.supplied,ear)
      post.owner=q.owner;post.supplied=q.supplied
      const front=q.attackable?q.attackable.human&&q.attackable.alien:q.contested
      const assault=offensive?.point===q.id
      const threatened=assault||q.contested&&(front||q.supplied===false)
      const activity=threatened?1:front?.57:0
      this.front=Math.max(this.front,activity*(1-ease((d-220)/1220)))
      if(!post.urban)continue
      if(threatened)post.contact??=assault?offensive.born:time
      else post.contact=undefined
      const call=post.call
      const occupied=!threatened&&q.supplied&&q.owner!=='neutral'&&q[q.owner]>0
      if(occupied&&d<462)post.checkIn??=time+2.6+post.id*1.17%4
      else post.checkIn=undefined
      if(this.horn||f.battle.score?.winner)continue
      const raid=time>=this.nextRaid&&post.contact!==undefined&&time-post.contact>1.3+d/soundSpeed&&
        time-post.schedule.warning>55+post.id*1.7&&d<1600
      const wait=time-post.schedule.station
      const rear=time>=this.next&&post.checkIn!==undefined&&wait>=16&&(
        time>=post.checkIn&&wait>54+post.id*2.39||
        call&&q.owner===call.side&&time-call.time>=d/soundSpeed&&time-call.time<d/soundSpeed+.72)
      if(!raid&&!rear)continue
      const strength=(raid?2:1)/(1+d/480)
      if(strength<=best)continue
      best=strength;chosen=post
      signal=raid?'raid':q.owner==='human'?'guard':'choir'
    }
    if(chosen){
      this.horn=new Horn(this.audio.far,at,chosen,time-travel(chosen,ear)/soundSpeed,signal)
      if(signal==='raid'){
        chosen.schedule.warning=time
        this.nextRaid=time+32
      }else chosen.schedule.station=time
      this.next=time+(signal==='raid'?32:16)
    }
  }
  clear(at:number){
    this.horn?.stop(at)
    this.horn=undefined
  }
}
