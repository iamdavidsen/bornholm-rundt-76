import {prizePaint,cssColour} from '../paint'
import type {Drive} from '../race/drive'
import {VEHICLES} from '../render/vehicles'
import {bank,bars,button,money,optDistance,optSpeed,roundel,stamp} from './elements'

type ResultPanel={
  heading:string
  label?:string
  accent?:string
  note:string
  results:string
  pay?:string
  actions:string
  onward?:string
}
export const payout=(text:string,amount:number)=>`<span>${text} <b>${money(amount)}</b></span>`

/** Give the photo the full frame. Keep the time, the classification as of
 * the crossing, and the next action together on one side of the shot. */
export function podium(d:Drive,panel:ResultPanel){
  const s=d.session!,q=s.result!,v=VEHICLES[s.player.id],c=d.career
  const cls=s.event.special?.kind==='cup'?'cup-finish':d.watch?'trial-sheet':'finish'
  const prize=q.paintAward&&prizePaint(q.paintAward)
  const speed=optSpeed(s.player.car.speed,c)
  return `<div class="plate-shade"></div>
  <div class="plate ${cls}" style="--accent:${panel.accent??'var(--gold)'}">
    <header>
      <div class="kicker">${bars}<span>${panel.label??s.event.name}</span></div>
      <h2>${panel.heading}</h2>
      <div class="plate-time"><time>${stamp(q.time)}</time><span>${panel.note}</span></div>
    </header>
    <div class="plate-list" tabindex="0">${panel.results}</div>
    ${prize?`<div class="new-colour" style="--pigment:${cssColour(prize)}">${prize.name} <span>Paint unlocked</span></div>`:''}
    ${q.total?`<section class="plate-prize">
      ${panel.pay?`<div>${payout('Race',q.base)}${panel.pay}</div>`:''}
      <div><b>+${money(q.total)}</b>${bank(c)}</div>
    </section>`:''}
    <div class="plate-actions">${panel.actions}</div>
    ${panel.onward??''}
  </div>
  <div class="plate-stamp">
    ${roundel(v,c)}
    <div><small>${optDistance(s.routeFor().length,c)} &nbsp; / &nbsp; ${speed} ${c.options.units} at the line</small><b>${v.model}</b></div>
    ${button('capture','Save photo','camera','X','tool','Save finish photo')}
  </div>`
}
