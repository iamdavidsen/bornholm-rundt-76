import {championships,currentCup} from '../race/championship'
import {skillPrizes} from '../race/skillPrizes'
import {sharedSplit} from '../race/invitation'
import {signed} from '../race/ghost'
import {isExhibition} from './exhibition'
import {payout,podium} from './podium'
import {setupName,suggestedSetup} from './workshop'
import {broadcast} from '../audio/radio'
import {routeBadge} from './routeBadge'
import {pinCard} from './pin'
import {surfaceName} from '../race/pinCourse'
import {challengePanel} from './challenges'
import {elevation} from './trials'
import {canCall} from '../race/navigator'
import type {Drive} from '../race/drive'
import {timing,skySummary,weatherMark} from './forecast'
import type {IslandClock} from '../race/sky'
import {categories,type Event as RaceEvent} from '../race/events'
import type {Career} from '../profile'
import {jumpTargets,difficulty,catalog,showroom,airModes,cameraNames,handlingModes,steeringModes,qualityNames,scaleNames,padFeedback,noteLevels} from '../profile'
import {VEHICLES} from '../render/vehicles'
import {SPECS} from '../drive/spec'
import {distance,formatTime,credits} from '../math'
import type {Atlas} from './atlas'
import {airfield} from '../world/airfield'
import {icon,button,kbd,bars,paceSwitch,roundel,paintChip,flag,tool,back,bank,money,ordinal,title,jumpDistance,optDistance,optSpeed,stamp,type SymbolName} from './elements'

const topBar=(career:Career,id:number,pad:boolean)=>`<div class="topbar garage-tools">${back()}<div>${button('paint','Paint','enamel',pad?'RB':'C','fit-link','Paint shop')}${button('workshop',setupName[career.tune(VEHICLES[id].body)]+' setup','wrench',pad?'Y':'T','fit-link','Workshop')}${bank(career)}</div></div>`
const control=(key:string,name:string)=>`<div>${kbd(key)}<span>${name}</span></div>`
const stats=(value:string,label:string)=>`<div><small>${label}</small><b>${value}</b></div>`
const prize=(career:Career,event:RaceEvent)=>career.prize(event).total
const forward=(name:string,text:string,extra='Enter')=>button(name,text,'arrow',extra,'primary')
export function home(career:Career){
  const c=career.car,book=career.data.season,cup=championships[currentCup(book)]
  const entry=cup&&book[cup.id]?.entry
  const title=entry?cup.name+' · Round '+(entry.rounds.length+1)+'/'+cup.events.length:'Championships'
  return `
  <div class="shade main-shade"></div>
  <div class="home-actions">${button('radio',career.options.radio?broadcast[career.options.radio].name:'Radio','record','F2','tool radio-button','Radio · Next track (F2)')}${tool('mute',career.options.muted?'mute':'sound','Audio on or off','N')}${tool('settings','settings','Settings','O')}${tool('fullscreen','full','Full screen','F')}</div>
  <div class="home">
    <div class="kicker mast-label">${bars}<span>Svaneke</span><i>/</i> Danmark ${flag}</div>
    <h1>Bornholm<br>Rundt <em>’76</em></h1>
    <div class="home-items">
      ${forward('play',career.data.mileage>300?'Continue driving':'Start driving')}
      <button class="cup-link war-link" data-action="invasion" title="Island War · Choose a team and fight for Bornholm">
        ${icon('target')}<span>Island War</span><small>Solo combat</small>${kbd('I')}
      </button>
      ${button('season',title,'cup','Y',entry?'cup-link resume-cup':'cup-link',entry?'Championships · Resume '+title:'')}
      <div class="shows">
        ${button('exhibit','Runway 29','aircraft','X','cup-link mako-link','Race the Mako at Runway 29')}
        ${button('eclipse','Third Light','eclipse','B','cup-link eclipse-link')}
        ${button('circuit','Dirt Circuit','rally','C','cup-link circuit-link')}
        ${button('split','Split Second','split','Q','cup-link split-link')}
      </div>
      <div class="shortcuts">
        ${button('map','Island map','map','M','bare')}
        ${button('garage','Garage','garage','G','bare')}
      </div>
    </div>
  </div>
  <div class="home-bottom">
    <button class="footer-link" data-action="controls">${icon('info')} How to play</button>
    <div class="caption"><div><small>${c.team}</small><b>${c.model}</b></div>${roundel(c,career)}</div>
  </div>
  ${!career.persistent?'<span class="save-warning">Local saves are unavailable in this browser</span>':''}`
}
const bar=(label:string,n:number,value:string,tip:string)=>`<div title="${tip} · Sport">
  <span>${label}<b>${value}</b></span><div class="track"><div style="width:${Math.max(0,Math.min(100,n))}%"></div></div></div>`
export function garage(career:Career,id:number,confirm=false,pad=false){
  const car=VEHICLES[id],model=car.body,cat=catalog[model],s=SPECS[model]
  const owned=career.data.owned.includes(model)
  const units=career.options.units
  const speed=(kmh:number)=>optSpeed(kmh/3.6,career)+' '+units
  const price=owned?0:cat.price
  const can=price<=career.data.cash
  const selected=career.data.current===id
  const models=showroom.map((body,i)=>{
    const v=VEHICLES.find(a=>a.body===body)!
    const owned=career.data.owned.includes(body)
    const afford=!owned&&catalog[body].price<=career.data.cash
    return `<button data-action="model-${body}" aria-pressed="${body===model}" class="model ${body===model?'chosen':''}" style="--body:${paintChip(body===model?car:body===career.car.body?career.car:v,career)}"><b>${v.model}</b><span>${String(i+1).padStart(2,'0')}</span>
      <small${afford?' class="affordable" title="Within budget"':''}>${owned?icon('check')+'Owned':(afford?icon('pricetag'):'')+money(catalog[body].price)}</small></button>`
  }).join('')
  const colours=VEHICLES.filter(c=>c.body===model).map(v=>{
    const colour=paintChip(v,career)
    const gradient='linear-gradient(112deg,'+colour+' 42%,'+v.stripe+' 43% 55%,'+v.accent+' 56% 65%,'+colour+' 66%)'
    return `<button data-action="colour-${v.id}" class="chip ${v.id===id?'active':''}" style="--livery:${gradient}" title="${v.team} · ${v.number}" aria-label="${v.team} number ${v.number}"><span>${v.number}</span></button>`
  }).join('')
  return `<div class="shade garage-shade"></div>${topBar(career,id,pad)}
    <div class="garage-info">
      ${title(car.model,'Garage &nbsp; / &nbsp; '+String(showroom.indexOf(model)+1).padStart(2,'0')+' of '+showroom.length+' &nbsp; / &nbsp; '+cat.tag)}
      <p>${cat.description}</p>
      <div class="specs">${stats(s.drive,'Drive')}${stats(s.power+' kW','Wheel power')}${stats(credits(s.mass)+' kg','Weight')}</div>
      <div class="barspec">${career.tune(model)==='factory'?'':'<small class="stock-tip">Factory performance</small>'}
        ${bar('Top speed',cat.top/3,speed(cat.top),'Flat asphalt at full throttle')}
        ${bar('0–'+speed(100),100-(cat.launch-4)*18,cat.launch.toFixed(2)+' s','Standing start on dry asphalt')}
        ${bar('Road grip',cat.grip/1.4*100,cat.grip.toFixed(2)+' g','Cornering on dry asphalt from '+speed(165))}
        ${bar('Grass climb',(24-cat.climb)*9.1,cat.climb.toFixed(2)+' s','Standing start up a 300 m meadow with 22 m of elevation gain')}
      </div>
      <div class="gar-colours">
        <small>${car.team} <em>/</em> Nº ${car.number}${career.data.jumps[model]?' <em>/</em> Best jump '+jumpDistance(career.data.jumps[model]!,career):''}</small><div class="chips">${colours}</div>
      </div>
      <div class="purchase">
      ${can?forward('selectCar',selected?'Drive this car':owned?'Switch car':confirm?'Confirm · '+credits(price)+' kr':'Buy · '+credits(price)+' kr'):
        '<div class="locked">'+icon('lock')+credits(price-career.data.cash)+' kr to go</div>'}
      ${confirm?button('back','Cancel',undefined, 'Esc','bare'):button('tryCar','Test drive','wheel','X','secondary trial-button','Test this car for two minutes')}
      </div>
    </div>
    <div class="orbit-tip">${icon('reset')} Drag to look around</div>
    <div class="model-line">${tool('previous','left','Previous car')}<div class="model-track" aria-label="Available cars">${models}</div>${tool('next','right','Next car')}</div>`
}
const progress=(d:Drive)=>{
  const c=d.career.data
  const won=Object.values(c.records).filter(a=>a.place===1).length+[c.eclipse,c.split].filter(book=>Object.values(book).some(v=>v.medal>0)).length
  return `<div class="career-row">${stats(won+' / '+d.starts.length,'Wins')}${stats(c.visited.length+' / '+d.starts.length,'Starts found')}${stats(c.spots.length+' / '+d.places.length,'Landmarks')}</div>`
}
export function eventDetails(d:Drive,e:RaceEvent,full=false){
  const show=e.special?.kind==='eclipse'
  const split=e.special?.kind==='split'?e.special.plan:null
  const a=split?{name:'Exhibition',color:'#65e8dc'}:show?{name:'Exhibition',color:'#ff9275'}:categories[e.kind]
  const career=d.career
  const record=split?career.data.split[career.car.body]:show?career.data.eclipse[career.car.body]:undefined
  const result=split||show?undefined:career.data.records[e.id]
  const guest=e.special?.kind==='pin'?e.special.benchmark:undefined
  const surface=e.special?.kind==='pin'?surfaceName(e.length,e.special.gravel):e.kind==='cross'?(e.terrain==='sand'?'Sand':'Fields'):
    e.kind==='rally'?'Gravel':e.kind==='tour'?'Mixed':'Road'
  return `<div class="event-copy" style="--cat:${a.color}">
    <div class="tag">${icon(split?'split':show?'eclipse':e.kind)}${e.special?.kind==='pin'?e.rival!==undefined?'Head to head':'Quick race':a.name}<i>/</i>${e.place}</div>
    <h3>${e.name}</h3>
    <p>${guest?'Beat '+stamp(guest.gates.at(-1)!)+' set in the '+VEHICLES[guest.driver].model+' · '+setupName[guest.setup]+' · '+difficulty[guest.difficulty].name+'. Each checkpoint compares your times.':split?'Take the gravel shortcut or the fast road to Ibsker. Both finish in Svaneke.':e.description}</p>
    <div class="specs">
      ${stats(optDistance(e.length,career),split?'Tarmac':'Distance')}
      ${stats(String(e.field),'Cars')}
      ${split?stats(optDistance(split.gravel.length,career),'Gravel'):e.laps&&e.laps>1?stats(String(e.laps),'Laps'):stats(surface,'Surface')}
    </div>
    ${full?'':`<div class="event-sky">${icon(weatherMark(career.forecast(e.id)))}${skySummary(career.forecast(e.id),true)}</div>`}
    ${record?`<div class="record">${icon('watch')} Car best &nbsp; ${stamp(record.best)}${record.medal?`<b>${difficulty[record.medal-1].name}</b>${icon('cup')}`:''}</div>`:''}
    ${result?`<div class="record">${icon('watch')} Best &nbsp; ${stamp(result.time)}<b>${result.winTier?difficulty[result.winTier-1].name:ordinal(result.place)}</b>${result.winTier?icon('cup'):''}</div>`:''}
    <div class="purse"><span>${icon('cup')} Win payout</span> <b>${money(prize(career,e))}</b></div>
    ${full&&!result&&!e.special?'<small class="bonus">Includes your 1,200 kr first finish bonus</small>':''}
    </div>`
}
export function legend(exploring:boolean,challenging=false){
  if(challenging)return `<span style="color:#ffca44">${icon('bolt')}Speed trap</span><span style="color:#66ebe0">${icon('route')}Drift zone</span>`
  if(exploring)return `<span>${icon('sight')}Landmark</span><span style="color:#ffca44">${icon('sight')}Discovered</span>`
  return Object.entries(categories).map(([k,a])=>`<span style="color:${a.color}">${icon(k as SymbolName)} ${a.short}</span>`).join('')+`<span style="color:#ff9579">${icon('eclipse')}<i style="color:#65e8dc">${icon('split')}</i> Exhibition</span>`
}
export function mapView(d:Drive){
  return `<div class="map-layout">
    <div id="map-panel" class="map-panel">
      <div class="pane-title">${back()} ${bank(d.career)}</div>
      <div class="map-title">${title('Island map','Bornholm')}</div>
      <div id="map-event"></div>
      <div class="pane-footer">${progress(d)}</div>
    </div>
    <div class="map-plane">
      <canvas id="island-map" aria-label="Choose a race or mark a destination on Bornholm"></canvas>
      <div class="map-modes">${button('pin','Quick race','sprint','X','practice-link pin-link')}${button('explore','Explore','sight','L','practice-link explore-link')}${button('challenges','Challenges','bolt','Z','practice-link challenge-link')}${button('practice','Airfield','wheel','K','practice-link')}</div>
      <div class="map-tools">
        ${tool('zoomIn','plus','Zoom in')}${tool('zoomOut','minus','Zoom out')}
        ${tool('locate','target','Find my car')}${tool('fit','map','See full island')}
      </div>
      <small class="map-hint">Drag to pan &nbsp; · &nbsp; Click to set a waypoint</small>
      <a class="source" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      <div id="map-legend" class="legend">${legend(false)}</div>
    </div>
  </div>`
}
export function mapCard(d:Drive,a:Atlas){
  if(a.pin.active)return pinCard(d,a.pin)
  const e=d.starts[a.selected]
  const visited=d.career.data.visited.includes(e.id)
  const clear=d.guide?button('clear','Clear GPS','x','','subtle'):''
  const here=distance(e.marker,d.car)<39
  const tabs=`<div class="map-tabs">${tool('previous','left','Previous event')}<strong>Event &nbsp; ${String(a.selected+1).padStart(2,'0')} &nbsp; / &nbsp; ${d.starts.length}</strong>${tool('next','right','Next event')}</div>`
  if(a.challenging){
    const site=d.challenges.sites[a.selectedChallenge]
    const score=d.career.data.challenges[site.id]
    const stars=d.career.challengeStars
    return `<div class="map-tabs">${tool('previous','left','Previous challenge')}<strong>Challenge &nbsp; ${a.selectedChallenge+1} &nbsp; / &nbsp; ${d.challenges.sites.length}</strong>${tool('next','right','Next challenge')}</div>
      ${challengePanel(site,d.career)}
      <div class="map-actions">${forward('route',d.challengeTarget(site).runUp?'Route to run-up':'Set route')}
        ${score?button('retryChallenge','Fast travel to run-up','travel','','secondary'):''}${clear}
      </div>
      <div class="island-stars">${icon('sight')}<b>${stars} / ${d.challenges.sites.length*3}</b> stars across Bornholm</div>`
  }
  if(a.practice){
    const best=d.career.longestJump
    const next=jumpTargets.find(goal=>goal.metres>best)
    const speed=d.career.options.units==='km/h'?'70 km/h':'43 mph'
    const exercise=d.car.spec.drive==='RWD'?'For a donut, hold full throttle and steer hard from rest. For a drift, turn at '+speed+', tap the handbrake and stay on the gas.':
      'Turn left at the painted mark around '+speed+'. Tap the handbrake, then add power to pull through the slide.'
    return `<div class="map-tabs">${tool('previous','left','Previous event')}<strong>Practice &amp; races</strong>${tool('next','right','Next event')}</div>
      <div class="event-copy" style="--cat:#89e8da"><div class="tag">${icon('wheel')}Car control<i>/</i>Rønne</div>
      <h3>${airfield.name}</h3>
      <p>${exercise}</p>
      <div class="specs">${stats(optDistance(airfield.right-airfield.left,d.career),'Runway')}${stats(best?jumpDistance(best,d.career):'—','Best jump')}${next?stats(jumpDistance(next.metres,d.career,0),'+'+credits(next.reward)+' kr at'):stats('3 / 3','Jump prizes')}</div>
      </div>
      <div class="map-actions">${forward('skidpad','Drive the skidpad')}<div class="practice-pair">${button('runway','Runway','travel','','secondary','Runway · 400 m timed sprint')}${button('jumps','Dirt jumps','rally')}</div><div class="practice-pair exhibition-pair">${button('exhibit','Race the Mako','aircraft','','secondary mako-link')}${button('circuit','Dirt Circuit','circuit','E','secondary circuit-link')}</div>${button('route','Route to entrance','guide','','subtle')}${clear}</div>`
  }
  if(a.travel)return a.travel.card(a.travel.trip.stops.indexOf(d.places[a.selectedSpot]))
  if(a.exploring){
    const p=d.places[a.selectedSpot]
    const claimed=d.career.data.spots.includes(p.id)
    const length=(d.net.navigate(d.car,p.approach).at(-1)?.s??0)+distance(p.approach,a.custom!)
    const n=String(a.selectedSpot+1).padStart(2,'0')
    return `<div class="map-tabs">${tool('previous','left','Previous landmark')}<strong>Landmark &nbsp; ${n} &nbsp; / &nbsp; ${d.places.length}</strong>${tool('next','right','Next landmark')}</div>
      <div class="event-copy sight-copy">
      <figure class="postcard"><img src="./sights/${p.id}.webp" alt="${p.name}"><figcaption>${icon(claimed?'check':'sight')}${claimed?'Discovered':'+450 kr'}</figcaption></figure>
      <h3>${p.name}</h3>
      <p>${p.note}</p>
      <div class="specs">${stats(optDistance(length,d.career),'GPS route')}${stats(p.approach.road.name,'Approach')}</div></div>
      <div class="map-actions trip-access">${forward('route','Set route')}
        ${button('trips','Road trips','route','T','secondary')}
        ${claimed?button('visit','Fast travel','travel','','secondary'):''}${clear}</div>`
  }
  if(a.custom){
    const target='Custom waypoint'
    const path=d.net.navigate(d.car,a.custom)
    const length=path.at(-1)?.s??distance(d.car,a.custom)
    return `${tabs}<div class="event-copy"><div class="tag">${icon('pin')}${d.net.town(a.custom).name}</div>
      <h3>${target}</h3>
      <p>Follow the GPS to the nearest road. You can leave the road to reach the final point.</p>
      <div class="specs">${stats(optDistance(length,d.career),'Driving distance')}</div></div>
      <div class="map-actions">${forward('route','Set route')}${button('pin','Race here','sprint','X')}${clear}</div>`
  }
  return `${tabs}${eventDetails(d,e)}
    <div class="map-actions">
      ${here?forward('race','Enter event'):forward('route','Set route')}
      ${visited&&!here?button('travel','Fast travel','travel','','secondary'):!visited?'<small class="unlock">'+icon('lock')+' Visit this start to unlock fast travel</small>':''}
      ${clear}
    </div>`
}
export function rivals(career:Career,locked=false,tier?:number){
  const i=career.options.difficulty
  return `<div class="difficulty">
    <div class="kicker">Opponents</div><div class="switches">${difficulty.map(({name},j)=>`<button data-action="difficulty-${j}" ${locked?'disabled':''} class="${j===i?'on':''}"${tier===j+1?' data-trophy title="Best win · '+name+'" aria-label="'+name+' · Highest winning difficulty"':''}>${tier===j+1?icon('cup'):''}${name}</button>`).join('')}</div>
    <p>${locked?'Choose your opponents before starting a race.':difficulty[i].tip}</p></div>`
}
export function liningUp(d:Drive,e:RaceEvent){
  const solo=e.special?.kind==='solo'
  return `<div class="wait" role="status"><section style="--cat:${categories[e.kind].color}">
    ${routeBadge(e)}
    <div><small>${bars}${solo?'Time trial':'Lining up'} &nbsp; / &nbsp; ${optDistance(e.length,d.career)}</small>
    <h3>${e.name}</h3></div></section></div>`
}
export function brief(d:Drive,e:RaceEvent){
  const v=d.career.car
  const compare=suggestedSetup(e,d.career)
  const duel=e.special?.kind==='pin'&&e.rival!==undefined?VEHICLES[e.rival]:undefined
  return `<div class="veil"></div><div class="dialog racecard">
    <div class="pane-title">${back()}${canCall(e)?paceSwitch(d.career):''}${bank(d.career)}</div>
    <div class="brief-grid">
      <div>${eventDetails(d,e,true)}${elevation(d,e)}</div>
      <div class="right-pane">
        ${duel?`<div class="duel-grid">
          <div class="entry">${roundel(v,d.career)}<div><small>You · ${setupName[d.career.tune()]}</small><b>${v.model}</b></div></div>
          <div class="entry">${roundel(duel)}<div><small>${duel.driver}</small><b>${duel.model}</b></div></div>
        </div>`:`<div class="entry">${roundel(v,d.career)}<div><small>${v.team} · ${setupName[d.career.tune()]}</small><b>${v.model}</b></div>${tool('garage','garage','Garage','G')}</div>
        ${button('fitSetup',compare===d.career.tune()?'Compare setups':'Try the Gravel setup','wrench','T','setup-link')}`}
        ${rivals(d.career,false,e.special?undefined:d.career.data.records[e.id]?.winTier)}
        ${timing(d.career.forecast(e.id),'Start conditions')}
        <div class="grid-entry">${forward('start','Start race')}${e.special?.kind==='pin'?'':button('trials','Time trials','watch','U','bare')}</div>
      </div>
    </div>
  </div>`
}
export function finish(d:Drive,onward=''){
  const r=d.session!,q=r.result!,e=r.event
  const rows=r.standings.map((row,i)=>{
    const v=VEHICLES[row.id],you=row===r.player
    const time=row.finish?stamp(row.finish):optDistance(Math.max(0,r.routeFor(row).length-row.s),d.career)+' left'
    const via=row.way&&row.way!=='open'?`<i class="road-mark ${row.way}">${row.way}</i>`:''
    return `<div class="result-row ${you?'you':''}"><b>${i+1}</b>${roundel(v,you?d.career:undefined)}<span>${you?'You':v.driver}${via}</span><small>${v.model}</small><time>${time}</time></div>`
  }).join('')
  const grid=r.entrants.indexOf(r.player)+1
  const guest=e.special?.kind==='pin'?e.special.benchmark:undefined
  const gap=guest?sharedSplit(guest,r.player.gateTimes):null
  const quick=e.special?.kind==='pin'&&e.rival===undefined
  const setup=!e.special||isExhibition(e)
  const route=r.split?(r.player.way==='gravel'?'Gravel':'Tarmac'):''
  const lead=route&&q.routeBest?(q.personalBest?'Car best':q.newRouteBest?'New '+route.toLowerCase()+' best':route+' best  '+stamp(q.routeBest)):q.newTier?difficulty[q.newTier-1].name+' trophy':gap!==null?gap===0?'Target matched':signed(gap,3)+' s vs target':
    grid===1?'Started on pole':'Started '+ordinal(grid)
  return podium(d,{
    onward,label:route?e.name+' · '+route:e.special?undefined:e.name+' · '+difficulty[d.career.options.difficulty].name,heading:q.place===1?'Victory':ordinal(q.place)+' place',
    note:`${lead}${q.personalBest&&!route?' &nbsp; / &nbsp; Personal best':''}`,
    results:`<div class="plate-row"><small>At the line</small><small>${r.entrants.length} drivers</small></div>${rows}`,
    pay:q.bonus?payout(isExhibition(e)?'First win in this car':'First finish',q.bonus):'',
    actions:`${forward('finish','Free roam')}${button('watch','Watch replay','cameraView','V')}
      ${button('replay','Race again','reset',setup?'R':'','bare')}${quick?button('shareTime','Share time','link','C','bare','Copy a race link with my checkpoint times (C)'):setup?button('raceSetup','Race setup','wrench','T','bare','Return to the start to change opponents, car or forecast'):''}${button('garage','Garage','garage','G','bare')}`
  })
}
export function controls(pad:boolean,manual=false){
  return `<div class="controls-list"><div class="kicker">${bars}${pad?'Controller':'Keyboard'}</div>
    ${control(pad?'RT':'W / ↑','Accelerate')}
    ${control(pad?'LT':'S / ↓','Brake, hold to reverse')}
    ${control(pad?'Left stick':'A D / ← →','Steer')}
    ${control(pad?'RB':'Space','Handbrake')}
    ${control(pad?'A':manual?'Enter':'E / Enter','Enter event')}
    ${manual?control(pad?'D-pad ↓ ↑':'Q / E','Shift down / up'):''}
    ${control(pad?'View':'M','Island map')}
    ${control(pad?'LB':'G',pad?'Garage / Race rewind':'Garage')}
    ${control(pad?'Y':'C','Change view')}
    ${control(pad?'R3':'Shift','Look back')}
    ${control(pad?'X':'R','Recover car')}
    ${pad?'':control('K / L / Z','Airfield / Explore / Challenges')}
    ${control(pad?'Menu':'Esc / P','Pause')}
    ${pad?control('Right stick','Look around'):control('T / F3','Telemetry / Graphics stats')+control('V','Photo mode')+control('I / J','Time preset / Weather')+control('H / N','Headlights / Mute')+control('F2','Radio · Next track')}
  </div>`
}
export function pause(d:Drive,pad:boolean,help=false){
  const r=d.session
  return `<div class="veil"></div><div class="dialog wide"><div class="pause-main">
    ${title(help?'How to play':'Paused',r?r.event.name:d.town+' &nbsp; / &nbsp; Free roam')}
    ${help?`<div class="help"><p>Drive to a pair of event flags and press <strong>${pad?'A':d.career.options.manual?'Enter':'E'}</strong> to line up. Catch another driver in free roam and press the same button to challenge them. Follow the arrows through each checkpoint. Brake when the arrows turn red.</p>
    <p>Brake before a bend. Turn in, then add power to slide the rear of a rear-drive car. Ease off or steer into the slide to catch it. Choose Assisted in Settings for help with braking.</p>
    <p>Look for a rival’s number on the results screen. Press ${pad?'RB':'E'} to preview a duel to the next start. Press ${pad?'A':'Enter'} to race or ${pad?'B':'Esc'} to go back.</p>
    <p>Win a calendar event to earn a trophy. Your best winning difficulty and fastest time are separate. On the result, choose Race setup to try another car, forecast or difficulty. Race again keeps your setup.</p>
    <p>Race a ghost in Time Trials ${pad?'from Championships':'with U'}. Finish races to earn kroner for new cars. Open Championships ${pad?'from Pause':'with Y'} to compete for driver and team titles. Points are 10, 7, 5, 3, 2 and 1.</p>
    <p>Open Explore ${pad?'on the map':'with L'} to find ${d.places.length} landmarks. Each discovery earns 450 kr. Choose Road trips to drive a series of scenic stops. The game saves each stop as you go. Visit race starts and landmarks to unlock fast travel.</p>
    <p>Open the Garage and press ${pad?'Y':'T'} to tune a car for road, gravel or slides. Test a setup before you buy. Time trials use the factory setup.</p>
    <p>Press ${pad?'RB':'C'} in the Garage for paint. Each number keeps its own colour. Finish road trips, exhibitions and a championship to unlock all eight island colours.</p>
    <p>Choose Race the Mako at Rønne Airfield or press X on the title screen. Take the right turn past the hangars and beat the jet to Boderne. Your first win in each car earns an extra 1,200 kr.</p>
    <p>${pad?'Choose Dirt Circuit at Rønne Airfield':'Press K then E for the Dirt Circuit'}. Fit Gravel for free. Chase the red flags on the left for a bigger jump or take the teal flags for speed. Both lanes count.</p>
    <p>Choose Split Second on the title screen. Brake early and follow turquoise for the gravel shortcut or stay right on the gold line for tarmac. Watch for the other cars at Ibsker. Copy link in any exhibition briefing lets a friend open the same race.</p>
    <p>Use Pace notes on a race briefing or press F4 in the race to hear the next sharp bend. Adjust the voice in Settings. Cross-country and custom races use visual directions only.</p>
    <p>Choose Third Light on the title screen or find its flags north of Hasle. Beat both rivals to Helligdommen. Choose Invasion under Air show to see the full sky battle.</p>
    <p>Press X on the island map for a Quick race. Pick a finish or press ${pad?'Y':'V'} to keep it as a stop. Press ${pad?'RB':'R'} to race back to the start, ${pad?'LB':'Backspace'} to undo a stop. Choose a route and grid. Use Copy link to invite a friend. After the race, Share time includes your checkpoint times.</p>
    <p>Follow closely on straights for a slipstream, then pull out to pass. Check the side arrows for cars alongside.</p>
    <p>Press ${pad?'LB':'Backspace'} in a race to rewind. Pick your moment and press ${pad?'A':'Enter'} to drive again. Time trials run without rewind.</p>
    <p>Press ${pad?'Y':'V'} on a result screen to watch the replay. ${pad?'A':'Space'} pauses and ${pad?'Y':'C'} changes cameras. Press ${pad?'LB':'X'} to follow the aircraft. In Settings, choose Air show for Invasion, Flypast or Off.</p>
    <p>Open Challenges ${pad?'on the map':'with Z'} for speed traps and drift zones. Approach either end and race through both gates. New stars pay up to 1,400 kr per site.</p>
    <p>In free roam, link clean passes, slides, jumps, speed and breakable scenery. Stop safely or drive cleanly for five seconds to bank the score. A heavy hit loses the chain.</p></div>`:''}
    <div class="action-list">
      ${forward('back',help?'Back':'Resume')}
      ${help?'':r?
      (!d.watch&&r.elapsed>.75?button('rewind','Rewind','rewind',pad?'LB':'⌫'):'')+button('replay','Restart race','reset')+button('leave','Leave event','exit'):
      button('map','Island map','map','M')+button('season','Championships','cup','Y')+button('garage','Garage','garage','G')}
      ${help?'':button('photo','Photo mode','camera','V')+button('settings','Settings','settings','O')}
      ${!r&&!help?button('home','Title screen','exit','','subtle'):''}
    </div>
  </div>${controls(pad,d.career.options.manual)}</div>`
}
function skillSummary(c:Career){
  const best=c.data.chainBest,next=skillPrizes.find(p=>p.target>best)
  return (best?'Best '+credits(best)+' pts':'Free roam')+(next?' · Next '+credits(next.target):' · All rewards')
}
const switcher=(label:string,key:string,value:string,sub='')=>`<div class="setting"><div><b>${label}</b>${sub?'<small>'+sub+'</small>':''}</div>
  <div class="arrows">${tool(key+'Prev','left','Previous '+label)}<strong>${value}</strong>${tool(key+'Next','right','Next '+label)}</div></div>`
const slider=(label:string,key:string,value:number)=>`<label class="setting"><b>${label}</b><span class="meter">
  <span>${Math.round(value*100)}%</span><input type="range" min="0" max="100" aria-label="${label}" value="${Math.round(value*100)}" data-slider="${key}"></span></label>`
const trackInfo=(id:number,failed:boolean)=>failed?'Audio unavailable':id?broadcast[id].film+' · F2 next':'Press F2 to play'
export function trackLabel(id:number,failed:boolean){
  const badge=document.querySelector<HTMLElement>('.radio-button span')
  if(badge)badge.textContent=failed?'Unavailable':id?broadcast[id].name:'Radio'
  const node=document.getElementById('radio-line')
  if(!node)return
  node.querySelector('strong')!.textContent=broadcast[id].name
  node.querySelector('small')!.textContent=trackInfo(id,failed)
}
export function settings(d:Drive,backend:string,qualityInfo:string,clock:IslandClock,failed=false){
  const c=d.career,o=c.options
  return `<div class="veil"></div><div class="dialog settings-sheet">
    <div class="pane-title">${back()}<div class="shortcuts">${d.session||d.trial?'':button('saves','Career save','save','','bare')}${button('credits','Credits','info','','bare')}</div></div>
    <div class="options-heading">
      <h2>Settings</h2>
      <div class="settings-data">
        ${stats(optDistance(c.data.mileage,c),'Driven')}
        ${stats(optSpeed(c.data.topSpeed,c)+' '+o.units,'Top speed')}
      </div>
    </div>
    <div class="options-cols">
      <section>
        <h3>${icon('cameraView')}Display</h3>
        ${switcher('Graphics','quality',qualityNames[o.quality],backend+' · '+qualityInfo)}
        ${switcher('Resolution','resolution',scaleNames[o.resolution])}
        ${slider('Lamp bloom','bloom',o.bloom)}
        ${slider('Camera motion','motion',o.motion)}
        ${switcher('Camera','view',cameraNames[o.view])}
        ${switcher('Speed units','units',o.units)}
        ${switcher('Race cues','spotter',o.spotter?'On':'Off','Blind spots and slipstream')}
      </section>
      <section>
        <h3>${icon('wheel')}Driving</h3>
        ${switcher('Handling','assist',handlingModes[o.handling].name,handlingModes[o.handling].tip)}
        ${switcher('Steering','steering',steeringModes[o.steering].name,steeringModes[o.steering].tip)}
        ${switcher('Pad rumble','rumble',padFeedback[o.rumble].name)}
        ${switcher('Gearbox','gearbox',o.manual?'Manual':'Auto',o.manual?'Q / E or D-pad ↓ / ↑ · Auto clutch':'')}
        ${switcher('Racing line','guide',o.racingLine?'On':'Off')}
        ${switcher('Skill chains','skills',o.skills?'On':'Off',skillSummary(c))}
        ${rivals(c,!!d.session)}
      </section>
      <section>
        <h3>${icon('sound')}Island & sound</h3>
        ${timing(clock.live,clock.locked?'Race forecast':'Time & weather',clock.locked)}
        ${switcher('Air show','air',airModes[o.air],['Quiet skies','Jets and ships','Aerial battles and ground patrols'][o.air])}
        ${switcher('Audio','sound',o.muted?'Muted':'On')}
        ${slider('Volume','volume',o.volume)}
        ${switcher('Pace notes','notes',noteLevels[o.notes],'Spoken race calls · F4')}
        <div id="radio-line">${switcher('Radio','radio',broadcast[o.radio].name,trackInfo(o.radio,failed))}</div>
        ${o.radio?slider('Music level','music',o.music):''}
      </section>
    </div>
    <div class="options-footer">
      <div class="kicker">${bars} Bornholm Rundt ’76</div>
      ${button('controls','How to play','info','','bare')}
    </div>
  </div>`
}
export const creditsView=()=>`<div class="veil"></div><div class="dialog credits-sheet">${back()}
  ${title('Credits','Bornholm Rundt ’76')}
  <p>An original driving game set on a compressed version of Bornholm. The teams, courses and results are fictional.</p>
  <p>Adapted road and coastline data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> under the Open Database Licence. <a href="./world/routes.json" download>Get road data</a>.</p>
  <p>Indeholder grunddata fra GeoDanmark, december 2026. Aerial reference imagery from Klimadatastyrelsen and DMI Kort og Grunddata.</p>
  <p>Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.</p>
  <p>Land cover adapted from ESA WorldCover 2021 v200, CC BY 4.0. Scans and skies from Poly Haven, CC0. Montserrat by Julieta Ulanovsky and contributors.</p>
  <a class="source-link" href="./credits.html" target="_blank" rel="noopener">Full sources and licences ${icon('arrow')}</a></div>`
export const photo=(clock:IslandClock,target?:string)=>`<div class="photo-tools">${back()}<span>Drag to orbit &nbsp; · &nbsp; Scroll to zoom</span>${target?button('camera',target,target==='Car'?'car':'aircraft','C','secondary subject','Photo subject · '+target+' (C)'):''}${button('forecast',skySummary(clock.shown),weatherMark(clock.shown),'J','secondary')}${tool('photoOut','minus','Zoom out')}${tool('photoIn','plus','Zoom in')}${button('capture','Save photo','camera','Enter','primary')}</div>`
