import type {XYZ} from '../math'
import type {BattlePlayer,BattleUnit,Side,UnitKind,VehicleKind} from './battleTypes'

/** Geometry in the same frame and metres as the eight model rigs. Weapon
 * timings and damage are abstract game values, independent of frame rate. */
export interface Kit {
  hp:number;pace:number;range:number;power:number;area:number;speed:number
  magazine:number;interval:number;reload:number;spread:number
  height:number;radius:number;length:number;duck:number
  nose:number;offset:number;up:number
}
export const kit:Record<UnitKind,Kit>={
  rifle:{hp:100,pace:5.72,range:119,power:17,area:0,speed:210,magazine:18,interval:.146,reload:1.88,spread:.031,
    height:1.8,radius:.36,length:0,duck:.46,nose:.81,offset:.19,up:1.43},
  heavy:{hp:155,pace:4.7,range:124,power:38,area:2.9,speed:124,magazine:5,interval:1.34,reload:2.46,spread:.031,
    height:1.91,radius:.41,length:0,duck:.46,nose:.94,offset:.23,up:1.50},
  drone:{hp:65,pace:7.6,range:116,power:13,area:0,speed:168,magazine:15,interval:.172,reload:1.55,spread:.026,
    height:2,radius:.51,length:0,duck:0,nose:.73,offset:0,up:1.6},
  hunter:{hp:105,pace:5.9,range:123,power:18,area:0,speed:192,magazine:15,interval:.159,reload:1.82,spread:.026,
    height:2.12,radius:.38,length:0,duck:.50,nose:.86,offset:.24,up:1.62},
  brute:{hp:200,pace:4.14,range:125,power:41,area:3.1,speed:134,magazine:5,interval:1.50,reload:2.62,spread:.029,
    height:2.74,radius:.55,length:0,duck:.55,nose:1.10,offset:.38,up:2.04},
  tank:{hp:620,pace:22,range:220,power:116,area:5,speed:153,magazine:3,interval:2.48,reload:3.54,spread:.027,
    height:3.18,radius:1.90,length:8.31,duck:0,nose:7.42,offset:0,up:2.93},
  aa:{hp:430,pace:25,range:196,power:19,area:.9,speed:296,magazine:14,interval:.143,reload:3.2,spread:.032,
    height:3.18,radius:1.63,length:7.13,duck:0,nose:4.55,offset:1.22,up:2.43},
  skimmer:{hp:500,pace:26,range:202,power:75,area:5.25,speed:138,magazine:5,interval:1.43,reload:3.05,spread:.029,
    height:2.99,radius:1.80,length:6.7,duck:0,nose:3.1,offset:0,up:2.15}
}
export const vehicle=(kind:UnitKind):kind is VehicleKind=>kit[kind].length>0
export const sign=(side:Side)=>side==='human'?1:-1
export const enemy=(side:Side):Side=>side==='human'?'alien':'human'
export const alive=(unit:BattleUnit)=>unit.hp>0&&unit.state!=='aboard'&&unit.state!=='mounted'

export function mid(u:BattleUnit|BattlePlayer){
  if(!('kind' in u)){
    const k=u.ride
    if(!k||k==='foot')return u.y+1.12-(u.crouch??0)*.41
    if(k==='jet'||k==='fighter')return u.y
    return u.y+(k==='car'?.87:k==='skimmer'?1.91:1.48)
  }
  const k=kit[u.kind]
  return u.y+(u.kind==='drone'?1.60:u.kind==='skimmer'?1.91:u.vehicle?1.48:k.height*.62-u.crouch*k.duck)
}

export function nozzle(unit:BattleUnit,parity:number,p:XYZ){
  const k=kit[unit.kind],h=unit.aimHeading,a=unit.aimPitch
  const forward=k.nose*Math.cos(a),r=k.offset*(unit.kind==='aa'&&(parity&1)?-1:1)
  p.x=unit.x+Math.sin(h)*forward+Math.cos(h)*r
  p.z=unit.z-Math.cos(h)*forward+Math.sin(h)*r
  p.y=unit.y+k.up-k.duck*unit.crouch+Math.sin(a)*k.nose
  return p
}
