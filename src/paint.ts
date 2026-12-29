import type {Progress} from './profile'

export const finishes=['gloss','satin','metallic'] as const
export type Finish=typeof finishes[number]
export interface Paint {colour:string;finish:Finish}
export interface Pigment {
  /** Stable save key, independent of the order of the paint cards. */
  id:string
  name:string
  hex:number
  /** A trip, exhibition or championship completion in the existing logbook. */
  earn?:string
}

export const palette:readonly Pigment[]=[
  {id:'signal',name:'Signal Red',hex:0xda3029},
  {id:'ember',name:'Blood Orange',hex:0xf5621c},
  {id:'canary',name:'Sunflower',hex:0xffcb24},
  {id:'cream',name:'Parchment',hex:0xf4ecc9},
  {id:'spruce',name:'Spruce',hex:0x104737},
  {id:'jade',name:'Sea Glass',hex:0x6ab8a3},
  {id:'cobalt',name:'Cobalt',hex:0x174c9b},
  {id:'midnight',name:'Midnight Blue',hex:0x192644},
  {id:'cherry',name:'Black Cherry',hex:0x70182e},
  {id:'rose',name:'Wild Rose',hex:0xd7798d},
  {id:'ice',name:'Polar White',hex:0xf5f8fa},
  {id:'black',name:'Raven',hex:0x101419},
  {id:'ochre',name:'Svaneke Ochre',hex:0xd68b36,earn:'east'},
  {id:'blue',name:'Gudhjem Blue',hex:0x5baade,earn:'villages'},
  {id:'granite',name:'Hammer Granite',hex:0x655960,earn:'granite'},
  {id:'teal',name:'Rønne Teal',hex:0x008792,earn:'west'},
  {id:'sand',name:'Dueodde Sand',hex:0xddc18e,earn:'south'},
  {id:'alloy',name:'Mako Silver',hex:0x9caebd,earn:'mako'},
  {id:'violet',name:'Eclipse Violet',hex:0x9251d4,earn:'eclipse'},
  {id:'gold',name:'Trophy Gold',hex:0xb99744,earn:'cup'}
]
const byId=new Map(palette.map(p=>[p.id,p]))
export const paintFor=(choice?:Paint)=>choice?byId.get(choice.colour):undefined
export const prizePaint=(earn:string)=>palette.find(p=>p.earn===earn)
export const cssColour=(p:Pigment)=>'#'+p.hex.toString(16).padStart(6,'0')

// Completions are permanent even if you start a fresh run of the same
// cup or trip. Existing drivers keep the rewards they have already earned.
export function earned(p:Progress,earn?:string){
  if(earn==='cup')return Object.values(p.season).some(s=>s&&s.finishes>0)
  if(earn==='mako'||earn==='eclipse')return Object.keys(p[earn]).length>0
  return !earn||p.trips[earn]?.done===true
}

export function validPaint(s:Progress,value:unknown):value is Paint{
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const p=value as Paint
  const pigment=paintFor(p)
  return !!pigment&&finishes.includes(p.finish)&&earned(s,pigment.earn)
}
