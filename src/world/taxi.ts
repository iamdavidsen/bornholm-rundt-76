import {clamp,ease,mix} from '../math'
import {airfield} from './airfield'
import {carrier,shipMark} from './flotilla'

/** Queue for the eastbound takeoff roll. The first bay's sliding doors
 * face the apron. Both turns meet their tangents at constant speed. */
export const threshold={...airfield.pos(-178,airfield.center-10.5),heading:airfield.strip.heading}
const arc=Math.PI/2
const end=26+10*arc+17+11.25*Math.PI
export function taxi(u:number){
  let x=-151,y=-91,heading=arc
  let d=end*clamp(u,0,1)
  if(d<26)y+=d
  else if((d-=26)<10*arc){
    heading+=d/10
    x=-161+10*Math.cos(d/10);y=-65+10*Math.sin(d/10)
  }else if((d-=10*arc)<17){
    heading=Math.PI;x=-161-d;y=-55
  }else{
    const t=(d-17)/11.25
    heading=Math.PI-t;x=-178-11.25*Math.sin(t);y=-43.75-11.25*Math.cos(t)
  }
  return {...airfield.pos(x,y),heading:heading+threshold.heading}
}
export const openDoors=(seconds:number)=>ease((seconds-1)/1.66)*(1-ease((seconds-7.3)/1.67))
export function apronQueue(seconds:number){
  const t=clamp((seconds-2.54)/12.1,0,1)
  // Taxi at walking pace out of the bay, then brake into the runway slot.
  return taxi(t*.71+.29*ease(t))
}
export const lift=shipMark(carrier,27,25,20)
export function foldShield(seconds:number){
  return ease((seconds-.87)/1.44)*(1-ease((seconds-8.94)/.97))
}
export function liftHeight(seconds:number){
  if(seconds<0||seconds>4.43)return 20
  return mix(20,11.21,ease(seconds/1.53)*(1-ease((seconds-1.81)/2.62)))
}
export function deckQueue(seconds:number){
  const t=ease((seconds-4.45)/5.08)
  const height=liftHeight(seconds)
  // Turn in early and straighten up over the folded deflector. Keep the
  // starboard wingtip clear of the tug beside the launch lane (19.8,42.71).
  const u=Math.min(1,t*1.65),a=27-17.6*ease(u),b=25+28*t
  return shipMark(carrier,a,b,height,Math.atan2(105.6*1.65*u*(1-u),28)*180/Math.PI)
}
