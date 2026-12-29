import type {Drive} from '../race/drive'
import {categories,type Event as RaceEvent} from '../race/events'
import {maxGhostBytes,signed,readGhost,writeGhost,type GhostRun} from '../race/ghost'
import {GhostStore} from '../race/ghostStore'
import {sample} from '../race/line'
import {eventPlan} from '../world/conditions'
import {VEHICLES} from '../render/vehicles'
import {mod} from '../math'
import {back,bars,icon,button,tool,stamp,optDistance,bank} from './elements'
import {skySummary,weatherMark} from './forecast'
import {routeBadge} from './routeBadge'

const cases=['Solo','Personal best','Guest ghost']
const name=(run:GhostRun)=>VEHICLES[run.driver].model+'  ·  #'+VEHICLES[run.driver].number
const compare=(s:number)=>`<b class="${s<=0?'quicker':'slower'}">${signed(s,3)}</b>`

export function elevation(d:Drive,e:RaceEvent){
  const n=180,heights=[]
  for(let i=0;i<=n;i++){
    const p=sample(e.line,e.lapLength*i/n)
    heights.push(d.island.height(p.x,p.z))
  }
  const hi=Math.max(...heights),lo=Math.min(...heights)
  const path=heights.map((y,i)=>2*i+','+(54-48*(y-lo)/Math.max(14,hi-lo)).toFixed(1)).join(' ')
  const imperial=d.career.options.units==='mph',h=(v:number)=>Math.round(v*(imperial?3.28084:1))+(imperial?' ft':' m')
  return `<div class="elevation">
    <svg viewBox="0 0 360 60" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 10H360M0 34H360M0 58H360" stroke="currentColor" opacity=".21" stroke-dasharray="2 4"/>
      <path d="M0 60 L${path} L360 60 Z" fill="currentColor" opacity=".14"/>
      <path d="M${path}" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/>
    </svg>
    <div><small>${(e.laps??1)>1?'Lap elevation':'Elevation'}</small><b>${h(lo)} – ${h(hi)}</b></div></div>`
}

function sectors(watch:NonNullable<Drive['watch']>){
  const run=watch.completed,ref=watch.opponent
  if(!run)return ''
  // Use real gates at the thirds of the course. Always show a last
  // sector ending on the exact interpolated finish plane.
  const n=Math.min(3,run.gates.length)
  let a=0,b=0
  return Array.from({length:n},(_,i)=>{
    const end=Math.round((i+1)*run.gates.length/n)-1
    const t=run.gates[end]-a,x=(ref?.gates[end]??0)-b
    a+=t;b+=x
    return `<div class="trial-sector"><small>S${i+1}</small><span>${stamp(t)}</span>${ref?compare(t-x):''}</div>`
  }).join('')
}

export class Trials{
  private readonly files=new GhostStore()
  private guest:GhostRun|null=null
  private mode=1
  private serial=0
  private note=''
  private record:GhostRun|null=null
  private loading=Promise.resolve()
  private busy=false
  private prior:GhostRun|null=null
  private saving=false
  private selected=0
  constructor(readonly drive:Drive,private refresh:()=>void){}
  get event(){return this.drive.events[this.selected]}
  get opponent(){return this.mode===2?this.guest:this.mode===1?this.record:null}
  get guestActive(){return this.mode===2}
  get ready(){return this.loading}
  select(e:RaceEvent,guest=false){
    this.selected=this.drive.events.findIndex(a=>a.id===e.id)
    const ticket=++this.serial
    this.note=''
    this.mode=guest?2:1
    this.record=null
    this.busy=true
    this.loading=this.files.best(e).then(best=>{
      if(ticket!==this.serial)return
      this.busy=false
      this.record=best
      this.refresh()
    })
  }
  navigate(by:number){
    const events=this.drive.events
    this.select(events[mod(this.selected+by,events.length)])
    this.refresh()
  }
  finish(){
    const run=this.drive.watch?.completed
    this.prior=this.record
    this.saving=false
    if(!run||this.record&&this.record.time<=run.time)return
    this.record=run
    this.saving=true
    void this.files.keep(this.event,run).then(()=>{
      if(run!==this.record)return
      this.saving=false
      this.record=this.files.cached(this.event)??run
      this.refresh()
    })
  }
  private export(run?:GhostRun|null){
    if(!run)return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([writeGhost(run,this.event)],{type:'application/octet-stream'}))
    a.download='Bornholm-76-'+run.course+'-'+VEHICLES[run.driver].number+'-'+stamp(run.time).replace(':','-')+'.br76'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  private choose(){
    const ticket=this.serial
    const input=document.createElement('input')
    input.type='file'
    input.accept='.br76'
    input.onchange=async()=>{
      const file=input.files?.[0]
      if(!file)return
      try{
        if(file.size>maxGhostBytes)throw Error('Oversized')
        const raw=await file.arrayBuffer()
        if(ticket!==this.serial)return
        const guest=readGhost(raw,this.drive.events)
        this.guest=guest
        this.select(this.drive.events.find(e=>e.id===guest.course)!,true)
      }catch{
        if(ticket!==this.serial)return
        this.note='Choose a .br76 ghost for a course in this edition of the game.'
      }
      this.refresh()
    }
    input.click()
  }
  invalidate(){this.serial++}
  action(key:string){
    if(key==='sendRun'){this.export(this.drive.watch?.completed);return true}
    if(key==='sendBest'){this.export(this.record);return true}
    if(key==='guest'){this.choose();return true}
    if(key.startsWith('opp-')){
      this.mode=+key.slice(4)
      this.refresh()
      return true
    }
    return false
  }
  view(){
    const e=this.event,d=this.drive,driver=d.career.car,best=this.record
    const sky=eventPlan(e.id)
    const guest=this.guest?.course===e.id?this.guest:null
    const available=[true,!!best,!!guest]
    const mode=available[this.mode]?this.mode:0,run=this.opponent
    const record=best?`<b>${stamp(best.time)}</b>${button('sendBest','Export best','save','','bare')}`:
      `<span>${this.busy?'Loading…':'No time set'}</span>`
    return `<div class="veil"></div><div class="dialog trial-sheet">
      <div class="pane-title">${back()}<div class="kicker">${bars} Time trials</div>${bank(d.career)}</div>
      <div class="trial-body">
        <section>
          <div class="map-tabs">${tool('previous','left','Previous route')}<strong>Course &nbsp; ${String(this.selected+1).padStart(2,'0')} &nbsp; / &nbsp; ${d.events.length}</strong>${tool('next','right','Next route')}</div>
          <div class="tag">${icon(e.kind)}${categories[e.kind].name}<i>/</i>${e.place}</div>
          <h3>${e.name}</h3>
          <div class="trial-plan">${routeBadge(e)}
            <div><b>${optDistance(e.length,d.career)}${(e.laps??1)>1?' &nbsp; · &nbsp; '+e.laps+' laps':''}</b>
            <span>${icon(weatherMark(sky))}${skySummary(sky,true)}</span>
            <span>${icon('sprint')}${e.gates.length} checkpoints</span></div>
          </div>
          ${elevation(d,e)}
          <div class="trial-best"><small>Best</small>${record}</div>
        </section>
        <section>
          <div class="entry"><b class="roundel" style="--paint:${driver.color}"><span>${driver.number}</span></b>
            <div><small>${driver.team} · Factory</small><b>${driver.model}</b></div>${tool('garage','garage','Garage','G')}</div>
          <div class="kicker">${icon('watch')}Race against</div>
          <div class="switches">${cases.map((label,i)=>`<button data-action="opp-${i}" class="${mode===i?'on':''}" ${available[i]?'':'disabled'}>${label}</button>`).join('')}</div>
          <div class="trial-opponent">${run?`<span>${name(run)}</span><b>${stamp(run.time)}</b>`:'Clear course · No ghost'}</div>
          <p>${this.note||(!this.files.persistent?'Storage unavailable. Export your run before closing.':
            'Official weather. No traffic or prize money. Race your best time or load a friend’s .br76 run.')}</p>
          ${button('guest','Load a ghost','exit')}
          ${button('startTrial','Start time trial','arrow','Enter','primary')}
        </section>
      </div>
    </div>`
  }
  result(){
    const s=this.drive.session!,watch=this.drive.watch!,q=s.result!,run=watch.completed,target=watch.opponent
    const pb=this.record===run&&!!run
    const headline=watch.guest&&target&&q.time<target.time?'Ghost beaten':pb&&this.prior?'Personal best':'Time trial'
    const note=!run?'Only runs under 40 minutes can be saved.':!this.files.persistent?
      'Run held in memory. Export it before closing this page.':this.saving?'Saving your best run…':pb?
      'Best run saved on this browser.':'Your earlier best stays on this browser.'
    return `<div class="veil"></div><div class="dialog trial-sheet">
      <div class="kicker">${bars} ${s.event.name} &nbsp; / &nbsp; ${this.drive.career.car.model}</div>
      <h2>${headline}</h2>
      <div class="trial-body summary">
        <section><div class="trial-final"><h3>${stamp(q.time)}</h3>${target?compare(q.time-target.time):''}</div>
          <div class="trial-sector"><small>Sector</small><small>Time</small>${target?`<small>${watch.guest?'vs guest':'vs best'}</small>`:''}</div>
          ${sectors(watch)}
          <div class="trial-best"><small>Personal best</small><b>${stamp(this.record?.time??q.time)}</b></div>
        </section>
        <section>
          <p>${note}</p>
          ${button('replay',target||run?'Race again':'Try again','reset','Enter','primary')}
        ${button('watch','Watch replay','cameraView','V')}
          ${run?button('sendRun','Export this run','save'):''}
          <div class="shortcuts">${button('trialSetup','Time trials','watch','','bare')}${button('finish','Free roam','exit','Esc','bare')}</div>
        </section>
      </div>
    </div>`
  }
}
