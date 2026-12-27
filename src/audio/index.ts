import type { Car } from '../drive/physics'
import { sat } from '../math'
import { Stage, decode, loadFiles, playCue, type Files, type Cue } from './voices'
import { DrivingMix, type Listening } from './driving'
import { Roadside, type RoadSurvey } from './roadside'

export type { Cue, Listening }
export type { RoadSurvey }

/**
 * Create once. preload() needs no gesture. Call resume() synchronously inside
 * a click, keydown or touch handler. The engine is silent until the first update.
 */
export class GameAudio {
  private ctx?: AudioContext
  private files?: Promise<Files | undefined>
  private building?: Promise<void>
  private stage?: Stage
  private mix?: DrivingMix
  private readonly roadside = new Roadside()
  private paused = false
  private muted = false
  private volume = 1
  private closed = false
  private warning = false

  private failed(error: unknown) {
    if (!this.closed && !this.warning) {
      this.warning = true
      console.warn('Driving audio unavailable', error)
    }
  }

  private fetch() {
    return this.files ??= loadFiles().catch(error => {
      this.failed(error)
      this.files = undefined
      return undefined
    })
  }

  async preload(): Promise<void> {
    if (!this.closed && !this.mix && !this.building) await this.fetch()
  }

  private async prepare(ctx: AudioContext, stage: Stage) {
    const files = await this.fetch()
    this.files = undefined
    if (!files || this.closed) return
    const bank = await decode(ctx, files)
    if (!this.closed) this.mix = new DrivingMix(stage, bank, this.roadside)
  }

  async resume(): Promise<void> {
    if (this.closed || typeof AudioContext === 'undefined') return
    try {
      const ctx = this.ctx ??= new AudioContext({ latencyHint: 'interactive' })
      // Do this before the first await: browsers consume the activation on this task.
      const unlocked = ctx.state === 'running' ? undefined : ctx.resume()
      const stage = this.stage ??= new Stage(ctx, this.muted ? 0 : this.volume, this.paused)
      if (!this.mix) {
        this.building ??= this.prepare(ctx, stage).finally(() => { this.building = undefined })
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
    if (muted && this.ctx) this.mix?.clear(this.ctx.currentTime)
  }

  /** Optional, once after the scene has positioned its signs and reflectors. */
  setRoadside(survey: RoadSurvey) {
    this.roadside.set(survey)
  }

  setVolume(level: number) {
    if (!Number.isFinite(level) || this.volume === sat(level)) return
    this.volume = sat(level)
    if (!this.muted) this.stage?.volume(this.volume)
    if (!this.volume && this.ctx) this.mix?.clear(this.ctx.currentTime)
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return
    this.paused = paused
    this.stage?.pause(paused)
    if (paused && this.ctx) this.mix?.clear(this.ctx.currentTime)
  }

  cue(type: Cue) {
    if (type === 'return' && this.ctx) this.mix?.clear(this.ctx.currentTime)
    if (this.closed || this.muted || !this.volume || !this.stage) return
    playCue(this.stage.ui, this.mix?.banks, type, this.stage.ui.context.currentTime)
  }

  update(player: Car, others: readonly Car[] = [], options: Listening = {}) {
    if (this.paused || this.muted || !this.volume || this.ctx?.state !== 'running' || this.closed) return
    this.mix?.frame(this.ctx.currentTime, player, others, options)
  }

  dispose() {
    if (this.closed) return
    this.closed = true
    if (this.ctx) {
      this.mix?.clear(this.ctx.currentTime)
      void this.ctx.close().catch(() => undefined)
    }
    this.stage = this.mix = this.ctx = this.files = undefined
  }
}
