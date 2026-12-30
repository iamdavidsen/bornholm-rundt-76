import type {Ride} from './battleTypes'
import {flying} from './sides'
import {icon,type SymbolName} from '../ui/elements'

/** Thumb controls are a separate layer so the rendered instruments can
 * follow the display resolution without displacing a held pointer. */
const trigger=(id:string,label:string,mark?:SymbolName)=>
  `<button type="button" class="iw-trigger" data-combat="${id}">${mark?icon(mark):''}<span>${label}</span></button>`
const panel=(id:string,label:string,mark:SymbolName)=>
  `<button type="button" class="iw-trigger" data-iw="${id}" aria-label="${label}">${icon(mark)}</button>`

export function touchControls(r:Ride){
  const jet=flying(r),car=r==='car',foot=r==='foot'
  return `<nav class="iw-fingers" aria-label="Controls">
    <div class="iw-upper">${foot?panel('supply','Vehicle drop','wheel'):''}${panel('map','Squad orders','map')}${panel('menu','Pause','pause')}</div>
    <div class="iw-left">
      ${trigger('use',jet?'Eject':foot?'Board':'Exit','exit')}
      ${car?'':trigger('ping',jet?'Decoy':'Spot','pin')}
      ${foot?trigger('crouch','Low'):trigger('camera','View','eye')}
    </div>
    <span class="iw-stick">${car?'Drive':jet?'Bank':foot?'Move':'Steer'}</span>
    <div class="iw-right">
      ${!car?trigger('aim','Aim','target'):''}
      ${!car?trigger('fire','Fire','cross'):''}
      ${r==='tank'?'':trigger('jump',car?'Brake':foot?'Jump':'Missile',car?'wheel':foot?'travel':'aircraft')}
      ${foot?trigger('grenade','Throw'):jet?trigger('grenade',r==='jet'?'Land':'Hover'):''}
      ${foot?trigger('swap','Swap','rewind'):''}
      ${!car&&!jet?trigger('reload','Load','reset'):''}
    </div>
  </nav>`
}
