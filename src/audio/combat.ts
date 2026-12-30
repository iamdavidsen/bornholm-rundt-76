import type { FrontScore } from './score'
import { clamp, ease, random, sat } from '../math'
import type { BattleEvent, Ride } from '../front/battleTypes'
import type { CombatAction, CombatAudioFrame } from '../front/combatAudio'
import { armour, floorRig } from '../front/sides'
import { tube } from '../front/handling'
import { earHeight, soundSpeed, travel } from './acoustics'
import { Armour, OpenAir, seatChange, inside, gliding, canopy, retract, recoveryCue } from './armour'
import { Arsenal, Reflections, blast, report, shadow, spatial, type Clip, type Ear, type FieldLane } from './arsenal'
import { Footsteps, NearMiss } from './footsteps'
import { Horizon } from './horizon'
import type { AlarmHistory } from './alarms'
import type { Reflectors, Street } from './street'
import { gain, move, type Banks, type Stage } from './voices'

export { loadCombat } from './arsenal'

function energy(name:string,player?:CombatAudioFrame['player']){
  if(name==='pulse'||name==='plasma'||name==='drone'||name==='hunter'||name==='brute'||name==='skimmer')return true
  if(!player)return false
  if(name==='vulcan'||name==='missile')return player.ride==='fighter'||player.ride==='skimmer'
  return player.side==='alien'&&(name==='pistol'||name==='shotgun'||name==='marksman'||name==='launcher'||name==='grenade')
}

function listener(f:CombatAudioFrame):Ear {
  const p=f.player,ride=p.ride??'foot'
  const heading=f.heading??p.aimHeading??p.heading, vx=p.vx??0,vy=p.vy??0,vz=p.vz??0
  // A tank's sight clears walls that would screen the operator on foot.
  const height=ride==='foot'?1.56-.57*sat(p.crouch??0):armour(ride)?floorRig[ride].pivot:earHeight
  return {x:p.x,y:p.y+height-earHeight,z:p.z,vx,vy,vz,speed:Math.hypot(vx,vy,vz),heading}
}

/** Dry, centred reports and latched mechanisms at the player's shoulder.
 * A reload can be interrupted at any point without a late bolt or clunk. */
class Hands {
  private lastFire=-1
  private lastBeat=-1
  private lastWeapon=''
  private lastSlot=-1
  private warmth=0
  private dryAfter=0
  private casingAfter=0
  private nextHit=0
  private nextHurt=0
  private nextScrape=0
  private nextDown=0
  focus=-1
  constructor(private audio:Arsenal,private rand:()=>number){}

  action(at:number,a:CombatAction,frame:CombatAudioFrame){
    const charged=energy(a.weapon??frame.weapon??'',frame.player)
    if(a.kind==='empty'){
      if(at<this.dryAfter)return
      this.dryAfter=at+.219
      this.audio.play(at,'latch',.314,charged?1.32:.98,.143,0,'hands')
      return
    }
    if(a.kind==='pickup'){
      this.audio.play(at,'seat',.31,1.12,-.19,0,'hands')
      this.audio.play(at+.061,'tag',.092,1.06,0,0,'feedback')
      return
    }
    this.audio.cancel(at)
    if(a.kind==='equip')this.audio.play(at,charged?'vent':'charge',.278,charged?1.24:1.04,.161,0,'hands',true)
  }

  /** Traced rounds emit impact and damage immediately before fire.
   * Preview the same beat for each confirmation in a batched frame. */
  private beat(now:number,e:BattleEvent){
    const delta=e.time-this.lastBeat
    return delta>=0&&delta<.178&&e.weapon===this.lastWeapon?
      clamp(this.lastFire+delta,now,now+.071):now
  }

  attack(now:number,e:BattleEvent,f:CombatAudioFrame,warning=false){
    const gun=report(e.weapon,f.player.ride,f.player.side)
    const charged=energy(e.weapon,f.player)
    const at=this.beat(now,e)
    const continued=e.weapon===this.lastWeapon&&e.time>=this.lastBeat&&e.time-this.lastBeat<.178
    this.lastBeat=e.time;this.lastWeapon=e.weapon;this.lastFire=at
    this.focus=at+.19
    // The secondary rail can fire while the main weapon is reloading.
    if(e.weapon!=='missile')this.audio.cancel(now)
    const n=gun.clips.length
    const slot=n>1?(this.lastSlot+1+Math.floor(this.rand()*(n-1)))%n:0
    this.lastSlot=slot
    this.warmth=continued&&charged?Math.min(1,this.warmth+.138):0
    const pitch=gun.pitch*(.956+.089*this.rand()+.046*this.warmth)
    const trim=warning&&e.weapon==='vulcan'?.712:1
    const level=trim*gun.level*(.96+.068*this.rand()-.048*this.warmth)
    let side=.038
    if(e.weapon==='flak'||e.weapon==='vulcan'||e.weapon==='missile'){
      // Twin barrels and wing rails alternate in the vehicle simulation.
      const p=f.player,a=p.aimHeading??p.heading
      side=clamp(((e.x-p.x)*Math.cos(a)+(e.z-p.z)*Math.sin(a))*.147,-.43,.43)
    }
    this.audio.play(at,gun.clips[slot],level,pitch,side,0,'hands')
    if(e.weapon==='cannon'&&inside(f)){
      this.audio.play(at+.054,'impact',.414,.772*pitch,-.116,2150,'near')
      this.audio.play(at+.175,'seat',.221,.776*pitch,.224,3430,'near')
    }
    if(charged)return
    if(e.weapon==='shotgun'||e.weapon==='marksman'){
      const pump=e.weapon==='shotgun'
      this.audio.play(at+(pump?.133:.254),pump?'pump':'rack',.403,.977+.069*this.rand(),.245,0,'hands',true)
    }
    if((e.weapon==='pistol'||e.weapon==='marksman'||e.weapon==='rifle'||e.weapon==='shotgun')&&at>=this.casingAfter){
      this.casingAfter=at+.246+.112*this.rand()
      const delay=e.weapon==='shotgun'?.591:.251
      this.audio.play(at+delay+.077*this.rand(),'casing',.061,.912+.206*this.rand(),.42+.32*this.rand())
    }
  }

  reload(at:number,e:BattleEvent,f:CombatAudioFrame) {
    this.audio.cancel(at)
    const duration=clamp(e.size||1.46,.42,4.7)
    if(e.weapon==='shotgun'&&!energy(e.weapon,f.player)){
      this.audio.play(at,'rack',.242,1.21,.163,0,'hands',true)
      const count=tube.rounds(duration)
      for(let i=1;i<=count;i++){
        const seat=at+tube.start+tube.cycle*i
        this.audio.play(seat-.054,'seat',.31,1.02+.09*this.rand(),-.19,0,'hands',true)
      }
      this.audio.play(at+duration-.141,'latch',.254,.96,.163,0,'hands',true)
    }else if(e.weapon==='cannon'||e.weapon==='flak'){
      const speed=e.weapon==='cannon'?.689:.865
      this.audio.play(at,'pump',.33,speed,.16,2870,'hands',true)
      this.audio.play(at+duration*.52,'seat',.31,speed,-.23,3330,'hands',true)
      this.audio.play(at+duration*.807,'charge',.36,speed,.097,3200,'hands',true)
      this.audio.play(at+duration*.838,'impact',.346,speed,-.094,1940,'hands',true)
    }else if(energy(e.weapon,f.player)){
      this.audio.play(at,'vent',.29,1.09,-.18,0,'hands',true)
      this.audio.play(at+duration*.48,'cell',.327,1.07,.2,0,'hands',true)
    }else{
      this.audio.play(at,'rack',.285,1.19,.176,0,'hands',true)
      this.audio.play(at+duration*.516,'seat',.343,.939,-.217,0,'hands',true)
      this.audio.play(at+duration*.812,'charge',.351,1.116,.152,0,'hands',true)
    }
  }

  /** Grazing a ridge damages the aircraft directly. Gunfire already has
   * a hit cue, and a destroyed airframe has its own explosion. */
  scrape(at:number,loss:number,alien:boolean){
    if(at<this.nextHurt||at<this.nextScrape)return
    this.nextScrape=at+.387
    this.focus=at+.25
    const force=sat(loss/209),side=.49*(this.rand()-.5)
    this.audio.play(at,this.audio.chassis?'hatch':'impact',.414+force*.374,.943-force*.278,side,1930,'seat')
    this.audio.play(at+.023,alien?'cell':'metal',.173+force*.23,alien?.809:.687,-side,3270,'seat')
  }

  feedback(at:number,e:BattleEvent,f:CombatAudioFrame,ear:Ear,score?:FrontScore|null,precision=false) {
    const allies=e.side===f.player.side
    if(e.kind==='relay'){
      const d=Math.max(1,travel(e,ear))
      if(d>288)return
      const {side}=spatial(e,ear,d)
      const level=(e.source===-1?.31:.21)*(1-ease((d-188)/100))/(1+(d/131)**1.35)
      this.audio.play(at+d/soundSpeed,allies?'take':'lose',level,allies?1.157:.91,side,2480,'feedback')
      return
    }
    if(score!==undefined&&(e.kind==='capture'||e.kind==='neutral'||e.kind==='victory')){
      // A post is lost the moment it becomes neutral. Do not ring a
      // second time when the other side subsequently finishes taking it.
      if(e.kind==='capture'&&allies)score?.sector(at,true)
      if(e.kind==='neutral'&&!allies)score?.sector(at,false)
      return
    }
    if(e.kind==='capture'||e.kind==='victory'){
      const end=e.kind==='victory'
      const sound=end?(allies?'win':'loss'):(allies?'take':'lose')
      this.audio.play(at,sound,end?.325:.216,1,0,0,'feedback')
      return
    }
    if(e.kind!=='kill'&&e.kind!=='hit')return
    const fatal=e.kind==='kill'
    if(e.target===-1){
      if(!fatal&&(at<this.nextHurt||f.player.hp<=0))return
      const origin=f.battle.units[e.source]??f.battle.extra.find(u=>u.id===e.source)
      const side=origin?spatial(origin,ear,Math.max(1,travel(origin,ear))).side*.61:0
      this.audio.play(at,'hurt',fatal?.584:.281+.214*sat(e.damage/51),fatal?.766:.953+.123*this.rand(),side,0,'feedback')
      this.nextHurt=at+.102
      this.focus=at+.256
    }else if(e.source===-1&&allies){
      const team=f.battle.units[e.target]?.side??f.battle.extra.find(u=>u.id===e.target)?.side
      if(team===f.player.side)return
      at=this.beat(at,e)
      // The short high click belongs to a confirmed critical, never to
      // a trace that stopped at a friendly helmet or an empty hull.
      if(precision&&at>=(fatal?this.nextDown:this.nextHit))
        this.audio.play(at+.031,'latch',.152,1.57,0,0,'feedback')
      if(fatal&&at>=this.nextDown){
        if(score)score.hit(at+.024,true)
        else this.audio.play(at+.024,'down',.234,.984,0,0,'feedback')
        this.nextDown=at+.17
      }else if(!fatal&&e.damage>0&&at>=this.nextHit){
        if(score)score.hit(at+.013,false)
        else this.audio.play(at+.013,'tag',.147,1.021+.083*this.rand(),0,0,'feedback')
        this.nextHit=at+.059
      }
    }
  }
}

interface Wave {
  event:BattleEvent
  weight:number
  distance:number
  delay:number
}

function incoming(e:BattleEvent,d:number,opposed:boolean) {
  if(e.kind==='fire')return opposed&&e.target===-1
  if(e.kind==='explosion')return d<Math.max(29,e.size*8)
  return opposed&&e.kind==='impact'&&d<5
}

/** A whole salvo can arrive in one picture. Prefer direct fire and
 * close detonations regardless of squad index in the event history. */
function priority(e:BattleEvent,d:number,opposed:boolean) {
  const close=1/(1+d/42)
  if(incoming(e,d,opposed))return (e.kind==='explosion'?5:4)+close
  if(e.kind==='explosion')return 1+close*(1+Math.min(1,e.size/5))
  if(e.kind==='fire')return 1+close*(opposed?1.072:1)
  return (e.kind==='reload'?.28:.49)+close
}
const strongest=(a:Wave,b:Wave)=>b.weight-a.weight||a.delay-b.delay||a.event.id-b.event.id

/** World events propagate from the actual source coordinates. No
 * continuous background gunfire when the island around the player is quiet. */
export class CombatMix {
  private audio:Arsenal
  private armour:Armour
  private hands:Hands
  private steps:Footsteps
  private misses:NearMiss
  private horizon:Horizon
  private returns:Reflections
  private open?:OpenAir
  private rand=random(72671)
  private queue:Wave[]=[]
  private arrived:Wave[]=[]
  private elapsed=-1
  private currentRide?:Ride
  private exterior:GainNode
  private currentWeapon?:string
  private alive=true
  private health=0
  private runway=false
  private recovery?:NonNullable<CombatAudioFrame['recovery']>['phase']
  private airAfter=0
  private nextImpact=0
  private nextBlast=0
  private nextClose=0
  private nextFar=0
  private first=true
  private history?:BattleEvent[]
  skyLevel=1
  get inCar(){return this.currentRide==='car'}
  get focus(){return this.hands.focus}

  constructor(private stage:Stage,private eventId=-1,private gliding=false,history?:AlarmHistory) {
    this.exterior=gain(stage.motor,1)
    this.audio=new Arsenal(stage,this.exterior)
    // Variation at the shoulder stays independent of the number of bots.
    this.hands=new Hands(this.audio,random(39763))
    this.armour=new Armour(stage,this.exterior)
    this.steps=new Footsteps(this.audio)
    this.misses=new NearMiss(this.audio)
    this.horizon=new Horizon(this.audio,history)
    this.returns=new Reflections(this.audio)
  }

  discontinuity(f:CombatAudioFrame) {
    const t=f.battle.time
    return this.elapsed>=0&&(this.history!==f.battle.events||t<this.elapsed||t-this.elapsed>.6)
  }

  private world(at:number,e:BattleEvent,d:number,f:CombatAudioFrame,ear:Ear,field?:Reflectors){
    const opposed=e.side!==f.player.side
    const lane:FieldLane=incoming(e,d,opposed)?'incoming':e.kind==='fire'&&d>112?'distant':'world'
    if(!this.audio.bank||!this.audio.available(lane)||lane==='distant'&&at<this.nextFar)return
    let level=0,pitch=.91+.18*this.rand(),clip:Clip
    if(e.kind==='fire'){
      const airPulse=e.weapon==='pulse'&&f.battle.extra.some(a=>a.airborne&&a.id===e.source)
      const g=airPulse?report('vulcan','fighter'):report(e.weapon,undefined,e.side)
      const i=Math.floor(this.rand()*g.clips.length)
      clip=g.clips[i]
      const danger=lane==='incoming'
      const reach=g.reach*(danger?1.21:1)
      // Lower new reports under a sustained barrage. Preserve their
      // direction and avoid compressing the player's own transients.
      const trim=danger?.641:opposed?.49:.366
      const body=g.reach>20?(danger?.198:.146)*ease((d-53)/117)/(1+d/442):0
      level=g.level*(1-.39*this.audio.pressure)*(trim/(1+(d/reach)**1.39)+body)
      if(at<this.hands.focus)level*=danger?.839:.706
      pitch*=g.pitch
    }else if(e.kind==='explosion'){
      if(at<(lane==='incoming'?this.nextClose:this.nextBlast))return
      const wave=blast(e.size,e.id%2)
      clip=wave.clip
      level=wave.level*(1/(1+(d/wave.reach)**1.5)+.124*ease((d-69)/168))
      pitch*=wave.pitch
    }else if(e.kind==='reload'){
      clip=energy(e.weapon)?'signal':'charge'
      if(e.weapon==='brute')pitch*=.727
      if(e.weapon==='drone')pitch*=1.24
      level=(clip==='signal'?.28:.244)/(1+(d/(clip==='signal'?13:7))**1.9)
    }else{
      if(at<this.nextImpact||d>54)return
      if(e.kind==='hit'||e.material==='unit')clip='impact'
      else if(e.material==='water')clip='water1'
      else if(e.material==='deck'||e.material==='building'||e.material==='rail'||e.material==='rock'||e.material==='wall')clip='metal'
      else clip='dirt'
      level=.342/(1+(d/12.4)**1.62)
    }
    if(level<.016)return
    const {side,behind}=spatial(e,ear,d)
    const shade=shadow(f,ear,e,d,field)
    const hz=692+8400*(1-.59*behind)*(1-.81*shade)/(1+(d/86)**1.36)
    const amount=level*(1-.64*shade)*(1-.174*behind)
    if(!this.audio.play(at,clip,amount,pitch,side,hz,lane))return
    if(lane==='distant')this.nextFar=at+.153
    if(e.kind==='explosion'&&level>.1){
      this.nextBlast=at+.052
      if(lane==='incoming')this.nextClose=this.nextBlast
      if(d<52&&e.size>=2.7)this.horizon.concussion(at)
    }
    if(e.kind==='hit'||e.kind==='impact')this.nextImpact=at+.036
  }

  private events(at:number,f:CombatAudioFrame,ear:Ear,field?:Reflectors,score?:FrontScore|null){
    const {events,time}=f.battle
    let first=events.length
    let weakest=-1
    while(first>0&&events[first-1].id>this.eventId)first--
    for(let i=first;i<events.length;i++){
      const e=events[i]
      this.eventId=e.id
      // Ignore history at a fresh spawn, after unmuting, or on resuming.
      if(time-e.time>(this.first?.061:.29))continue
      if(e.kind==='reinforce')this.horizon.arrival(e)
      if(e.source===-1&&(e.kind==='fire'||e.kind==='reload')){
        if(e.kind==='fire'){
          this.hands.attack(at,e,f,score?.warning(at))
          this.returns.fire(f,e,ear,field)
        }else this.hands.reload(at,e,f)
        continue
      }
      const following=events[i+1]
      const lethal=e.kind==='hit'&&following?.kind==='kill'&&following.source===e.source&&
        following.target===e.target&&following.time===e.time
      if(!lethal){
        const impact=events[i-(e.kind==='kill'?2:1)]
        const precision=e.source===-1&&f.player.ride==='foot'&&impact?.kind==='impact'&&impact.size>1.2&&
          impact.source===-1&&impact.target===e.target&&impact.time===e.time
        this.hands.feedback(at,e,f,ear,score,precision)
      }
      if(e.kind!=='fire'&&e.kind!=='reload'&&e.kind!=='hit'&&e.kind!=='impact'&&e.kind!=='explosion')continue
      if(e.target===-1&&(e.kind==='hit'||e.kind==='impact'))continue
      const limit=e.kind==='explosion'?Math.min(725,116+e.size*131):e.kind==='fire'?455:e.kind==='reload'?44:57
      const d=Math.max(1,travel(e,ear))
      if((e.kind==='fire'||e.kind==='explosion')&&this.horizon.collect(e,d))continue
      if(d>=limit)continue
      const weight=priority(e,d,e.side!==f.player.side)
      if(this.queue.length<72){
        this.queue.push({event:e,weight,distance:d,delay:0})
      }else{
        if(weakest<0){
          weakest=0
          for(let j=1;j<this.queue.length;j++)
            if(this.queue[j].weight<this.queue[weakest].weight)weakest=j
        }
        const old=this.queue[weakest]
        if(weight<=old.weight)continue
        old.event=e;old.weight=weight
        weakest=-1
      }
    }
    let keep=0
    for(const wave of this.queue){
      const e=wave.event
      if(time-e.time>2.86)continue
      const d=Math.max(1,travel(e,ear)),delay=e.time+d/soundSpeed-time
      if(delay>.019)this.queue[keep++]=wave
      else if(delay>-.172){
        wave.delay=delay;wave.distance=d
        this.arrived.push(wave)
      }
    }
    this.queue.length=keep
    // The audio clock retains the precise propagation delay. Ranking
    // only decides which simultaneous requests share the available voices.
    if(this.arrived.length>1)this.arrived.sort(strongest)
    for(const wave of this.arrived)
      this.world(at+Math.max(0,wave.delay),wave.event,wave.distance,f,ear,field)
    this.arrived.length=0
    this.first=false
  }

  frame(at:number,f:CombatAudioFrame,front?:AudioBuffer,banks?:Banks,wing?:AudioBuffer,street?:Street,
      field?:Reflectors,score?:FrontScore|null,speaking=false) {
    const ear=listener(f), dt=this.elapsed<0?0:f.battle.time-this.elapsed
    this.audio.bank=front
    this.audio.chassis=banks?.[0]
    this.audio.advance(at)
    const drop=f.cargo
    if(drop?.resolved&&this.elapsed>=0&&this.elapsed<drop.eta&&f.battle.time>=drop.eta){
      const d=Math.max(1,travel(drop,ear)),side=spatial(drop,ear,d).side
      const t=at+d/soundSpeed,choir=drop.side==='alien'
      const vol=.82/(1+(d/37)**1.56)
      if(drop.landed){
        this.audio.play(t,'land',vol,.56,side,2780,'near')
        this.audio.play(t+.026,choir?'cell':'metal',vol*.76,choir?.82:.61,side,4370,'near')
        this.audio.play(t+.112,choir?'echo':'pump',vol*.55,.72,side,3310,'near')
      }
      this.audio.play(t+.236,choir?'charge':'vent',.53*vol,choir?.84:.68,side,2400,'near')
    }
    const ride=f.player.ride??'foot',alive=f.player.hp>0
    const changed=ride!==this.currentRide, died=!alive&&this.alive, glide=gliding(f)
    if(changed||died||this.currentWeapon!==f.weapon)this.audio.cancel(at)
    if(changed||died||this.gliding&&!glide)this.audio.cancel(at,'seat')
    if(glide&&!this.gliding)canopy(this.audio,at,this.currentRide==='jet'||this.currentRide==='fighter')
    else if(changed&&this.currentRide&&alive&&this.alive&&dt>0&&dt<.26)
      seatChange(this.audio,at,this.currentRide,ride)
    const recovery=alive&&(ride==='jet'||ride==='fighter')?f.recovery:undefined
    if(recovery&&this.recovery&&this.recovery!==recovery.phase&&!changed)
      recoveryCue(this.audio,at,recovery,this.recovery)
    this.recovery=recovery?.phase
    if(this.runway&&ride==='jet'&&alive&&f.player.airborne)retract(this.audio,at)
    this.runway=ride==='jet'&&alive&&!!f.rolling&&!f.player.airborne
    this.gliding=glide
    this.currentRide=ride
    this.currentWeapon=f.weapon
    this.alive=alive
    // Keep the gun mount and warning receiver on the player's side
    // of the armour. Exterior fire and engines follow the same shelter.
    const closed=inside(f)
    move(this.exterior.gain,closed?(ride==='car'?.794:ride==='tank'?.576:.653):1,at,.062)
    let room=Number(f.town??0)
    if(!this.inCar||!f.car){
      room=street?.read(ear,ear.heading)??room
      this.stage.view(at,closed?'cockpit':'chase',room,street?.side)
      if(banks&&!this.open)this.open=new OpenAir(banks,this.stage.world,at)
      if(at>=this.airAfter){
        this.open?.frame(at,f,ear,street?.windbreak??0)
        this.airAfter=at+.049
      }
    }else if(this.open){
      this.open.clear(at)
      this.open=undefined
    }
    if(f.actions)for(const a of f.actions)if(a.kind!=='cancel')this.hands.action(at,a,f)
    score?.alerts(at,alive&&!!f.locked,alive&&!!f.danger,alive&&!!f.pullUp&&(ride==='jet'||ride==='fighter'))
    this.events(at,f,ear,field,score)
    const loss=this.health-f.player.hp
    if(!changed&&alive&&(ride==='jet'||ride==='fighter')&&loss>=30&&dt>0&&dt<.2)
      this.hands.scrape(at,loss,ride==='fighter')
    this.health=f.player.hp
    this.returns.update(at,f,ear)
    const above=f.player.airborne||ride==='jet'||ride==='fighter'
    score?.objective(at,alive?f.order:undefined,alive&&!above?f.objective:undefined)
    score?.latePush(at,alive?f.battle.score:undefined,at<this.hands.focus)
    if(f.actions?.some(a=>a.kind==='cancel'))this.audio.cancel(at)
    this.misses.frame(at,f,ear)
    this.steps.frame(at,f,ear,dt,field)
    this.armour.frame(at,f,ear,front,wing,field)
    const priority=speaking||at<this.hands.focus||at<this.misses.focus||!!score?.warning(at)||!!f.danger
    this.horizon.frame(at,f,ear,priority,field)
    // A sheltered rear station and a forward position may have just
    // as many aircraft overhead. Keep their engines below ground calls.
    const flying=glide||ride==='jet'||ride==='fighter'
    this.skyLevel=flying?1:(.46+.33*this.horizon.front)*(1-.31*sat(room))*(priority?.64:1)
    this.elapsed=f.battle.time
    this.history=f.battle.events
    return ear
  }

  clear(at:number){
    this.open?.clear(at)
    this.armour.clear(at)
    this.horizon.clear(at)
    this.audio.cancel(at,'all')
    this.queue.length=0
  }
}
