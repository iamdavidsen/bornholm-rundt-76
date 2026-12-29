import type {Drive} from '../race/drive'
import {makoPlan,makoSplits} from '../race/makoFlight'
import {difficulty,showroom} from '../profile'
import {skyAt} from '../world/conditions'
import {back,bank,bars,button,icon,money,optDistance,roundel,stamp,tool} from './elements'
import {timing} from './forecast'
import {payout,podium} from './podium'
import {setupName} from './workshop'

export function flightBrief(d:Drive){
  const c=d.career,v=c.car,e=d.exhibition,kit=c.tune()
  const plan=c.forecast(e.id),weather=skyAt(plan),level=c.options.difficulty
  const flight=makoPlan(v.body,kit,level,weather.damp,weather.rain)
  const record=c.data.mako[v.body],prize=c.prize(e)
  return `<div class="veil"></div><section class="dialog exhibition">
    <div class="mako-cover">
      ${back()}
      <div>
        <div class="kicker">${bars} Exhibition <i>/</i> Rønne Airfield</div>
        <h2>Runway <em>29</em></h2>
        <p>Launch beside the Mako. Turn right off the runway and race down Kystvejen to Boderne. The jet crosses your road twice before the finish.</p>
        <div class="mako-data">
          <div><small>Road</small><b>${optDistance(e.length,c)}</b></div>
          <div><small>Car best</small><b>${record?stamp(record.best):'—'}</b></div>
          <div><small>Top win</small><b>${record?.medal?difficulty[record.medal-1].name:'—'}</b></div>
        </div>
      </div>
    </div>
    <div class="flight-data">
      <div class="pane-title"><div class="kicker">Race the Mako</div>${bank(c)}</div>
      <div>
        <div class="entry">${roundel(v)}<div><small>${setupName[kit]} setup</small><b>${v.model}</b></div>
          ${tool('fitSetup','wrench','Compare setups','T')}${tool('garage','garage','Garage','G')}</div>
        <div class="flight-clock">${icon('aircraft')}<span>Time to beat</span><strong>${stamp(flight.finish)}</strong></div>
        <div class="switches">${difficulty.map(({name},i)=>`<button data-action="difficulty-${i}" class="${level===i?'on':''}" aria-pressed="${level===i}">${name}</button>`).join('')}</div>
        <p data-flight-status aria-live="polite">The pilot sets a flight plan for your car and the weather. Once you launch, the time is fixed.</p>
      </div>
      ${timing(plan,'Start conditions')}
      <div>
        <div class="purse"><span>${icon('cup')} Win payout</span><b>${money(prize.total)}</b></div>
        ${button('start','Start race','arrow','Enter','primary')}
      </div>
    </div>
  </section>`
}

function gap(time:number,flight:number){
  const n=Math.round(time*1000)-Math.round(flight*1000)
  return `<b class="${n>0?'slower':'quicker'}">${n>0?'+':n<0?'−':''}${(Math.abs(n)*.001).toFixed(3)} s</b>`
}

export function flightResult(d:Drive,flyby=false){
  const s=d.session!,q=s.result!,m=s.mako!,c=d.career
  const wins=Object.values(c.data.mako).filter(a=>a.medal>0).length
  const rows=makoSplits.map((mark,i)=>{
    const gate=s.event.gates.findIndex(g=>Math.abs(g.s-mark)<.1)
    if(gate<0)return ''
    return `<div><span>Pass ${i+1}</span>${gap(s.player.gateTimes[gate],i?m.second:m.first)}</div>`
  }).join('')
  return podium(d,{
    heading:q.place===1?'Victory':'Jet wins',
    label:'Runway 29 &nbsp; / &nbsp; '+difficulty[c.options.difficulty].name,
    note:q.personalBest?'Car best':'Best '+stamp(q.best),
    results:`<div class="flight-sheet">
      <div><span>${icon('aircraft')} Mako</span><time>${stamp(m.finish)}</time></div>
      ${rows}
      <div><span>Finish</span>${gap(q.time,m.finish)}</div>
      <div><small>Cars with a win</small><strong>${wins} / ${showroom.length}</strong></div>
    </div>`,
    pay:q.bonus?payout('First win in this car',q.bonus):'',
    actions:`${button('finish','Free roam','arrow','Enter','primary')}${button('watch','Watch replay','cameraView','V')}
      ${button('replay','Race again','reset','','bare')}${button('garage','Garage','garage','G','bare')}`
  })+(flyby?`<div class="mako-caption kicker">${icon('aircraft')} Mako <i>/</i> Finish replay</div>`:'')
}
