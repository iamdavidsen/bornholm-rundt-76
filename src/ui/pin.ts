import type {Drive} from '../race/drive'
import {grids,surfaceName,type PinPlanner} from '../race/pinCourse'
import type {PinStyle} from '../race/pinRace'
import {button,icon,money,optDistance,tool} from './elements'

export function pinLegend(p:PinPlanner){
  return p.route?`<span class="pin-key">${icon('route')} ${p.route.style==='quick'?'Quick':'Scenic'}</span>
    ${p.alternate?`<span class="pin-key alt">${icon('route')} ${p.alternate.style==='quick'?'Quick':'Scenic'}</span>`:''}`:''
}
export function pinCard(d:Drive,p:PinPlanner){
  const route=p.route,event=p.event
  const head=`<div class="map-tabs">${tool('previous','left','Previous town')}<strong>Quick race</strong>${tool('next','right','Next town')}</div>`
  if(!route||!event){
    const detail=p.routes.reason==='near'?'Choose a road at least '+optDistance(500,d.career)+' away to leave room for the grid and the finish.':'There’s no clear grid or finish on this route. Choose another road or use the arrows to try a nearby town.'
    return head+`<div class="pin-empty"><div class="tag">${icon('pin')}From ${d.town}</div>
      <h3>Pick a finish</h3><p>${detail}</p>
      ${button('next','Try next town','arrow','','primary')}
      ${button('pin','Back to events','map','X','bare')}</div>`
  }
  const course=(key:PinStyle)=>{
    const choice=p.routes[key]
    return `<button type="button" class="pin-path" data-action="pin-${key}" aria-pressed="${route.style===key}" ${choice?'':'disabled'}>
      <span>${key==='quick'?'Quick':'Scenic'}</span><b>${choice?optDistance(choice.length,d.career):'—'}</b></button>`
  }
  const surface=surfaceName(route.length,route.gravel)
  const rough=Math.max(1,Math.min(99,Math.round(100*route.gravel/route.length)))
  const cars=grids.map(f=>`<button type="button" data-action="pin-${f}" aria-label="${f} cars" aria-pressed="${p.field===f}" ${f<=route.maxField?'':'disabled title="The road is too short or narrow for this grid"'}>${f}</button>`).join('')
  return head+`<section class="pin-race" aria-label="Quick race">
    <div class="tag">${icon('pin')}From ${route.from}</div>
    <h3>${route.to}</h3>
    <p>Pick a finish on the map or use the arrows to switch towns.</p>
    <div class="pin-line"><small>Route</small><span>${surface==='Mixed'?rough+'% gravel':surface==='Road'?'Tarmac':'Gravel'}</span></div>
    <div class="pin-paths">${course('quick')}${course('scenic')}</div>
    <div class="pin-line"><small>Cars</small><span>${route.maxField<20?'Room for '+route.maxField:p.field===2?'Head to head':'You + '+(event.field-1)+' rivals'}</span></div>
    <div class="pin-grid">${cars}</div>
    <div class="purse"><span>${icon('cup')}Win payout</span><b>${money(d.career.prize(event).total)}</b></div>
    ${button('pinStart','Race here','arrow','Enter','primary')}</section>`
}
