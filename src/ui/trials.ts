import {podium} from './podium'
import type {Drive} from '../race/drive'
import {categories,type Event as RaceEvent} from '../race/events'
import {maxGhostBytes,signed,readGhost,writeGhost,type GhostRun} from '../race/ghost'
import {GhostStore,type GhostBoard} from '../race/ghostStore'
import type {Body} from '../drive/spec'
import {sample} from '../race/line'
import {eventPlan} from '../world/conditions'
import {VEHICLES} from '../render/vehicles'
import {mod} from '../math'
import {back,bars,icon,button,tool,stamp,optDistance,bank,roundel} from './elements'
import {skySummary,weatherMark} from './forecast'
import {routeBadge} from './routeBadge'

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
  private choice=3
  private serial=0
  private picker=0
  private note=''
  private body?:Body
  private record:GhostRun|null=null
  private current:GhostRun|null=null
  private loading=Promise.resolve()
  private busy=false
  private prior?:GhostBoard
  private saving=false
  private rejected=false
  private selected=0
  constructor(readonly drive:Drive,private refresh:()=>void){}
  get event(){return this.drive.events[this.selected]}
  private get matchingGuest(){return this.guest?.course===this.event.id?this.guest:null}
  private get same(){
    return !!this.current&&this.current.driver===this.record?.driver&&this.current.time===this.record.time
  }
  private get mode(){
    if(this.choice===2&&this.matchingGuest)return 2
    if(this.choice===3&&this.current&&!this.same)return 3
    return this.choice&&this.record?1:0
  }
  get opponent(){
    const mode=this.mode
    return mode===3?this.current:mode===2?this.matchingGuest:mode===1?this.record:null
  }
  get guestActive(){return this.mode===2}
  // The garage returns to the same course. Paint and different team
  // entries share a factory chassis and therefore share a record.
  private checkCar(){
    if(this.drive.career.car.body!==this.body)this.select(this.event,this.guestActive)
  }
  get ready(){this.checkCar();return this.loading}
  select(e:RaceEvent,guest=false){
    this.selected=this.drive.events.findIndex(a=>a.id===e.id)
    const ticket=++this.serial,body=this.body=this.drive.career.car.body
    this.note=''
    this.choice=guest?2:3
    this.record=this.current=null
    this.busy=true
    this.loading=this.files.board(e,body).then(pair=>{
      if(ticket!==this.serial||body!==this.drive.career.car.body)return
      this.busy=false
      this.record=pair.overall
      this.current=pair.current
      this.refresh()
    })
  }
  navigate(by:number){
    const events=this.drive.events
    this.select(events[mod(this.selected+by,events.length)])
    this.refresh()
  }
  finish(){
    const run=this.drive.watch?.completed,event=this.event,ticket=++this.serial
    this.prior={overall:this.record,current:this.current}
    this.saving=this.rejected=false
    if(!run||run.course!==event.id)return
    const body=VEHICLES[run.driver].body
    this.saving=!this.current||run.time<this.current.time
    // Refresh on slower runs too. Another tab could have moved the
    // target while this driver was out on a long lap.
    const save=this.saving?this.files.keep(event,run):this.files.board(event,body)
    const update=()=>{
      this.record=this.files.cached(event)
      this.current=this.files.cached(event,body)
    }
    if(this.saving)update()
    this.loading=save.then(()=>{
      if(ticket!==this.serial)return
      this.saving=false
      update()
      this.rejected=!this.current||this.current.time>run.time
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
    const ticket=this.serial,picker=++this.picker,driver=this.drive.playerChanged
    const stale=()=>ticket!==this.serial||picker!==this.picker||driver!==this.drive.playerChanged||
      this.drive.session||this.drive.trial
    const input=document.createElement('input')
    input.type='file'
    input.accept='.br76'
    input.onchange=async()=>{
      const file=input.files?.[0]
      if(!file||stale())return
      try{
        if(file.size>maxGhostBytes)throw Error('Oversized')
        const raw=await file.arrayBuffer()
        if(stale())return
        const guest=readGhost(raw,this.drive.events)
        this.guest=guest
        this.select(this.drive.events.find(e=>e.id===guest.course)!,true)
      }catch{
        if(stale())return
        this.note='Choose a .br76 ghost for a course in this edition of the game.'
      }
      this.refresh()
    }
    input.click()
  }
  invalidate(){this.serial++}
  action(key:string){
    if(key==='sendRun'){this.export(this.drive.watch?.completed);return true}
    if(key==='sendCar'){this.export(this.current);return true}
    if(key==='sendBest'){this.export(this.record);return true}
    if(key==='guest'){this.choose();return true}
    if(key.startsWith('opp-')){
      this.choice=+key.slice(4)
      this.refresh()
      return true
    }
    return false
  }
  private times(exports=false){
    const row=(label:string,run:GhostRun|null,action:string)=>
      `<div class="trial-best"><small>${label}</small>${run?
        '<b>'+stamp(run.time)+'</b>'+(exports?button(action,'Export','save','','bare','Export '+label.toLowerCase()+' · '+name(run)):''):
        '<span>'+(this.busy?'Loading…':'No time set')+'</span>'}</div>`
    if(!this.record||this.same)return row('Personal best',this.record,'sendBest')
    return row('This car',this.current,'sendCar')+row('Overall',this.record,'sendBest')
  }
  private targets(){
    const choices=[0,...(this.record&&!this.same?[3]:[]),1,...(this.matchingGuest?[2]:[])]
    const labels=['Solo',choices.includes(3)?'Overall':'Best','Guest','This car']
    const available=[true,!!this.record,!!this.matchingGuest,!!this.current]
    return `<div class="switches">${choices.map(i=>
      `<button data-action="opp-${i}" class="${this.mode===i?'on':''}" ${available[i]?'':'disabled'}>${labels[i]}</button>`).join('')}</div>`
  }
  view(){
    this.checkCar()
    const e=this.event,d=this.drive,driver=d.career.car,run=this.opponent
    const sky=eventPlan(e.id)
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
          ${this.times(true)}
        </section>
        <section>
          <div class="entry">${roundel(driver,d.career)}
            <div><small>${driver.team} · Factory</small><b>${driver.model}</b></div>${tool('garage','garage','Garage','G')}</div>
          <div class="kicker">${icon('watch')}Race against</div>
          ${this.targets()}
          <div class="trial-opponent">${run?`<span>${name(run)}</span><b>${stamp(run.time)}</b>`:'Clear course · No ghost'}</div>
          <p>${this.note||(!this.files.persistent?'Storage unavailable. Export your run before closing.':
            'Each car keeps its own best. Race in official weather or load a friend’s .br76 ghost.')}</p>
          ${button('guest','Load a ghost','exit')}
          ${button('startTrial','Start time trial','arrow','Enter','primary')}
        </section>
      </div>
    </div>`
  }
  result(){
    const s=this.drive.session!,watch=this.drive.watch!,q=s.result!,run=watch.completed,target=watch.opponent
    const overall=!!run&&this.record===run&&this.prior?.overall!==run
    const car=!!run&&this.current===run&&this.prior?.current!==run
    const headline=watch.guest&&target&&q.time<target.time?'Ghost beaten':overall&&this.prior?.overall?
      'Personal best':car&&!overall?'Car best':'Time trial'
    const ref=watch.guest?'guest':target&&target===this.prior?.current&&target!==this.prior.overall?'car best':'best'
    const full=this.rejected&&this.files.atLimit
    const note=!run?'Only runs under 40 minutes can be saved.':full?
      'Memory full. Export this run. Earlier records kept.':this.rejected?
      'Recording unavailable. Earlier times are unchanged.':!this.files.persistent?
      'Storage unavailable. Export your run before closing.':this.saving?'Saving your best run…':overall?
      'Personal best saved on this browser.':car?'Best time for this car saved.':'Your earlier best stays on this browser.'
    return podium(this.drive,{
      heading:headline,accent:'var(--turq)',
      note:target?compare(q.time-target.time)+' to '+ref:'Solo run',
      results:`<div class="trial-sector"><small>Sector</small><small>Time</small>${target?`<small>vs ${ref}</small>`:''}</div>
        ${sectors(watch)}
        ${this.times()}
        <p>${note}</p>`,
      actions:`${button('replay',target||run?'Race again':'Try again','reset','Enter','primary')}
        ${button('watch','Watch replay','cameraView','V')}
        ${run&&(!this.rejected||full)?button('sendRun','Export this run','save','','bare'):''}
        ${button('trialSetup','Time trials','watch','','bare')}${button('finish','Free roam','exit','Esc','bare')}`
    })
  }
}
