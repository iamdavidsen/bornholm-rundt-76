import { angle, clamp, ease, sat, type XYZ } from '../math'
import type { Ride } from '../front/battleTypes'
import type { CombatAudioFrame } from '../front/combatAudio'
import type { Reflectors } from './street'
import { soundSpeed, travel } from './acoustics'
import { frontBank, frontHz } from './frontBank'
import { flightBank, flightHz } from './flightBank'
import { filter, gain, Layer, move, pan, type Banks, type Stage } from './voices'
import { shadow, spatial, type Arsenal, type Ear } from './arsenal'

type Machine=Exclude<Ride,'foot'|'car'>|'drone'|'lifter'|'canticle'
const shuttle=(kind:Machine)=>kind==='lifter'||kind==='canticle'
interface Body extends XYZ {vx?:number; vy?:number; vz?:number; thrust?:number}
interface Candidate {
  id:number
  kind:Machine
  pos:Body
  bank:AudioBuffer
  rank:number
}
function loop(bus:AudioNode,bank:AudioBuffer,region:readonly [number,number],hz:number,at:number,phase:number) {
  const level=gain(bus,0), node=bus.context.createBufferSource()
  node.buffer=bank
  node.loop=true
  node.loopStart=region[0]/hz
  node.loopEnd=(region[0]+region[1])/hz
  node.connect(level)
  node.start(at,node.loopStart+phase*region[1]/hz)
  return {node,level}
}
type Rotor=ReturnType<typeof loop>
function run(r:Rotor,at:number,level:number,pitch:number) {
  move(r.level.gain,level,at,.074)
  move(r.node.playbackRate,pitch,at,.084)
}

class MachineVoice {
  private head:StereoPannerNode
  private tone:BiquadFilterNode
  private rotor?:OscillatorNode
  private motor:Rotor
  private spin?:Rotor
  private drive?:Rotor
  private yaw=0
  private elevation=0
  private observed=-1
  private retire=0
  private range=0
  private observation=-1
  private next=0
  private shade=0
  readonly kind:Machine

  constructor(bus:AudioNode,at:number,c:Candidate) {
    const {id,kind,bank}=c
    this.kind=kind
    const phase=Math.abs((id+.419)*.619)%1
    this.head=pan(bus)
    this.tone=filter(this.head,6500)
    if(shuttle(kind)){
      const mechanical=kind==='lifter'
      this.motor=loop(this.tone,bank,flightBank[mechanical?'burner':'anvil'],flightHz,at,phase)
      this.spin=loop(this.tone,bank,flightBank[mechanical?'intake':'talon'],flightHz,at,1-phase)
      if(mechanical){
        // The rotor chops only the close wash. Two intakes run freely
        // through its troughs, even at low display rates.
        const wash=gain(this.tone,1)
        this.drive=loop(wash,bank,flightBank.burner,flightHz,at,1-phase)
        const rotor=this.rotor=bus.context.createOscillator()
        rotor.type='sine'
        rotor.frequency.value=25
        const depth=bus.context.createGain()
        depth.gain.value=.93
        rotor.connect(depth)
        depth.connect(wash.gain)
        rotor.start(at)
      }
    }else if(kind==='jet'||kind==='fighter'){
      this.motor=loop(this.tone,bank,flightBank[kind==='jet'?'burner':'talon'],flightHz,at,phase)
      this.spin=loop(this.tone,bank,flightBank[kind==='jet'?'intake':'needle'],flightHz,at,1-phase)
    }else{
      const floats=kind==='skimmer'||kind==='drone'
      this.motor=loop(this.tone,bank,frontBank[floats?'hover':'diesel'],frontHz,at,phase)
      if(!floats)this.spin=loop(this.tone,bank,frontBank.tracks,frontHz,at,1-phase)
    }
  }

  /** The barrel stabiliser works in world space. A stationary sight
   * can still move through the ring as the driver pivots the hull. */
  private slew(at:number,c:Candidate,f:CombatAudioFrame) {
    const p=f.player,t=f.battle.time,dt=t-this.observed
    if(!dt)return
    const yaw=(p.aimHeading??p.heading)-p.heading
    const elevation=(p.aimPitch??0)-(p.pitch??0)
    const v=this.observed<0||dt>.17||dt<0?0:
      Math.hypot(angle(yaw-this.yaw),.78*(elevation-this.elevation))/dt
    this.yaw=yaw
    this.elevation=elevation
    this.observed=t
    const fast=c.kind==='aa'
    const amount=ease((v-.072)/(fast?2.16:1.55))
    if(amount>.015){
      this.drive??=loop(this.tone,c.bank,frontBank.traverse,frontHz,at,0)
      this.retire=at+.39
    }
    if(!this.drive)return
    if(at>=this.retire){
      this.drive.node.stop(at)
      this.drive=undefined
      return
    }
    const gain=amount>.015?amount**.55*(inside(f)?.167:.119):0
    move(this.drive.level.gain,gain,at,.042)
    move(this.drive.node.playbackRate,(fast?.813:.619)+.48*amount,at,.058)
  }

  update(at:number,c:Candidate,frame:CombatAudioFrame,ear:Ear,field?:Reflectors) {
    const p=c.pos, close=c.id===-1
    const supply=shuttle(this.kind)
    const flying=supply||this.kind==='fighter'||this.kind==='jet'
    const speed=Math.hypot(p.vx??0,p.vy??0,p.vz??0)
    const velocity=sat(speed/(flying?156:this.kind==='skimmer'?33:20))
    const power=close?sat(frame.power??velocity):velocity
    let level=1,pitch=1,side=0,hz=flying?6720:4860
    if(!close){
      const src={x:p.x,y:p.y+(flying?0:1.28),z:p.z}
      const d=Math.max(1,travel(src,ear)), image=spatial(src,ear,d)
      if(at>=this.next){
        this.shade=shadow(frame,ear,src,d,field)
        this.next=at+.116
      }
      const dx=(p.x-ear.x)/d,dz=(p.z-ear.z)/d,dy=(p.y-ear.y)/d
      const shift=(ear.vx-(p.vx??0))*dx+(ear.vz-(p.vz??0))*dz+(ear.vy-(p.vy??0))*dy
      pitch=clamp(1+shift/soundSpeed,.69,1.48)
      if(supply){
        // Flight paths are sampled from the animated rig. Range rate
        // already includes both listener and source motion.
        const dt=frame.battle.time-this.observation
        if(dt>0&&dt<.26)pitch=1/(1+clamp((d-this.range)/(dt*soundSpeed),-.27,.39))
        this.range=d
        this.observation=frame.battle.time
      }
      side=image.side
      level=.82*(1-.66*this.shade)*(1-.18*image.behind)/(1+(d/(flying?93:24))**1.64)
      hz=620+(hz-620)*(1-.72*this.shade)*(1-.51*image.behind)/(1+(d/116)**1.39)
    }
    move(this.head.pan,side,at,.041)
    move(this.tone.frequency,hz,at,.092)
    if(supply){
      const thrust=clamp(p.thrust??0,0,1.3),power=level*thrust
      if(this.kind==='lifter'){
        const t=frame.battle.time
        const rate=pitch*(.413+.158*thrust)
        const pulse=Math.sin(t*35.4+Math.sin(.9*t+c.id)*.5)
        run(this.motor,at,power*(.207+.078*pulse),rate)
        run(this.drive!,at,power*(.346-.047*pulse),rate*1.028)
        run(this.spin!,at,power*.19,rate*1.26)
        move(this.rotor!.frequency,rate*39.4,at,.122)
      }else{
        const throb=Math.sin(frame.battle.time*7.75+c.id)
        run(this.motor,at,power*(.317+.055*throb),pitch*(.71+.25*thrust))
        run(this.spin!,at,power*.161,pitch*(.59+.14*thrust+.026*throb))
      }
    }else if(flying){
      // The launch holds high power even at walking pace. Let the
      // compressor and intake rise through the actual acceleration.
      const roll=close&&frame.rolling?1-ease(speed/80):0
      run(this.motor,at,level*(.154+.36*power)*(1-.258*roll),pitch*(.67+.34*power+.144*velocity-.223*roll))
      run(this.spin!,at,level*(.138+.085*velocity+.063*roll),pitch*(.64+.47*power-.431*roll))
    }else if(this.kind==='drone'){
      const d=Math.hypot(p.x-ear.x,p.z-ear.z)
      const beat=Math.sin(frame.battle.time*11.83+c.id)
      run(this.motor,at,level*.173*(1-ease((d-6)/15))*(1+.12*beat),pitch*(1.72+.055*beat+.041*speed))
    }else if(this.kind==='skimmer'){
      run(this.motor,at,level*(.231+.184*power+.09*velocity),pitch*(.81+.21*power+.34*velocity))
    }else{
      // The governor responds to throttle even at rest. The links only
      // move with ground speed, independently of the diesel engine.
      if(close)this.slew(at,c,frame)
      const ratio=this.kind==='aa'?1.143:1
      run(this.motor,at,level*(.323+.18*power+.096*velocity),pitch*ratio*(.768+.32*power+.34*velocity))
      run(this.spin!,at,level*.218*ease(speed/7),pitch*(.43+.98*velocity))
    }
  }

  stop(at:number) {
    this.rotor?.stop(at+.09)
    for(const r of [this.motor,this.spin,this.drive])if(r) {
      move(r.level.gain,0,at,.012)
      r.node.stop(at+.082)
    }
  }
}

/** One mounted vehicle and its most audible neighbours. When the main
 * Airspace owns aircraft, their full delayed flybys supersede the extras. */
export class Armour {
  private active=new Map<number,MachineVoice>()
  private choices:Candidate[]=[]
  private next=0
  private ride?:Ride
  constructor(private stage:Stage,private exterior:AudioNode=stage.motor){}
  frame(at:number,frame:CombatAudioFrame,ear:Ear,ground?:AudioBuffer,wing?:AudioBuffer,field?:Reflectors) {
    const {player,battle}=frame, ride=player.ride??'foot'
    if(at<this.next&&this.ride===ride)return
    this.next=at+.023
    this.ride=ride
    const list=this.choices
    let count=0
    const add=(id:number,kind:Machine,p:Body)=>{
      const flying=shuttle(kind)||kind==='jet'||kind==='fighter'
      const bank=flying?wing:ground
      if(!bank)return
      const d2=(p.x-ear.x)**2+(p.y-ear.y)**2+(p.z-ear.z)**2
      if(id!==-1&&d2>(flying?365:kind==='drone'?21:131)**2)return
      const item=list[count++]??={} as Candidate
      item.id=id
      item.kind=kind
      item.bank=bank
      item.pos=p
      item.rank=id===-1?-1:d2*(flying?.085:kind==='drone'?5:1)*(this.active.has(id)?.77:1)
    }
    if(player.hp>0&&ride!=='foot'&&ride!=='car')add(-1,ride,player)
    for(const u of battle.units) {
      if((!u.vehicle&&u.kind!=='drone')||u.hp<=0||u.state==='dead'||u.state==='mounted'||u.state==='parked'||u.state==='aboard'||
        u.id===frame.rideId||u===battle.mounted)continue
      if(u.kind==='tank'||u.kind==='aa'||u.kind==='skimmer'||u.kind==='drone')add(u.id,u.kind,u)
    }
    if(!frame.air)for(const e of battle.extra){
      if(e.airborne&&e.id!==frame.rideId)add(e.id,e.side==='alien'?'fighter':'jet',e)
    }
    if(frame.shuttles)for(const lift of frame.shuttles){
      if(lift.thrust<=.018)continue
      // Keep supply ship IDs distinct from both ordinary actors and
      // the local player without increasing the four-engine limit.
      const id=-3-Math.abs(lift.id)*2-Number(lift.id<0)
      add(id,lift.side==='human'?'lifter':'canticle',lift)
    }
    list.length=count
    list.sort((a,b)=>a.rank-b.rank)
    list.length=Math.min(4,count)
    for(const [id,v] of this.active)if(!list.some(c=>c.id===id&&c.kind===v.kind)){
      v.stop(at)
      this.active.delete(id)
    }
    for(const c of list){
      let voice=this.active.get(c.id)
      if(!voice)this.active.set(c.id,voice=new MachineVoice(c.id===-1?this.stage.motor:this.exterior,at,c))
      voice.update(at,c,frame,ear,field)
    }
  }
  clear(at:number){
    for(const v of this.active.values())v.stop(at)
    this.active.clear()
    this.choices.length=0
    this.next=0
  }
}

export function gliding(f:CombatAudioFrame) {
  return f.player.hp>0&&(f.player.ride??'foot')==='foot'&&!!f.player.airborne&&!!f.gliding
}

export function inside(f:CombatAudioFrame) {
  return f.player.hp>0&&(f.player.ride??'foot')!=='foot'&&
    (f.interior??f.view?.toLowerCase()==='cockpit')
}

/** A latch and the weight of the moving panel. A dismount already
 * presents the weapon to the player's ear, so leave that attack clear. */
export function seatChange(audio:Arsenal,at:number,from:Ride,to:Ride) {
  const opening=to==='foot',ride=opening?from:to
  if(ride==='jet'||ride==='fighter'){
    if(!opening&&from!=='foot')return
    const human=ride==='jet'
    audio.play(at+.04,human?'latch':'cell',.258,opening?.89:1.04,-.23,4270,'seat')
    audio.play(at+.147,human?'pump':'vent',.29,opening?.87:.65,.18,2670,'seat')
    if(!opening)audio.play(at+.371,human?'seat':'signal',.38,.81,.11,1930,'seat')
    return
  }
  if(ride==='foot'||(!opening&&from!=='foot'))return
  const side=opening?.317:-.213
  if(ride==='skimmer'){
    audio.play(at+.022,'cell',opening?.193:.283,opening?1.27:.917,side,2680,'seat')
    audio.play(at+(opening?.091:.214),'impact',.376,.865,side,1040,'seat')
    return
  }
  const pitch=ride==='car'?1.31:ride==='aa'?1.02:.858
  if(!opening)audio.play(at,'latch',.28,pitch*.817,side,5110,'seat')
  const panel=audio.chassis?'hatch':'impact'
  audio.play(at+(opening?.136:.084),panel,opening?.36:.531,pitch*(opening?1.09:1),side,opening?2610:1730,'seat')
}

/** A direct drop opens immediately. Ejection gives the pilot time to
 * separate from the airframe, which has its own sound in the flight mixer. */
export function canopy(audio:Arsenal,at:number,eject:boolean){
  if(eject)audio.play(at+.104,'leap',.44,.65,-.18,0,'seat')
  const snap=at+(eject?.47:.061)
  audio.play(snap,'leap',.608,.844,.234,0,'seat')
  audio.play(snap+.088,'dirt',.495,.936,-.163,4310,'seat')
  audio.play(snap+.112,'impact',.631,.944,-.094,2510,'seat')
  audio.play(snap+.183,'latch',.246,.806,.261,4650,'seat')
}

/** Play once at a transition, following actual wheels and brakes.
 * The two undercarriage strikes straddle the pilot, followed by either
 * a cable catch, an apron roll or a resonant Choir docking pulse. */
export function recoveryCue(audio:Arsenal,at:number,state:NonNullable<CombatAudioFrame['recovery']>,before:string){
  const {phase,site}=state,deck=site==='deck',talon=site==='portal'||site==='ground'
  if(phase==='armed'){
    audio.play(at,'latch',.28,.92,-.17,5900,'seat')
    audio.play(at+.057,'pump',.33,.68,.1,2850,'seat')
    audio.play(at+.462,'seat',.338,.63,-.13,1710,'seat')
  }else if(phase==='final'){
    audio.play(at,talon?'cell':'charge',.238,talon?.745:1.47,.05,4310,'seat')
  }else if(phase==='rollout'){
    audio.play(at,'land',.585,.64,-.317,3100,'seat')
    audio.play(at+.032,'impact',.45,.741,.417,1450,'seat')
    audio.play(at+.062,'pass',.369,.532,.174,4260,'seat')
    if(deck){
      audio.play(at+.115,'metal',.411,.591,-.195,3190,'seat')
      audio.play(at+.284,'rack',.29,.633,.212,2760,'seat')
    }
    audio.play(at+.29,'vent',.212,.592,-.031,3780,'seat')
  }else if(phase==='service'){
    audio.play(at,talon?'echo':'latch',.304,talon?.713:.944,-.163,3720,'seat')
    audio.play(at+.127,talon?'cell':'charge',.294,talon?.66:.69,.229,2820,'seat')
    audio.play(at+.382,'vent',.331,talon?.61:.83,-.06,3490,'seat')
  }else if(phase==='ready'){
    audio.play(at,talon?'signal':'rack',.256,talon?1.248:1.02,-.16,3970,'seat')
    audio.play(at+.127,talon?'echo':'seat',.284,talon?1.683:1.04,.186,3210,'seat')
  }else if(phase==='flight'&&!talon&&(before==='armed'||before==='final')){
    retract(audio,at)
  }
}

/** Start the gear cycle at wheel lift. It finishes just as the pilot
 * takes control. A seat change cancels the last clunk on ejection. */
export function retract(audio:Arsenal,at:number) {
  audio.play(at+.54,'latch',.253,.726,-.124,3240,'seat')
  audio.play(at+.59,'pump',.289,.609,.162,1830,'seat')
  audio.play(at+1.414,'impact',.351,.727,-.144,1390,'seat')
  audio.play(at+1.482,'seat',.206,.81,.232,2520,'seat')
}

/** The direction of the slipstream follows the pilot's travel relative
 * to the prevailing west wind. A normal jump does not open a canopy. */
export function descent(f:CombatAudioFrame,ear:Ear) {
  const t=f.battle.time
  const gust=sat(f.wind??0)*(.87+.13*Math.cos(t*1.72))
  const x=ear.vx-gust*6.28,z=ear.vz-gust*(-2.73+1.01*Math.sin(.82*t))
  const speed=Math.hypot(x,ear.vy,z)
  const side=(x*Math.cos(ear.heading)+z*Math.sin(ear.heading))/Math.max(1,speed)
  const ripple=Math.sin(3.43*t+.8*Math.cos(1.31*t))+.53*Math.cos(8.81*t+Math.sin(.87*t))
  // Stay sensitive around the normal 8 m/s sink, but leave another
  // octave of airspeed for the steep dive and a headwind.
  const pressure=ease((speed-4)/13),dive=ease((speed-11)/26)
  return {side:.52*side,wind:.138+.174*pressure+.183*dive,
    flutter:(.134+.182*pressure+.109*dive)*(1+.226*ripple),
    pitch:1.036+.291*pressure+.334*dive+.048*ripple}
}

/** Weather at walking height. DrivingMix already supplies it in a car. */
export class OpenAir {
  private wind:Layer
  private sea:Layer
  private grass:Layer
  private rain:Layer
  private silk?:Layer
  private lastSink=0
  private lastTime=-1
  private tension=0
  private heading?:StereoPannerNode
  private runway?:Layer
  private current?:Layer
  constructor(private banks:Banks,private bus:AudioNode,at:number) {
    this.wind=new Layer(banks,'wind',bus,at,.87,.61)
    this.sea=new Layer(banks,'tide',bus,at,.98,.14)
    this.grass=new Layer(banks,'meadow',bus,at,1,.41)
    this.rain=new Layer(banks,'downfall',bus,at,banks[2]?1:.81,.23)
  }
  frame(at:number,f:CombatAudioFrame,ear:Ear,shelter:number) {
    const coast=sat(Number(f.coast??0)),rain=sat(f.rain??0),wind=sat(f.wind??0)
    const p=f.player,foot=!p.ride||p.ride==='foot'
    const glide=gliding(f)?descent(f,ear):undefined
    const rush=ease(ear.speed/105)
    const trim=(foot?1:inside(f)?.406:.69)*(1-.67*rush)
    const ground=glide||p.airborne&&!foot||f.swimming?0:trim
    this.wind.set(at,glide?.wind??(.064+.134*wind)*(1-.7*shelter)*trim+.119*rush,
      glide?.pitch??.84+.147*wind+.51*rush,glide?.056:.125,.067)
    this.grass.set(at,.074*(1-.86*coast)*(1-.76*(f.night??0))*ground,1,.224)
    this.sea.set(at,.112*coast*ground,.91+.17*wind,.218)
    this.rain.set(at,(this.banks[2]?.211:.129)*rain**.76*trim,undefined,.141)
    if(glide){
      if(!this.silk){
        this.heading=pan(this.bus)
        this.silk=new Layer(this.banks,'paving',filter(this.heading,1870,'bandpass',.718),at,1.53,.624)
      }
      move(this.heading!.pan,glide.side,at,.094)
      // Flaring tightens the risers while the slipstream dies away.
      // Measure actual descent to follow keys and gamepads.
      const t=f.battle.time,dt=t-this.lastTime,sink=Math.max(0,-ear.vy)
      this.tension=dt>0&&dt<.2?Math.max(this.tension*Math.exp(-dt*5.7),ease((this.lastSink-sink)/(31*dt))):0
      this.lastTime=t
      this.lastSink=sink
    }else this.lastTime=-1
    this.silk?.set(at,glide?glide.flutter+.162*this.tension:0,glide?1.25*glide.pitch:undefined,.047,.106)
    // The automatic launch continues through rotation. The tyre sound
    // must release with the wheels even when the pilot isn't in control.
    const roll=(f.rolling||f.recovery?.phase==='rollout')&&!p.airborne&&p.ride==='jet'&&p.hp>0?sat(ear.speed/79):0
    if(roll&&!this.runway)this.runway=new Layer(this.banks,'paving',filter(this.bus,617),at,.62,.433)
    this.runway?.set(at,.382*ease(roll),.567+.832*roll,.061,.071)
    if(f.swimming&&!this.current)this.current=new Layer(this.banks,'spray',filter(this.bus,1890),at,.7,.273)
    const pace=sat(ear.speed/3.5)
    this.current?.set(at,f.swimming&&p.hp>0?.066+.092*pace:0,.571+.203*pace,.124,.088)
  }
  clear(at:number) {
    for(const sound of [this.wind,this.sea,this.grass,this.rain,this.silk,this.runway,this.current])if(sound){
      move(sound.node.gain,0,at,.012)
      sound.stop(at+.082)
    }
  }
}
