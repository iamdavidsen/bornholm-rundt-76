import type {Event as RaceEvent} from '../race/events'
import {exhibitionURL} from '../race/exhibitions'
import type {PinPlanner} from '../race/pinCourse'
import type {Drive} from '../race/drive'
import type {SkyPlan} from '../world/conditions'
import {invite,readRace,type SharedRun} from '../race/invitation'
import {icon,stamp} from './elements'

/** One click to copy, never writes to the network. The local ZIP uses
 * the public game address so the recipient can play without a server. */
function raceURL(hash:string){
  const local=['127.0.0.1','localhost','[::1]'].includes(location.hostname)
  const base=local&&!import.meta.env.DEV?'https://iamdavidsen.github.io/bornholm-rundt-76/':location.origin+location.pathname
  return base+hash
}
export function linkNotice(message:string,success=false){
  document.querySelector('.race-link-notice')?.remove()
  const node=document.createElement('div')
  node.className='race-link-notice'
  node.setAttribute('role','status')
  node.innerHTML=icon(success?'check':'info')
  node.append(message)
  document.body.append(node)
  setTimeout(()=>node.remove(),success?2850:5700)
}

function manual(url:string,run?:SharedRun,venue=false){
  const box=document.createElement('dialog')
  box.className='race-link-box'
  box.setAttribute('aria-label','Race link')
  box.innerHTML=`<div class="tag">${icon('link')} ${venue?'Exhibition':'Quick race'}</div>
    <h3>${venue?'Share this event':run?'Beat '+stamp(run.gates.at(-1)!):'Share this route'}</h3>
    <p>${venue?'Copy this link to open the briefing. Your friend chooses a car, difficulty and weather.':
      'Copy this link to share the course, field and forecast'+(run?' with your checkpoint times':'')+'. Your friend chooses a car.'}</p>
    <input type="text" aria-label="Race link" readonly spellcheck="false">
    <form method="dialog"><button class="primary">Done</button></form>`
  const input=box.querySelector('input')!
  input.value=url
  input.onfocus=input.onclick=()=>input.select()
  box.addEventListener('close',()=>box.remove(),{once:true})
  document.body.append(box)
  box.showModal()
  input.focus();input.select()
}

export async function copyExhibition(d:Drive,event:RaceEvent){
  const hash=exhibitionURL(d,event)
  if(!hash||d.session||d.trial)return
  const url=raceURL(hash),source=document.querySelector('[data-action="shareVenue"]')
  try{
    await navigator.clipboard.writeText(url)
    linkNotice(event.name+' link copied',true)
  }catch{
    if(source?.isConnected&&!document.querySelector('.race-link-box'))manual(url,undefined,true)
  }
}

export async function copyRace(p:PinPlanner,d:Drive,start?:SkyPlan){
  const screen=document.body.dataset.screen,e=p.event
  if(!e||!p.active||e.special?.kind!=='pin')return
  const s=d.session
  if(s&&(s.event!==e||!s.result))return
  const run=s?{driver:s.player.id,setup:d.career.tune(),difficulty:d.career.options.difficulty,
    gates:s.player.gateTimes}:e.special.benchmark
  const hash=invite(p,start??d.career.forecast(e.id),run)
  if(!readRace(hash)){linkNotice('This route can’t be shared. Try another point.');return}
  const url=raceURL(hash)
  try{
    await navigator.clipboard.writeText(url)
    linkNotice(run?'Link copied with a target of '+stamp(run.gates.at(-1)!):'Race link copied',true)
  }catch{
    if(screen===document.body.dataset.screen&&p.active&&p.event===e&&d.session===s&&!document.querySelector('.race-link-box'))manual(url,run)
  }
}
