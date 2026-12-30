import type {XYZ,XZ} from '../math'
import {mix} from '../math'
import {carrier,deckHeight,parked,sections,shipMark} from '../world/flotilla'
import {deckTeam} from '../world/launchCrew'
import {penetration} from '../world/footprint'
import type {Island} from '../world/terrain'

export {sections}
const s=Math.sin(carrier.heading),c=Math.cos(carrier.heading)
export function onDeck(x:number,z:number,inset=0){
  const u=x-carrier.x,v=z-carrier.z
  if(Math.abs(u)>127||Math.abs(v)>180)return false
  const forward=s*u-c*v
  if(forward< -164+inset||forward>169-inset)return false
  const right=c*u+s*v
  let j=1
  while(sections[j][0]<forward)j++
  const a=sections[j-1],b=sections[j],k=(forward-a[0])/(b[0]-a[0])
  return right>=inset-mix(a[1],b[1],k)&&right<=mix(a[2],b[2],k)-inset
}

export function footHeight(terrain:Island,p:XYZ){
  return p.y>=deckHeight-.5&&onDeck(p.x,p.z)?deckHeight:terrain.height(p.x,p.z)
}
const deckBox=(p:XZ&{heading:number},hx:number,hz:number,low:number,high:number)=>({
  x:p.x,z:p.z,cos:Math.cos(p.heading),sin:-Math.sin(p.heading),
  hx,hz,y:deckHeight+low,top:deckHeight+high
})
// Flight control, the rows of reserve jets and their wings. The two
// forward elevator stands (7/8) are left clear in the render.
export const structures=[deckBox(shipMark(carrier,25,-6,0),6.75,13.25,0,20)]
// Tow tractors and equipment on the non-skid apron.
for(const [x,f,hx,hf] of [
  [19.9,42.7,1.95,2.2],[15.1,-18,1.32,2.3],[15.12,-11.5,1.27,2.23],
  [16.4,-5.91,1.25,2.17],[15.19,2.5,1.55,2.26],[31.19,10.03,1.32,2.23],
  [-17.32,20.86,2.57,3.14],[-12.44,29,1.31,2.26],[-24.02,36.98,1.89,2.26],
  [-17.69,-110.9,2.32,1.64],[-37,-12,.94,2.15],[-35.61,5.63,1.51,2.26],
  [-38.75,14.4,1.76,2.51],[-36.77,20.13,1.37,2.26]
])structures.push(deckBox(shipMark(carrier,x,f,0),hx,hf,0,1.42))
/** Wing position in metres aft of the gear origin, then half-span,
 * half-chord, underside and upper surface above the apron. */
export const wings={
  mako:[[2.45,5.82,2.25,1.22,2.5]],
  lark:[[1.5,5.58,2.35,1.17,2.6],[5.9,3.35,1.06,1.38,2.8]],
  talon:[[5.08,10.45,2.42,.43,3.66]]
} as const
for(const [i,p] of parked.entries()){
  if(i===7||i===8)continue
  structures.push(deckBox(p,1.56,7.94,.18,3.54))
  for(const [aft,hx,hz,lo,hi] of wings[p.kind])structures.push(deckBox(shipMark(p,0,-aft,0),hx,hz,lo,hi))
}
const normal={x:0,z:0}
// Give the deckhands a little room to work. A round footprint allows
// a glancing pass to slide by. Resolve the hard surfaces afterwards so
// a nearby tow tractor always wins in the tight spots.
const crew=deckTeam.map(({at,low,scale})=>deckBox(at,.247,0,0,(low?1.407:1.8)*scale))
export function clearDeck(p:XYZ){
  for(const a of crew)if(p.y<a.top&&penetration(a,p.x,p.z,.46,normal))return false
  for(const a of structures)if(p.y<a.top&&p.y+1.85>a.y&&penetration(a,p.x,p.z,.46,normal))return false
  return onDeck(p.x,p.z,1)
}

/** A swimmer below the flare must never get snapped onto the flight
 * deck. On top, a low edge stops a walking player going overboard.
 * Running and jumping off the side is still possible. */
export function separateDeck(p:XYZ,fromX:number,fromZ:number){
  if(p.y<deckHeight-.5||p.y>deckHeight+21||Math.abs(p.x-carrier.x)>128||Math.abs(p.z-carrier.z)>181)return
  const walking=p.y<=deckHeight+.23&&onDeck(fromX,fromZ,.3)
  if(!onDeck(p.x,p.z,walking?.3:0)){
    if(walking){p.x=fromX;p.z=fromZ}
    return
  }
  for(const a of crew){
    if(p.y>=a.top)continue
    const distance=penetration(a,p.x,p.z,.36,normal)
    if(distance){
      if(!normal.x&&!normal.z){normal.x=-c;normal.z=-s}
      p.x+=distance*normal.x;p.z+=distance*normal.z
    }
  }
  for(const a of structures){
    if(p.y>=a.top||p.y+1.85<=a.y)continue
    const distance=penetration(a,p.x,p.z,.36,normal)
    if(distance){p.x+=distance*normal.x;p.z+=distance*normal.z}
  }
  // A glancing impact with a parked wing can also push the player
  // through the edge, even if the requested step was on solid deck.
  if(walking&&!onDeck(p.x,p.z,.3)){p.x=fromX;p.z=fromZ}
}
