import type { AirCue, Craft, CueKind, FlightKind, Listener, Shot } from '../race/airspace'
import type { FlightFrame } from '../render/makoFrame'
import { clamp,ease,sat } from '../math'
import { Flyby, obstruction, soundSpeed, travel } from './acoustics'
import { tapePitch, type CameraEar } from './trackside'
import { flightBank,flightHz } from './flightBank'
import { filter,gain,move,pan,type Stage } from './voices'
import { isEclipse,playEclipse,prepareEclipse,type EclipseCue } from './eclipse'

type Clip=keyof typeof flightBank
type Kind=FlightKind|'rocket'
const jetRange=715

export async function loadFlight(ctx:BaseAudioContext){
  const r=await fetch('./audio/flight/intercept.wav')
  if(!r.ok)throw Error('Missing aircraft sound bank')
  return ctx.decodeAudioData(await r.arrayBuffer())
}

/** Spawn a loop at a repeatable point in its cycle, or play one effect.
 * Timestamps are audio times. The flight clock only determines propagation. */
function play(output:AudioNode,bank:AudioBuffer,clip:Clip,at:number,
              pitch:number,phase?:number){
  const source=output.context.createBufferSource(),[index,length]=flightBank[clip]
  const start=index/flightHz,duration=length/flightHz
  source.buffer=bank
  source.playbackRate.value=pitch
  source.connect(output)
  if(phase===undefined)source.start(at,start,duration)
  else{
    source.loopStart=start
    source.loopEnd=start+duration
    source.loop=true
    source.start(at,start+phase*duration)
  }
  return source
}

class Motor {
  private readonly level:GainNode
  private readonly source:AudioBufferSourceNode
  constructor(output:AudioNode,bank:AudioBuffer,clip:Clip,at:number,phase:number,pitch:number){
    this.level=gain(output,0)
    this.source=play(this.level,bank,clip,at,pitch,phase)
  }
  follow(at:number,level:number,pitch:number){
    move(this.level.gain,level,at,.049)
    move(this.source.playbackRate,pitch,at,.024)
  }
  stop(at:number){
    move(this.level.gain,0,at,.028)
    this.source.stop(at+.179)
  }
}

class Emitter extends Flyby {
  readonly phase:number
  readonly tuning:number
  readonly jet:boolean
  weight=0
  priority=0
  nextPass=0
  lastVelocity=0
  shade=0
  nextCheck=0
  airborne=0
  constructor(readonly kind:Kind,readonly stamp:number,seed:number,readonly exhibition=false){
    super()
    this.phase=seed*.67327%1
    this.jet=kind==='lark'||kind==='mako'
    this.tuning=({mako:.882,lark:1.027,needle:1.114,talon:1.021,anvil:.936,rocket:1.091}[kind])*(.965+.065*(seed*.3875%1))
  }
  listen(air:FlightFrame,ear:CameraEar,heading:number,active:boolean){
    const t=air.time,heavy=this.kind==='anvil',rocket=this.kind==='rocket'
    if(!this.sample(t,ear,heading,rocket))return false
    const d=this.distance
    const max=heavy?845:rocket?355:jetRange
    if(d>=max)return false
    if(t>=this.nextCheck){
      this.shade=obstruction(air.terrain,ear,this.heard)
      this.nextCheck=t+.137
    }
    // The solo pass crosses the road ahead of the driver, usually 60–140 m
    // away. Open up the radius gradually as the jet leaves the start line.
    const fly=this.airborne=this.exhibition?ease((this.speed-48)/68):0
    const near=rocket?53:heavy?140:83+79*fly
    const volume=rocket?.274:heavy?.157:this.jet?.414:.241
    const far=(1-ease((d/max-.59)/.41))
    const rolloff=(1+(d/near)**2)**(heavy?-.774:-.831)
    const power=(.43+.64*this.heard.power)*(1-.67*this.shade)
    const sweep=1+(heavy?.046:rocket?.32:.47)*ease((174-d)/128)
    this.weight=volume*far*rolloff*power*sweep*(1+.65*fly)
    this.priority=this.weight*(active?1.31:1)
    return this.weight>.005
  }
  tone(){
    return this.tuning*this.pitch*(.816+.219*this.heard.power)
  }
}

class Voice {
  private readonly main:Motor
  private readonly intake?:Motor
  private readonly pan:StereoPannerNode
  private readonly cutoff:BiquadFilterNode
  constructor(output:AudioNode,bank:AudioBuffer,at:number,readonly emitter:Emitter,scale:number){
    const e=emitter
    this.pan=pan(output,e.side)
    this.cutoff=filter(this.pan,3300)
    const primary=e.kind==='mako'||e.kind==='lark'?'burner':e.kind
    this.main=new Motor(this.cutoff,bank,primary,at,e.phase,e.tone()*scale)
    if(e.jet)this.intake=new Motor(this.cutoff,bank,'intake',at,(e.phase+.375)%1,e.tone()*scale)
  }
  follow(at:number,scale:number){
    const e=this.emitter
    const shade=(1-.39*e.rear)*(1-.61*e.shade)
    const hz=835+9173/(1+(e.distance/185)**1.56)
    move(this.cutoff.frequency,hz*shade,at,.062)
    move(this.pan.pan,e.side,at,.022)
    const pitch=e.tone()*scale
    const rear=e.jet?.493+.917*e.aft**1.62:.883+.16*e.aft
    if(e.exhibition&&this.intake){
      // The compressor winds up during the countdown. Exhaust pressure
      // arrives later as the burner lights, then trails the passing jet.
      const fly=e.airborne,power=e.heard.power
      const spool=ease((power-.19)/.81),flame=ease((power-.52)/.36)
      const exhaust=(.39+.79*flame)*(1-fly)+1.13*fly
      const inlet=(.125+.795*(1-e.aft)**1.28)*(1+.53*fly)+.16*(1-fly)*(1-.4*flame)
      this.main.follow(at,e.weight*rear*exhaust,pitch*(.883+.183*power))
      this.intake.follow(at,e.weight*inlet,pitch*(.67+.55*spool+.082*fly))
      return
    }
    this.main.follow(at,e.weight*rear,pitch)
    if(this.intake)this.intake.follow(at,e.weight*(.102+.716*(1-e.aft)**1.32),pitch*1.019)
  }
  stop(at:number){
    this.main.stop(at);this.intake?.stop(at)
  }
}

// source gain, characteristic radius, minimum gap between similar reports
const reports:Record<Exclude<CueKind,EclipseCue>,readonly [number,number,number]>={
  aaa:[.328,99,.173],gun:[.204,94,.207],tank:[.41,126,.363],
  sam:[.322,97,.208],missile:[.252,119,.166],
  plasma:[.152,124,.141],pulse:[.252,147,.246],
  jet:[.446,187,.176],rupture:[.346,183,.139],detonation:[.251,139,.127],
  breach:[.271,227,.391],takeoff:[.39,189,.451],flare:[.098,109,.42]
}
interface Strike {node:AudioBufferSourceNode,level:GainNode,end:number}

/** There is no background combat loop. Hearing follows actual trajectories
 * even if an enemy despawns between firing and sound arrival. Non-diegetic
 * alerts, checkpoint sounds and the player's engine bypass this bus. */
export class FlightMix {
  private readonly bus:GainNode
  private readonly canopy:BiquadFilterNode
  private readonly voices=new Map<Emitter,Voice>()
  private readonly emitters=new Map<Craft|Shot,Emitter>()
  private readonly retiring=new Set<Emitter>()
  private readonly audible:Emitter[]=[]
  private readonly pending:AirCue[]=[]
  private readonly sounded:Strike[]=[]
  private readonly last=new Map<Clip,number>()
  private cueId=-1
  private currentMode=0
  private currentSpace?:FlightFrame
  private clock=-1
  private next=0
  private level=0
  private rate=1
  private pitch=1
  private serial=0
  constructor(stage:Stage,public bank?:AudioBuffer){
    this.canopy=filter(stage.world,11150)
    const hi=filter(this.canopy,34,'highpass',.61)
    this.bus=gain(hi,0)
    // Reflected engine pressure reaches the ground and the two sides
    // of the listener after the dry signal. Keep the centre for the car.
    for(const [side,delay] of [[-.83,.0217],[.83,.0324]]){
      const echo=hi.context.createDelay(.05)
      echo.delayTime.value=delay
      echo.connect(gain(pan(hi,side),.116))
      this.bus.connect(filter(echo,2540))
    }
  }
  private track(source:Craft|Shot,kind:Kind,stamp:number,t:number,active:boolean){
    let e=this.emitters.get(source)
    if(e&&(!active||e.stamp!==stamp)){
      e.stop(t)
      this.retiring.add(e)
      this.emitters.delete(source)
      e=undefined
    }
    if(!active)return
    if(!e){
      const route=this.currentSpace?.route,elapsed=this.currentSpace?.elapsed
      e=new Emitter(kind,stamp,route?1:++this.serial,!!route)
      if(route&&elapsed!==undefined){
        // A replay can start in the middle of a pass. Seed a full radius
        // of sound travel at 30 Hz so the first frame already hears the
        // right bearing and power. Restore the flight plan's reusable pose.
        const frames=Math.ceil(jetRange*30/soundSpeed)
        for(let i=frames;i>0;i--)e.record(t-i/30,route.sample(elapsed-i/30))
        route.sample(elapsed)
      }
      this.emitters.set(source,e)
    }
    if('power' in source)e.record(t,source)
    else e.record(t,{x:source.x,y:source.y,z:source.z,vx:source.vx,vy:source.vy,vz:source.vz,power:1})
  }
  private strike(clip:Clip,at:number,volume:number,pitch:number,side:number,hz:number,sweep=0){
    if(!this.bank||volume<.006||this.sounded.length>=16)return
    pitch*=this.pitch
    const head=pan(this.bus,side-sweep)
    if(sweep)move(head.pan,clamp(side+sweep,-.95,.95),at+.016,clip==='wash'?.118:.036)
    const level=gain(head,volume)
    const voice=play(filter(level,hz),this.bank,clip,at,pitch)
    this.sounded.push({node:voice,level,end:at+flightBank[clip][1]/flightHz/pitch})
    this.last.set(clip,at)
  }
  private cross(at:number,e:Emitter,ear:CameraEar,heading:number,battle:boolean){
    if(e.exhibition||battle){
      // An orbiting camera can repeatedly cross the jet's broadside while
      // travelling at almost the same speed. Only a fast pass creates wash.
      const p=e.heard
      if((p.vx-ear.vx)**2+(p.vy-(ear.vy??0))**2+(p.vz-ear.vz)**2<87**2){
        e.lastVelocity=0
        return
      }
    }
    const d=e.distance,rocket=e.kind==='rocket',limit=rocket?39:battle||e.exhibition?154:83
    const clip=rocket?'whip':'wash'
    const gap=battle&&!rocket?(d<53?1.57:2.48+1.52*e.phase):.55
    if(e.lastVelocity<0&&e.radial>=0&&e.speed>87&&d<limit&&at>=e.nextPass&&
      at-(this.last.get(clip)??-Infinity)>gap){
      const strength=1-ease(d/limit)
      // A low crossing is often almost dead centre at closest approach.
      // Sweep its wake with the actual relative velocity in the camera axes.
      const p=e.heard
      const across=(p.vx-ear.vx)*Math.cos(heading)+(p.vz-ear.vz)*Math.sin(heading)
      const sweep=battle?.66*clamp(across/133,-1,1)*(1-.57*Math.abs(e.side)):0
      this.strike(clip,at,(rocket?.16:battle?.321:e.exhibition?.36:.235)*strength*(1-.74*e.shade),
        .872+.25*e.phase,e.side*.75,rocket?8610:2720,sweep)
      e.nextPass=at+1.97
    }
    e.lastVelocity=e.radial
  }
  private report(at:number,air:FlightFrame,ear:Listener,heading:number,cue:AirCue,d:number){
    const kind=cue.kind
    if(isEclipse(kind)){
      if(air.mode!==2||this.sounded.length>=16)return
      // The portal is fixed in the world. The Anvil crosses overhead, so
      // its signed size records the side from which it entered the shot.
      const near=kind==='cross'?130:420
      const fade=1-ease((d-near)/near)
      if(!fade)return
      const side=kind==='cross'?.55*cue.size:
        ((cue.x-ear.x)*Math.cos(heading)+(cue.z-ear.z)*Math.sin(heading))/d
      const strength=fade*(1-.65*obstruction(air.terrain,ear,cue))*Math.abs(cue.size)
      const shot=playEclipse(this.bus,kind,side,strength,at,this.pitch)
      if(shot)this.sounded.push(shot)
      return
    }
    const [level,base,gap]=reports[kind]
    if(at-(this.last.get(kind)??-1)<gap)return
    const m=clamp(Math.sqrt(cue.size),.33,1.51)
    const range=d/(base*m)
    const strength=level*m*((1+range*range)**-.765)*(1-ease((d-635)/342))
    if(strength<.007)return
    const x=(cue.x-ear.x)/d,z=(cue.z-ear.z)/d
    const side=clamp((x*Math.cos(heading)+z*Math.sin(heading))*1.09,-.931,.931)
    const behind=ease(z*Math.cos(heading)-x*Math.sin(heading))
    const screen=obstruction(air.terrain,ear,cue)
    const h=(962+8614/(1+(d/143)**1.417))*(1-.47*behind)*(1-.64*screen)
    const pitch=.896+.213*(cue.id*.3677%1)
    this.strike(kind,at,strength*(1-screen*.74),pitch/Math.sqrt(m),side,h)
  }
  private events(at:number,air:FlightFrame,ear:Listener,heading:number){
    // Re-evaluate the sound cone at the car each frame. A driver racing
    // toward a launcher hears the bang sooner than one racing away.
    for(const cue of air.cues){
      if(cue.id<=this.cueId)continue
      this.cueId=cue.id
      if(this.pending.length>=72||travel(cue,ear)>=1100)continue
      if(isEclipse(cue.kind)){
        if(air.mode!==2)continue
        void prepareEclipse(this.bus.context,cue.kind)
      }
      this.pending.push(cue)
    }
    let keep=0
    for(const cue of this.pending){
      const age=air.time-cue.time
      if(age>3.23)continue
      const d=Math.max(1,travel(cue,ear))
      // Distance and shot timestamps use race seconds. Web Audio schedules
      // the last fraction of the delay on the real playback clock.
      const wait=(d/soundSpeed-age)/this.rate
      if(wait>.025)this.pending[keep++]=cue
      else if(wait>-.26)this.report(at+Math.max(0,wait),air,ear,heading,cue,d)
    }
    this.pending.length=keep
  }
  frame(at:number,air:FlightFrame,ear:CameraEar,heading:number,cockpit:boolean,trim=1,rate=1,battle=false){
    if(this.currentSpace!==air||this.currentMode!==air.mode||air.time<this.clock||
      (this.clock>=0&&air.time-this.clock>.72))this.clear(at)
    if(!air.mode)return
    this.rate=clamp(rate,.25,3)
    this.pitch=tapePitch(this.rate)
    this.currentMode=air.mode;this.currentSpace=air
    this.clock=air.time
    const show=!!air.route
    move(this.canopy.frequency,cockpit?(show?2290:1630):11150,at,.056)
    const speed=Math.sqrt(ear.vx**2+ear.vz**2)
    const level=trim*(cockpit?(show?.665:.49):1)*(.763+.444*sat(speed/24)+.116*sat((speed-24)/24))
    if(Math.abs(this.level-level)>.005){
      this.level=level
      move(this.bus.gain,level,at,.06)
    }
    let keep=0
    for(const s of this.sounded)if(s.end>at)this.sounded[keep++]=s
    this.sounded.length=keep
    this.events(at,air,ear,heading)
    if(!this.bank)return
    const t=air.time
    for(const f of air.aircraft)this.track(f,f.kind,f.epoch,t,f.active)
    for(const s of air.shots){
      const sounding=s.live&&s.guided
      if(sounding||this.emitters.has(s))this.track(s,'rocket',s.born,t,sounding)
    }
    // Update spatial parameters at most 60 times a second. AudioParam
    // automation interpolates position, pitch and colour on the audio thread.
    if(at<this.next)return
    this.next=at+.0158
    this.audible.length=0
    for(const e of this.emitters.values()){
      if(e.listen(air,ear,heading,this.voices.has(e)))this.audible.push(e)
    }
    for(const e of this.retiring){
      if(e.expired(t))this.retiring.delete(e)
      else if(e.listen(air,ear,heading,this.voices.has(e)))this.audible.push(e)
    }
    this.audible.sort((a,b)=>b.priority-a.priority)
    if(this.audible.length>5)this.audible.length=5
    for(const [e,v] of this.voices)if(!this.audible.includes(e)){
      v.stop(at);this.voices.delete(e)
    }
    for(const e of this.audible){
      let v=this.voices.get(e)
      if(!v)this.voices.set(e,v=new Voice(this.bus,this.bank,at,e,this.pitch))
      v.follow(at,this.pitch);this.cross(at,e,ear,heading,battle)
    }
  }
  clear(at:number){
    if(!this.currentMode)return
    move(this.bus.gain,0,at,.008)
    for(const v of this.voices.values())v.stop(at)
    for(const s of this.sounded){
      // A seek can reopen the shared bus in this very frame.
      move(s.level.gain,0,at,.008)
      s.node.stop(Math.min(s.end,at+.049))
    }
    this.sounded.length=this.audible.length=this.pending.length=0
    this.voices.clear();this.emitters.clear();this.retiring.clear();this.last.clear()
    this.currentSpace=undefined
    this.level=this.next=this.currentMode=0
    this.cueId=this.clock=-1
  }
}
