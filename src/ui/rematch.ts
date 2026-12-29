import type {FinishLink,RivalOffer} from '../race/rivalOffer'
import type {Drive} from '../race/drive'
import type {SkyPlan} from '../world/conditions'
import {difficulty} from '../profile'
import {surfaceName} from '../race/pinCourse'
import {skySummary,weatherMark} from './forecast'
import {icon,kbd,button,roundel,bars,money,optDistance} from './elements'

/** One invitation at a time. Free roam is still the primary selection. */
export function finishButton(d:Drive,link:FinishLink,pad:boolean){
  const destination=link.destination
  const challenge='rival' in link
  const caption=challenge?(d.session?.mako?'Challenge ':'Rematch ')+link.rival.driver:
    'Next start · '+destination.place
  const sub=challenge?optDistance(link.event.length,d.career):optDistance(destination.length,d.career)
  return `<button type="button" class="finish-link" data-action="invite">
    ${challenge?roundel(link.rival):icon('sprint')}
    <span><small>${caption}</small><b>${destination.name}</b></span>
    <strong>${sub}</strong>${icon('right')}${kbd(pad?'RB':'E')}</button>`
}

export function invite(d:Drive,offer:RivalOffer,plan:SkyPlan,pad:boolean){
  const {event,rival,destination}=offer
  const c=d.career,surface=surfaceName(event.length,event.special?.kind==='pin'?event.special.gravel:0)
  return `<div class="plate-shade"></div>
  <div class="plate rematch" style="--accent:var(--turq)">
    <header>
      <div class="kicker">${bars} Head to head &nbsp; / &nbsp; ${difficulty[c.options.difficulty].name}</div>
      <h2>${roundel(rival)} ${rival.driver}</h2>
      <div class="head-sub"><b>${rival.model}</b><span>${rival.team}</span></div>
    </header>
    <canvas id="duel-map" aria-label="Follow the gold route to ${destination.name} in ${destination.place}"></canvas>
    <div class="leg-data">
      <b>${surface} &nbsp; · &nbsp; ${optDistance(event.length,c)}</b>
      <span>${icon(weatherMark(plan))} ${skySummary(plan)}</span>
    </div>
    <p>${event.description}</p>
    <div class="purse"><span>${icon('cup')}Win payout</span><b>${money(c.prize(event).total)}</b></div>
    <div class="plate-actions">
      ${button('rematch','Start duel','duel',pad?'A':'Enter','primary')}
      ${button('decline','Results','exit',pad?'B':'Esc')}
    </div>
  </div>`
}
