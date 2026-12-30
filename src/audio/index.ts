import type { Side } from '../front/battleTypes'
import type { FrontCue, FrontPhase, FrontScore } from './score'
import type { CombatAudioFrame } from '../front/combatAudio'
import type { CombatMix } from './combat'
import type { AlarmHistory } from './alarms'
import { IslandRadio } from './radio'
import { Quays, type TownSurvey } from './harbour'
import { Intercom, loadPace, type PacePhrase } from './intercom'
import { tap, type ReplayAudio } from './recording'
import type { Car } from '../drive/physics'
import type { FlightFrame } from '../render/makoFrame'
import { FlightMix, loadFlight } from './flight'
import { isEclipse,prepareEclipse } from './eclipse'
import { ease, sat } from '../math'
import { Stage, decode, loadFiles, loadMono, playCue, type Banks, type FileRequests, type Files, type Cue } from './voices'
import { DrivingMix, type Listening } from './driving'
import { micHeading, trackLevel, type CameraEar } from './trackside'
import { Roadside, type RoadSurvey } from './roadside'
import type { Reflectors } from './street'
import { loadVenues, nearVenue, VenueMix } from './venues'

export type { Cue, Listening, FrontPhase, FrontCue }
export type { RoadSurvey }

// The 48 kHz banks take 71 MB decoded and 11 MB compressed. Only
// prepare them early on a visible desktop reporting enough memory.
function canWarm() {
  if (typeof AudioContext === 'undefined' || typeof document === 'undefined' || document.hidden) return false
  const device = navigator as Navigator & {
    deviceMemory?: number, connection?: { saveData?: boolean }, userAgentData?: { mobile?: boolean }
  }
  return !device.connection?.saveData && (device.deviceMemory ?? 0) > 4 &&
    !device.userAgentData?.mobile && !device.maxTouchPoints && !matchMedia('(pointer:coarse)').matches
}

// Session has already advanced next on a valid timing-beam crossing.
// A provisional turn, a missed gate or a recovery never plays this cue.
function gateMark(race: Listening['race']) {
  if (!race?.split) return
  const { next, way } = race.player
  if (way !== 'gravel' && way !== 'tarmac') return
  if (next === race.split.first + 1) return way
  if (next === race.split.shared + 1) return 'shared'
}

/**
 * Create once. preload() needs no gesture. Call resume() synchronously inside
 * a click, keydown or touch handler. The engine is silent until the first update.
 */
export class GameAudio {
  readonly radio=new IslandRadio()
  private ctx?: AudioContext
  private files?: FileRequests
  private building?: Promise<void>
  private warmed?: Banks
  private stage?: Stage
  private mix?: DrivingMix
  private finishSound?: GainNode
  private venues?: VenueMix
  private quays?: Quays
  private venuesAfter = 0
  private wing?: FlightMix
  private field?: Reflectors
  private score?: FrontScore
  private scorePhase:FrontPhase='off'
  private scoreSide:Side='human'
  private scoreEnabled=true
  private fetchingScore?:Promise<void>
  private retryScore=0
  private combatMix?: CombatMix
  private canopyOpen = false
  private combatCode?: typeof import('./combat')
  private combatBank?: AudioBuffer
  private fetchingCombat?: Promise<void>
  private retryCombat = 0
  private spent = new WeakMap<CombatAudioFrame['battle']['events'], number>()
  private alarms:AlarmHistory=new WeakMap()
  private flightTrim = 1
  private flightRate = 1
  private wingCut = false
  private podium = false
  private lastCut = -Infinity
  private scrubUntil = -Infinity
  private fetchingWing?: Promise<void>
  private retryWing = 0
  private squad?: Intercom
  private fetchingSquad?: Promise<void>
  private retrySquad=0
  private intercom?: Intercom
  private fetchingPace?: Promise<void>
  private retryPace = 0
  private readonly roadside = new Roadside()
  private paused = false
  private muted = false
  private volume = 1
  private closed = false
  private recording?: ReplayAudio

  /** A player-initiated local clip, using only the game's own stereo bus. */
  capture(): ReplayAudio | undefined {
    if (!this.ctx || !this.stage || this.closed || this.muted || !this.volume || this.recording) return
    return this.recording = tap(this.ctx, this.stage.output, () => { this.recording = undefined })
  }
  private warning = false

  private failed(error: unknown) {
    if (!this.closed && !this.warning) {
      this.warning = true
      console.warn('Driving audio unavailable', error)
    }
  }

  private fetch() {
    return loadFiles(this.files ??= {}).catch(error => {
      this.failed(error)
      return undefined
    })
  }

  async preload(): Promise<void> {
    if (this.closed || this.muted || !this.volume || this.ctx || this.building) return
    const files = await this.fetch()
    if (!files || this.ctx || this.closed || this.muted || !this.volume || !canWarm()) return
    // Decode at the real output rate while scenery loads. Keep the device
    // suspended and leave the graph, radio and unlock for a user gesture.
    let ctx: AudioContext | undefined
    try {
      ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' })
      await ctx.suspend()
      if (!this.closed && !this.stage && !this.muted && this.volume && !document.hidden &&
          ctx.state === 'suspended' && ctx.sampleRate <= 48000) await this.build(ctx, files)
    } catch {
      // A browser may require the gesture even to create a context.
      // Let resume() retry normally if this optional preparation failed.
    } finally {
      if (ctx && this.ctx === ctx && !this.stage && !this.warmed) {
        this.ctx = undefined
        void ctx.close().catch(() => undefined)
      }
    }
  }

  private requestFlight(ctx: AudioContext, stage: Stage, backoff: number) {
    return this.fetchingWing ??= loadFlight(ctx).then(bank => {
      if (this.closed) return
      // The grid's opening may still be travelling to the driver.
      if (this.wing) this.wing.bank = bank
      else this.wing = new FlightMix(stage, bank)
    }).catch(() => {
      this.retryWing = ctx.currentTime + backoff
    }).finally(() => { this.fetchingWing = undefined })
  }

  /** Briefings can warm the bank while the world is paused. The Eclipse
   * has its own three accents even if a prior drive loaded the aircraft. */
  preloadFlight(showcase = false) {
    if (this.closed || this.muted || !this.volume || !this.ctx || !this.stage) return
    const aircraft = this.wing?.bank ? undefined : this.requestFlight(this.ctx, this.stage, 0)
    if (!showcase) return aircraft
    return Promise.all([aircraft, prepareEclipse(this.ctx)]).then(() => {})
  }

  /** The briefing, map and results can play on a paused menu. In the
   * field only objectives and the late push have music. Tactical cues
   * stay available with score disabled. Pass off on leaving the campaign. */
  frontScore(phase:FrontPhase,side:Side,enabled=true) {
    this.scorePhase=phase
    this.scoreSide=side
    this.scoreEnabled=enabled
    return this.syncScore()
  }

  private syncScore() {
    const {ctx,stage}=this
    if(this.closed||!ctx||!stage)return
    if(this.muted||!this.volume||this.scorePhase==='off'){
      this.score?.set('off',this.scoreSide,false)
      return
    }
    if(this.score){
      this.score.set(this.scorePhase,this.scoreSide,this.scoreEnabled)
      return
    }
    if(ctx.currentTime<this.retryScore)return
    return this.fetchingScore??=import('./score').then(({FrontScore})=>{
      if(this.closed)return
      this.score=new FrontScore(stage)
      this.syncScore()
    }).catch(()=>{this.retryScore=ctx.currentTime+10}).finally(()=>{this.fetchingScore=undefined})
  }

  frontCue(cue:FrontCue) {
    if(!this.closed&&!this.muted&&this.volume&&this.ctx?.state==='running')this.score?.cue(cue)
  }

  /** The optional battle code and effects stay off the racing load path.
   * Warm on the briefing screen after the same gesture as resume(). */
  preloadCombat() {
    const {ctx,stage}=this
    if(this.closed||this.muted||!this.volume||!ctx||!stage||this.combatBank||ctx.currentTime<this.retryCombat)return
    if(this.fetchingCombat)return this.fetchingCombat
    const front=import('./combat').then(module=>{
      if(this.closed)return
      this.combatCode=module
      return module.loadCombat(ctx)
    }).then(bank=>{
      if(!this.closed)this.combatBank=bank
    }).catch(()=>{this.retryCombat=ctx.currentTime+20})
    return this.fetchingCombat=Promise.all([front,this.preloadFlight()]).then(()=>{}).finally(()=>{
      this.fetchingCombat=undefined
    })
  }

  /** One complete simulation frame. Gameplay owns all clocks and actions.
   * Pass null when leaving the sandbox. Never call update or flight twice. */
  combat(frame:CombatAudioFrame|null) {
    if(!frame){
      this.canopyOpen=false
      if(this.combatMix)this.clear()
      return
    }
    // Pausing, muting or hiding the tab rebuilds the mixer. An already
    // deployed parachute should resume its wind without another opening.
    const open=this.canopyOpen
    this.canopyOpen=!!frame.gliding
    const events=frame.battle.events
    const latest=events.at(-1)?.id??-1
    const previous=this.spent.get(events)??-1
    if(latest!==previous)this.spent.set(events,latest)
    const {ctx,stage}=this
    if(!stage||ctx?.state!=='running'||this.closed||this.muted||this.paused||!this.volume)return
    if(!this.combatBank)void this.preloadCombat()
    if(!this.combatCode)return
    if(!this.combatMix||this.combatMix.discontinuity(frame)){
      this.clear()
      this.combatMix=new this.combatCode.CombatMix(stage,latest<previous?-1:previous,open,this.alarms)
    }
    const now=ctx.currentTime,score=this.combatMix
    const car=frame.player.ride==='car'?frame.car:undefined
    if(car)this.update(car,frame.cars,frame)
    else if(score.inCar){
      this.mix?.clear(now)
      this.venues?.clear(now)
    }
    const ear=score.frame(now,frame,this.combatBank,this.mix?.banks,this.wing?.bank,this.roadside.street,this.field,
      this.scorePhase==='off'&&!this.score?undefined:this.score??null,this.squad?.speaking)
    if(!car){
      this.radio.mix(0,now<score.focus?1:0,now<score.focus)
      if(this.quays&&this.mix)this.quays.frame(now,stage.world,this.mix.banks,ear,frame)
    }
    this.flight(frame.air,ear,ear.heading,stage.cockpit)
  }

  /** Island War owns the script and the timing. Only fetch the spoken
   * bank for a player who has voice selected in this mode. */
  preloadSquad(end:number){
    const {ctx,stage}=this
    if(this.closed||this.muted||!this.volume||!ctx||!stage||this.squad||ctx.currentTime<this.retrySquad)return
    return this.fetchingSquad??=loadMono(ctx,'dispatch',end).then(bank=>{
      if(!this.closed)this.squad=new Intercom(stage,bank)
    }).catch(()=>{this.retrySquad=ctx.currentTime+25}).finally(()=>{this.fetchingSquad=undefined})
  }
  squadCall(offset:number,seconds:number,interrupt=false){
    if(this.muted||!this.volume||this.ctx?.state!=='running'||this.closed||!this.squad)return false
    if(interrupt)this.squad.clear()
    return this.squad.broadcast(offset,seconds)
  }
  stopSquad(){this.squad?.clear()}

  /** Opt-in, e.g. while reading a race brief. A missed call is never
   * queued to play after a late download, unmute or resume. */
  preloadPace() {
    const {ctx,stage}=this
    if (this.closed || this.muted || !this.volume || !ctx || !stage || this.intercom || ctx.currentTime<this.retryPace) return
    return this.fetchingPace ??= loadPace(ctx).then(bank=>{
      if(!this.closed)this.intercom=new Intercom(stage,bank)
    }).catch(()=>{
      this.retryPace=ctx.currentTime+10
    }).finally(()=>{this.fetchingPace=undefined})
  }

  pace(phrase:PacePhrase, next?:PacePhrase, level=2) {
    if (this.paused || this.muted || !this.volume || this.ctx?.state !== 'running' || this.closed) return false
    if (this.intercom) return this.intercom.speak(phrase,next,level)
    if (level>0 && level<=3) void this.preloadPace()
    return false
  }

  stopPace() {
    this.intercom?.clear()
  }

  private build(ctx: AudioContext, files?: Files) {
    return this.building ??= this.prepare(ctx, files).finally(() => { this.building = undefined })
  }

  private async prepare(ctx: AudioContext, files?: Files) {
    files ??= await this.fetch()
    if (!files || this.closed) return
    this.files = undefined
    const bank = await decode(ctx, files)
    if (this.closed) return
    if (this.stage) this.mix = new DrivingMix(this.stage, bank, this.roadside)
    else this.warmed = bank
  }

  async resume(): Promise<void> {
    if (this.closed || typeof AudioContext === 'undefined') return
    try {
      const warming = this.ctx && !this.stage
      const ctx = this.ctx ??= new AudioContext({ latencyHint: 'interactive' })
      // Resume synchronously on the gesture, even if a pending suspend()
      // still reports 'running'. Web Audio queues the two calls in order.
      const unlocked = warming || ctx.state !== 'running' ? ctx.resume() : undefined
      const stage = this.stage ??= new Stage(ctx, this.muted ? 0 : this.volume, this.paused)
      this.radio.attach(ctx,stage.music)
      this.syncScore()
      if (!this.mix && !this.muted && this.volume) {
        if (this.warmed) {
          this.mix = new DrivingMix(stage, this.warmed, this.roadside)
          this.warmed = undefined
        } else this.build(ctx)
      }
      await Promise.all([unlocked, this.building])
    } catch (error) {
      this.failed(error)
    }
  }

  setMuted(muted: boolean) {
    if (this.muted === muted) return
    this.muted = muted
    this.stage?.volume(muted ? 0 : this.volume)
    this.syncScore()
    if (muted) this.clear()
    else if (this.volume && this.stage && !this.mix) void this.resume()
  }

  /** Optional, once the scene has placed its signs, reflectors and walls. */
  setRoadside(survey: RoadSurvey, obstacles?: Reflectors) {
    this.roadside.set(survey,obstacles)
    this.field=obstacles
  }

  /** Use the same moorings and cutter route as the scene. */
  setHarbours(towns:TownSurvey, obstacles:Reflectors) {
    if (this.ctx) this.quays?.clear(this.ctx.currentTime)
    this.quays=new Quays(towns,obstacles)
  }

  setVolume(level: number) {
    if (!Number.isFinite(level) || this.volume === sat(level)) return
    this.volume = sat(level)
    if (!this.muted) this.stage?.volume(this.volume)
    this.syncScore()
    if (!this.volume) this.clear()
    else if (!this.muted && this.stage && !this.mix && !this.building) void this.resume()
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return
    this.paused = paused
    this.stage?.pause(paused)
    if (paused) this.clear(true)
    else this.stopFinish()
  }

  cue(type: Cue, race?: Listening['race']) {
    if (type === 'return') this.clear()
    if (this.closed || this.muted || !this.volume || !this.stage) return
    const mark = type === 'gate' ? gateMark(race) : undefined
    playCue(this.stage.ui, this.mix?.banks, type, this.stage.ui.context.currentTime, mark)
  }

  update(player: Car, others: readonly Car[] = [], options: Listening = {}) {
    if (this.paused || this.muted || !this.volume || this.ctx?.state !== 'running' || this.closed) return
    this.podium=this.wingCut=false
    this.flightRate = this.flightTrim = 1
    this.lastCut = this.scrubUntil = -Infinity
    const now=this.ctx.currentTime
    this.mix?.frame(now, player, others, options)
    this.radio.mix(player.brake,Math.abs(player.slip)+player.skid,player.shiftTime>0)
    if(this.quays&&this.stage&&this.mix)this.quays.frame(now,this.stage.world,this.mix.banks,player,options,this.venues)
    if(this.venues)this.venues.frame(now,player,options)
    else if(this.stage && this.mix?.banks[2] && now>=this.venuesAfter){
      // The decoded rain bank confirms Opus support. Leave distant
      // island effects on disk until a race or a nearby town needs them.
      if((options.race?.event.field??0)<2 && !nearVenue(player)){
        this.venuesAfter=now+.8
        return
      }
      this.venuesAfter=Infinity
      const ctx=this.ctx, stage=this.stage
      void loadVenues(ctx).then(bank=>{
        if(!this.closed)this.venues=new VenueMix(stage,bank)
      }).catch(()=>{this.venuesAfter=ctx.currentTime+60})
    }
  }

  /** Supply a world-space camera measured in race seconds. On a seek,
   * start a fresh sound field instead of replaying intervening events. */
  replay(player: Car, others: readonly Car[], ear: CameraEar, rate: number, cut: boolean, airborne = false) {
    if (this.paused || this.muted || !this.volume || this.ctx?.state !== 'running' || this.closed) return
    this.stopPace()
    this.podium=false
    const now=this.ctx.currentTime
    if (this.quays?.busy) this.quays.clear(now)
    if (this.venues?.busy) this.venues.clear(now)
    if (cut) {
      // Repeated seeks from dragging a playhead should never instantiate
      // dozens of fresh buffer readers every frame. Resume on settling.
      if (now-this.lastCut < .085) this.scrubUntil=now+.06
      this.lastCut=now
    }
    if (now < this.scrubUntil || !(rate > 0)) {
      this.mix?.clear(now)
      this.wing?.clear(now)
      this.flightTrim=0
      return
    }
    // Keep sound already in the air as the camera cuts to a new angle.
    // FlightMix itself detects a jump or reversal of the recording clock.
    this.flightRate=rate
    this.wingCut=airborne&&cut
    const distance=Math.hypot(player.x-ear.x,player.y-ear.y,player.z-ear.z)
    this.flightTrim=airborne?.82:Math.min(.82,.22+.71*trackLevel(distance,true))
    this.mix?.replay(now,player,others,ear,rate,cut)
  }

  /** After update() or replay(), or alone for the first three seconds of
   * the exhibition podium. Ordinary flights load the bank on demand. */
  flight(air: FlightFrame | null | undefined, listener: CameraEar, heading: number, cockpit: boolean, podiumAge?: number) {
    const ctx = this.ctx, stage = this.stage
    if (this.closed || !ctx || !stage || ctx.state !== 'running' || this.paused || this.muted || !this.volume || !this.flightTrim) return
    let trim=this.flightTrim
    if (podiumAge!==undefined) {
      // The car has finished. Release its engine and let the flypast
      // play behind the result cue, fading into the regular menu mix.
      if (!this.podium) {
        this.mix?.clear(ctx.currentTime)
        this.venues?.clear(ctx.currentTime)
        this.podium=true
      }
      // The fixed finish mic hears the crossing about two seconds into
      // the shot, just before the last second of exhaust dies away.
      const fade=1-ease(podiumAge-2)
      trim=fade*fade
    }
    if (!air || !trim) { this.wing?.clear(ctx.currentTime); return }
    // A cold start or late unmute can expose a one-frame visual event
    // before the aircraft request resolves. Keep it on the same clock.
    if (!this.wing && air.mode === 2 && air.cues.some(cue => isEclipse(cue.kind))) {
      this.wing = new FlightMix(stage)
    }
    if (this.wing) {
      if (this.wingCut && air.route && !listener.tripod && podiumAge===undefined) {
        // The airborne camera zeroes velocity for one frame on a cut.
        // Borrow its subject's motion until the new shot can measure it.
        const {vx,vy,vz}=air.aircraft[0]
        listener={...listener,vx,vy,vz}
      }
      this.wing.frame(ctx.currentTime, air, listener, micHeading(listener,heading), cockpit || !!listener.cockpit,
        trim*(this.combatMix?.skyLevel??1),this.flightRate,!!this.combatMix)
    }
    if (!this.wing?.bank && podiumAge===undefined && air.mode && !this.fetchingWing && ctx.currentTime >= this.retryWing) {
      void this.requestFlight(ctx, stage, 30)
    }
  }

  private stopFinish() {
    const sound = this.finishSound
    if (!sound) return
    const now = sound.context.currentTime
    sound.gain.cancelScheduledValues(now)
    sound.gain.setTargetAtTime(0, now, .006)
    this.finishSound = undefined
  }

  private clear(pausing = false) {
    this.stopPace()
    this.stopSquad()
    this.stopFinish()
    this.podium=this.wingCut=false
    this.flightRate = this.flightTrim = 1
    this.lastCut = this.scrubUntil = -Infinity
    if (!this.ctx) return
    this.score?.clearField(this.ctx.currentTime)
    if(this.combatMix){
      this.combatMix.clear(this.ctx.currentTime)
      this.combatMix=undefined
      this.radio.mix(0,0,false)
    }
    this.finishSound = this.mix?.clear(this.ctx.currentTime, pausing)
    this.quays?.clear(this.ctx.currentTime)
    this.venues?.clear(this.ctx.currentTime)
    this.wing?.clear(this.ctx.currentTime)
  }

  dispose() {
    if (this.closed) return
    this.recording?.stop()
    this.closed = true
    this.radio.dispose()
    this.score?.dispose()
    this.score=undefined
    if (this.ctx) {
      this.clear()
      void this.ctx.close().catch(() => undefined)
    }
    this.combatBank = this.combatCode = this.field = undefined
    this.quays = this.intercom = this.squad = undefined
    this.stage = this.mix = this.venues = this.wing = this.ctx = this.files = this.warmed = undefined
  }
}
