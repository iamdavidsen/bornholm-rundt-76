import {StoneWake,rattle} from './gravel'
import type { Strike } from '../world/breakaway'
import type { Car } from '../drive/physics'
import type { Session } from '../race/session'
import { clamp, ease, random, sat } from '../math'
import { Motor } from './motor'
import { TyreVoice } from './grip'
import { Roadside } from './roadside'
import type { Street } from './street'
import { micHeading, TracksideAir, type CameraEar } from './trackside'
import { Layer, filter, gain, move, pan, shot, type Banks, type Stage } from './voices'

export interface Listening {
  /** Receives the actual grid, clock and gantry locations during a race. */
  race?: Session | null
  /** Radians clockwise from north (-Z), normally the current camera bearing. */
  heading?: number
  /** Cockpit attenuates the exterior and brings in the dash, drivetrain and sheet metal. */
  view?: string
  wet?: number | boolean
  rain?: number
  /** 0 parked, 1 fully extended, 2 returned. Driven by the visible windscreen rig. */
  wiperPhase?: number
  wind?: number
  night?: number
  coast?: number | boolean
  /** Shared animation clock for world-space sound sources, in seconds. */
  sceneTime?: number
  town?: number | boolean
  strikes?: readonly Strike[]
}

const chips = ['chip0','chip1','chip2','chip3','chip4','chip5'] as const
const bumps = ['bump0','bump1','bump2','bump3'] as const

/** Individual contact patches let a pair of wheels touch the shoulder first. */
export function surfaceMix(car: Car) {
  let paved = 0, gravel = 0, loose = 0, stonePan = 0, bump = 0
  let water = 0, waterPan = 0, stone = 0, sand = 0, loosePan = 0
  for (const w of car.wheels) {
    if (!w.grounded || !car.grounded) continue
    const pressure = w.load / (car.spec.mass * 9.81 * w.weight)
    const contact = .25 * clamp(pressure, .25, 1.32)**.34
    const side = Math.sign(w.right)
    bump = Math.max(bump, pressure)
    if(w.wet){
      const film = (w.surface==='asphalt'?1:w.surface==='gravel'?.5:w.surface==='rock'?.24:w.surface==='grass'?.19:.115)*contact
      water+=film;waterPan+=side*film
    }
    if (w.surface === 'asphalt') {
      paved += contact
    } else {
      const grit = w.surface === 'gravel' ? 1 : w.surface === 'rock' ? .77 : w.surface === 'sand' ? .23 : .084
      if (w.surface === 'gravel' || w.surface === 'rock') stone += contact * grit
      if (w.surface === 'sand') sand += contact
      loosePan += contact * side * (1 - grit)
      gravel += contact * grit
      loose += contact * (1 - grit)
      stonePan += contact * side * grit
    }
  }
  return {
    paved: sat(paved), gravel: sat(gravel), loose: sat(loose),
    stone: sat(stone), sand: sat(sand), loosePan: loosePan/Math.max(.18, loose),
    stonePan: .78 * stonePan / Math.max(.18, gravel),
    bump, water:sat(water), waterPan:.57*waterPan/Math.max(.16,water),
  }
}

/** Sound reaching the glass while following another car after a shower.
 * A plume widens behind the rear axle, following velocity as the car slides. */
export function sprayOnGlass(player:Car,others:readonly Car[]){
  let spray=0
  for(const other of others){
    if(other===player||other.speed<5||!other.grounded)continue
    const x=other.x-player.x,z=other.z-player.z
    if(x*x+z*z>32*32)continue
    const along=(x*other.vx+z*other.vz)/other.speed
    if(along<1)continue
    const lateral=Math.abs(x*other.vz-z*other.vx)/other.speed
    const width=1.84+.105*along
    if(lateral>=width)continue
    let water=0
    for(const w of other.wheels)if(w.grounded&&w.wet)water+=w.surface==='asphalt'?.25:w.surface==='gravel'?.066:0
    const damp=water*sat((other.speed-5)*.043)
    const mist=damp*ease(1-lateral/width)*(1-ease((along-4)/26))
    spray=Math.max(spray,mist)
  }
  return spray
}

/** Rainfall strikes the roof from above. Forward motion intercepts more drops
 * on the windscreen, but never changes their pitch. A rival's wake can wet
 * the glass after the rain has stopped. All speeds are metres per second. */
export function rainLevels(rain:number, forward:number, cabin:number, bonnet:boolean, plume:number) {
  const approach = ease(sat(Math.max(0,forward)/38))
  const fall = rain**.72
  const near = bonnet ? .6 : 0
  return {
    wash:fall*(.149-.121*cabin-.037*near),
    roof:fall*(.018+.099*cabin+.089*near),
    glass:fall*(.019+.077*cabin+.056*near+approach*(.042+.076*cabin+.057*near))+
      plume*(.072+.102*cabin+.077*near)
  }
}

/** A compressed pressure curve. Preserve the low-speed tyre sound and
 * leave headroom for the fastest cars beyond 200 km/h. Units are m/s. */
export function roadPressure(speed: number) {
  const pace = sat(speed / 54)
  const v = speed / (200 / 3.6)
  const pressure = 1.62 * v * v / (.62 + v * v)
  return pace + (pressure - pace) * ease((speed - 9) / 20)
}

/** Relative airflow in metres per second. Same prevailing wind, clock
 * and drift as Rain.fall. Looking over a shoulder only turns the ears. */
export function movingAir(car:Pick<Car,'speed'|'vx'|'vz'>,heading:number,t:number,wind:number,screen:number) {
  if(!wind)return {local:0,speed:car.speed,across:0,buffeting:0}
  const local = wind * (1-.86*ease((screen-.035)/.52))
  const gust = local * (.87+.13*Math.cos(t*1.72))
  const x = gust*6.28, z = gust*(-2.73+1.01*Math.sin(.82*t))
  // Relative headwind changes travelling pressure. At a standstill the
  // weather bed alone supplies the breeze, with no speed cue from gusts.
  const head = -(car.vx*x+car.vz*z)/Math.max(car.speed,1)
  const speed = car.speed + head*ease((car.speed-6)/13)
  const across = -(x*Math.cos(heading)+z*Math.sin(heading))
  // Lateral air spilling around the windward mirror follows the path
  // of the car. Only its bearing changes when the camera turns.
  const cross = Math.abs(car.vz*x-car.vx*z)/Math.max(1,car.speed)
  const buffeting = ease(cross/5.2)*ease((car.speed-9)/20)
  return {local,speed,across,buffeting}
}

/** Match the physics model's drag reduction. The travelling air softens
 * in a tow while the tyre contact, engine and weather stay independent. */
export function airExposure(speed:number,tow:number){
  return Math.sqrt(1-.30*sat(tow)*ease((speed-12)/16))
}

// The chassis pulse decays between solver ticks. Require a real new
// impulse, and use time unsupported to recognize soft landings even at 20 Hz.
export function newLanding(touchdown:number,last:number,flight:number){
  return touchdown>last*1.1&&(touchdown>1.43||flight>.25&&touchdown>.30)
}

// Start the left and right patches in different sections of each long
// texture. Equal-power weights follow wheel load without adding an echo
// or a phase-inverted signal that could vanish in mono.
class ContactPair {
  private left: Layer
  private right: Layer
  constructor(banks: Banks,name: 'gravel' | 'spray' | 'loose',left: StereoPannerNode,right: StereoPannerNode,at:number) {
    this.left = new Layer(banks,name,left,at)
    this.right = new Layer(banks,name,right,at,1,name==='gravel'?.395:name==='loose'?.483:.627)
  }
  set(at:number,level:number,pitch:number,side:number,attack=.023) {
    const right = sat(.5+.5*side)
    this.left.set(at,level*Math.sqrt(1-right),pitch,attack)
    this.right.set(at,level*Math.sqrt(right),pitch,attack)
  }
  stop(at:number) {
    this.left.stop(at)
    this.right.stop(at)
  }
}

export class Road {
  private readonly left: StereoPannerNode
  private readonly right: StereoPannerNode
  private readonly front: TyreVoice
  private readonly rear: TyreVoice
  private readonly layers
  private readonly shell: BiquadFilterNode
  private readonly tread: BiquadFilterNode
  private readonly wake: BiquadFilterNode
  private readonly windowSide: StereoPannerNode
  private readonly blade: StereoPannerNode
  private readonly wheels: GainNode
  private readonly air: GainNode
  private readonly rand = random(76076)
  private airborne = 0
  private catchAxle?: {front: boolean, until: number, amp: number, pitch: number}
  private lastLanding = 0
  private lastLoad = 1
  private nextLanding = 0
  private readonly grit=new StoneWake()
  private readonly scatter=random(1932)
  private nextChip = 0
  private nextBird = 0
  private nextBump = 0
  private previous = 0
  private roadDistance = 0
  private nextJoint = 18
  private texture = 0
  private blend = 0
  private shelter = 0
  private buffeting = 0
  private lastFace = -1

  constructor(stage: Stage, private banks: Banks, at: number, entry?: Car) {
    this.wheels = gain(stage.motor, 1)
    this.air = gain(stage.world, 1)
    this.shell = filter(this.air, 12500)
    this.tread = filter(this.wheels, 900, 'peaking', .83)
    this.windowSide = pan(this.air)
    this.wake = filter(this.windowSide, 820, 'bandpass', .72)
    this.blade = pan(filter(this.air,1040,'bandpass',.58))
    this.left = pan(this.wheels,-.62)
    this.right = pan(this.wheels,.62)
    this.front=new TyreVoice(this.wheels,banks,at,0)
    this.rear=new TyreVoice(this.wheels,banks,at,2)
    this.previous = at
    this.nextBird = at + 5.2 + this.rand()*5
    if (entry) {
      // Entering a cockpit during a cut is not itself a landing.
      this.lastLanding = entry.landing
      this.lastLoad = surfaceMix(entry).bump
      this.shelter = 1-airExposure(entry.speed,entry.tow)
      this.nextBird = Infinity
    }
    this.layers = {
      paving: new Layer(banks,'paving',this.tread,at),
      gravel: new ContactPair(banks,'gravel',this.left,this.right,at),
      loose: new ContactPair(banks,'loose',this.left,this.right,at),
      water: new ContactPair(banks,'spray',this.left,this.right,at),
      wind: new Layer(banks,'wind',this.air,at),
      // Separate stretch of the stereo recording for turbulent flow around
      // the mirrors. The broadband outside wind continues under it.
      stream: new Layer(banks,'wind',this.wake,at,1.3,.437),
      cabin: new Layer(banks,'cabin',this.air,at),
      rain: new Layer(banks,'downfall',this.shell,at,banks[2]?1:.81,.17),
      roof: new Layer(banks,'roof',this.air,at,1,.43),
      sweep: new Layer(banks,'spray',this.blade,at,.76,.53),
      glass: new Layer(banks,'glass',this.air,at,1,.82),
      tide: new Layer(banks,'tide',this.air,at,1,this.rand()),
      field: new Layer(banks,'meadow',this.air,at,1,this.rand()),
    }
  }

  update(at: number, car: Car, view: string, wet: number, coast: number, town: number, plume: number,
         rain=0, wind=0, night=0, wiperPhase=0, heading=car.heading, street?:Street, others?:readonly Car[], rate=1, sceneTime=at) {
    const cabin = view==='cockpit'
    const dt = clamp(at-this.previous, .001, .14)
    this.previous = at
    const contact = surfaceMix(car)
    const n = sat(car.speed/54), travel = sat(car.speed/28)**.72
    const pressure = roadPressure(car.speed)
    const fast = ease((car.speed-14)/57)
    const touchdown = car.landing
    const skid = car.grounded ? sat(car.skid) : 0
    const x = this.layers
    const along=Math.cos(car.heading-heading),across=Math.sin(car.heading-heading)
    this.front.update(at,car,wet,along,across)
    this.rear.update(at,car,wet,along,across)
    const casing=.50+.25*(this.front.tone+this.rear.tone)
    const spread = (.62 - .20*contact.loose)*along
    move(this.left.pan, -spread, at, .039)
    move(this.right.pan, spread, at, .039)
    // Let the texture change gently between patches of road. At constant
    // speed this keeps a short sample from repeating with clockwork timing.
    const roll = (.41 + car.speed / 42 + .17*fast) * (1 + .021*fast*this.texture)*casing
    // Air squeezed out at the contact patch brightens with rolling speed.
    // Keep this on the suspension and cabin bus, separate from free air.
    move(this.tread.frequency, 520 + 540 * roll, at, .05)
    move(this.tread.gain, 5.2 * fast, at, .05)
    x.paving.set(at, contact.paved * .172 * pressure**.76 * (1+.29*town) * (1-.42*wet), roll, .023, .087)
    x.gravel.set(at, Math.sqrt(contact.gravel) * (.278*travel + .203*skid + .066*n)*(1-.13*wet),
                   (.43 + car.speed / 34 + skid*.29)*casing, contact.stonePan/.78, .018)
    x.loose.set(at, Math.SQRT2*Math.sqrt(contact.loose) * (.281*travel + .165*skid + .085*n),
                  (.65 + car.speed / 48)*casing*(1-.18*contact.sand-.06*wet), contact.loosePan, .021)
    x.water.set(at, contact.water * wet * (.144*travel + .127*n + .052*skid), .82 + .41*n,
                  contact.waterPan/.57)

    // First contact often belongs to just one wheel. Follow the other
    // axle when it actually touches, including a tail-first landing.
    const pending = this.catchAxle
    if (pending) {
      const i = pending.front ? 0 : 2
      const left = car.wheels[i].grounded ? car.wheels[i].load : 0
      const right = car.wheels[i+1].grounded ? car.wheels[i+1].load : 0
      if (at > pending.until || !car.grounded || !touchdown) this.catchAxle = undefined
      else if (left + right > 20) {
        const side = .32*along*(right-left)/(right+left) + (pending.front ? .32 : -.32)*across
        shot(this.wheels, this.banks, 'bump1', at, pending.amp, pending.pitch, side)
        this.catchAxle = undefined
      }
    }
    const flight = Math.max(this.airborne, car.landedAfter)
    if (newLanding(touchdown,this.lastLanding,flight) && at > this.nextLanding) {
      this.nextLanding = at + .277
      this.nextBump = at + .19
      // For a level landing the closing speed is half gravity times
      // flight duration. Let the solver reduce that on a downslope.
      const speed = Math.max(touchdown, Math.min(8,4.905*flight)*ease((touchdown-.08)/.95))
      const hard = sat((speed - 1.4) / 8.2)
      const amp = (.166 + hard * .64 + .092*ease((flight-.15)/.4)*(1-hard))*(car.spec.mass/1160)**.22
      const [fl,fr,rl,rr] = car.wheels.map(w=>w.grounded ? w.load : 0)
      const front = fl + fr, rear = rl + rr
      const sum = Math.max(1000,front + rear)
      const side = (.26*along*(fr+rr-fl-rl) + .32*across*(front-rear))/sum
      shot(this.wheels, this.banks, hard>.52 ? 'land0' : 'land1', at, amp, casing*(1.08 - .19*hard), side)
      const pitch = .87+this.rand()*.23
      if (car.grounded && Math.min(front,rear) <= 20)
        this.catchAxle = { front: front < rear, until: at+.14, amp: amp*.51, pitch }
    }
    this.lastLanding = touchdown
    this.airborne = car.grounded ? 0 : Math.max(this.airborne,car.airTime)

    if(others){
      this.grit.read(at,car,others,rate)
      if(this.grit.level>0){
        const side=clamp(along*this.grit.side+.58*across,-.92,.92)
        rattle(this.wheels,this.banks[0],at,side,this.grit.level,this.scatter)
      }
    }

    // Stones and double axle strikes follow terrain and wheelbase, never the render fps.
    if (at >= this.nextChip && contact.stone > .031 && car.speed + skid*10 > 2.2) {
      const strength = Math.sqrt(contact.stone) * (travel + skid*.72)
      // Discrete gravel strikes follow the same wheel as the rolling
      // bed, even with the driver looking backwards.
      const side = along*clamp(contact.stonePan + (this.rand()-.5)*1.12,-.97,.97)
      const key = chips[Math.floor(chips.length * this.rand())]
      shot(this.wheels, this.banks, key, at, strength*(.045 + .131 * this.rand()), .85 + .8*this.rand(), side)
      this.nextChip = at + (.046 + .146*this.rand()) / Math.max(.116,strength)
    }
    if (car.grounded) this.roadDistance += car.speed * dt
    const soil = contact.stone + .58*contact.loose - .28*contact.sand, seam = this.roadDistance > this.nextJoint
    const compression = contact.bump > 2.85 && contact.bump > this.lastLoad * 1.24
    if (car.grounded && car.speed > 5 && at >= this.nextBump && (seam || compression)) {
      const key = bumps[Math.floor(bumps.length*this.rand())]
      const level = Math.max(compression ? .064 + .17*sat((contact.bump-3)/7) : 0,
        (.038 + .041*town + .095*soil + .047*fast*contact.paved) * (.47 + this.rand()*.5) * travel)
      const side = along*(this.rand()-.5)
      // A seam can arrive with only the trailing axle on a ramp. Don't
      // schedule a second strike in mid-air once the leading pair is clear.
      const [fl,fr,rl,rr] = car.wheels
      const nose = fl.grounded || fr.grounded, tail = rl.grounded || rr.grounded
      const direction = nose && (!tail || car.forwardSpeed>=0) ? .32 : -.32
      shot(this.wheels, this.banks, key, at, level, casing*(.88 + this.rand()*.34), side+direction*across)
      if (seam && nose && tail) shot(this.wheels, this.banks, key, at+car.spec.wheelbase/car.speed,
        level*.63, 1.17*casing, side*.77-direction*across)
      this.nextBump = at+.114
      const patch = this.rand()
      this.texture = 2*patch - 1
      this.nextJoint = this.roadDistance+(22 + patch*71)/(1+town*1.76+soil*7.9)
    }
    this.lastLoad = contact.bump

    // A helmet shields the moving air. Cabin pressure and transmission take over.
    this.blend += ((cabin ? 1 : 0) - this.blend) * (1 - Math.exp(-dt*13))
    const outside = 1 - this.blend*.68
    const gust = .81 + .19*Math.sin(at*.836 + .62*Math.sin(at*.631))
    const exposure=airExposure(car.speed,car.tow),shelter=1-exposure
    // The cockpit opens to the wake briefly as the driver pulls out.
    // Its strength follows the actual loss of shelter, with no fixed cue.
    this.buffeting=this.buffeting*Math.exp(-dt*7)+Math.max(0,this.shelter-shelter)
    this.shelter=shelter
    const flow=movingAir(car,heading,sceneTime,wind,street?.windbreak??0)
    const rush=pressure*exposure*exposure
    const exposed=roadPressure(flow.speed)*exposure*exposure
    const breeze = ((.197*exposed**1.53 + .074*exposed)*(1+.12*flow.buffeting)
      + .099*flow.local**1.65*gust) * outside
    x.wind.set(at, breeze, .82 + rush*.39 + wind*.09 + .078*fast*(gust-.81), shelter>.01?.065:.134)
    // The wake spreads across both ears under acceleration, outside the
    // centred engine. A closed window rolls its upper band down. Yaw and
    // sideslip move the pressure towards the exposed side of the car.
    const broadside = clamp(car.sideSpeed/19 + .18*car.yawRate, -1, 1)
    // A passing wall first pushes a short wave towards the mirrors and
    // then sustains a quieter wash. Start a new camera shot at rest.
    const left=street?.airLeft??0,right=street?.airRight??0
    const near=Math.max(left,right)
    if(this.lastFace<0||dt>.13)this.lastFace=near
    const onset=Math.max(0,near-this.lastFace)
    this.lastFace+=(near-this.lastFace)*(1-Math.exp(-dt*8))
    const pressureSide=along*(right-left)*.69*(1-.37*this.blend)
    const crosswind=clamp(flow.across*.13,-.55,.55)*(1-.39*this.blend)*exposure
    move(this.windowSide.pan, clamp(.38*broadside*along+pressureSide+crosswind,-.83,.83), at, near>.01?.033:.074)
    move(this.wake.frequency, (680 + 750*fast)*(1-.29*this.blend)*exposure, at, .079)
    const stream=ease((flow.speed-14)/57)*(.724-.11*this.blend)
      *(1-.13*rain+.11*Math.abs(broadside)+.44*flow.buffeting)
    const reflected=(near*.378+.78*onset)*ease((car.speed-11)/30)
      *(.95+.05*fast)*(1-.46*this.blend)*exposure**2
    x.stream.set(at, stream*(exposure**3+2.6*this.buffeting)+reflected,
      1.21 + .69*rush + .08*gust, this.buffeting>.01||onset>.02?.031:.081, .074)
    x.cabin.set(at, (.039 + .113*rush + .048*(exposed-rush) + .026*fast + .05*car.throttle) * this.blend,
      .92 + rush*.23 + .064*fast*(gust-.81), .102)
    const levels = rainLevels(rain,car.forwardSpeed,this.blend,view==='bonnet'||view==='hood',plume)
    // The closed cabin filters the outdoor wash, leaving taps on the body
    // and fine hits on the glass in the foreground. All three bed lengths differ.
    move(this.shell.frequency, Math.min(this.shell.context.sampleRate*.44,12500-10300*this.blend), at,.08)
    x.rain.set(at, (this.banks[2] ? levels.wash : .10*rain+.063*plume)*(.91+.09*gust), undefined,.106)
    if(this.banks[2]){
      x.roof.set(at, levels.roof, 1,.078)
      x.glass.set(at, levels.glass, 1,plume>.02?.042:.081)
    }
    // The blades run intermittently in a shower. Their actual stroke drives
    // both the speed of the water being swept aside and its stereo position.
    const sweep = Math.abs(Math.sin(Math.PI*wiperPhase))
    const bladePressure = this.blend*(wiperPhase>1?.067:.092)
    x.sweep.set(at, bladePressure*sweep**1.4,undefined,.024)
    if(sweep>0&&this.blend>.01)move(this.blade.pan,.24*Math.cos(Math.PI*wiperPhase),at,.027)
    x.tide.set(at, (.076-.049*n+.039*wind) * coast * outside, .92+.17*wind, .41)
    x.field.set(at, (.045-.021*n) * (1-.74*coast) * outside * (1-.65*night), 1, .43)
    if (at >= this.nextBird && car.speed < 12 && car.rpm < .4*car.spec.redline &&
        car.throttle < .42 && wet < .41 && night < .53 && rain < .21) {
      const gull = coast > .36 && this.rand() < .84
      shot(this.air, this.banks, gull ? 'gull' : 'birds', at, .039*outside,
           .858 + this.rand()*.244, (this.rand()-.5)*1.52)
      this.nextBird = at + 15 + this.rand()*31
    }
  }

  stop(at: number) {
    move(this.wheels.gain, 0, at, .015)
    move(this.air.gain, 0, at, .015)
    this.front.stop(at+.145)
    this.rear.stop(at+.145)
    for (const layer of Object.values(this.layers)) layer.stop(at+.145)
  }
}

const fieldSize = 5
type Candidate = { car: Car, rank: number }
const amount = (arg?: number | boolean) => sat(Number(arg ?? 0))

/** One shared clock drives both normal playback and offline browser QA. */
export class DrivingMix {
  private driver?: Motor
  private race?: Session | null
  private road?: Road
  private track?: TracksideAir
  private replayView?: 'cockpit' | 'trackside'
  private field = new Map<Car, Motor>()
  private candidates: Candidate[] = []
  private selectionTime = 0
  private fieldGain = 1
  private count = 0
  private serial = 0
  private readonly cracks = new WeakSet<Strike>()
  private readonly drops = new WeakSet<Strike>()
  private lastClatter = -1

  /** Listen at the collision point, then at the branch or boulder when it
   * lands. A car that has already gone by hears the tail over its shoulder. */
  private loose(at:number,player:Car,h:number,cabin:boolean,m:Strike,land:boolean){
    const first=land?this.drops:this.cracks
    if(first.has(m)||land&&!m.landed)return
    first.add(m)
    if(m.age-(land?m.landed:0)>.18||at-this.lastClatter<.052)return
    const radius=land&&m.tree?.86*m.radius:0
    const x=(land?m.x+m.dx*radius:m.hitX)-player.x,z=(land?m.z+m.dz*radius:m.hitZ)-player.z
    const d=Math.hypot(x,z)
    if(d>57)return
    const side=clamp((x*Math.cos(h)+z*Math.sin(h))/Math.max(1.45,d)*.82,-.82,.82)
    const power=(.57+.43*sat(m.speed/24))*sat(m.size*(m.tree?2.45:1.55))
    const dry=power*(cabin?.78:1)/(1+(d/(land?14:10))**1.48)
    if(dry<.034)return
    const bank=this.banks,bus=this.stage.motor,rate=(.91+.18*(m.number*.618034%1))*(m.size>.65?.89:1.02)
    const on=at+Math.min(.113,d/343)
    if(land){
      if(bank[2])shot(bus,bank,m.tree?'branches':'tumble',on,dry*(m.tree?.59:.32),rate,side)
      else shot(bus,bank,'land1',on,dry*.32,rate,side)
      return
    }
    this.lastClatter=at
    const clip=m.tree?(m.number%2?'snap':'split'):'clout'
    shot(bus,bank,bank[2]?clip:m.tree?'bump0':'chip2',on,dry*.68,rate,side)
    shot(bus,bank,m.tree?'land1':'bump3',on+.008,dry*.49,.84*rate,side*.69)
  }

  constructor(readonly stage: Stage, readonly banks: Banks, readonly roadside = new Roadside()) {}

  private select(at: number, player: Car, others: readonly Car[], ear: CameraEar = player) {
    let count = 0
    for (const car of others) {
      if (car === player) continue
      const x = car.x - ear.x, z = car.z - ear.z
      const d2 = x*x + z*z + (car.y - ear.y)**2
      if (d2 > 140**2) continue
      // Give existing sources a small margin so cars running side by side
      // at the cutoff never chatter in and out of the mix.
      const rank = d2 * (this.field.has(car) ? .77 : 1)
      const slot = this.candidates[count++] ??= {car, rank}
      slot.car = car
      slot.rank = rank
    }
    this.candidates.length = count
    this.candidates.sort((a,b) => a.rank-b.rank)
    this.candidates.length = Math.min(count, fieldSize)
    for (const [car,motor] of this.field) {
      if (!this.candidates.some(slot => slot.car === car)) {
        motor.stop(at)
        this.field.delete(car)
      }
    }
    let nearby=0
    for (const slot of this.candidates) {
      nearby+=1/(1+slot.rank/169)
      if (!this.field.has(slot.car)) {
        this.field.set(slot.car, new Motor(slot.car,this.stage.motor,this.banks,at,++this.serial))
      }
    }
    // At a packed grid a group of similar engines can swamp the driver.
    // Ease down the cluster only, leaving a lone opponent at full level.
    this.fieldGain=1-.226*ease((nearby-1)/2.75)
    this.selectionTime = at + .126
    this.count = others.length
  }

  frame(at: number, player: Car, others: readonly Car[], options: Listening = {}) {
    const view = options.view?.toLowerCase() ?? 'chase', town = amount(options.town)
    const cabin = view === 'cockpit', heading = options.heading ?? player.heading
    if (this.replayView || !this.driver || this.driver.car !== player) {
      this.clear(at)
      this.driver = new Motor(player,this.stage.motor,this.banks,at,0,true)
      this.road = new Road(this.stage,this.banks,at)
    }
    this.race = options.race
    if (at >= this.selectionTime || this.count !== others.length) this.select(at, player, others)
    const street=this.roadside.street
    const room=street?.read(player,heading,player.heading) ?? town
    this.stage.view(at,view,room,street?.side)
    if(options.strikes)for(const m of options.strikes){
      this.loose(at,player,heading,cabin,m,false)
      this.loose(at,player,heading,cabin,m,true)
    }
    this.driver.update(at, player, heading, cabin)
    this.roadside.update(this.stage.motor, this.banks, at, player, heading, cabin)
    for (const motor of this.field.values()) motor.update(at,player,heading,cabin,0,this.fieldGain)
    const damp=amount(options.wet)
    this.road!.update(at, player, view, damp, amount(options.coast), town, damp?damp*sprayOnGlass(player,others):0,
      amount(options.rain), amount(options.wind), amount(options.night), options.wiperPhase??0,heading,street,others,1,options.sceneTime)
  }

  /** Reuse the same decoded engine bank and five-voice field budget in
   * replay. Keep the star car even when a rival passes closer to the mic.
   * A cut retires the previous shot's delayed pops and impact history. */
  replay(at: number, player: Car, others: readonly Car[], ear: CameraEar, rate: number, cut: boolean) {
    if (!(rate > 0)) { this.clear(at); return }
    const cabin=!!ear.cockpit,view=cabin?'cockpit':'trackside'
    if (cut || this.replayView !== view || !this.driver || this.driver.car !== player) {
      this.clear(at)
      this.replayView=view
      this.driver = new Motor(player,this.stage.motor,this.banks,at,0,cabin?true:'trackside')
      if (cabin) this.road = new Road(this.stage,this.banks,at,player)
      else this.track = new TracksideAir(this.stage,this.banks,at)
    }
    if (at >= this.selectionTime || this.count !== others.length) this.select(at, player, others, ear)
    const street=this.roadside.street
    const room=street?.read(cabin?player:ear,micHeading(ear),cabin?player.heading:undefined)
      ?? .35*(1-ease((ear.y-player.y-4)/28))
    this.stage.view(at,view,room,street?.side)
    this.driver.update(at,ear,ear.heading,cabin,rate)
    this.track?.update(at,player,ear)
    if (this.road) {
      let wet=0, rain=0
      for (const w of player.wheels) {wet+=w.damp*.25;rain+=w.rain*.25}
      this.road.update(at,player,view,wet,0,.2,wet?wet*sprayOnGlass(player,others):0,rain,0,0,0,ear.heading,street,others,rate)
    }
    for (const motor of this.field.values()) motor.update(at,ear,ear.heading,cabin,rate)
  }

  clear(at: number, pausing = false) {
    // The session seals its result between the last driving frame and
    // the photo. The Mako exhibition already has its own flypast.
    const finish = pausing && this.race?.result && !this.race.mako
      ? this.driver?.finish(this.stage.ui, at) : undefined
    this.race = undefined
    this.driver?.stop(at)
    this.road?.stop(at)
    this.track?.stop(at)
    this.driver = undefined
    this.road = undefined
    this.track = undefined
    this.replayView = undefined
    for (const motor of this.field.values()) motor.stop(at)
    this.field.clear()
    this.candidates.length = 0
    this.selectionTime = this.count = 0
    return finish
  }
}
