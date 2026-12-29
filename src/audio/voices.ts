import { dryClips, stereoClips } from './bank'
import { prize } from './prize'
import { showers } from './showers'
import { clamp, ease, random, sat, TAU } from '../math'

export type Cue = 'count' | 'go' | 'gate' | 'finish' | 'victory' | 'record' | 'return' | 'photo' | 'click' | 'back' | 'confirm' | 'error' | 'rewind'
export type Clip = keyof typeof dryClips
type Sound = Clip | keyof typeof stereoClips | keyof typeof showers
type Lossless = { data: ArrayBuffer, fallback?: string }
export type Files = readonly [Lossless, Lossless, ArrayBuffer | undefined]
export type Banks = readonly [AudioBuffer, AudioBuffer, AudioBuffer | undefined]

async function request(name: string) {
  const file = await fetch('./sound/' + name)
  if (!file.ok) throw new Error('Missing local sound bank ' + name)
  return file.arrayBuffer()
}

async function lossless(name: string): Promise<Lossless> {
  const wav = name + '.wav'
  try {
    return { data: await request(name + '.flac'), fallback: wav }
  } catch {
    return { data: await request(wav) }
  }
}

// Keep successful transfers across a failed request. The player owns
// this set only until decodeAudioData consumes the underlying buffers.
export type FileRequests = {
  paddock?: Promise<Lossless>
  island?: Promise<Lossless>
  rain?: Promise<ArrayBuffer | undefined>
}

export function loadFiles(files: FileRequests = {}): Promise<Files> {
  function bank(name: 'paddock' | 'island') {
    return files[name] ??= lossless(name).catch(error => {
      delete files[name]
      throw error
    })
  }
  const dry = bank('paddock'), stereo = bank('island')
  files.rain ??= request('rain.ogg').catch(() => {
    delete files.rain
    return undefined
  })
  return Promise.all([dry, stereo, files.rain])
}

// A decoder can return a partial buffer on truncated input. Every marker
// must fit, including after conversion to the hardware sample rate.
const dryEnd = Math.max(...Object.values(dryClips).map(([start,n])=>start+n)) / 32000
const stereoEnd = Math.max(...Object.values(stereoClips).map(([start,n])=>start+n)) / 24000

async function decodeBank(ctx: BaseAudioContext, file: Lossless, channels: number, end: number) {
  async function read(data: ArrayBuffer) {
    const bank = await ctx.decodeAudioData(data)
    if (bank.numberOfChannels !== channels || bank.duration < end) throw new Error('Incomplete sound bank')
    return bank
  }
  // HTML media support can differ from Web Audio. Try the actual bank,
  // then fetch just its PCM copy if this decoder cannot read it.
  try {
    return await read(file.data)
  } catch (error) {
    if (!file.fallback || ctx.state === 'closed') throw error
    return read(await request(file.fallback))
  }
}

/** Optional mono banks use the same lossless transfer and PCM fallback. */
export async function loadMono(ctx:BaseAudioContext, name:string, end:number) {
  return decodeBank(ctx,await lossless(name),1,end)
}

// Several isolated knocks in the location recording recur as the wind
// loops. Blend in clean air from the same take, preserving stereo timing.
function soften(bank: AudioBuffer, start: number, marks: readonly number[], offset: number) {
  const hz=bank.sampleRate, half=Math.round(hz*.022), step=Math.round(hz*offset)
  for(let j=0;j<bank.numberOfChannels;j++){
    const channel=bank.getChannelData(j)
    for(const time of marks) {
      const centre=Math.round((start+time)*hz)
      channel.copyWithin(centre-half,centre-half+step,centre+half+step+1)
      for(let i=0;i<half;i++){
        const w=i/half, a=w*w*(3-2*w)
        const dry=Math.sqrt(1-a), clean=Math.sqrt(a)
        const left=centre-2*half+i, right=centre+2*half-i
        channel[left]=channel[left]*dry+channel[left+step]*clean
        channel[right]=channel[right]*dry+channel[right+step]*clean
      }
    }
  }
}

export async function decode(ctx: BaseAudioContext, files: Files): Promise<Banks> {
  // Older Web Audio implementations may not decode Ogg Opus. Keep engines
  // and a softer PCM wash available if this optional bank is unsupported.
  const rain = files[2] && ctx.decodeAudioData(files[2]).catch(()=>undefined)
  const banks=await Promise.all([decodeBank(ctx,files[0],1,dryEnd), decodeBank(ctx,files[1],2,stereoEnd), rain])
  soften(banks[0],dryClips.paving[0]/32000,[.347,1.201,1.809,3.179,4.225],.094)
  soften(banks[1],stereoClips.wind[0]/24000,[.369,.978,2.349,3.395,4.797],.332)
  return banks
}

export function gain(bus: AudioNode, amount: number) {
  const node = bus.context.createGain()
  node.gain.value = amount
  node.connect(bus)
  return node
}

export function pan(bus: AudioNode, start = 0) {
  const p = bus.context.createStereoPanner()
  p.pan.value = clamp(start, -1, 1)
  p.connect(bus)
  return p
}

export function filter(bus: AudioNode, hz: number, kind: BiquadFilterType = 'lowpass', q = -2) {
  const node = bus.context.createBiquadFilter()
  node.type = kind
  node.frequency.value = hz
  node.Q.value = q
  node.connect(bus)
  return node
}

/** The game can run at different frame rates. Every move is smoothed on
 * the audio clock. Repeating the same target and time constant has no
 * effect on that exponential, so don't requeue it on every video frame. */
const targets=new WeakMap<AudioParam,{value:number,time:number}>()
export function move(param: AudioParam, next: number, at: number, time = .022) {
  const value=Math.fround(next),previous=targets.get(param)
  if(previous?.value===value && previous.time===time)return
  param.setTargetAtTime(value, at, time)
  if(previous){previous.value=value;previous.time=time}
  else targets.set(param,{value,time})
}

function region(banks: Banks,name: Sound) {
  const storm = name in showers && banks[2]
  const wide = name in stereoClips
  const frames = storm ? showers[name as keyof typeof showers]
    : wide ? stereoClips[name as keyof typeof stereoClips]
    : dryClips[name as Clip] ?? dryClips.spray
  const hz = storm ? 48000 : wide ? 24000 : 32000
  return {buffer:storm||banks[wide ? 1 : 0],offset:frames[0]/hz,seconds:frames[1]/hz}
}

function startVoice(bus: AudioNode, clip: ReturnType<typeof region>, at: number,
                    rate: number, loop: boolean, cursor=0) {
  const src = bus.context.createBufferSource()
  const {buffer,offset,seconds}=clip
  src.buffer = buffer
  src.playbackRate.value = rate
  src.loop = loop
  src.loopStart = offset
  src.loopEnd = offset + seconds
  src.connect(bus)
  src.start(at, offset + cursor)
  if (!loop) src.stop(at + seconds / rate)
  return src
}

/** Silent engine bands and weather beds share the clock but don't occupy
 * audio readers. Integrate the same exponential pitch glide as Web Audio
 * so a waking band enters at its current crank or tread phase. Let a fade
 * decay below -80 dB before retiring a reader. */
export class Layer {
  readonly node: GainNode
  private source?: AudioBufferSourceNode
  private level = 0
  private cursor: number
  private last: number
  private actual: number
  private glide = .027
  private sleep = Infinity
  private readonly clip

  constructor(banks: Banks, name: Sound, bus: AudioNode, at: number, private pitch = 1, phase = 0) {
    this.node = gain(bus, 0)
    this.clip = region(banks,name)
    this.cursor = phase*this.clip.seconds
    this.last = at
    this.actual = pitch
  }

  set(at: number, level: number, pitch = this.pitch, attack = .023, glide = .027) {
    const dt = Math.max(0,at-this.last)
    this.last = at
    this.cursor += this.pitch*dt
    const delta = this.actual-this.pitch
    if (Math.abs(delta) > .000001) {
      const remain = delta*Math.exp(-dt/this.glide)
      this.cursor += (delta-remain)*this.glide
      this.actual = this.pitch+remain
    } else this.actual = this.pitch
    if (this.cursor >= this.clip.seconds) this.cursor %= this.clip.seconds
    if (level < .00004) level=0
    const changed=Math.abs(pitch-this.pitch)>.0002
    if (changed) {
      this.pitch=pitch
      this.glide=glide
    }
    if (level && !this.source) {
      this.source = startVoice(this.node,this.clip,at,this.actual,true,this.cursor)
      if (Math.abs(this.actual-this.pitch) > .000001)
        move(this.source.playbackRate,this.pitch,at,this.glide)
    } else if (changed && this.source) {
      move(this.source.playbackRate,pitch,at,glide)
    }
    if (level !== this.level) {
      this.level = level
      this.sleep = level ? Infinity : at+Math.max(.21,attack*10)
      move(this.node.gain, level, at, attack)
    }
    if (this.source && at >= this.sleep) {
      this.source.stop(at)
      this.source=undefined
    }
  }

  /** Hand an already playing loop to the finish mic until its scheduled
   * stop. Idle bands stay silent and ordinary cleanup can run immediately. */
  depart(at: number, factor: number, glide: number, end: number) {
    if (!this.source) return
    move(this.source.playbackRate, this.pitch*factor, at, glide)
    this.source.stop(end)
    this.source = undefined
  }

  stop(at: number) {
    this.source?.stop(at)
  }
}

export function shot(bus: AudioNode, banks: Banks, effect: Sound, at: number, amplitude: number,
                     rate = 1, side?: number) {
  if (amplitude <= .00005) return
  const level = gain(side == null ? bus : pan(bus, side), amplitude)
  startVoice(level,region(banks,effect),at,rate,false)
}

function earlyReflections(bus: AudioNode) {
  // A short stereo return shared by the entire motor field. Distant engine
  // noise diffuses gradually after early bounces at the kerb and house fronts.
  const ctx = bus.context, hz = ctx.sampleRate, rand = random(19676)
  const ir = ctx.createBuffer(2, Math.floor(hz * .277), hz)
  const returnNode = ctx.createConvolver()
  returnNode.normalize = false
  for (let k = 0; k < 2; k++) {
    const x = ir.getChannelData(k)
    const delay = k ? .0163 : .0125
    let low = 0
    for (let i = Math.floor(hz * delay); i < x.length; i++) {
      const t = i / hz - delay
      low = .59 * low + .41 * (2 * rand() - 1)
      x[i] = low * .041 * Math.exp(-t * 21) * Math.sqrt(48000 / hz)
    }
    for (let j = 0; j < 11; j++) {
      const t = delay + j * .0057 + rand() * .004
      x[Math.floor(t * hz)] += ((j + k) % 3 === 1 ? -1 : 1) * .43 * Math.exp(-t * 29)
    }
  }
  returnNode.buffer = ir
  // Balance just the reflected sound. The direct signal, stereo timing
  // and channel polarities stay intact, including on a mono downmix.
  const split=ctx.createChannelSplitter(2),pair=ctx.createChannelMerger(2)
  const left=ctx.createGain(),right=ctx.createGain()
  returnNode.connect(split)
  split.connect(left,0)
  split.connect(right,1)
  left.connect(pair,0,0)
  right.connect(pair,0,1)
  pair.connect(bus)
  return {send:gain(filter(returnNode,4750),.21),left,right}
}

function softLimit(ctx: BaseAudioContext) {
  const node = ctx.createWaveShaper()
  const n = 4097, curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1) * 2 - 1
    curve[i] = Math.abs(x) < .57 ? x : Math.sign(x) * (.57 + .30 * Math.tanh((Math.abs(x) - .57) / .30))
  }
  node.curve = curve
  return node
}

const drivingLevel = .656

/** The menu remains audible when driving is paused. Muting applies to everything. */
export class Stage {
  readonly output: GainNode
  readonly ui: GainNode
  readonly music: GainNode
  readonly focus: BiquadFilterNode
  get cockpit() { return this.lastView === 'cockpit' }
  readonly world: GainNode
  readonly motor: BiquadFilterNode
  private readonly stone: ReturnType<typeof earlyReflections>
  private readonly cabin: GainNode
  private readonly dash: BiquadFilterNode
  private lastView: string | undefined
  private lastRoom = -1
  private lastSide = 0

  constructor(ctx: BaseAudioContext, level: number, paused: boolean) {
    this.output = gain(ctx.destination, level)
    const limit = softLimit(ctx)
    limit.connect(this.output)
    const bus = ctx.createDynamicsCompressor()
    bus.attack.value = .003
    bus.release.value = .144
    bus.threshold.value = -10
    bus.ratio.value = 6
    bus.knee.value = 8
    bus.connect(limit)
    this.ui = gain(bus, 1)
    this.music = gain(bus, 1)
    // Flat at rest. Only the navigator briefly dips the middle of the
    // racing mix, leaving the timing tones and low engine note in place.
    this.focus = filter(bus, 1480, 'peaking', .56)
    this.world = gain(this.focus, paused ? 0 : drivingLevel)

    this.dash = filter(this.world, 269, 'peaking', .83)
    this.motor = filter(this.dash, Math.min(16300, .44 * ctx.sampleRate))
    this.stone = earlyReflections(this.world)
    this.motor.connect(this.stone.send)
    this.cabin = gain(this.world, 0)
    for (const [seconds, side] of [[.0032, -.82], [.0059, .71], [.0123, -.65], [.0199, .88]]) {
      const air = ctx.createDelay(.04)
      air.delayTime.value = seconds
      air.connect(pan(this.cabin, side))
      this.motor.connect(filter(air, 3140))
    }
  }

  view(at: number, view: string, room: number, side = 0) {
    if (Math.abs(side-this.lastSide) >= .016 || (!side && this.lastSide)) {
      this.lastSide = side
      // Smooth on the audio clock as façades pass. The two positive
      // gains have constant combined power as the listener turns.
      const weight=.52*side, norm=1/Math.sqrt(1+weight*weight)
      move(this.stone.left.gain,(1-weight)*norm,at,.091)
      move(this.stone.right.gain,(1+weight)*norm,at,.091)
    }
    if (this.lastView === view && Math.abs(room - this.lastRoom) < .014) return
    this.lastView = view
    this.lastRoom = room
    const inside = view === 'cockpit', induction = view === 'bonnet' || view === 'hood'
    const close = view === 'low chase' || view === 'low'
    move(this.motor.frequency, inside ? 3650 : Math.min(16300, .44 * this.motor.context.sampleRate), at, .073)
    move(this.dash.frequency, induction ? 1570 : close ? 115 : 269, at, .049)
    move(this.dash.gain, inside ? 1.94 : induction ? 1.48 : close ? 2.45 : 0, at, .068)
    move(this.stone.send.gain, (inside ? .14 : .25) + .38 * room, at, .132)
    move(this.cabin.gain, inside ? .142 : 0, at, .054)
  }

  volume(level: number) {
    move(this.output.gain, sat(level), this.output.context.currentTime, .008)
  }

  pause(paused: boolean) {
    move(this.world.gain, paused ? 0 : drivingLevel, this.world.context.currentTime, paused ? .010 : .027)
  }
}

function ping(bus: AudioNode, at: number, hz: number, width: number, power: number, end = hz, hold = 0) {
  const ctx = bus.context, sine = ctx.createOscillator(), amp = gain(bus, 0)
  sine.frequency.setValueAtTime(hz, at)
  if (end !== hz) sine.frequency.exponentialRampToValueAtTime(end, at + width * .84)
  amp.gain.setValueAtTime(0, at)
  amp.gain.linearRampToValueAtTime(power, at + .004)
  if (hold) amp.gain.linearRampToValueAtTime(power * .86, at + hold)
  amp.gain.exponentialRampToValueAtTime(.00005, at + width)
  sine.connect(amp)
  sine.start(at)
  sine.stop(at + width + .007)
}

/** A spring-loaded broadcast transport. The take-up reel and motor
 * share an acceleration curve, then the brake catches the hub. Generate
 * this small mono buffer once, independent of the driving sound bank. */
const reels = new WeakMap<BaseAudioContext,AudioBuffer>()
function rewind(bus:AudioNode, at:number) {
  const ctx=bus.context
  let clip=reels.get(ctx)
  if (!clip) {
    const hz=24000,rng=random(761007)
    clip=ctx.createBuffer(1,Math.ceil(hz*.415),hz)
    const data=clip.getChannelData(0)
    let turns=0,hiss=0,body=0
    for(let i=0;i<data.length;i++){
      const t=i/hz
      const speed=ease((t-.012)/.059)*ease((.397-t)/.294)
      const contact=ease(t/.016)*ease((.407-t)/.072)
      turns+=TAU*(3+26*speed)/hz
      const gear=turns*31+.15*Math.sin(2*turns)
      const drag=.5+.5*Math.cos(turns*2)
      const n=2*rng()-1
      hiss+=(n-hiss)*(.23+.53*speed)
      body+=(hiss-body)*.18
      const winding=.049*Math.sin(gear)+.024*Math.sin(gear*2)+.033*Math.sin(gear*5/31)
      const friction=(hiss-body)*(.14+.066*drag+.085*speed)
      data[i]=contact*(.24+.76*speed)*(winding+friction+.051*body)
    }
    reels.set(ctx,clip)
  }
  const src=ctx.createBufferSource()
  src.buffer=clip
  src.connect(bus)
  src.start(at)
}

/** A rotary switch, short rally timing tones and a camera shutter at the stripe. */
export function playCue(bus: AudioNode, banks: Banks | undefined, type: Cue, at: number,
                        mark?: 'tarmac' | 'gravel' | 'shared') {
  const press = (strength: number, pitch: number) => {
    if (banks) shot(bus, banks, 'relay', at, strength, pitch)
    else ping(bus, at, 970, .074, .063, 175)
  }
  switch (type) {
    case 'rewind':
      press(.194,.81)
      rewind(bus,at)
      if(banks)shot(bus,banks,'relay',at+.359,.153,1.35,.095)
      else ping(bus,at+.359,614,.071,.047,122)
      break
    case 'count':
      press(.115, 1.24)
      ping(bus, at, 739.99, .261, .121, 739.99, .072)
      ping(bus, at, 1479.98, .107, .077)
      break
    case 'go':
      press(.18, .99)
      ping(bus, at, 1479.98, .53, .122, 1479.98, .144)
      ping(bus, at, 1108.73, .44, .070, 1108.73, .136)
      break
    case 'gate':
      // Both roads rise a fourth, a little lower on gravel. They meet
      // on one D with a short, quiet octave in the attack.
      if (mark === 'shared') {
        ping(bus, at, 1174.66, .32, .088, 1174.66, .041)
        ping(bus, at, 2349.32, .107, .031, 2349.32, .009)
        break
      }
      if (mark) {
        const first = mark === 'gravel' ? 1174.66 : 1318.51
        const second = mark === 'gravel' ? 1567.98 : 1760
        ping(bus, at, first, .16, .069, first, .023)
        ping(bus, at + .095, second, .242, .074, second, .028)
        break
      }
      ping(bus, at, 1174.66, .174, .068, 1174.66, .024)
      ping(bus, at + .047, 1760, .226, .076, 1760, .021)
      break
    case 'finish':
    case 'victory':
      if (banks) shot(bus, banks, 'shutter', at, .385, 1.025, -.10)
      prize(bus,at,type)
      break
    case 'record':
      if (banks) shot(bus, banks, 'relay', at, .071, 1.32)
      prize(bus,at,type)
      break
    case 'photo':
      if (banks) shot(bus,banks,'shutter',at,.39,1)
      else press(.14,1.31)
      break
    case 'return':
      press(.13,.96)
      ping(bus,at,659.26,.28,.071,440,.027)
      break
    case 'back': press(.126, .86); break
    case 'confirm':
      press(.151, 1.06)
      ping(bus, at + .024, 1174.66, .20, .06)
      break
    case 'error':
      ping(bus, at, 311.13, .216, .071, 207.65)
      ping(bus, at + .098, 277.18, .201, .083, 185)
      break
    case 'click': press(.116, 1.39)
  }
}
