import type {Drive} from '../race/drive'
import {grids,maxVia,surfaceName,type PinPlanner} from '../race/pinCourse'
import type {PinStyle} from '../race/pinRace'
import {button,icon,kbd,money,optDistance,stamp,tool} from './elements'

export function pinLegend(p:PinPlanner){
  return p.route?`<span class="pin-key">${icon('route')} ${p.route.style==='quick'?'Quick':'Scenic'}</span>
    ${p.alternate?`<span class="pin-key alt">${icon('route')} ${p.alternate.style==='quick'?'Quick':'Scenic'}</span>`:''}`:''
}
function stopTools(p:PinPlanner){
  const n=p.via.length,waiting=p.routes.reason==='finish'
  return `<div class="stops" role="group" aria-label="Shape the route">
    <button data-action="pinAdd" title="Keep this point and choose another (V)" ${!p.route||waiting||n>=maxVia?'disabled':''}>
      ${icon('plus')}<span>Add stop</span>${kbd('V')}</button>
    <button data-action="pinLoop" title="Return to the starting line (R)" aria-pressed="${p.loop}">
      ${icon('reset')}<span>Loop</span>${kbd('R')}</button>
    <button data-action="pinUndo" title="Remove the last stop (Backspace)" ${n?'':'disabled'}>
      ${icon('undo')}<span>Undo</span>${kbd('⌫')}</button>
  </div>`
}
export function pinCard(d:Drive,p:PinPlanner){
  const route=p.route,event=p.event
  const head=`<div class="map-tabs">${tool('previous','left','Previous town')}<strong>Quick race</strong>${tool('next','right','Next town')}</div>`
  const count=p.via.length
  const total=count+Number(!!route?.turnaround)
  const small=`<div class="tag">${icon('pin')}From ${route?.from??d.net.town(p.origin??d.car).name}${total?' · '+total+(total===1?' stop':' stops'):''}${p.loop&&!route?' · Loop':''}</div>`
  if(!route||!event){
    const waiting=p.routes.reason==='finish'
    const detail=p.routes.reason==='near'?'Choose a road at least '+optDistance(500,d.career)+' away to leave room for the grid and the finish.':
      waiting?'Click the map or use the arrows to choose '+(p.loop?'the last stop before you race home.':'a finish. Your numbered stops stay in order.'):
      p.routes.reason==='order'?'These roads don’t connect in that order. Move the last point or undo a stop.':
      'There’s no clear grid or finish on this route. Choose another road or use the arrows to try a nearby town.'
    return head+`<section class="pin-race pin-empty">${small}
      <h3>${waiting?p.loop?'Pick a stop':'Pick a finish':'Try another road'}</h3>
      ${stopTools(p)}<p>${detail}</p>
      ${button('next','Try next town','arrow','','primary')}
      ${button('pin','Back to events','map','X','bare')}</section>`
  }
  const course=(key:PinStyle)=>{
    const choice=p.routes[key]
    return `<button type="button" class="pin-path" data-action="pin-${key}" aria-pressed="${route.style===key}" ${choice?'':'disabled'}>
      <span>${key==='quick'?'Quick':'Scenic'}</span><b>${choice?optDistance(choice.length,d.career):'—'}</b></button>`
  }
  const surface=surfaceName(route.length,route.gravel)
  const rough=Math.max(1,Math.min(99,Math.round(100*route.gravel/route.length)))
  const cars=grids.map(f=>`<button type="button" data-action="pin-${f}" aria-label="${f} cars" aria-pressed="${p.field===f}" ${f<=route.maxField?'':'disabled title="The road is too short or narrow for this grid"'}>${f}</button>`).join('')
  const through=(route.via??[]).map((s,i)=>(i+1)+' '+d.net.town(s).name)
  if(route.turnaround)through.push((count+1)+' '+d.net.town(route.turnaround).name)
  const note=event.special?.kind==='pin'?event.special.benchmark:undefined
  const hint=note?'Time to beat · '+stamp(note.gates.at(-1)!):
    through.length?through.join('  /  '):'Pick a finish. Add a stop to keep it and choose the next point.'
  return head+`<section class="pin-race" aria-label="Quick race">
    <div class="pin-town">
      <div>${small}<h3>${p.loop?event.name:route.to}</h3></div>
      ${button('shareRace','Copy link','link','C','pin-copy','Copy a race link with the route, field and forecast (C)')}
    </div>
    ${stopTools(p)}<p class="pin-hint${note?' pin-best':''}" title="${hint}">${hint}</p>
    <div class="pin-line"><small>Route</small><span>${surface==='Mixed'?rough+'% gravel':surface==='Road'?'Tarmac':'Gravel'}</span></div>
    <div class="pin-paths">${course('quick')}${course('scenic')}</div>
    <div class="pin-line"><small>Cars</small><span>${route.maxField<20?'Room for '+route.maxField:p.field===2?'Head to head':'You + '+(event.field-1)+' rivals'}</span></div>
    <div class="pin-grid">${cars}</div>
    <div class="purse"><span>${icon('cup')}Win payout</span><b>${money(d.career.prize(event).total)}</b></div>
    ${button('pinStart','Race here','arrow','Enter','primary')}</section>`
}
