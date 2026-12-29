import type {Island} from './terrain'
import type {Obstacles} from './obstacles'

const enamel=[0xe5d6b1,0x793329,0xc0ad7b,0x374f63,0xdf9a30,0x754533,0x345149,0x8aafab,0xab4430,0x586871]
const hatch=(x:number,z:number,yaw:number,colour:number)=>({x,z,yaw,tint:enamel[colour],sedan:false})
const sedan=(x:number,z:number,yaw:number,colour:number)=>({...hatch(x,z,yaw,colour),sedan:true})

/** Surveyed shop aprons, short-stay parking and gaps between street
 * frontages. Coordinates are independent of scenery random seeds, so
 * changing the decorations cannot move an obstacle onto a racing line. */
export const parkedCars=[
  // Brommevej
  sedan(4819.33,3819.44,5.338,8),
  // Brøddegade
  hatch(4782.05,2928.25,0.05,7),
  // Bølshavn
  sedan(5661.29,4508.21,3.415,8),
  sedan(7731.55,4739.18,1.878,9),
  hatch(7737.05,4737.43,5.022,4),
  // Fanøvej
  sedan(873.58,5642.92,5.399,7),
  hatch(842.07,5553.92,1.972,1),
  hatch(808.04,5503.72,0.155,1),
  hatch(817.79,5446.05,3.338,8),
  // Gudhjemvej
  sedan(833.64,3285.39,4.119,8),
  // Højlyngsvejen
  hatch(3802.24,2612.85,3.475,1),
  sedan(2506.73,3632.19,2.051,1),
  sedan(1001.34,3485.24,1.25,0),
  hatch(2391.63,3669.01,1.654,7),
  // Kystvejen
  sedan(840.43,3502.98,4.859,9),
  hatch(775.45,5417.18,2.946,7),
  sedan(7188.19,7796.54,6.245,1),
  sedan(773.55,5422.54,2.935,0),
  hatch(5048.43,2717.73,0.241,4),
  hatch(7778.58,5592.07,3.245,8),
  sedan(7773.53,4796.32,0.421,8),
  sedan(665.52,5657.81,3.811,7),
  hatch(4197.65,7553.45,4.382,3),
  hatch(7213.91,7756.72,5.15,0),
  hatch(7850.1,4863.55,5.912,1),
  sedan(7604.25,6924.47,3.877,5),
  hatch(818.7,3353.4,0.108,3),
  hatch(608.14,5683.22,2.596,3),
  hatch(7660.55,6656.9,2.832,4),
  hatch(7201.96,7707.03,0.223,2),
  hatch(697.95,5813.95,0.506,6),
  sedan(776.01,5988.63,2.129,2),
  hatch(850.87,3611.02,3.554,8),
  hatch(7641.92,6867.08,2.75,2),
  sedan(7786.4,5480.3,0.12,2),
  hatch(7168.55,7661.52,0.401,1),
  hatch(785.52,6041.96,3.799,2),
  sedan(7631.98,6819.07,6.102,3),
  hatch(7888.55,5026.73,5.937,4),
  sedan(843.28,6076.31,0.769,6),
  sedan(7543.98,4635.45,1.544,8),
  hatch(878.27,6109.96,0.84,0),
  hatch(5125.22,2895.85,4.702,3),
  hatch(7315.76,4563.37,1.065,5),
  sedan(7462.92,7032.84,2.537,2),
  hatch(7467.92,7025.66,2.532,7),
  sedan(2320.66,1027.65,3.811,8),
  hatch(2976.4,1708.06,3.236,6),
  hatch(4064.26,7532.16,1.403,1),
  sedan(2860.46,1635.84,0.968,7),
  // Løkkegade
  hatch(4959.44,2945.92,1.095,8),
  hatch(4920.85,2914.02,5.734,0),
  // Market squares
  hatch(759,5706.22,6.253,0),
  hatch(772.75,5704.65,0.04,6),
  hatch(797.25,5702.7,3.22,7),
  hatch(7590,6779,3.04,3),
  hatch(7800.35,4840.4,4.653,2),
  hatch(4979,2719,5.553,4),
  // Møllegade
  sedan(7636.22,6735.4,0.778,2),
  // Møllevej
  sedan(7550.44,4864.57,5.749,3),
  // Neksøvej
  hatch(7494.04,6767.95,4.592,4),
  hatch(7332.65,6738.49,5.999,1),
  sedan(7292.94,6701.7,1.207,3),
  hatch(7287.64,6699.64,1.195,9),
  // Nordlandsvej
  sedan(1681.11,4588.98,0.723,0),
  hatch(2328.67,3794.18,2.565,1),
  // Nyker
  // Nørregade
  sedan(938.2,5606.53,4.431,8),
  sedan(949.61,5526.69,2.611,8),
  // Pederskervejen
  hatch(5578.3,7430.7,1.241,8),
  // Rønnevej
  sedan(1061.21,5748.86,3.91,4),
  sedan(1094.67,5686.91,2.297,3),
  sedan(914.1,5842.06,5.243,6),
  // Store Torv
  hatch(631.49,5725.81,1.867,2),
  sedan(703.68,5710.19,3.289,7),
  hatch(888.56,5688.7,5.862,7),
  // Strandgade
  hatch(7611.22,4759.79,0.703,4),
  sedan(7552.59,4698.47,4.361,2),
  hatch(7202.44,4533.62,4.648,3),
  // Søndre Landevej
  hatch(4221.25,6546.29,4.483,5),
  sedan(1053.73,5859.97,4.243,6),
  hatch(7275.32,6828.21,4.586,4),
  hatch(1082.35,5899.33,1.086,6),
  sedan(4294.34,6557.98,4.605,8),
  hatch(7351.74,6829.08,5.888,6),
  sedan(1133.62,5902.1,1.062,4),
  sedan(4348.99,6561.03,3.419,0),
  sedan(7432.06,6904.83,5.673,5),
  hatch(7508.94,6960.08,0.88,8),
  sedan(3995.94,6441.53,5.69,4),
  sedan(4043.53,6444.94,5.625,4),
  hatch(4106.19,6521.73,0.992,8),
  // Torneværksvej
  hatch(716.01,5615.61,4.253,9),
  hatch(959.5,5731.51,0.203,8),
  hatch(820.02,5646.97,0.237,7),
  hatch(965.58,5796.39,0.067,8),
  // Vestermarie
  hatch(1655.07,4652.38,4.402,9),
  hatch(1780.88,4664.98,2.904,1),
  // Østerlarsvej
  hatch(4852.02,3856.76,0.452,6),
  sedan(4099.6,6627.69,5.941,1),
  hatch(4162.59,6449.3,5.02,8),
  sedan(4101.7,6684.7,2.712,7),
  sedan(4155.14,6508.08,1.78,8),
  sedan(4159.45,7454.45,6.226,8),
  hatch(4118.18,6257.43,0.161,9),
  hatch(4136.09,7522.96,6.24,3),
]

/** Fit the rigid chassis to all four contact patches. Tests bound the
 * non-planar remainder and ensure the whole footprint clears the kerb. */
export function parkingSpace(island:Island,car:typeof parkedCars[number]){
  const {x,z,yaw,sedan}=car
  const fw=sedan?1.352:1.16,rw=sedan?-1.188:-1.16,track=sedan?.751:.65
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const ground=(u:number,v:number)=>island.height(x+c*u+s*v,z-s*u+c*v)
  const fl=ground(-track,fw),fr=ground(track,fw),rl=ground(-track,rw),rr=ground(track,rw)
  const roll=(fr-fl+rr-rl)/4/track
  const pitch=(fr+fl-rr-rl)/2/(fw-rw)
  const y=(fl+fr+rl+rr)*.25-pitch*(fw+rw)*.5
  return {roll,pitch,y,residual:Math.abs(fr-fl-rr+rl)*.25}
}

export function makeParking(island:Island,solid:Obstacles){
  for(const car of parkedCars){
    const {x,z,yaw,sedan}=car,{y}=parkingSpace(island,car)
    const l=sedan?4.305:3.665,w=sedan?1.765:1.56
    solid.add('wall',x,y-.195,z,w,l,yaw,1.595)
    island.occlude(x,z,3.2,.587)
  }
}
