import type {IslandClock} from '../race/sky'
import {button,back,icon,kbd,tool,bars,type SymbolName} from './elements'
import {timeText,weatherNames,dayLengths,localWeather,modes,outlook,darkAt,skyAt,
  type SkyPlan,type Weather} from '../world/conditions'

const glyph:Record<Weather,SymbolName>={
  changing:'breeze',clear:'sun',cloud:'cloud',fog:'mist',damp:'damp',rain:'rain',squall:'squall'
}
export function weatherMark(p:SkyPlan){
  const w=localWeather(p)
  if(w!=='clear')return glyph[w]
  const n=darkAt(p.hour)
  return n>.89?'moon':n>.06?'sunrise':'sun'
}
export function skySummary(p:SkyPlan,changes=false){
  const w=localWeather(p),next=changes?outlook(p):undefined
  return `${timeText(p.hour)} · ${weatherNames[w]}${next?' → '+weatherNames[next.kind]:''}`
}
export function timing(p:SkyPlan,title='Time & weather',fixed=false){
  return `<button type="button" class="forecast-link" data-action="forecast">
    ${icon(weatherMark(p))}<span><b>${title}</b><small>${skySummary(p,title==='Start conditions')}</small></span>${fixed?icon('lock'):kbd('J')}${icon('right')}
  </button>`
}
function band(p:SkyPlan){
  const h=p.hour
  return h<4.4?'Night':h<6.35?'Sunrise':h<11?'Morning':h<13.2?'Midday':h<17.8?'Afternoon':
    h<19.7?'Golden hour':h<21.34?'Blue hour':'Night'
}
export function clockFace(p:SkyPlan){
  return `<span>${icon(darkAt(p.hour)>.7?'moon':darkAt(p.hour)>.07?'sunrise':'sun')}${timeText(p.hour)}</span><b>${band(p)}</b>`
}
const minutesAgo=(sec:number)=>sec<5?'now':sec<60?'in '+Math.ceil(sec)+' s':'in '+Math.floor(sec/60)+' min'
export function conditionsSheet(clock:IslandClock,name:string){
  const p=clock.shown,s=skyAt(p),w=localWeather(p)
  const lock=clock.locked,edit=!lock,event=!!clock.editing,next=outlook(p)
  const road=s.damp>.73?'Wet road':s.damp>.15?'Damp road':'Dry road'
  const note=next?weatherNames[next.kind]+' '+minutesAgo(next.in):s.rain>.7?'Brake earlier in heavy rain':s.mist>.8?'Limited visibility':
    s.damp>.6?'Allow extra braking distance':'Steady conditions'
  const nameplate=event?'Start conditions':lock?'Race forecast':clock.photography?'Photo lighting':'Time & weather'
  const active=p.course?'event':p.weather
  const mark=weatherMark(p)
  const timeControl=`<div class="forecast-control">${tool('earlier','minus','Thirty minutes earlier')}
      <input id="sky-hour" name="time" type="range" min="0" max="1439" step="1" value="${Math.floor(p.hour*60)}" aria-label="Time of day" aria-valuetext="${timeText(p.hour)}">
      ${tool('later','plus','Thirty minutes later')}</div>`
  const lengthControl=`<div class="sky-label">Length of day</div>
    <div class="weather-speed">${dayLengths.map(n=>`<button data-action="cycle-${n}" aria-pressed="${p.cycle===n}">${n?n+' min':'Hold'}</button>`).join('')}</div>`
  return `<aside class="forecast-pane" aria-label="${nameplate}">
    <div class="pane-title">${back(edit?'Cancel':'Back')}<div class="kicker">${bars}${name}</div></div>
    <h2>${nameplate}</h2>
    <div id="clock-face">${clockFace(p)}</div>
    ${edit?timeControl:''}
    ${edit&&!clock.photography?lengthControl:''}
    <div class="sky-label">${p.course?'Event forecast · '+weatherNames[w]:active==='changing'?'Weather · '+weatherNames[w]:'Weather'}</div>
    ${edit?`<div class="weather-list">${modes.map(k=>`<button type="button" data-action="sky-${k}" aria-pressed="${active===k}">
      ${icon(glyph[k])}<span>${weatherNames[k]}</span>${k==='changing'?`<small>Follows the island weather</small>`:''}</button>`).join('')}</div>`:
    `<div class="forecast-current">${icon(mark)}${weatherNames[w]}</div>`}
    <div class="forecast-note">${icon('route')}<strong>${road}</strong><span>${note}</span></div>
    ${edit?`<div class="forecast-shortcuts">
      ${event&&!clock.editing?.startsWith('pin-')?button('islandWeather','Match free roam','map','','bare'):''}
      ${button('originalWeather',event?clock.editing?.startsWith('pin-')?'Match free roam':'Use event forecast':'Reset','reset','','bare')}</div>
      ${button('weatherApply',clock.photography?'Use in photo':event?'Set start conditions':'Apply','check','Enter','primary')}`:
      `<p>Race conditions follow the forecast for everyone. You can set a different start time and weather before entering an event.</p>
      ${button('back','Back','exit','Esc','primary')}`}
  </aside>`
}
