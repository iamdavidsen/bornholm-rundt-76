import type {Event as RaceEvent} from '../race/events'
import type {Drive} from '../race/drive'
import {makoPlan,makoSplits} from '../race/makoFlight'
import {entryList} from '../race/session'
import {VEHICLES} from '../render/vehicles'
import {difficulty,showroom} from '../profile'
import {skyAt} from '../world/conditions'
import {back,bank,bars,button,paceSwitch,icon,money,optDistance,optSpeed,roundel,stamp,tool} from './elements'
import {timing} from './forecast'
import {payout,podium} from './podium'
import {setupName} from './workshop'

export function isExhibition(e:RaceEvent){
  const show=e.special?.kind
  return show==='mako'||show==='eclipse'||show==='crossring'||show==='split'
}

export function exhibitionBrief(d:Drive,e=d.exhibition){
  const c=d.career,v=c.car,kit=c.tune()
  const dirt=e.special?.kind==='crossring',show=e.special?.kind==='eclipse'
  const split=e.special?.kind==='split'?e.special.plan:null
  const title=split?'Split <em>Second</em>':dirt?'Dirt <em>Circuit</em>':show?'Third <em>Light</em>':'Runway <em>29</em>'
  const plan=c.forecast(e.id),weather=skyAt(plan),level=c.options.difficulty
  const roads=c.data.split[v.body]
  const record=split?roads:c.data[dirt?'crossring':show?'eclipse':'mako'][v.body],prize=c.prize(e)
  const timingBar=split?
    `<div class="dirt-fork seconds">
      <span>↰  Gravel<b>${optDistance(split.gravel.length,c)}</b><small>${roads?.gravel?stamp(roads.gravel):'Brake early'}</small></span>
      <span>↑  Tarmac<b>${optDistance(split.tarmac.length,c)}</b><small>${roads?.tarmac?stamp(roads.tarmac):'Carry speed'}</small></span>
    </div>`:
    dirt?
    `<div class="dirt-fork"><span>Red <b>High jump</b></span><span>Teal <b>Quick line</b></span></div>`:
    show?
    `<div class="opponents">${entryList(e,v.id).slice(0,2).map(i=>{
      const rival=VEHICLES[i]
      return `<span>${roundel(rival)}${rival.driver}</span>`
    }).join('')}</div>`:
    `<div class="flight-clock">${icon('aircraft')}<span>Time to beat</span><strong>${stamp(makoPlan(v.body,kit,level,weather.damp,weather.rain).finish)}</strong></div>`
  const hint=split?
    `For the shortcut, stay left and brake to ${optSpeed(35/3.6,c)} ${c.options.units}. Stay right to pass the cars slowing for gravel.`:
    dirt?kit==='gravel'?
    'Gravel fitted. Keep straight over the crest and brake as the tyres touch down.':
    'For better grip and softer landings, <button class="sky-choice" data-action="fitSetup">try the Gravel setup</button>. It’s free.':
    show?c.options.air===2?'The portal opens over Hasle. Beat both cars to the line for a medal in this car.':
    'Race with your current sky settings or <button class="sky-choice" data-action="invasion">enable Invasion</button> for the full battle.':
    'The pilot sets a flight plan for your car and the weather. Once you launch, the time is fixed.'
  return `<div class="veil"></div><section class="dialog exhibition${split?' split-second':dirt?' dirt-circuit':show?' third-light':''}">
    <div class="mako-cover">
      <div class="exhibition-nav">${back()}${button('shareVenue','Copy link','link','C','back','Copy a link to this exhibition (C)')}</div>
      <div>
        <div class="kicker">${bars} Exhibition <i>/</i> ${split?e.place:show?'Hasle':'Rønne Airfield'}</div>
        <h2>${title}</h2>
        <p>${split?'Start on gravel. At the fork, cut left onto Brændesgårdvej or stay on tarmac. Watch for rivals rejoining at Ibsker before the sprint to Svaneke.':dirt?'Race five rivals over two laps. Both jumps count. Brake early for the tight right after landing.':show?e.description:'Launch beside the Mako. Turn right off the runway and race down Kystvejen to Boderne. The jet crosses your road twice before the finish.'}</p>
        <div class="mako-data">
          <div><small>${split?'Fork in':dirt?'Gravel':'Road'}</small><b>${optDistance(split?.fork??e.length,c)}</b></div>
          <div><small>Car best</small><b>${record?stamp(record.best):'—'}</b></div>
          <div><small>Top win</small><b>${record?.medal?difficulty[record.medal-1].name:'—'}</b></div>
        </div>
      </div>
    </div>
    <div class="flight-data">
      <div class="pane-title">${paceSwitch(c)}${bank(c)}</div>
      <div>
        <div class="entry">${roundel(v,c)}<div><small>${setupName[kit]} setup</small><b>${v.model}</b></div>
          ${tool('fitSetup','wrench','Compare setups','T')}${tool('garage','garage','Garage','G')}</div>
        ${timingBar}
        <div class="switches">${difficulty.map(({name},i)=>`<button data-action="difficulty-${i}" class="${level===i?'on':''}" aria-pressed="${level===i}">${name}</button>`).join('')}</div>
        <p data-flight-status aria-live="polite">${hint}</p>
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

export function flightResult(d:Drive,flyby=false,onward=''){
  const s=d.session!,q=s.result!,m=s.mako!,c=d.career
  const wins=Object.values(c.data.mako).filter(a=>a.medal>0).length
  const rows=makoSplits.map((mark,i)=>{
    const gate=s.event.gates.findIndex(g=>Math.abs(g.s-mark)<.1)
    if(gate<0)return ''
    return `<div><span>Pass ${i+1}</span>${gap(s.player.gateTimes[gate],i?m.second:m.first)}</div>`
  }).join('')
  return podium(d,{
    onward,heading:q.place===1?'Victory':'Jet wins',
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
      ${button('replay','Race again','reset','R','bare')}${button('raceSetup','Race setup','wrench','T','bare')}${button('garage','Garage','garage','G','bare')}`
  })+(flyby?`<div class="mako-caption kicker">${icon('aircraft')} Mako <i>/</i> Finish replay</div>`:'')
}
