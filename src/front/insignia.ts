import type {Ride,Side} from './battleTypes'
import type {Kit} from './sides'

const emblems={
  human:'<path d="M32 2 58 13v21L45 51 32 62 19 51 6 34V13z" fill="none" stroke="currentColor" stroke-width="3"/><path d="m31 11-2 17-17-8 2 7 15 8v7l-10-4 3 6 10 8 10-8 3-6-10 4v-7l15-8 2-7-17 8-2-17z"/><path d="m15 17 10 5 1-4-10-4zm34 0-10 5-1-4 10-4z"/>',
  alien:'<path fill-rule="evenodd" d="M32 2q-15 7-17 25L3 13q1 23 14 31 8 6 15 18 7-12 15-18 13-8 14-31L49 27Q47 9 32 2Zm0 6c-13 12-15 26 0 42 15-16 13-30 0-42ZM13 26l12 16Q17 39 13 26Zm38 0L39 42Q47 39 51 26Z"/><path d="M32 16c-7 12-7 15 0 25 7-10 7-13 0-25Z"/>'
}
export const badge=(side:Side)=>`<svg class="iw-badge" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">${emblems[side]}</svg>`

const silhouettes:Record<Ride|Kit,string>={
  foot:'<path d="M16 32V20l6-3h4l-3-7 1-5 5-3h6l6 3 1 5-3 7h3l6 3v12H36l-4-5-4 5ZM25 9l2 5h10l2-5ZM17 23v6h6v-8Zm30 0-6-2v8h6Z" fill-rule="evenodd"/>',
  tank:'<path d="M5 22h45l6 3-4 7H12ZM2 20l5-7h9l5-6h12l4 4 25-2v3l-25 2 8 1 9 5ZM22 5V3h8v2z"/>',
  aa:'<path d="M3 22h48l5 4-6 6H12ZM1 20l4-7h10V9h12l26-8 1 2-17 7 22-4 .4 2-27 7h16l6 5H1ZM8 3h7v8H8z"/>',
  skimmer:'<path fill-rule="evenodd" d="M3 27 9 15l10-4 3-5 15 1 18 9 7 7-14-2-12 7-18 1-6-5ZM14 19a4 4 0 1 1 8 0 4 4 0 1 1-8 0Zm13 0a3 3 0 1 1 6 0 3 3 0 1 1-6 0Z"/><path d="M40 11l13-1 8 4-7 1ZM15 32h20l-8 2H17Z"/>',
  car:'<path fill-rule="evenodd" d="M4 23v-8l9-1 8-6h17l10 7 10 2 4 5-1 5H4ZM22 11l-5 4h12v-4Zm10 0v4h11l-6-4ZM10 26a6 6 0 1 0 12 0 6 6 0 1 0-12 0Zm32 0a6 6 0 1 0 12 0 6 6 0 1 0-12 0Z"/><circle cx="16" cy="26" r="4.5"/><circle cx="48" cy="26" r="4.5"/>',
  jet:'<path d="M1 26 4 6l12 11 22-4 5-4h5l5 3 10 3-14 3-11 1-8 11-9 2 4-10-9 2zM16 13 12 3l7 3 4 6z"/>',
  fighter:'<path fill-rule="evenodd" d="M1 8q18 5 30 3L52 7l-5 6q14 1 16 6l-24 2L8 32l11-12Q2 18 1 8Zm12 6 17 2-12 1z"/><path d="M8 3l13 3 10 2-10 2-8-2z"/>',
  line:'<path d="M4 11h29l7 3h19v4H40l-6 4 2 9h-8l-1-10h-9l-3 9H8l3-12H4ZM18 6h15v3H18Z"/>',
  breach:'<path d="M3 22 17 13h44v5H27l-5 4h-5l-9 8H3ZM31 20h17v4H31ZM6 13h5v3H6Z"/>',
  recon:'<path d="M3 18h39v-3h19v3H46v3H22l-2 7h-5v-6L3 27ZM15 9h5l2 2h10l2-2h6v7H15Z"/>'
}
export const shape=(key:Ride|Kit)=>`<svg class="iw-silhouette" viewBox="0 0 64 36" fill="currentColor" aria-hidden="true">${silhouettes[key]}</svg>`
export const key=(value:string)=>`<kbd>${value}</kbd>`
export const act=(id:string,label:string,style='',selected?:boolean,desc?:string)=>
  `<button type="button" class="iw-action ${style}" data-iw="${id}"${selected===undefined?'':' aria-pressed="'+selected+'"'}${desc?' title="'+desc+'" aria-label="'+desc+'"':''}>${label}</button>`
export const ticks=`<svg viewBox="0 0 36 16" aria-hidden="true" fill="currentColor"><path d="M6 0h8L8 16H0ZM17 0h8l-6 16h-8ZM28 0h8l-6 16h-8Z"/></svg>`
export const arrow=`<svg aria-hidden="true" viewBox="0 0 36 16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M2 8h30m-7-7 8 7-8 7"/></svg>`
export const clock=(secs:number)=>String(Math.floor(secs/60)).padStart(2,'0')+'∶'+String(Math.floor(secs%60)).padStart(2,'0')
export const distance=(metres:number)=>metres<995?Math.round(metres)+' m':(metres*.001).toFixed(1)+' km'
