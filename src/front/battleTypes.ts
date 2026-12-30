import type {XYZ} from '../math'

/** SI units. Heading is clockwise from -Z, pitch up. Ground roots are at
 * the feet or track contact. All stamps are Battle.time seconds. */
export type Side='human'|'alien'
export type FootKind='rifle'|'heavy'|'drone'|'hunter'|'brute'
export type VehicleKind='tank'|'aa'|'skimmer'
export type UnitKind=FootKind|VehicleKind
export type Ride='foot'|'car'|VehicleKind|'jet'|'fighter'
export type Order='guard'|'advance'|'patrol'|'assist'|'reserve'
export type UnitState='moving'|'aiming'|'cover'|'reload'|'idle'|'dead'|'mounted'|'parked'|'aboard'
export interface BattlePose extends XYZ {heading:number}
export interface BattlePlayer extends BattlePose {
  side:Side
  /** Read and written by Battle.update. hp <= 0 disables the player. */
  hp:number
  ride?:Ride
  pitch?:number;roll?:number;vx?:number;vy?:number;vz?:number
  aimHeading?:number;aimPitch?:number;crouch?:number
  readonly eyeHeight?:number
  airborne?:boolean;invulnerable?:boolean
}
export interface BattleUnit extends BattlePose {
  /** Stable array index. -1 is the player, -2 means no actor. */
  id:number;epoch:number;side:Side;kind:UnitKind;squad:number
  vehicle:boolean;state:UnitState;hp:number;maxHp:number
  pitch:number;roll:number;vx:number;vy:number;vz:number
  /** Absolute world angles, independent of body heading. */
  aimHeading:number;aimPitch:number
  /** Continuous 0 upright to 1 crouched. Gait is accumulated metres. */
  crouch:number;gait:number
  /** Inactive timestamps start negative. Look for an epoch change at respawn. */
  born:number;died:number;hitAt:number;lastShot:number;reloadAt:number;reloadEnd:number
  target:number;carrier:number
}
export interface BattlePoint extends XYZ {
  id:number;label:string;name:string;radius:number;links:number[]
  owner:Side|'neutral'
  /** Derived from the occupied roads back to a permanent headquarters. */
  base?:Side
  supplied?:boolean
  attackable?:{human:boolean,alien:boolean}
  changedAt?:number
  captureRate?:number
  /** Signed control from -1 alien to +1 human. Loss at zero, capture at an end. */
  capture:number;contested:boolean
  human:number;alien:number
}
/** A temporary forward radio post at the boundary of opposing sectors.
 * id is its map slot. key is a stable identifier for the actual road. */
export interface Crossing extends BattlePoint {
  key:number;heading:number;born:number
  source:Record<Side,number>
  next:Record<Side,number>
  stage:Record<Side,BattlePose>
}
export interface BattleSquad extends XYZ {
  id:number;name:string;side:Side;order:Order
  /** Unit ids. Point is the current objective id. */
  members:number[];point:number;alive:number
}
/** Live for one aircraft life. A search contact is passive. Only a
 * completed track or an actual missile launch alerts the pilot. */
export interface AirDefence {
  readonly hull:number
  readonly decoy:boolean
  readonly rearming?:boolean
  warn(from:XYZ,launch:boolean):void
}
/** Aerial or parked actors supplied by the caller. Centre coordinates and
 * radius in metres. Use stable ids >= 10,000 and change epoch at respawn. */
export interface BattleExtra extends XYZ {
  id:number;side:Side;radius:number;epoch?:number
  /** Optional hull centred at x/y/z. Full dimensions in metres. Radius
   * stays the splash extent and setting it to zero disables the actor. */
  box?:{width:number;length:number;height:number;heading:number;pitch?:number;roll?:number}
  /** Grounded aircraft can block a beam even outboard of the fuselage. */
  wing?:{aft:number;halfSpan:number;halfChord:number;up:number;halfHeight:number}
  airborne?:boolean;vx?:number;vy?:number;vz?:number
  defence?:AirDefence;transport?:boolean
  /** A friendly flight line. Only present while the stand is occupied. */
  stand?:boolean
  hit:(damage:number,origin?:XYZ,source?:number)=>boolean|void
}
/** Map transit. The final hover of a loaded shuttle uses a local hit volume. */
export interface BattleDrop extends BattlePose {
  id:number;squad:number;side:Side;from:'ronne'|'deck'|'portal'
  origin:XYZ;destination:XYZ;point:number;born:number;eta:number;integrity?:number
}
/** A timed counterattack. The scoring clock and ownership of the sector
 * keep advancing normally. Only actual, sustained control wins a push. */
export interface Offensive {
  side:Side
  point:number
  born:number
  eta:number
  until:number
  held:number
  contributor?:Side
  effort?:number
  plan?:'armour'|'flank'|'siege'
  supportAt?:number
  waves?:number
}
/** A marked campaign goal persists across the loss of a fireteam. */
export interface Directive {
  side:Side;goal:number;until:number;road?:number
  /** One relief flight per step. Replacements take time to assume command. */
  sent?:number;flight?:number;replaceAt?:number;assault?:boolean;heldSince?:number
}
export interface BattleCommand {
  /** Final destination of a multi-sector campaign order. point is the next link. */
  goal?:number;road?:number
  squad:number;point:number;side:Side;mode:'assist'|'advance'|'guard';until:number
}
export interface BattleSpawn extends BattlePose {point:number;crossing?:number}
export interface BattleScore {
  human:number;alien:number;limit:number;winner?:Side
  control?:{side:Side;since:number;point:number}
}
export interface BattleShot extends XYZ {
  /** Recycled projectile slot. id changes on each ignition. */
  id:number;live:boolean;kind:UnitKind;side:Side;source:number;target:number
  born:number;origin:XYZ;vx:number;vy:number;vz:number
}
export type BattleEventKind='fire'|'reload'|'impact'|'hit'|'kill'|'explosion'|'capture'|'neutral'|'reinforce'|'victory'|'attack'|'defence'|'breakthrough'|'stalemate'|'rally'|'relay'|'secured'|'control'|'broken'
/** Recent events sorted by monotonically increasing id. Missing actor ids
 * are -2, missing point id is -1. AI weapon names match UnitKind. */
export interface BattleEvent extends XYZ {
  id:number;time:number;kind:BattleEventKind;side:Side;weapon:string
  source:number;target:number;point:number;damage:number;size:number
  cut?:number;restored?:number
  /** Seconds showing when this neutralisation broke a campaign hold. */
  stopped?:number
  material?:BattleMaterial
  /** Intended end of a fire event, before collision with moving actors. */
  end?:XYZ
}
export type BattleMaterial='deck'|'terrain'|'water'|'building'|'wall'|'rail'|'tree'|'rock'|'unit'
export interface BattleContact extends XYZ {
  /** Distance in metres from the ray start. Scenery uses target -2. */
  distance:number;material:BattleMaterial;target:number;epoch:number
  head:boolean;friendly:boolean
}

/** Public integration surface. The simulation owns its arrays. */
export interface BattleView {
  time:number
  readonly points:BattlePoint[];readonly squads:BattleSquad[];readonly units:BattleUnit[]
  readonly shots:BattleShot[];readonly events:BattleEvent[];readonly score:BattleScore
  readonly drops:BattleDrop[]
  extra:BattleExtra[]
  readonly mounted?:BattleUnit
  readonly command?:BattleCommand
  readonly offensive?:Offensive
  order(pointId?:number):BattleSquad|undefined
  update(dt:number,player:BattlePlayer):void
  /** Fire/reload cue. Source defaults to the player. Trace and impact do damage. */
  emit(kind:'fire'|'reload',at:XYZ,weapon:string,end?:XYZ,size?:number,source?:number):void
  canSpawn(side:Side,pointId:number):boolean
  spawn(side:Side,pointId?:number):BattleSpawn
  spawnVehicle(kind:VehicleKind,side:Side,pose:BattlePose):BattleUnit
  mount(uid:number):BattleUnit|undefined
  leave(player:BattlePlayer):void
  /** A finite world-space segment. Friendly bodies can block it. */
  trace(from:XYZ,to:XYZ,source?:number):BattleContact|undefined
  /** Apply a traced impact once. Returns the actual damage including criticals. */
  impact(contact:BattleContact,damage:number,weapon:string,source?:number):number
  hit(uid:number,damage:number,weapon:string,source?:number):number
  blast(at:XYZ,radius:number,damage:number,weapon:string,source?:number,exclude?:number):void
}
