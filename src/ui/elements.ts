import {paintFor,cssColour} from '../paint'
import type {Career} from '../profile'
import type {VehicleSpec} from '../render/vehicles'
import {credits,formatDistance,formatTime} from '../math'

const shapes={
  pin:'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.6"/>',
  arrow:'<path d="M3 12h17m-7-7 7 7-7 7"/>',
  enamel:'<path d="M6 4h12v5H6zm1 8h10a1 1 0 0 1 1 1v8H6v-8a1 1 0 0 1 1-1ZM9 9v3m6-3v3M6 16h12M16 4V2h-5v2M7 2H4"/>',
  wrench:'<path d="M20.5 8.5a5.9 5.9 0 0 1-7.9 5.45l-6.55 6.56a2.1 2.1 0 0 1-2.99-3l6.58-6.55a5.9 5.9 0 0 1 7.15-7.94l-3.74 3.74.96 2.86 2.85.97 3.55-3.56z"/>',
  rewind:'<path fill="currentColor" stroke="none" d="M21 5v14l-9-6.1V19L2 12 12 5v6.1z"/>',
  travel:'<path d="m3 6 6 6-6 6m8-12 6 6-6 6M21 5v14"/>',
  left:'<path d="m14 5-7 7 7 7"/>',
  right:'<path d="m10 5 7 7-7 7"/>',
  bendLeft:'<path stroke-width="2.7" d="M19 21v-6a7 7 0 0 0-7-7H4m5 5L4 8l5-5"/>',
  bendRight:'<path stroke-width="2.7" d="M5 21v-6a7 7 0 0 1 7-7h8m-5 5 5-5-5-5"/>',
  hairLeft:'<path stroke-width="2.7" d="M19 21V10a6.5 6.5 0 0 0-13 0v7m-4-4 4 4 4-4"/>',
  hairRight:'<path stroke-width="2.7" d="M5 21V10a6.5 6.5 0 0 1 13 0v7m4-4-4 4-4-4"/>',
  exit:'<path d="m9 6-6 6 6 6M3 12h18"/>',
  reset:'<path d="M5 6a9 9 0 1 1-1 10M5 2v6h6"/>',
  x:'<path d="M5 5l14 14m0-14L5 19"/>',
  pause:'<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  play:'<path fill="currentColor" stroke="none" d="m6 3 15 9-15 9z"/>',
  wheel:'<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2"/><path d="M3 9.5c5.5-2 12.5-2 18 0M3.3 13q6.7 0 7.2 8.2M20.7 13q-6.7 0-7.2 8.2"/>',
  grid:'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  map:'<path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15m8-12v15"/>',
  car:'<path d="m3 11 2.5-6h13l2.5 6M2 12l1-1h18l1 1v6H2zM5 18v2m14-2v2M5 14.5h2m10 0h2M4 10 2 9m18 1 2-1"/>',
  garage:'<path d="M2 21V7l10-4 10 4v14m-16 0V10h12v11m-12-7h12M6 18h12"/>',
  settings:'<path d="m8 3 1 2 3-1 1-2 4 1v3l2 2 2-.3 1 4-2 1-1 3 1.6 1.8-3 3-2-1-3 1-1 2-4-1v-3L5 16l-2 .4-1-4L4 11l1-3-1-2z"/><circle cx="12" cy="12" r="3.3"/>',
  record:'<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.64"/><path d="M5.5 11c.41-2.94 2.67-5.22 5.55-5.6M18.5 13c-.41 2.94-2.67 5.22-5.55 5.6"/>',
  headset:'<path d="M3 13v-2a9 9 0 0 1 18 0v2m-1 4c0 3-2 4-5 4"/><rect x="2" y="11" width="5" height="7" rx="2"/><rect x="17" y="11" width="5" height="7" rx="2"/><path d="M11 21h3"/>',
  sound:'<path d="M3 9h4l5-4v14l-5-4H3zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute:'<path d="M3 9h4l5-4v14l-5-4H3zm13 0 6 6m-6 0 6-6"/>',
  full:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  camera:'<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  cup:'<path d="M6 4h12v6a6 6 0 0 1-12 0zm6 12v5m-4 0h8M6 6H2c0 5 2 6 5 6m11-6h4c0 5-2 6-5 6"/>',
  watch:'<path d="M10 2h4m-2 0v3m5 2 2-2m-7 4v5l3 1"/><circle cx="12" cy="13" r="8"/>',
  route:'<path d="M5 19h12a3.5 3.5 0 0 0 0-7H7a3.5 3.5 0 0 1 0-7h12"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="5" r="2.5"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  bolt:'<path fill="currentColor" d="M12 2h6l-4 8h6L8 22l2-9H5z"/>',
  guide:'<path d="m12 2 9 19-9-5-9 5z"/>',
  eye:'<path d="M2 12c5-10 15-10 20 0-5 10-15 10-20 0"/><circle cx="12" cy="12" r="3"/>',
  zoom:'<path d="m16 16 6 6M7 10h6m-3-3v6"/><circle cx="10" cy="10" r="7.5"/>',
  pricetag:'<path d="M2.8 3h8.4L22 13.8l-8.2 8.1-11-10.8z"/><circle cx="7.5" cy="7.8" r="1.45"/>',
  plus:'<path d="M5 12h14M12 5v14"/>',
  minus:'<path d="M5 12h14"/>',
  target:'<path d="M12 1v6m0 10v6m11-11h-6M1 12h6"/><circle cx="12" cy="12" r="8"/>',
  lock:'<path d="M5 10h14v11H5zm3 0V6a4 4 0 1 1 8 0v4m-4 5v2"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.3"/>',
  save:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  sprint:'<path d="M4 21V4h16l-3 5 3 5H5"/><path fill="currentColor" stroke="none" d="M5 4h4v5H5zm4 5h4v5H9zm4-5h4v5h-4z"/>',
  circuit:'<path d="M8 6c3-4 12-3 12 3 0 4-6 7-9 10s-10-2-7-7z"/><path d="m6 8 4 3"/>',
  rally:'<path d="m2 18 7-13 6 13H2zm10-7 4-4 6 11h-8M6 12l3 1 2-2"/>',
  cross:'<circle cx="7" cy="6" r="2" fill="currentColor"/><path d="M2 14c6 0 7-5 13-5q4 0 7 3M2 19c6 0 7-5 13-5q4 0 7 3"/>',
  tour:'<path d="M3 5l5 4 4-6 4 6 5-4-3 12H6zM7 21h10"/>',
  duel:'<path d="M4 3l3 1 13 14-2 2L5 7zm10 16 6-6M4 18l5-6m6-4 4-5 1 4-4 4M5 14l5 5"/>',
  light:'<path d="M10 5C0 5 0 19 10 19h2V5zm6 2 6-2m-6 7 6-2m-6 7 6-2"/>',
  eclipse:'<circle cx="12" cy="12" r="6.8"/><path d="M3.3 7 6.7 5.2M17 19.5l4-3m-12-5.8a3.7 3.7 0 0 1 4-1.6M17 3.6l.5-2m0 2 2.7.6-2.7.2-.5 2-.4-2L14 4l2.5-.25M1.5 15.6l2 .4 1.4 2M8 21l2.5.8"/>',
  sun:'<circle cx="12" cy="12" r="4.3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3m-17-7 2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',
  sight:'<path stroke-width="1.6" d="m12 2.4 2.99 6.09 6.73.99-4.86 4.8 1.14 6.73-6-3.18-6 3.18 1.14-6.73-4.86-4.8 6.73-.99Z"/>',
  moon:'<path d="M20.3 14.6A9 9 0 0 1 9.4 3.7 8.76 8.76 0 1 0 20.3 14.6Z"/>',
  sunrise:'<path d="M2 17h20M6 20h12M6 17a6 6 0 0 1 12 0M12 7V2m-3 3 3-3 3 3M5.2 10.4l-2-2m15.6 2 2-2"/>',
  cloud:'<path d="M6.7 18.5a4.8 4.8 0 1 1 .35-9.59 6.7 6.7 0 0 1 13 2.12 4 4 0 0 1-1.6 7.47Z"/>',
  rain:'<path d="M5 14a4 4 0 0 1 .9-7.91A6.2 6.2 0 0 1 17.6 7a3.7 3.7 0 0 1 .81 7.3M9 13l-2 5m7-5-3 8m7-4-1.5 4"/>',
  squall:'<path d="M4.6 12.5a3.8 3.8 0 0 1 2-7.1 5.85 5.85 0 0 1 10.7 1.15 3.5 3.5 0 0 1 1.6 6.8M8 13l-4 7m9-7-5 9m10-9-5 9m8-6-3 5"/>',
  mist:'<path d="M4 10a3.3 3.3 0 0 1 3.3-3.3 5.1 5.1 0 0 1 9.8.8A3 3 0 0 1 20 10M2 13h15m4 0h1M5 17h16M3 21h5m4 0h6"/>',
  damp:'<path d="M12 2c2.4 4.4 6 7.2 6 11a6 6 0 1 1-12 0c0-3.8 3.6-6.6 6-11ZM2 21h20M9 13a3 3 0 0 0 2.2 3"/>',
  breeze:'<path d="M3 8h9a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h10a3 3 0 1 1-3 3"/>',
  split:'<path d="M13 21v-2.8c0-6-4-10-10-10m4-4-4 4 4 4M16 21V3m-4 4 4-4 4 4"/>',
  aircraft:'<path d="M12 2c1 0 1.65 2.45 1.65 4.8v1.35L22 14v2l-8.5-2.95v5.1l2.5 2.4V22l-4-1.1L8 22v-1.45l2.5-2.4v-5.1L2 16v-2l8.35-5.85V6.8C10.35 4.45 11 2 12 2Z"/>',
  link:'<path d="M10 14a5 5 0 0 0 7 0l3.3-3.3A4.95 4.95 0 0 0 13.3 3.7L11 6M14 10a5 5 0 0 0-7 0l-3.3 3.3a4.95 4.95 0 0 0 7 7L13 18"/>',
  undo:'<path d="m8 4-6 6 6 6M2 10h13a6 6 0 0 1 0 12h-2"/>',
  cameraView:'<path d="M2 6h13v13H2zm13 4 7-4v13l-7-4"/>'
}
export type SymbolName=keyof typeof shapes
export const icon=(name:SymbolName)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name]}</svg>`
export function paintChip(v:VehicleSpec,driver?:Career){
  const tone=paintFor(driver?.data.paint[v.id])
  return tone?cssColour(tone):v.color
}
export const roundel=(v:VehicleSpec,driver?:Career)=>`<b class="roundel" style="--paint:${paintChip(v,driver)}"><span>${v.number}</span></b>`
export const bars='<i class="bars"></i>'
export const flag='<svg class="flag" viewBox="0 0 37 28" aria-label="Denmark"><path fill="#cf112e" d="M0 0h37v28H0z"/><path stroke="white" fill="none" stroke-width="4" d="M14 0v28M0 14h37"/></svg>'
export const kbd=(key:string)=>`<kbd>${key}</kbd>`
export const button=(name:string,text:string,shape?:SymbolName,key='',className='secondary',title='')=>
  `<button type="button" class="${className}" data-action="${name}" ${title?'title="'+title+'" aria-label="'+title+'"':''}>${shape?icon(shape):''}${text?'<span>'+text+'</span>':''}${key?kbd(key):''}</button>`
export const tool=(name:string,shape:SymbolName,label:string,key='')=>button(name,'',shape,key,'tool',label)
export const back=(label='Back')=>button('back',label,'exit','Esc','back')
export function paceSwitch(career:Career){
  const o=career.options,on=o.notes>0
  const label=on?(o.muted||!o.volume?'Muted':'On'):'Off'
  return `<button type="button" class="pace-switch" data-action="notes" aria-pressed="${on}" title="Spoken corner calls (F4)">
    ${icon('headset')}<span>Pace notes <b>${label}</b></span>${kbd('F4')}</button>`
}
export const money=(n:number)=>`<strong>${credits(n)}</strong> kr`
export const bank=(career:Career)=>`<div class="bank">${money(career.data.cash)}</div>`
export const classFor=(s:string)=>s==='tour'?'tour':s
export const ordinal=(n:number)=>n+([11,12,13].includes(n%100)?'th':(['th','st','nd','rd'][n%10]??'th'))
export const title=(s:string,sub:string)=>`<header class="head"><div class="kicker">${bars}${sub}</div><h2>${s}</h2></header>`
export const $=<T extends HTMLElement=HTMLElement>(s:string,root:HTMLElement|Document=document)=>root.querySelector<T>(s)!
export const el=(id:string)=>document.getElementById(id)!
export const setText=(node:HTMLElement,v:string)=>{if(node.textContent!==v)node.textContent=v}
export const optDistance=(m:number,c:Career)=>{
  if(c.options.units==='km/h')return formatDistance(m)
  return m<240?Math.max(0,Math.round(m*1.0936))+' yd':(m/1609.344).toFixed(1)+' mi'
}
export const jumpDistance=(m:number,c:Career,precision=1)=>c.options.units==='km/h'?
  m.toFixed(precision)+' m':(m/.3048).toFixed(precision)+' ft'
export const optSpeed=(ms:number,c:Career)=>Math.round(ms*(c.options.units==='km/h'?3.6:2.236936))
export const stamp=(n:number)=>formatTime(n,3)
export type Screen='retake'|'replay'|'trials'|'season'|'home'|'garage'|'map'|'play'|'pause'|'options'|'brief'|'results'|'photo'|'forecast'|'credits'|'wait'
