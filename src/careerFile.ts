import {thirdLight} from './race/events'
import {readBook} from './race/championship'
import {restore,showroom,type Progress} from './profile'
import {VEHICLES} from './render/vehicles'
import type {Drive} from './race/drive'

export const maxSaveBytes=65536
const format='bornholm.rundt.76'
const version=1

// Only career data travels. Graphics, accessibility and control preferences
// belong to the destination device. No account or network request is involved.
export function exportCareer(p:Progress){
  const {options:_,...career}=p
  return JSON.stringify({format,version,career},null,2)+'\n'
}
export function readCareer(text:string,drive:Pick<Drive,'events'|'places'>):Progress{
  if(text.length>maxSaveBytes)throw new Error('Too large')
  const file=JSON.parse(text),raw=file?.career
  const valid=(n:unknown,max:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max
  if(file?.format!==format||file.version!==version||!raw||
      !Number.isSafeInteger(raw.cash)||!valid(raw.cash,1e10)||!valid(raw.mileage,1e13)||
      !valid(raw.total,1e13)||!valid(raw.topSpeed,1e4)||!Number.isInteger(raw.current)||
      !VEHICLES[raw.current]||!Array.isArray(raw.owned)||!raw.owned.includes('gt')||
      !raw.owned.includes(VEHICLES[raw.current].body)||raw.owned.some((b:unknown)=>!showroom.includes(b as typeof showroom[number]))||
      !Array.isArray(raw.spots)||!Array.isArray(raw.visited)||!raw.records||typeof raw.records!=='object'||
      Array.isArray(raw.records)||!raw.sky||!raw.jumps)throw new Error('Invalid career file')
  const p=restore(JSON.stringify(raw))
  readBook(raw.season,p.owned,true)
  if(raw.activeTrip!==p.activeTrip||raw.trips!==undefined&&(!raw.trips||typeof raw.trips!=='object'||
    Array.isArray(raw.trips)||Object.keys(raw.trips).some(id=>!Object.hasOwn(p.trips,id)||
      Object.keys(raw.trips[id]).length!==2)))throw new Error('Invalid road trip')
  if(raw.setups!==undefined&&(!raw.setups||typeof raw.setups!=='object'||Array.isArray(raw.setups)||
    Object.keys(raw.setups).some(id=>!p.owned.includes(id as typeof p.owned[number])||
      raw.setups[id]!== (p.setups[id as typeof p.owned[number]]??'factory'))))throw new Error('Invalid car setup')
  if(raw.paint!==undefined&&(!raw.paint||typeof raw.paint!=='object'||Array.isArray(raw.paint)||
    Object.keys(raw.paint).some(id=>!Object.hasOwn(p.paint,id)||Object.keys(raw.paint[id]).length!==2)))
    throw new Error('Invalid car paint')
  if(raw.chainBest!==undefined&&raw.chainBest!==p.chainBest)throw new Error('Invalid skill record')
  if(raw.challenges!==undefined&&(!raw.challenges||typeof raw.challenges!=='object'||Array.isArray(raw.challenges)||
    Object.keys(raw.challenges).some(id=>!Object.hasOwn(p.challenges,id)||p.challenges[id]!==raw.challenges[id])))throw new Error('Invalid challenge record')
  for(const key of ['mako','eclipse','crossring','split'] as const){
    const book=raw[key]
    if(book===undefined)continue
    if(!book||typeof book!=='object'||Array.isArray(book))throw new Error('Invalid exhibition results')
    for(const id of Object.keys(book)){
      const saved=p[key][id as typeof p.owned[number]]
      if(!Object.hasOwn(p[key],id)||!saved||saved.best!==book[id]?.best||saved.medal!==book[id]?.medal)
        throw new Error('Invalid exhibition result')
      if(key==='split'){
        const times=p.split[id as typeof p.owned[number]]
        if(times?.gravel!==book[id].gravel||times?.tarmac!==book[id].tarmac||
            Object.keys(book[id]).length!==Object.keys(times!).length)
          throw new Error('Invalid Split Second times')
      }
    }
  }
  const events=new Map(drive.events.map(e=>[e.id,e]))
  if(raw.position!==null&&(!p.position||Math.abs(p.position.heading)>1e8))throw new Error('Invalid location')
  if(raw.spots.some((id:unknown)=>!drive.places.some(l=>l.id===id))||
     raw.visited.some((id:string)=>id!==thirdLight.id&&id!=='split'&&!events.has(id)))throw new Error('Unknown location')
  for(const id of Object.keys(raw.records)){
    const e=events.get(id),rec=p.records[id]
    if(!e||!rec||!Number.isInteger(rec.place)||rec.place>e.field||!Number.isInteger(rec.car)||
        !VEHICLES[rec.car]||!Number.isSafeInteger(rec.runs)||!valid(rec.earned,1e13)||
        !valid(rec.time,1e8)||rec.winTier!==raw.records[id]?.winTier)throw new Error('Invalid race result')
  }
  return p
}
