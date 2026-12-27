import { dryClips, stereoClips } from './bank'
import { showers } from './showers'
import { clamp, random, sat } from '../math'

export type Cue = 'count' | 'go' | 'gate' | 'finish' | 'return' | 'photo' | 'click' | 'back' | 'confirm' | 'error'
export type Clip = keyof typeof dryClips
type Sound = Clip | keyof typeof stereoClips | keyof typeof showers
export type Files = readonly [ArrayBuffer, ArrayBuffer, ArrayBuffer | undefined]
export type Banks = readonly [AudioBuffer, AudioBuffer, AudioBuffer | undefined]

export async function loadFiles(): Promise<Files> {
  const request = async (name: string) => {
    const file = await fetch('./sound/' + name)
    if (!file.ok) throw new Error('Missing local sound bank ' + name)
    return file.arrayBuffer()
  }
  return Promise.all([request('paddock.wav'), request('island.wav'), request('rain.ogg').catch(()=>undefined)])
}

export function decode(ctx: BaseAudioContext, files: Files): Promise<Banks> {
  // Older Web Audio implementations may not decode Ogg Opus. Keep engines
  // and a softer PCM wash available if this optional bank is unsupported.
  const rain = files[2] && ctx.decodeAudioData(files[2]).catch(()=>undefined)
  return Promise.all([ctx.decodeAudioData(files[0]), ctx.decodeAudioData(files[1]), rain])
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

/** The game can run at different frame rates. Every move is smoothed on the audio clock. */
export function move(param: AudioParam, next: number, at: number, time = .022) {
  param.setTargetAtTime(next, at, time)
}

function startVoice(bus: AudioNode, banks: Banks, name: Sound, at: number,
                    rate: number, loop: boolean, phase: number) {
  const src = bus.context.createBufferSource()
  const storm = name in showers && banks[2]
  const wide = name in stereoClips
  const frames = storm ? showers[name as keyof typeof showers]
    : wide ? stereoClips[name as keyof typeof stereoClips]
    : dryClips[name as Clip] ?? dryClips.spray
  const hz = storm ? 48000 : wide ? 24000 : 32000
  const offset = frames[0] / hz, seconds = frames[1] / hz
  src.buffer = storm || banks[wide ? 1 : 0]
  src.playbackRate.value = rate
  src.loop = loop
  src.loopStart = offset
  src.loopEnd = offset + seconds
  src.connect(bus)
  src.start(at, offset + phase * seconds)
  if (!loop) src.stop(at + seconds / rate)
  return src
}

/** Long-running Web Audio voices share the bank memory. No mixing on the JS thread. */
export class Layer {
  readonly node: GainNode
  readonly source: AudioBufferSourceNode
  private level = 0
  private pitch: number

  constructor(banks: Banks, name: Sound, bus: AudioNode, at: number, rate = 1, phase = 0) {
    this.node = gain(bus, 0)
    this.source = startVoice(this.node, banks, name, at, rate, true, phase)
    this.pitch = rate
  }

  set(at: number, level: number, pitch = this.pitch, attack = .023, glide = .027) {
    if (level !== this.level) {
      this.level = level
      move(this.node.gain, level, at, attack)
    }
    if (Math.abs(pitch - this.pitch) > .0002) {
      this.pitch = pitch
      move(this.source.playbackRate, pitch, at, glide)
    }
  }

  stop(at: number) {
    this.source.stop(at)
  }
}

export function shot(bus: AudioNode, banks: Banks, effect: Sound, at: number, amplitude: number,
                     rate = 1, side?: number) {
  if (amplitude <= .00005) return
  const level = gain(side == null ? bus : pan(bus, side), amplitude)
  startVoice(level, banks, effect, at, rate, false, 0)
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
  returnNode.connect(bus)
  return filter(returnNode, 4750)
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
  readonly world: GainNode
  readonly motor: BiquadFilterNode
  private readonly stone: GainNode
  private readonly cabin: GainNode
  private readonly dash: BiquadFilterNode
  private lastView: string | undefined
  private lastTown = -1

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
    this.world = gain(bus, paused ? 0 : drivingLevel)

    this.dash = filter(this.world, 269, 'peaking', .83)
    this.motor = filter(this.dash, Math.min(16300, .44 * ctx.sampleRate))
    this.stone = gain(earlyReflections(this.world), .21)
    this.motor.connect(this.stone)
    this.cabin = gain(this.world, 0)
    for (const [seconds, side] of [[.0032, -.82], [.0059, .71], [.0123, -.65], [.0199, .88]]) {
      const air = ctx.createDelay(.04)
      air.delayTime.value = seconds
      air.connect(pan(this.cabin, side))
      this.motor.connect(filter(air, 3140))
    }
  }

  view(at: number, view: string, town: number) {
    if (this.lastView === view && Math.abs(town - this.lastTown) < .014) return
    this.lastView = view
    this.lastTown = town
    const inside = view === 'cockpit', induction = view === 'bonnet' || view === 'hood'
    const close = view === 'low chase' || view === 'low'
    move(this.motor.frequency, inside ? 3650 : Math.min(16300, .44 * this.motor.context.sampleRate), at, .073)
    move(this.dash.frequency, induction ? 1570 : close ? 115 : 269, at, .049)
    move(this.dash.gain, inside ? 1.94 : induction ? 1.48 : close ? 2.45 : 0, at, .068)
    move(this.stone.gain, (inside ? .14 : .25) + .38 * town, at, .132)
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

/** A rotary switch, short rally timing tones and a camera shutter at the stripe. */
export function playCue(bus: AudioNode, banks: Banks | undefined, type: Cue, at: number) {
  const press = (strength: number, pitch: number) => {
    if (banks) shot(bus, banks, 'relay', at, strength, pitch)
    else ping(bus, at, 970, .074, .063, 175)
  }
  switch (type) {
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
      ping(bus, at, 1174.66, .174, .068, 1174.66, .024)
      ping(bus, at + .047, 1760, .226, .076, 1760, .021)
      break
    case 'finish':
      if (banks) shot(bus, banks, 'shutter', at, .39, 1.06, -.14)
      for (const [i, hz] of [587.33, 739.99, 880, 1174.66].entries()) {
        ping(bus, at + i * .074, hz, .65 + i * .13, .113)
        ping(bus, at + i * .074, hz * 2.01, .23, .046)
      }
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
