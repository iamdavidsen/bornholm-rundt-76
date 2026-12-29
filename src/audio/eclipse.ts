import { clamp,ease,random,sat,TAU } from '../math'
import { gain,pan } from './voices'
import type { CueKind } from '../race/airspace'

export type EclipseCue = 'awaken' | 'cross' | 'collapse'
const spans = {awaken:2.31,cross:1.04,collapse:1.26}
const hz = 12000
type Clips = Partial<Record<EclipseCue,AudioBuffer>>
const cache = new WeakMap<BaseAudioContext,{clips:Clips, ready:Promise<void>}>()
const yieldTask = () => new Promise<void>(resolve=>setTimeout(resolve,0))

export function isEclipse(kind:CueKind):kind is EclipseCue {
  return kind==='awaken'||kind==='cross'||kind==='collapse'
}

// Inversion's opposing field arms and the octave rise, reversed on the
// return. Leave the low fundamental to the existing Anvil recording.
// The two arms have positive crossfeed, so a phone speaker keeps the arc.
async function field(buffer:AudioBuffer,closing:boolean){
  const left=buffer.getChannelData(0),right=buffer.getChannelData(1)
  const n=left.length, ratio=2**1.65, glide=ratio**((closing?-1:1)/n)
  // Filtered air and the 188 Hz power arms stay put as the octave field rises.
  const rng=random(82761)
  let breeze=0,haze=0
  let step=TAU*47.12/hz*(closing?ratio:1), phase=0
  for(let i=0;i<n;i++){
    if((i&2047)===0)await yieldTask()
    const u=i/n, t=i/hz, k=closing?1-u:u
    const attack=ease(t/(closing?.092:.365))
    const fall=ease((1-u)/(closing?.55:.39))
    const envelope=attack*fall*(closing?.059:.050)
    breeze+=.19*(rng()*2-1-breeze)
    haze+=.075*(breeze-haze)
    phase+=step
    step*=glide
    const vibration=.28*Math.sin(TAU*.31*t)
    for(let arm=0;arm<2;arm++){
      const a=Math.cos(phase*(arm?2.19458:2)+(arm?1.31:0))
      const b=2*a*a-1, c=2*b*b-1, d=2*c*c-1, e=2*d*d-1
      const ring=a*(.20+.51*k)+b*.78+c*(1-.46*k)+d*(.66-.56*k)+e*(.32-.28*k)
      const drone=Math.cos(TAU*188.48*t*(arm?1.0062:1)+vibration)
      const amp=(ring*.91+.46*drone+1.4*(breeze-haze))*envelope
      left[i]+=(arm?.25:.76)*amp
      right[i]+=(arm?.76:.25)*amp
    }
  }
  if(!closing)return
  // Soft falling sparks move back towards the ring. Leave the last
  // fraction of a second and the finish shutter to the race mixer.
  for(let j=0;j<6;j++){
    await yieldTask()
    const start=Math.round((.34+.084*j)*hz), f=[1760,1318.51,1174.66,880,659.25,587.33][j]
    for(let i=start;i<n;i++){
      const t=(i-start)/hz
      const amp=.016*ease(t/.018)*Math.exp(-t*10.4)*ease((n-i)/(hz*.093))
      const v=amp*Math.sin(TAU*f*t*(1-.068*t))
      left[i]+=(j%2?.41:1)*v
      right[i]+=(j%2?1:.41)*v
    }
  }
}

// A short double pressure change and air pouring off the trailing edge.
// The lowest sustained frequency is over 100 Hz. No sub-bass or gunshot.
async function wake(buffer:AudioBuffer){
  const data=buffer.getChannelData(0), rng=random(21761)
  let rise=0,body=0
  for(let i=0;i<data.length;i++){
    if((i&2047)===0)await yieldTask()
    const t=i/hz
    const p=TAU*(106*t+4.9*(1-Math.exp(-15*t)))
    const front=ease(t/.064)*Math.exp(-5.3*t)
    const second=ease((t-.124)/.061)*Math.exp(-Math.max(0,t-.11)*5.65)
    const pulse=.082*front*(Math.sin(p)+.68*Math.sin(2.117*p))+.065*second*Math.sin(1.59*p+.6)
    rise+=.57*(rng()*2-1-rise)
    body+=.104*(rise-body)
    const wash=.129*(rise-body)*(front+.74*second)
    // Leave a descending resonance on the far side of the pass.
    const edge=TAU*(357*t-95*t*t)
    const halo=.045*ease((t-.15)/.155)*ease((.655-t)/.33)*(Math.sin(edge)+.35*Math.sin(2.117*edge))
    data[i]=(pulse+wash+halo)*ease((buffer.duration-t)/.21)
  }
}

async function build(ctx:BaseAudioContext,clips:Clips,first:EclipseCue){
  for(const name of [first,'awaken','cross','collapse'] as const){
    if(ctx.state==='closed')return
    if(clips[name])continue
    const buffer=ctx.createBuffer(name==='cross'?1:2,Math.round(hz*spans[name]),hz)
    if(name==='cross')await wake(buffer)
    else await field(buffer,name==='collapse')
    clips[name]=buffer
  }
}

/** Share one 383 KiB bank per context. Yield during synthesis so even a
 * first unmute midway through a race can prepare the approaching sound
 * during its travel time. Publish only complete clips. */
export function prepareEclipse(ctx:BaseAudioContext,first:EclipseCue='awaken'){
  const cached=cache.get(ctx)
  if(cached)return cached.ready
  const clips:Clips={}
  const ready=build(ctx,clips,first).catch(()=>{cache.delete(ctx)})
  cache.set(ctx,{clips,ready})
  return ready
}

/** Only the flight clock may start a strike. A late build must never
 * fire a stale cue after a pause, rewind or change of sky setting. */
export function playEclipse(bus:AudioNode,name:EclipseCue,side:number,strength:number,
                            at:number,rate:number){
  const buffer=cache.get(bus.context)?.clips[name]
  if(!buffer||!(strength>0)||!Number.isFinite(side))return
  const node=bus.context.createBufferSource()
  node.buffer=buffer
  const pitch=clamp(rate,.77,1.28)
  node.playbackRate.value=pitch
  const direction=clamp(side,-.60,.60)
  // StereoPanner folds the far arm towards the near one. Compensate
  // their measured .63 correlation so looking away adds no extra gain.
  const fold=name==='cross'?1:Math.sqrt(1+.63*Math.sin(Math.abs(direction)*TAU/4))
  const head=pan(bus,direction),level=gain(head,sat(strength)/fold)
  if(name==='cross'){
    head.pan.setValueAtTime(direction,at)
    head.pan.linearRampToValueAtTime(-direction*.73,at+.39/pitch)
    head.pan.linearRampToValueAtTime(-direction,at+.80/pitch)
  }
  node.connect(level)
  node.start(at)
  return {node,level,end:at+buffer.duration/pitch}
}
