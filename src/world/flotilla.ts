/** Offshore display off Hammershus. Metres, +Y up, headings clockwise
 * from north, as for the island's cars. All marks are in world space. */
export interface ShipMark {x:number,y:number,z:number,heading:number}
export const carrier:ShipMark={x:1120,y:0,z:1180,heading:.43}
export const destroyer:ShipMark={x:1085,y:0,z:774,heading:.51}
export const frigate:ShipMark={x:1131,y:0,z:1553,heading:.315}

/** Ship source coordinates use +X starboard, +Y bow and +Z up. */
export function shipMark(ship:ShipMark,right:number,forward:number,up:number,portDegrees=0):ShipMark {
  const c=Math.cos(ship.heading),s=Math.sin(ship.heading)
  return {x:ship.x+right*c+forward*s,y:ship.y+up,z:ship.z+right*s-forward*c,
    heading:ship.heading-portDegrees*Math.PI/180}
}

export const deckHeight=20
const deck=(x:number,y:number,port=0)=>shipMark(carrier,x,y,deckHeight,port)
// Mako gear datum. The launch bar is another 3.402 m forward.
export const catapult={
  start:deck(9.4,53),end:deck(9.4,148),edge:deck(9.4,169),run:95,stand:1.947
} as const
const spot=(kind:'mako'|'lark',number:1|2,x:number,y:number,port:number)=>
  ({kind,number,...deck(x,y,port)})
export const parked=[
  spot('mako',1,21.5,-131,65),spot('lark',2,24.5,-115,72),
  spot('mako',2,25.9,-99,75),spot('lark',1,26.8,-84,72),
  spot('lark',2,27,-68,72),spot('mako',1,26.25,-52,72),
  spot('mako',2,26.45,-37,72),spot('lark',2,25.4,19.5,72),
  spot('mako',2,23.5,34.4,71),spot('mako',1,-29.3,-82,-63),
  spot('mako',2,-30.4,-66.7,-63),spot('lark',1,-31.6,-51,-65),
  spot('mako',2,-10.2,53,0)
] as const
const hatches=[[1,3],[6,3],[3,1],[4,5],[2,4],[5,0]] as const
function cells(ship:ShipMark,center:number,y:number){
  return hatches.map(([i,j])=>shipMark(ship,(i-3.5)*.8,center+(j-2.5)*1.08,y))
}
export const launchCells=[...cells(destroyer,42,7.24),...cells(frigate,35,6.54)] as const
