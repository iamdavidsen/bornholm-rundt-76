import {random} from '../math'
import {filter,gain,move,pan} from './voices'

/** Individual oscillator stops. A short Fourier series keeps the highest
 * notes soft even on phone speakers. Web Audio band-limits each voice. */
const partials={
  bass:[.875,.234,.106,.091,.052,.045,.02],
  brass:[.567,.356,.282,.197,.143,.117,.086,.057,.032,.019,.016],
  veil:[.482,.327,.178,.124,.091,.076,.061,.041,.046,.023,.013],
  choir:[.471,.101,.271,.155,.237,.042,.113,.029,.067],
  flute:[.693,.081,.166,.019,.047,.009,.021],
  tine:[.642,.161,.054,.127,.018,.116,.008,.037],
  reed:[.571,.092,.271,.057,.203,.037,.119,.022,.053],
  lamp:[.781,.12,.064,.045]
}
export type Stop=keyof typeof partials
const tables=new WeakMap<BaseAudioContext,Partial<Record<Stop,PeriodicWave>>>()
function waveform(ctx:BaseAudioContext,name:Stop){
  let bank=tables.get(ctx)
  if(!bank)tables.set(ctx,bank={})
  if(bank[name])return bank[name]!
  const imag=new Float32Array([0,...partials[name]])
  return bank[name]=ctx.createPeriodicWave(new Float32Array(imag.length),imag,{disableNormalization:true})
}

/** Browsers may spend a few milliseconds compiling each waveform on
 * a 96 kHz device. Prepare the tactical sounds while reading the map.
 * No oscillator starts and there is no extra scheduling loop. */
export function prepareSignals(ctx:BaseAudioContext,all=false){
  for(const name of ['lamp','reed','tine'] as const){
    if(tables.get(ctx)?.[name])continue
    waveform(ctx,name)
    if(!all)return
  }
}

const prints=new WeakMap<BaseAudioContext,AudioBuffer>()
function room(ctx:BaseAudioContext){
  const found=prints.get(ctx)
  if(found)return found
  const hz=ctx.sampleRate
  // Print just the first reflections. Further returns use three
  // darkening tape heads, keeping the initial FFT comfortably short.
  const response=ctx.createBuffer(2,Math.ceil(hz*.259),hz)
  const decay=Math.exp(-5.37/hz), slope=Math.min(.73,17300/hz)
  let seed=10974
  const rng=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
  for(let k=0;k<2;k++){
    const data=response.getChannelData(k)
    const start=Math.floor((k?.031:.025)*hz)
    let low=0
    let scale=.025*Math.sqrt(48000/hz)
    for(let i=start;i<data.length;i++){
      const t=(i-start)/hz
      const x=2*rng()-1
      low+=(x-low)*slope
      data[i]=(low+.058*x)*scale*Math.min(1,t*36,(data.length-i)/(hz*.035))
      scale*=decay
    }
    for(let i=0;i<17;i++){
      const t=.017+.0074*i+.005*rng()
      data[Math.floor(hz*t)]+=(i%3===k?-.23:.185)*Math.exp(-t*14)
    }
  }
  prints.set(ctx,response)
  return response
}

const strips=new WeakMap<BaseAudioContext,AudioBuffer>()
function tape(ctx:BaseAudioContext) {
  const found=strips.get(ctx)
  if(found)return found
  const rng=random(12488)
  const noise=ctx.createBuffer(1,12000,24000),data=noise.getChannelData(0)
  let low=0
  for(let i=0;i<data.length;i++){
    const x=2*rng()-1
    low+=.35*(x-low)
    data[i]=.58*(x-low)+.72*low
  }
  strips.set(ctx,noise)
  return noise
}
export const pitch=(note:number)=>440*2**((note-69)/12)

interface Sound {node:AudioScheduledSourceNode;end:number}

/** A common mix for one phrase or one menu scene. The direct signal,
 * early echoes and stereo return all pass through the same fade. */
export class Synth {
  private root:GainNode
  private dry:AudioNode
  private echo?:GainNode
  private notes:Sound[]=[]
  private channels=new Map<number,AudioNode>()

  constructor(bus:AudioNode,level=1,hall=false) {
    const ctx=bus.context
    this.root=gain(bus,level)
    this.dry=this.root
    if(!hall)return
    const reverb=ctx.createConvolver()
    reverb.normalize=false
    reverb.buffer=room(ctx)
    const returnBus=gain(this.root,.585)
    reverb.connect(returnBus)
    for(const [side,time,sustain] of [[-.31,.171,.537],[.39,.339,.349],[-.068,.546,.166]]){
      const late=ctx.createDelay(.58)
      late.delayTime.value=time
      late.connect(gain(pan(returnBus,side),sustain))
      reverb.connect(filter(late,3350))
    }
    const dry=this.dry=filter(this.root,8260)
    dry.connect(filter(reverb,4780))
    // Two finite tape heads on melodic voices. No feedback loop can
    // survive the transition from the deployment table to the field.
    const echo=this.echo=ctx.createGain()
    for(const [side,time,level] of [[-.83,.414,.216],[.79,.697,.145]]){
      const head=ctx.createDelay(.8)
      head.delayTime.value=time
      head.connect(gain(pan(dry,side),level))
      echo.connect(filter(head,2450))
    }
  }

  private line(side:number,repeat:boolean) {
    const key=side+(repeat?4:0)
    let strip=this.channels.get(key)
    if(!strip){
      strip=pan(this.dry,side)
      if(repeat&&this.echo)strip.connect(this.echo)
      this.channels.set(key,strip)
    }
    return strip
  }
  private key(node:AudioScheduledSourceNode,at:number,level:number,attack:number,hold:number,
              release:number,side:number,repeat:boolean) {
    const end=at+hold+release
    const feed=gain(this.line(side,repeat),0),amp=feed.gain
    node.connect(feed)
    amp.setValueAtTime(0,at)
    amp.linearRampToValueAtTime(level,at+Math.min(attack,hold))
    if(hold>attack)amp.exponentialRampToValueAtTime(level*.79,at+hold)
    amp.exponentialRampToValueAtTime(.000025,end)
    node.start(at)
    node.stop(end+.004)
    this.notes.push({node,end:end+.004})
    return amp
  }
  note(at:number,tone:Stop,note:number,level:number,attack:number,hold:number,release:number,
       side=0,cents=0,sweep=0,repeat=false){
    const ctx=this.root.context
    const node=ctx.createOscillator()
    node.setPeriodicWave(waveform(ctx,tone))
    node.frequency.value=pitch(note)
    node.detune.setValueAtTime(cents+sweep,at)
    node.detune.linearRampToValueAtTime(cents,at+Math.max(.018,attack*1.19))
    if(hold>.39){
      node.detune.linearRampToValueAtTime(cents+3.46,at+hold*.49)
      node.detune.linearRampToValueAtTime(cents-1.42,at+hold)
    }
    this.key(node,at,level,attack,hold,release,side,repeat)
  }
  /** The Guard uses a sweeping resonant filter over a sawtooth.
   * For the Choir, a second oscillator bends the carrier at an open fifth.
   * Both acquire a slow vibrato only after the note has settled. */
  lead(at:number,note:number,level:number,hold:number,alien:boolean,side:number,cents:number){
    const ctx=this.root.context
    const node=ctx.createOscillator(),freq=pitch(note)
    const attack=Math.min(.127,.35*hold),release=1.48
    node.type=alien?'sine':'sawtooth'
    node.frequency.value=freq
    const motion=new Float32Array(126)
    for(let i=0;i<motion.length;i++){
      const t=i*(hold+release)/(motion.length-1)
      const depth=Math.min(1,t/.487)*(alien?5.8:12.7)
      motion[i]=cents+depth*Math.sin(t*(alien?22.771:30.17)+side)+
        (alien?67:-51)*Math.exp(-t/.033)+6*Math.sin(t*7.9)*Math.exp(-t*1.5)
    }
    node.detune.setValueCurveAtTime(motion,at,hold+release)
    if(alien){
      const mod=ctx.createOscillator(),index=ctx.createGain(),amount=index.gain
      mod.frequency.value=freq*1.501
      amount.setValueAtTime(freq*.34,at)
      amount.linearRampToValueAtTime(freq*1.73,at+attack*1.3)
      amount.exponentialRampToValueAtTime(freq*.114,at+hold+.36)
      mod.connect(index);index.connect(node.frequency)
      mod.start(at);mod.stop(at+hold+release)
      this.notes.push({node:mod,end:at+hold+release})
    }
    const tone=filter(this.line(side,true),1200,'lowpass',alien?-3:1.4)
    tone.frequency.setValueAtTime(freq*1.23,at)
    tone.frequency.exponentialRampToValueAtTime(freq*(alien?4.8:5.75),at+attack*.72)
    tone.frequency.exponentialRampToValueAtTime(freq*(alien?1.86:1.61),at+hold+.043)
    const feed=gain(tone,0),amp=feed.gain
    node.connect(feed)
    amp.setValueAtTime(0,at)
    amp.linearRampToValueAtTime(level,at+attack)
    amp.exponentialRampToValueAtTime(level*.72,at+hold)
    amp.exponentialRampToValueAtTime(.000025,at+hold+release)
    node.start(at);node.stop(at+hold+release+.005)
    this.notes.push({node,end:at+hold+release+.005})
  }
  swell(at:number){
    const ctx=this.root.context
    const source=ctx.createBufferSource()
    source.buffer=tape(ctx)
    source.playbackRate.value=.282
    const shell=filter(this.line(.45,true),167,'bandpass',.62)
    shell.frequency.setValueAtTime(236,at)
    shell.frequency.exponentialRampToValueAtTime(3300,at+1)
    const feed=gain(shell,0)
    feed.gain.setValueAtTime(0,at)
    feed.gain.linearRampToValueAtTime(.11,at+1.02)
    feed.gain.exponentialRampToValueAtTime(.000015,at+1.73)
    source.connect(feed)
    source.start(at)
    source.stop(at+1.734)
    this.notes.push({node:source,end:at+1.734})
  }
  drum(at:number,hz:number,level:number,span:number,side=0) {
    const node=this.root.context.createOscillator()
    node.frequency.setValueAtTime(hz*2.83,at)
    node.frequency.exponentialRampToValueAtTime(hz,at+.049)
    node.frequency.exponentialRampToValueAtTime(hz*.746,at+span)
    this.key(node,at,level,.003,.022,span,side,false)
  }
  brush(at:number,level:number,span:number,rate:number,side=0) {
    const ctx=this.root.context
    const source=ctx.createBufferSource()
    source.buffer=tape(ctx)
    source.playbackRate.value=rate
    this.key(source,at,level,.002,.006,span,side,false)
  }
  volume(at:number,level:number,time:number){
    move(this.root.gain,level,at,time)
  }
  prune(at:number){
    let n=0
    for(const note of this.notes)if(note.end>at)this.notes[n++]=note
    this.notes.length=n
  }
  fade(at:number,time=.038,interruptible=false) {
    const end=at+time*6
    this.root.gain.setTargetAtTime(0,at,time)
    for(const note of this.notes)if(note.end>end){
      note.node.stop(end)
      note.end=end
    }
    if(!interruptible)this.notes.length=0
    return end
  }
}
