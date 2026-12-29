/** SI units. X east, Z south, positive steer and heading clockwise from north. */
export type Body = 'gt' | 'rs' | 'rally' | 'wedge' | 'dune' | 'pickup' | 'sprint' | 'muscle' | 'arrow' | 'estate'
export type Surface = 'asphalt' | 'gravel' | 'grass' | 'sand' | 'rock'
export interface Ground {
  (x: number, z: number): { height: number; surface: Surface; wet?: boolean; damp?: number; rain?: number }
  /** Shared, live visibility for drivers. Tyres only use the contact samples. */
  readonly conditions?: { readonly damp: number; readonly rain: number; readonly mist: number; readonly night: number }
}

/** After a passing shower the sealed surface loses the most adhesion.
 * The firm beach and field deformation losses stay as in the dry. */
export const wetGrip: Record<Surface, number> = {
  asphalt: .88, gravel: .97, grass: .985, sand: 1, rock: .95
}
export const stormGrip: Record<Surface, number> = {
  asphalt: .86, gravel: .955, grass: .98, sand: 1, rock: .935
}
/** Falling rain sustains a deeper water film once the road is damp. */
export function weatherGrip(surface: Surface, damp: number, rain: number) {
  if (!damp) return 1
  const wet = wetGrip[surface]
  return 1 + damp * (wet - 1 + rain * (stormGrip[surface] - wet))
}

export interface DriveInput {
  /** -1 left, +1 right */
  steer: number
  /** 0 keeps the original progressive rack, 1 is the direct player setting. */
  steerResponse?: number
  /** Pedals 0..1. Hold brake through a stop to reverse, throttle to drive forward. */
  throttle: number
  brake: number
  handbrake: number | boolean
  /** Pedal modulation in sustained turns. 0 for drivers who feather their own throttle. */
  cornerHelp?: number
  /** Slip intervention. 0 lets the driver manage slides, 1 prioritises stability. */
  stability?: number
  /** Hold the driver-selected forward gear. The clutch still operates automatically. */
  manual?: boolean
}

export const FIXED_DT = 1 / 120

/** Maximum steering angle for an unlocked rear axle, shared with the AI driver. */
export function steeringLock(wheelbase: number, speed: number) {
  // Geometric cornering lock plus front tyre slip at speed. At parking pace
  // the rack reaches about 35 degrees. At 90 km/h the GT has 6.7 degrees.
  return Math.atan(wheelbase * 13.8 / (speed * speed + 49)) + .066 * Math.min(1, speed / 12)
}

export interface CarSpec {
  engine: Body
  drive: 'RWD' | 'FWD' | 'AWD'
  rearTrack?: number
  /** Downforce in N per (m/s)², and squared radius of gyration as a
   * fraction of length² + width². Values apply to the laden car. */
  aero: number
  gyration: number
  /** Independent wheel travel and tyre tuning. Bar and tread stiffness
   * ordered front / rear, sidewall in N/m, rack speed relative to GT. */
  setup?: {
    bump:number; unsprung:number; damper:number; bar:[number,number]
    sidewall:number; tread:[number,number]; rack:number; shift:number
    /** Total brake force divided by vehicle mass, before tyre limits, in m/s². */
    brake?:number
  }
  wheelbase: number
  track: number
  radius: number
  length: number
  width: number
  mass: number
  /** Static front load fraction, driven front torque fraction and centre of gravity height. */
  front: number
  split: number
  cg: number
  /** Wheel power in kW, engine redline, and road speed at redline in each gear (km/h). */
  power: number
  redline: number
  gears: readonly [number, number, number, number, number]
  /** Effective drag area m², tyre compound multiplier, rough surface grip and spring rate. */
  cdA: number
  grip: number
  loose: number
  spring: number
  /** Effective pressure of the tread on soft turf relative to the GT.
   * Smaller values for flotation tyres or low static mass per tread width. */
  groundPressure?: number
}

/** Film rig geometry from production/vehicles/cars.py and pack.py. */
export const SPECS: Record<Body, CarSpec> = {
  gt: {
    engine:'gt', aero:.14, gyration:.087,
    drive: 'RWD', wheelbase: 2.5, track: 1.606, radius: .332, length: 4.355, width: 1.90,
    mass: 1160, front: .48, split: 0, cg: .481,
    power: 205, redline: 7600, gears: [75, 120, 166, 207, 240],
    cdA: .85, grip: 1.05, loose: 1, spring: 106
  },
  rs: {
    engine:'rs', aero:.09, gyration:.079,
    drive: 'FWD', wheelbase: 2.51, track: 1.566, radius: .318, length: 4.168, width: 1.81,
    mass: 950, front: .625, split: 1, cg: .45,
    power: 166, redline: 8100, gears: [69, 108, 151, 190, 225],
    cdA: .82, grip: 1.09, loose: 1.025, spring: 124
  },
  rally: {
    engine:'rally', aero:.075, gyration:.088,
    drive: 'AWD', wheelbase: 2.51 * .917, track: 1.566 * .954, radius: .313, length: 3.822, width: 1.73,
    mass: 1020, front: .53, split: .45, cg: .5,
    power: 148, redline: 7200, gears: [60, 94, 132, 168, 201],
    cdA: .99, grip: .995, loose: 1.20, spring: 97
  },
  wedge: {
    engine:'wedge', aero:.256, gyration:.074,
    drive: 'RWD', wheelbase: 2.61, track: 1.634 * 1.037, radius: .332, length: 4.547, width: 1.98,
    mass: 1220, front: .425, split: 0, cg: .407,
    power: 254, redline: 7300, gears: [84, 134, 180, 226, 261],
    cdA: .83, grip: 1.065, loose: .94, spring: 136
  },
  // Small rear-engined sand rail. A soft, long-travel front axle and
  // a heavily loaded driven pair keep the nose light under acceleration.
  dune: {
    engine:'dune', aero:.036, gyration:.092,
    drive:'RWD', wheelbase:2.18, track:1.610, rearTrack:1.602, radius:.368, length:3.64, width:1.94,
    mass:785, front:.38, split:0, cg:.515,
    power:123, redline:7400, gears:[56,87,121,153,187],
    cdA:1.135, grip:.892, loose:1.46, spring:73, groundPressure:.742,
    setup:{bump:.178,unsprung:.161,damper:1.34,bar:[.068,.046],sidewall:152000,tread:[16.67,18.05],rack:1.165,shift:.151}
  },
  // Long wheelbase, high centre of mass and tall sidewalls. Slow to take
  // a set but the centre coupling and torque allow a long climb in third.
  pickup: {
    engine:'pickup', aero:0, gyration:.095,
    drive:'AWD', wheelbase:2.96, track:1.708, rearTrack:1.7, radius:.406, length:5.26, width:2.028,
    mass:1690, front:.55, split:.457, cg:.692,
    power:235, redline:5580, gears:[63,97,135,173,212],
    cdA:1.34, grip:.869, loose:1.379, spring:80, groundPressure:.864,
    setup:{bump:.167,unsprung:.157,damper:1.27,bar:[.12,.071],sidewall:206000,tread:[14.3,17.6],rack:.84,shift:.224}
  },
  sprint: {
    engine:'sprint', aero:.035, gyration:.081,
    drive:'FWD', wheelbase:2.12, track:1.426, rearTrack:1.404, radius:.282, length:3.48, width:1.666,
    mass:740, front:.628, split:1, cg:.439,
    power:96, redline:8450, gears:[54,88,122,164,190],
    cdA:.666, grip:1.032, loose:1.108, spring:127, groundPressure:.816,
    setup:{bump:.071,unsprung:.126,damper:1.28,bar:[.079,.12],sidewall:172000,tread:[18.1,19.86],rack:1.19,shift:.148}
  },
  muscle: {
    engine:'muscle', aero:.055, gyration:.093,
    drive:'RWD', wheelbase:2.81, track:1.626, rearTrack:1.658, radius:.344, length:4.98, width:1.981,
    mass:1490, front:.558, split:0, cg:.531,
    power:292, redline:6230, gears:[76,119,166,218,269],
    cdA:.98, grip:.972, loose:1.055, spring:87,
    setup:{bump:.1,unsprung:.141,damper:1.1,bar:[.1,.145],sidewall:197000,tread:[15.98,17.36],rack:.973,shift:.212}
  },
  arrow: {
    engine:'arrow', aero:1.024, gyration:.066,
    drive:'RWD', wheelbase:2.43, track:1.638, rearTrack:1.62, radius:.316, length:4.566, width:2.035,
    mass:889, front:.421, split:0, cg:.332,
    power:321, redline:9450, gears:[93,149,204,258,306],
    cdA:.741, grip:1.195, loose:.843, spring:194,
    setup:{bump:.07,unsprung:.119,damper:1.41,bar:[.154,.071],sidewall:195000,tread:[20.3,24.3],rack:1.143,shift:.113}
  },
  estate: {
    engine:'estate', aero:.17, gyration:.088,
    drive:'AWD', wheelbase:2.78, track:1.576, rearTrack:1.585, radius:.342, length:4.81, width:1.939,
    mass:1365, front:.559, split:.335, cg:.517,
    power:239, redline:6860, gears:[66,105,149,192,237],
    cdA:.944, grip:1.024, loose:1.10, spring:107,
    setup:{bump:.122,unsprung:.143,damper:1.33,bar:[.075,.114],sidewall:185000,tread:[17.4,18.2],rack:.947,shift:.175}
  }
}

/** Wheel order is FL, FR, RL, RR. x,y,z is the ground contact (or tread base in flight). */
export interface Wheel {
  x: number
  y: number
  z: number
  /** Vertical travel from rig rest position, positive for compression. */
  offset: number
  /** Three.js local X angle, negative when rolling forward. */
  spin: number
  /** Steering angle in radians, positive to the right (Three.js local Y = -steer). */
  steer: number
  /** Combined scrub and wheelspin, 0..1. */
  slip: number
  grounded: boolean
  surface: Surface
  /** Wetness of the sampled ground under this wheel. */
  wet: boolean
  damp: number
  /** Vertical load, N. */
  load: number
}
