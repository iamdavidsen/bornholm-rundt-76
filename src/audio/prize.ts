import { ease, random, TAU } from '../math'

// Two short mono sounds shared by every result and record. The mechanical
// part also works if a driver reaches the line before the banks are ready.
const hz = 24000
const D5 = 587.33
const bulbs = new WeakMap<BaseAudioContext, AudioBuffer>()
const keys = new WeakMap<BaseAudioContext, AudioBuffer>()

function bulb(ctx: BaseAudioContext) {
  const cached = bulbs.get(ctx)
  if (cached) return cached
  const clip = ctx.createBuffer(1, hz * .30, hz)
  const data = clip.getChannelData(0), noise = random(7611)
  let low = 0, high = 0
  for (let i=0; i<data.length; i++) {
    const t = i/hz, sample = 2*noise()-1
    high += .78*(sample-high)
    low += .24*(sample-low)
    // The two curtain stops match the attacks in the recorded shutter.
    const a = Math.max(0,t-.011), b = Math.max(0,t-.216)
    const open = ease(a/.0016)*Math.exp(-a*76)
    const close = ease(b/.001)*Math.exp(-b*104)*ease((.30-t)/.014)
    const flash = ease(a/.004)*Math.exp(-a*35)
    const pop = Math.sin(TAU*(211*a+.91*(1-Math.exp(-132*a))))
    const catchPlate = Math.sin(TAU*362*b)+.43*Math.sin(TAU*1430*b)
    data[i] = .12*(open*pop+.61*close*catchPlate)
      + (high-low)*(.26*flash+.19*open+.12*close)
  }
  bulbs.set(ctx,clip)
  return clip
}

/** A damped electric piano tine. The bright attack and slight upward
 * tuning of the second partial die away faster than the fundamental. */
function key(ctx: BaseAudioContext) {
  const cached = keys.get(ctx)
  if (cached) return cached
  const clip = ctx.createBuffer(1,hz*.39,hz)
  const data = clip.getChannelData(0)
  for (let i=0; i<data.length; i++) {
    const t = i/hz
    const phase = TAU*(D5*t+.12*(1-Math.exp(-61*t)))
    const strike = Math.exp(-t*47)
    const body = Math.sin(phase+.54*strike*Math.sin(2.007*phase))
    const ring = .27*Math.exp(-t*13)*Math.sin(2.013*phase) + .13*strike*Math.sin(4.79*phase)
    data[i] = ease(t/.003)*ease((.39-t)/.054)*Math.exp(-t*14)*(body+ring)
  }
  keys.set(ctx,clip)
  return clip
}

export function prize(bus: AudioNode, at: number, kind: 'finish' | 'victory' | 'record') {
  const ctx = bus.context
  function strike(clip: AudioBuffer, delay: number, power: number, rate=1) {
    const src = ctx.createBufferSource(), level = ctx.createGain()
    src.buffer = clip
    src.playbackRate.value = rate
    level.gain.value = power
    src.connect(level)
    level.connect(bus)
    src.start(at+delay)
  }
  if (kind !== 'record') strike(bulb(ctx),0,.62)
  if (kind === 'finish') return
  const tine = key(ctx)
  if (kind === 'record') {
    strike(tine,.014,.055,880/D5)
    strike(tine,.069,.071,2)
  } else {
    // A4 leads into D major as the shutter closes.
    strike(tine,.046,.062,440/D5)
    strike(tine,.128,.077)
    strike(tine,.226,.058,739.99/D5)
    strike(tine,.233,.070,880/D5)
  }
}
