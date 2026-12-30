import type { Airspace } from '../race/airspace'
import type { Car } from '../drive/physics'
import type { Recovery } from './recovery'
import type { Delivery } from './delivery'
import type { Island } from '../world/terrain'
import type { Listening } from '../audio/driving'
import type { BattlePlayer, BattlePoint, BattleView } from './battleTypes'

/** One local action that did not already enter the battle event history.
 * Pass each once. Gun names match the battle's weapon strings. */
export interface CombatAction {
  kind: 'empty' | 'equip' | 'pickup' | 'cancel'
  weapon?: string
}

/** A read-only view for GameAudio.combat(frame) once per live frame.
 * Use .combat(null) on leaving. Pause, mute and radio stay on GameAudio.
 * No object needs to persist except the simulation's own battle view. */
export interface CombatAudioFrame extends Listening {
  battle: Pick<BattleView,'time'|'units'|'shots'|'events'|'extra'|'mounted'> &
    Partial<Pick<BattleView,'score'|'points'|'offensive'>>
  player: BattlePlayer
  island: Pick<Island,'height'|'surface'> & Partial<Pick<Island,'land'>>
  /** Selected weapon, including mounted guns. */
  weapon?: string
  /** Engine power from 0 to 1. Speed supplies a fallback. */
  power?: number
  /** Omit the player vehicle from other spatial emitters by this id. */
  rideId?: number
  /** Reuse the flight mixer. Airborne extras are then skipped. */
  air?: Airspace
  /** Positions of the supply ships and the local delivery's touchdown. */
  shuttles?: readonly {x:number,y:number,z:number,side:'human'|'alien',id:number,thrust:number}[]
  cargo?: Delivery
  /** Use the game's existing car mixer only while driving a road car. */
  car?: Car
  cars?: readonly Car[]
  /** Under a deployed parachute. A normal foot jump never opens it. */
  gliding?: boolean
  /** Open water, distinct from walking on a wet beach. */
  swimming?: boolean
  /** Low-clearance cue from the flight director. */
  pullUp?: boolean
  /** Cockpit or turret view. Falls back to the existing view name. */
  interior?: boolean
  /** The scripted runway or deck launch, including the initial climb. */
  rolling?: boolean
  recovery?: Pick<Recovery,'phase'|'site'>
  /** Continuous HUD states. The audio clock decides when to sound them. */
  locked?: boolean
  danger?: boolean
  /** Campaign order ID and the objective currently underfoot. */
  order?: number
  objective?: BattlePoint
  /** Only events absent from battle.events, such as a dry trigger. */
  actions?: readonly CombatAction[]
}
