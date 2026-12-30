import type {Ride, Side, UnitKind, VehicleKind} from './battleTypes'
import type {XYZ} from '../math'

export type CraftKind='jet'|'fighter'
export type Platform=Exclude<Ride,'foot'>
export type Kit='line'|'breach'|'recon'
export const crest={human:'#5cf1dd',alien:'#ff76bb',neutral:'#f5eace'} as const
export const faction={human:'Island Guard',alien:'The Choir',neutral:'Neutral'} as const
export const title:Record<Ride,string>={
  foot:'Infantry',car:'Rally car',tank:'Vagt 62',aa:'Lyn 40',skimmer:'Manta',
  jet:'Mako V',fighter:'Talon Vesper'
}
export const seatHealth:Record<Platform,number>={tank:620,aa:430,skimmer:500,jet:400,fighter:370,car:280}
export const floorRig:Record<VehicleKind,{width:number,length:number,pivot:number,reach:number}> = {
  tank:{width:3.8,length:8.31,pivot:2.93,reach:7.42},
  aa:{width:3.26,length:7.13,pivot:2.43,reach:4.55},
  skimmer:{width:3.6,length:6.7,pivot:2.15,reach:3.1}
}
export const enemy=(side:Side):Side=>side==='human'?'alien':'human'
export const armour=(r:Ride|UnitKind):r is VehicleKind=>r==='aa'||r==='tank'||r==='skimmer'
export const flying=(r:Ride):r is CraftKind=>r==='jet'||r==='fighter'
export const look=(heading:number,pitch:number):XYZ=>({
  x:Math.sin(heading)*Math.cos(pitch),y:Math.sin(pitch),z:-Math.cos(heading)*Math.cos(pitch)
})
export const step=(p:XYZ,d:XYZ,length:number):XYZ=>({x:p.x+d.x*length,y:p.y+d.y*length,z:p.z+d.z*length})
export const range=(a:XYZ,b:XYZ)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)
export const along=(a:XYZ,b:XYZ)=>a.x*b.x+a.y*b.y+a.z*b.z
export const unit=(p:XYZ)=>{const s=1/(Math.hypot(p.x,p.y,p.z)||1);return {x:p.x*s,y:p.y*s,z:p.z*s}}
export const toward=(a:XYZ,b:XYZ)=>unit({x:b.x-a.x,y:b.y-a.y,z:b.z-a.z})

/** Held actions, edge actions and aim displacement for one fixed step.
 * Positive turn means right. Positive vertical look lifts the muzzle. */
export interface Orders {
  forward:number
  side:number
  yaw:number
  pitch:number
  fire:boolean
  /** A release and a fresh press may both occur between fixed steps. */
  firePressed?:boolean
  aim:boolean
  sprint:boolean
  crouch:boolean
  jump:boolean
  swap:number
  slot:number
  reload:boolean
  use:boolean
  grenade:boolean
  brake:boolean
  counter:boolean
  camera:boolean
  light:boolean
  ping:boolean
}
export function still():Orders{
  return {forward:0,side:0,yaw:0,pitch:0,fire:false,aim:false,sprint:false,crouch:false,jump:false,
    swap:0,slot:-1,reload:false,use:false,grenade:false,brake:false,counter:false,camera:false,light:false,ping:false}
}
export const fronts={
  human:['foot','tank','aa','car','jet'],
  alien:['foot','skimmer','car','fighter']
} as const satisfies Record<Side,readonly Ride[]>
