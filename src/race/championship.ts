import type {Body} from '../drive/spec'
import {VEHICLES} from '../render/vehicles'
import type {Event as RaceEvent} from './events'

/** In each meeting the same six drivers contest both the individual and
 * team cups. Enrol one livery and its sister car, then two works teams.
 * The third invited team is a reserve if the player takes a works seat. */
export interface Championship {
  id:string
  name:string
  tag:string
  story:string
  events:string[]
  invites:number[]
  prize:number
  tint:string
}
export const championships:Championship[]=[
  {id:'coast',name:'Baltic Cup',tag:'Coastal sprints',prize:4500,tint:'#63dfed',
    story:'From Svaneke at sunrise to the western quays. Keep a tow on the coast and save your brakes for Hammeren.',
    events:['fyr','hammer','coastal'],invites:[1,3,0]},
  {id:'wild',name:'Wild South',tag:'Cross-country',prize:5000,tint:'#ffb95c',
    story:'Race through the stubble, over the dunes and onto the beach. Pick your own line between the flags.',
    events:['harvest','strand','tide'],invites:[20,22,2]},
  {id:'stone',name:'Granite Rally',tag:'Gravel stages',prize:7200,tint:'#bce16a',
    story:'A misty start above the quarry. Trade grip for speed on the long forest descent and keep your wheels on the ground.',
    events:['vang','summit','valley','forest'],invites:[2,30,5]},
  {id:'gp',name:'Grand Prix',tag:'Street circuits',prize:8500,tint:'#ff907b',
    story:'From the windmill at Årsdale to the lights of Rønne. Protect the inside line in the narrow harbour streets.',
    events:['mill','kirke','harbour','town'],invites:[3,1,0]}
]
export const points=[10,7,5,3,2,1]
export const teamPrize=(cup:Championship)=>Math.round(cup.prize/250)*100
export interface RoundResult {order:number[];time:number}
export interface EntrySheet {
  driver:number
  difficulty:number
  rounds:RoundResult[]
}
export interface CupRecord {
  entry?:EntrySheet
  finishes:number
  best:number
  title:number // highest difficulty won, one based
  teams:number
}
export type SeasonBook=Partial<Record<string,CupRecord>>
const fresh=():CupRecord=>({finishes:0,best:0,title:0,teams:0})
export const finished=(cup:Championship,entry:EntrySheet)=>entry.rounds.length===cup.events.length
/** The same next round appears on the home screen and opens with Y. */
export function currentCup(book:SeasonBook){
  return championships.findIndex(cup=>{
    const entry=book[cup.id]?.entry
    return entry&&!finished(cup,entry)
  })
}
export function register(book:SeasonBook,cup:Championship,driver:number,difficulty:number){
  const sheet=book[cup.id]??=fresh()
  return sheet.entry={driver,difficulty,rounds:[]}
}
export function entrants(cup:Championship,driver:number){
  const teammate=VEHICLES[driver].teammate
  const [a,b]=cup.invites.filter(id=>id!==driver&&id!==teammate)
  return [a,teammate,b,driver,VEHICLES[b].teammate,VEHICLES[a].teammate]
}
export function grid(cup:Championship,entry:EntrySheet){
  const last=entry.rounds.at(-1)
  return last?last.order.slice().reverse():entrants(cup,entry.driver)
}
export function roundEvent(cup:Championship,entry:EntrySheet,events:RaceEvent[]):RaceEvent{
  const round=entry.rounds.length,event=events.find(e=>e.id===cup.events[round])
  if(!event||event.field<6)throw Error('Missing championship round')
  return {...event,field:6,special:{kind:'cup',id:cup.id,difficulty:entry.difficulty,round}}
}
export function currentRound(book:SeasonBook,event:RaceEvent,driver:number){
  const key=event.special
  if(key?.kind!=='cup')return
  const cup=championships.find(c=>c.id===key.id),record=book[key.id],entry=record?.entry
  if(cup&&record&&entry&&entry.driver===driver&&entry.difficulty===key.difficulty&&
      key.round===entry.rounds.length&&event.id===cup.events[key.round])return {cup,record,entry}
}
export function table(cup:Championship,entry:EntrySheet){
  const drivers=entrants(cup,entry.driver).map(id=>{
    const places=entry.rounds.map(r=>r.order.indexOf(id))
    const score=places.reduce((n,i)=>n+points[i],0)
    return {id,score,places,wins:places.filter(p=>p===0).length}
  })
  // Countback on victories then position at the last flag. The team
  // tie-break is the best individual placing in the final classification.
  drivers.sort((a,b)=>b.score-a.score||b.wins-a.wins||(a.places.at(-1)??0)-(b.places.at(-1)??0))
  const teams=new Map<string,number>()
  for(const d of drivers){
    const t=VEHICLES[d.id].team
    teams.set(t,(teams.get(t)??0)+d.score)
  }
  return {drivers,teams:[...teams].map(([name,score])=>({name,score})).sort((a,b)=>b.score-a.score)}
}
function validOrder(order:number[],ids:number[]){
  return Array.isArray(order)&&order.length===ids.length&&ids.every(id=>order.includes(id))
}
/** Freeze the order at the chequered flag. Cars behind the player are
 * classified by gates and distance, without predicting finish times. */
export function finishRound(book:SeasonBook,event:RaceEvent,driver:number,place:number,time:number,order:number[]){
  const live=currentRound(book,event,driver)
  if(!live||order[place-1]!==driver||!validOrder(order,entrants(live.cup,driver)))throw Error('Invalid championship classification')
  const {record,cup,entry}=live
  entry.rounds.push({order:order.slice(),time})
  if(!finished(cup,entry))return 0
  const {drivers,teams}=table(cup,entry)
  const rank=drivers.findIndex(d=>d.id===driver)+1,team=teams[0].name===VEHICLES[driver].team
  record.finishes++
  if(!record.best||rank<record.best)record.best=rank
  if(rank===1)record.title=Math.max(entry.difficulty+1,record.title)
  if(team)record.teams=Math.max(entry.difficulty+1,record.teams)
  return (rank===1?cup.prize:0)+(team?teamPrize(cup):0)
}

/** Rebuild the field from the published entry list. The file holds
 * only the classification of completed rounds, never a cash award. */
export function readBook(book:unknown,owned:Body[],strict=false){
  const out:SeasonBook={}
  if(book===undefined)return out
  const invalid=()=>{if(strict)throw Error('Invalid championship record')}
  if(!book||typeof book!=='object'||Array.isArray(book)){invalid();return out}
  const int=(v:number,limit:number)=>Number.isInteger(v)&&v>=0&&v<=limit
  for(const [id,item] of Object.entries(book) as [string,CupRecord][]){
    const cup=championships.find(c=>c.id===id)
    const sheet=item?.entry
    if(!cup||!sheet||!int(item.finishes,1e8)||!int(item.best,6)||!int(item.title,3)||!int(item.teams,3)||
       !int(sheet.driver,VEHICLES.length-1)||!owned.includes(VEHICLES[sheet.driver].body)||!int(sheet.difficulty,2)||
       !Array.isArray(sheet.rounds)||sheet.rounds.length>cup.events.length||
       sheet.rounds.some(r=>!r||!Number.isFinite(r.time)||r.time<=0||r.time>1e8||!validOrder(r.order,entrants(cup,sheet.driver)))){
      invalid();continue
    }
    out[id]={finishes:item.finishes,best:item.best,title:item.title,teams:item.teams,
      entry:{driver:sheet.driver,difficulty:sheet.difficulty,rounds:sheet.rounds.map(r=>({order:r.order.slice(),time:r.time}))}}
  }
  return out
}
