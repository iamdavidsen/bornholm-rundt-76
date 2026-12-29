import {ease} from '../math'

/** One island-wide state. Hours are local 24-hour game time, time is unpaused
 * simulation seconds. Other channels are normalized from zero to one. */
export interface SkyFrame {
  hour:number
  rain:number
  cloud:number
  mist:number
  damp:number
  wind:number
  night:number
  time:number
}
export function darkAt(hour:number){
  return hour<12 ? 1-ease((hour-4.4)/2.55) : ease((hour-18.41)/2.34)
}

export const weatherNames={
  changing:'Changing',clear:'Clear',cloud:'Overcast',fog:'Sea fog',
  rain:'Rain',squall:'Downpour',damp:'After rain'
} as const
export type Weather=keyof typeof weatherNames
export type WeatherKind=Exclude<Weather,'changing'>
export const modes=Object.keys(weatherNames) as Weather[]
type Values=Pick<SkyFrame,'rain'|'cloud'|'mist'|'damp'|'wind'>
export const patterns:Record<WeatherKind,Values>={
  clear: {rain:0,cloud:0,mist:0,damp:0,wind:.22},
  cloud: {rain:0,cloud:.89,mist:.108,damp:0,wind:.52},
  fog:   {rain:0,cloud:.61,mist:1,damp:.37,wind:.096},
  rain:  {rain:.54,cloud:.94,mist:.29,damp:.94,wind:.57},
  squall:{rain:1,cloud:1,mist:.53,damp:1,wind:1},
  damp:  {rain:0,cloud:.07,mist:.027,damp:1,wind:.31}
}
export const dayLengths=[0,48,24,8]
export const moments=[
  {label:'Summer',hour:14},{label:'Golden hour',hour:19},{label:'Blue hour',hour:20.75},
  {label:'Midnight',hour:0},{label:'Sunrise',hour:5.75},{label:'Morning',hour:9}
]
/** A plan is deliberately small enough to live in a save. Race schedules
 * are derived from simulation time so a replay starts in identical weather. */
export interface SkyPlan {
  hour:number
  cycle:number
  weather:Weather
  phase:number
  course?:string
}
type Change=[second:number,kind:WeatherKind,blendSeconds?:number]
interface Scenario {start:number;day:number;changes:Change[]}
const schedule=(start:number,...changes:Change[]):Scenario=>({start,day:24,changes})
export const forecasts:Record<string,Scenario>={
  fyr:schedule(5.75,[0,'clear']),
  mako:schedule(6+20/60,[0,'damp']),
  crossring:{...schedule(16.75,[0,'clear']),day:48},
  split:{...schedule(18.5,[0,'clear']),day:48},
  eclipse:{...schedule(21.25,[0,'damp']),day:48},
  harbour:schedule(19.45,[0,'damp']),
  kirke:schedule(9.25,[0,'cloud'],[55,'clear',46]),
  hammer:schedule(15,[0,'cloud'],[42,'rain',24]),
  vang:schedule(6.75,[0,'fog'],[24,'cloud',56]),
  coastal:schedule(16.5,[0,'clear']),
  town:schedule(21.75,[0,'damp']),
  express:schedule(12.5,[0,'rain'],[44,'squall',32],[104,'rain',22]),
  forest:schedule(8,[0,'cloud']),
  valley:schedule(18.5,[0,'clear'],[60,'cloud',35]),
  strand:schedule(10.5,[0,'clear']),
  duel:schedule(20,[0,'rain'],[25,'damp',25]),
  mill:schedule(13,[0,'damp'],[66,'clear',54]),
  tide:schedule(16,[0,'clear']),
  harvest:schedule(17.75,[0,'clear']),
  lakes:schedule(7.5,[0,'cloud'],[25,'clear',34]),
  rutsker:schedule(19,[0,'clear']),
  summit:schedule(5.25,[0,'fog'],[19,'damp',41]),
  rundt:{start:5.5,day:24,changes:[[0,'clear'],[100,'cloud',73],[230,'rain',55],[347,'damp',46],
    [486,'clear',96],[675,'cloud',67],[791,'rain',37],[880,'damp',48]]}
}
const rotation:Change[]=[
  [0,'clear'],[74,'cloud',55],[154,'rain',39],[234,'damp',38],[315,'clear',62],
  [448,'cloud',75],[563,'fog',65],[669,'cloud',68],[753,'rain',32],[818,'squall',35],
  [884,'rain',28],[950,'damp',48],[1072,'clear',77]
]
const repeat=1200
export function worldPlan(hour=14,weather:Weather='changing',cycle=24):SkyPlan{
  return {hour,weather,cycle,phase:0}
}
export function eventPlan(id:string):SkyPlan{
  const f=forecasts[id]
  if(!f)throw Error('Missing forecast for '+id)
  return {hour:f.start,cycle:f.day,phase:0,course:id,weather:f.changes[0][1]}
}
export function readPlan(raw:unknown,fallback:SkyPlan){
  if(!raw||typeof raw!=='object')return fallback
  const p=raw as SkyPlan
  if(!Number.isFinite(p.hour)||p.hour<0||p.hour>=24||!modes.includes(p.weather)||
    !Number.isFinite(p.phase)||p.phase<0||!dayLengths.includes(p.cycle))return fallback
  return {hour:p.hour,cycle:p.cycle,weather:p.weather,phase:p.phase%repeat}
}
export function timeText(h:number){
  const min=Math.floor(h*60+1e-6)%1440
  return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0')
}
export function advance(p:SkyPlan,seconds:number){
  if(!(seconds>0))return
  p.phase+=seconds
  if(!p.course)p.phase%=repeat
  if(p.cycle>0)p.hour=(p.hour+seconds*.4/p.cycle)%24
}

function path(p:SkyPlan){
  return p.course?forecasts[p.course].changes:p.weather==='changing'?rotation:undefined
}
function slot(changes:Change[],s:number){
  let j=0
  while(j+1<changes.length&&changes[j+1][0]<=s)j++
  return j
}
export function localWeather(p:SkyPlan):WeatherKind{
  const c=path(p)
  if(!c)return p.weather as WeatherKind
  const i=slot(c,p.phase)
  return c[i>0&&p.phase<c[i][0]+(c[i][2]??0)*.5?i-1:i][1]
}
export function outlook(p:SkyPlan){
  const c=path(p)
  if(!c)return
  const i=slot(c,p.phase)
  const k=c[i][1]===localWeather(p)?i+1:i
  if(k<c.length)return {kind:c[k][1],in:Math.max(0,c[k][0]-p.phase)}
  if(!p.course)return {kind:rotation[1][1],in:repeat-p.phase+rotation[1][0]}
}
export function skyAt(p:SkyPlan,out:SkyFrame={...patterns.clear,hour:14,night:0,time:0},elapsed=p.phase){
  const c=path(p),s=p.phase
  const i=c?slot(c,s):0
  const next=patterns[c?c[i][1]:p.weather as WeatherKind]
  const current=c&&i?patterns[c[i-1][1]]:next
  const t=c&&i?Math.min(1,(s-c[i][0])/Math.max(.01,c[i][2]??1)):1
  const k=ease(t)
  // Clouds gather before a shower. Runoff lingers when it clears.
  const rain=ease((t-(next.rain>current.rain?.18:0))/.82)
  const wet=ease((t-(next.damp<current.damp?.22:.06))/.78)
  out.hour=p.hour;out.night=darkAt(p.hour);out.time=elapsed
  out.wind=current.wind+(next.wind-current.wind)*k
  out.cloud=current.cloud+(next.cloud-current.cloud)*k
  out.mist=current.mist+(next.mist-current.mist)*k
  out.damp=current.damp+(next.damp-current.damp)*wet
  out.rain=current.rain+(next.rain-current.rain)*rain
  return out
}
