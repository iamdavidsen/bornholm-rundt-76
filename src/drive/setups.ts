import {SPECS,type Body,type CarSpec} from './spec'

export const setups=['factory','tarmac','gravel','slide'] as const
export type Setup=typeof setups[number]
type Hardware=NonNullable<CarSpec['setup']>

// Compound gains are measured against that car's original tyres. The road
// package benefits utility vehicles most, while the endurance and touring
// cars have more room for improvement on loose surfaces.
interface Tune {
  road:number
  dirt:number
  gravelGearing:number
  /** Slide package: tread stiffness relative to stock, first gear and AWD torque split. */
  tread:[number,number]
  first:number
  frontSplit?:number
}
const chassis:Record<Body,Tune>={
  gt:     {road:1.088,dirt:1.16,gravelGearing:.90,tread:[1.08,.94],first:.98},
  rs:     {road:1.075,dirt:1.17,gravelGearing:.91,tread:[1.10,.86],first:.98},
  rally:  {road:1.098,dirt:1.10,gravelGearing:.93,tread:[1.07,.93],first:.97,frontSplit:.125},
  wedge:  {road:1.078,dirt:1.19,gravelGearing:.88,tread:[1.08,.94],first:.94},
  dune:   {road:1.155,dirt:1.07,gravelGearing:.94,tread:[1.08,.94],first:.94},
  pickup: {road:1.142,dirt:1.08,gravelGearing:.92,tread:[1.06,.92],first:.97,frontSplit:.14},
  sprint: {road:1.085,dirt:1.14,gravelGearing:.92,tread:[1.065,.92],first:.97},
  muscle: {road:1.108,dirt:1.15,gravelGearing:.89,tread:[1.035,1.09],first:.94},
  arrow:  {road:1.052,dirt:1.23,gravelGearing:.85,tread:[1.09,.99],first:1.14},
  estate: {road:1.083,dirt:1.13,gravelGearing:.91,tread:[1.065,.97],first:.97,frontSplit:.12}
}

// The first four cars use the suspension defaults in Corner. Only expand
// these for a replacement assembly, keeping the factory profile untouched.
function hardware(s:CarSpec):Hardware{
  if(s.setup)return s.setup
  const gravel=s.drive==='AWD'
  return {
    bump:gravel?.114:.081,unsprung:gravel?.147:.131,damper:1.22,
    bar:gravel?[.064,.045]:s.drive==='RWD'&&s.front>.45?[.09,.11]:[.125,.066],
    sidewall:(gravel?176000:211000)*s.width/1.84,tread:[16.9,19.7],rack:1,shift:.168
  }
}

function ratios(s:CarSpec,...factors:CarSpec['gears']):CarSpec['gears']{
  const gear=(i:number)=>Math.round(s.gears[i]*factors[i])
  return [gear(0),gear(1),gear(2),gear(3),gear(4)]
}

function build(body:Body,setup:Setup):CarSpec{
  const s=SPECS[body],h=hardware(s),t=chassis[body]
  if(setup==='factory'){
    const copy:CarSpec={...s,gears:[...s.gears]}
    if(s.setup)copy.setup={...h,tread:[...h.tread],bar:[...h.bar]}
    return copy
  }
  const [front,rear]=h.tread,[barF,barR]=h.bar
  if(setup==='tarmac'){
    const stiffness=1+(t.road-1)*1.72
    return {...s,grip:s.grip*t.road,loose:s.loose*.90/t.road,spring:s.spring*stiffness,
      groundPressure:(s.groundPressure??1)*1.08,gears:ratios(s,.99,.96,.96,.97,.965),
      setup:{...h,bump:h.bump*.88,damper:h.damper*1.04,bar:[barF*1.22,barR*1.19],
        sidewall:h.sidewall*1.13,tread:[front*t.road*1.035,rear*t.road*(body==='muscle'?1.1:1.03)],
        rack:h.rack*1.065,shift:h.shift*.89,brake:14.5+t.road}}
  }
  if(setup==='gravel'){
    const g=t.gravelGearing
    return {...s,grip:s.grip*.925,loose:s.loose*t.dirt/.925,spring:s.spring*(1-(t.dirt-1)*1.05),
      groundPressure:(s.groundPressure??1)*.81,gears:ratios(s,g+.035,g+.018,g,g,g),
      setup:{...h,bump:h.bump*(1+(t.dirt-1)*1.8),damper:h.damper*1.04,bar:[barF*.77,barR*.77],
        sidewall:h.sidewall*.9,tread:[front*1.06,rear*1.065],rack:h.rack*.97,shift:h.shift*.96}}
  }
  // Move roll stiffness aft. Keep the rear tread firm enough for the V8
  // to settle on fast straights. The prototype holds a longer first gear.
  // AWD cars keep both axles driven. FWD drivers initiate with lift-off or
  // the handbrake, then pull the nose out of the slide with the throttle.
  return {...s,grip:s.grip*.968,split:t.frontSplit??s.split,
    gears:ratios(s,t.first,.94+(t.first-1)*.52,.94,.97,.99),
    setup:{...h,bar:[barF*.83,barR*(s.drive==='FWD'?1.78:1.48)],tread:[front*t.tread[0],rear*t.tread[1]],
      rack:h.rack*1.12,shift:h.shift*.93}}
}

const cache=new Map<Body,Partial<Record<Setup,CarSpec>>>()

/** One shared immutable spec for every body/setup pair. Chassis, engine
 * output, redline and the powertrain's torque curve remain unchanged. */
export function setupSpec(body:Body,setup:Setup):CarSpec{
  let variants=cache.get(body)
  if(!variants){variants={};cache.set(body,variants)}
  const existing=variants[setup]
  if(existing)return existing
  const spec=build(body,setup)
  Object.freeze(spec.gears)
  if(spec.setup){
    Object.freeze(spec.setup.bar)
    Object.freeze(spec.setup.tread)
    Object.freeze(spec.setup)
  }
  return variants[setup]=Object.freeze(spec)
}
