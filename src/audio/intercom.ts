import { paceBank } from './paceBank'
import { gain, loadMono, type Stage } from './voices'

export type PacePhrase = keyof typeof paceBank
type Take = readonly [offset:number, duration:number]
const end = Math.max(...Object.values(paceBank).flat().map(([start,length])=>start+length))
export const loadPace = (ctx:BaseAudioContext) => loadMono(ctx,'navigator',end)

// Lower settings keep more of the music and racing mix. The radio remains
// under player control, including its own gear and braking envelopes.
const mix = [
  undefined,
  {chase:.57, cockpit:.49, dip:-3.4, music:.625},
  {chase:.80, cockpit:.69, dip:-4.8, music:.50},
  {chase:.98, cockpit:.85, dip:-5.7, music:.422}
]

function duck(param:AudioParam, normal:number, lower:number, at:number, end:number) {
  param.cancelScheduledValues(at)
  param.setTargetAtTime(lower,at,.016)
  param.setTargetAtTime(normal,end+.026,.109)
}

/** Centered, dry intercom, with a single smooth dip across a linked call.
 * The bank contains complete phrases. Only the connecting take says "then". */
export class Intercom {
  private active?: { out:GainNode, words:AudioBufferSourceNode[], end:number }

  constructor(private readonly stage:Stage, private readonly bank:AudioBuffer) {}
  get speaking(){return !!this.active&&this.stage.ui.context.currentTime<this.active.end}

  speak(phrase:PacePhrase, next:PacePhrase|undefined, level:number) {
    const profile=mix[level]
    if (!profile) { this.clear(); return false }
    return this.relay(profile,paceBank[phrase][next?1:0],next?paceBank[next][2]:undefined)
  }

  broadcast(offset:number,duration:number){
    return this.relay(mix[2]!,[offset,duration])
  }

  private relay(profile:NonNullable<typeof mix[number]>,first:Take,second?:Take){
    const {ui,focus,music,cockpit}=this.stage
    const ctx=ui.context, now=ctx.currentTime
    if (this.active && now<this.active.end) return false
    const out=gain(ui,cockpit ? profile.cockpit : profile.chase)
    const words:AudioBufferSourceNode[]=[]
    const say=(at:number,[start,length]:Take)=>{
      const source=ctx.createBufferSource()
      source.buffer=this.bank
      source.connect(out)
      source.start(at,start,length)
      words.push(source)
      return at+length
    }
    let end=say(now+.055,first)
    if (second) end=say(end+.067,second)
    const current=this.active={out,words,end}
    words[words.length-1].onended=()=>{if(this.active===current)this.active=undefined}
    duck(focus.gain,0,profile.dip,now,end)
    duck(music.gain,1,profile.music,now,end)
    return true
  }

  /** Discard both the current take and any scheduled second direction. */
  clear() {
    if (!this.active) return
    const {out,words}=this.active, now=out.context.currentTime
    this.active=undefined
    out.gain.setTargetAtTime(0,now,.0035)
    for (const word of words) word.stop(now+.021)
    const {focus,music}=this.stage
    focus.gain.cancelScheduledValues(now)
    focus.gain.setTargetAtTime(0,now,.036)
    music.gain.cancelScheduledValues(now)
    music.gain.setTargetAtTime(1,now,.036)
  }
}
