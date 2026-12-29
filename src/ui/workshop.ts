import type {Event as Race} from '../race/events'
import type {Career} from '../profile'
import {catalog} from '../profile'
import {setups,setupSpec,type Setup} from '../drive/setups'
import type {CarSpec} from '../drive/spec'
import {VEHICLES} from '../render/vehicles'
import {back,bank,bars,button,icon,optSpeed,tool,type SymbolName} from './elements'
import {credits} from '../math'

export const setupName:Record<Setup,string>={factory:'Factory',tarmac:'Tarmac',gravel:'Gravel',slide:'Slide'}
/** Recommend the softer chassis only for a course with sustained loose
 * surfaces. Opening the comparison never changes the fitted setup. */
export function suggestedSetup(event:Race,career:Career){
  const gravel=event.kind==='cross'||(event.special?.kind==='pin'?
    event.special.gravel>=event.length*.4:event.kind==='rally')
  return gravel?'gravel':career.tune()
}
const choices:Record<Setup,[SymbolName,string]>={
  factory:['car','All roads'],tarmac:['circuit','Road racing'],gravel:['rally','Loose surfaces'],slide:['wheel','Rotation']
}
function note(spec:CarSpec,tune:Setup){
  switch(tune){
    case 'factory':return 'Original springs, tyres and gearing. The same setup you drive in time trials.'
    case 'tarmac':return 'Brake later on the road with firmer springs and stronger brakes. Expect less grip in the fields.'
    case 'gravel':return 'Shorter gears, softer springs and more travel for rough ground. Give yourself room to brake on tarmac.'
    case 'slide':return spec.drive==='FWD'?'Lift off or tap the handbrake as you turn, then use the front wheels to pull out of the slide.':
      spec.drive==='AWD'?'More power goes to the rear wheels. Turn in, add power and ease the steering back as the tail steps out.':
      'Stiffer rear roll bar and quicker steering. Feed in power as you turn. Steer into the slide to hold it.'
  }
}

function grip(label:string,value:number){
  const level=Math.round(value*100)
  const width=Math.min(100,value*75).toFixed(2)
  return `<div class="tune-row"><b>${label}</b><div><i style="width:${width}%"></i></div><strong>${level}%</strong></div>`
}
function gearChart(s:CarSpec,stock:CarSpec,c:Career){
  const top=stock.gears[4]
  return `<div class="gear-caption"><small>Speed at redline</small><span>${c.options.units}</span></div>
    <div class="gear-ladder">${s.gears.map((speed,i)=>{
      const h=(46*speed/top).toFixed(1)
      return `<div style="--max:${h}%"><span>${optSpeed(speed/3.6,c)}</span><b>${i+1}</b></div>`
    }).join('')}</div>`
}
export function workshop(c:Career,id:number,tune:Setup,confirm:boolean,brief=false){
  const v=VEHICLES[id],model=v.body,owned=c.data.owned.includes(model)
  const s=setupSpec(model,tune),base=setupSpec(model,'factory')
  const fitted=c.tune(model)
  const drive=s.drive==='AWD'?s.drive+' · '+Math.round((1-s.split)*100)+'% rear':s.drive
  const actions=setups.map((key,i)=>{
    const [shape,tip]=choices[key]
    return `<button type="button" class="tune-tab" aria-pressed="${key===tune}" data-action="tune-${key}">
      ${icon(shape)}<span><small>0${i+1} &nbsp; / &nbsp; ${tip}</small>
      <b>${setupName[key]}${owned&&fitted===key?icon('check'):''}</b></span></button>`
  }).join('')
  const price=catalog[model].price
  const can=owned||price<=c.data.cash
  const buy=owned?brief?fitted===tune?'Back to race':'Fit setup':fitted===tune?'Drive':'Fit & drive':(confirm?'Confirm':'Buy')+' · '+credits(price)+' kr'
  return `<div class="shade garage-shade"></div>
    <div class="topbar">${back(confirm?'Cancel':brief?'Race':'Garage')}${bank(c)}</div>
    <section class="workshop">
      <div class="kicker">${bars}Workshop <i>/</i> ${v.model}</div>
      <h2>${setupName[tune]}</h2>
      <div class="tune-badge">${icon('wrench')} ${drive} &nbsp; · &nbsp; ${s.power} kW</div>
      <p>${note(s,tune)}</p>
      <div class="tune-rates"><div class="tune-caption"><small>Setup comparison</small><span>Factory = 100%</span></div>
        ${grip('Road grip',s.grip/base.grip)}
        ${grip('Loose grip',s.grip*s.loose/(base.grip*base.loose))}
        ${grip('Spring rate',s.spring/base.spring)}
        ${grip('Steering rate',(s.setup?.rack??1)/(base.setup?.rack??1))}
      </div>
      ${gearChart(s,base,c)}
      <div class="tune-apply">
        ${can?button('selectCar',buy,confirm?'check':'arrow','Enter','primary'):''}
        ${confirm?button('back','Cancel','exit','Esc','secondary'):button('tryCar','Test drive','wheel',can?'X':'Enter',can?'secondary':'primary')}
      </div>
      ${owned?'':`<small class="tune-perk">All four setups included with the car.</small>`}
    </section>
    <div class="tune-tabs">${tool('previous','left','Previous setup')}${actions}${tool('next','right','Next setup')}</div>`
}
