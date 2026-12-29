import type {XZ} from '../math'
import {setups,type Setup} from '../drive/setups'
import {dayLengths,modes,readPlan,type SkyPlan} from '../world/conditions'
import {WIDTH,DEPTH} from '../world/terrain'
import {VEHICLES} from '../render/vehicles'
import {grids,type PinField,type PinStyle} from './pinRace'
import type {PinPlanner} from './pinCourse'
import type {Drive} from './drive'

/** Friendly challenges are an extra clock, never an entrant, reward,
 * record or save. All times are absolute seconds since the green light. */
export type SharedRun={
  driver:number
  setup:Setup
  difficulty:number
  gates:number[]
}
export type Invitation={
  origin:XZ & {heading:number}
  target:XZ
  via:XZ[]
  loop:boolean
  style:PinStyle
  field:PinField
  decimetres:number
  sky:SkyPlan
  run?:SharedRun
}

export const raceFragment='#race='
const version=1
// Version, flags, grid, number of stops, weather, day length, route
// length, start, heading, finish, local time and weather phase. Coordinates
// are doubles. Rounding just before a junction can select another road.
const base=10+7*8
const maximumGates=768

function fragment(bytes:Uint8Array){
  return raceFragment+btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
export function encodeRace(value:Invitation){
  const {origin,target,via,field,style,loop,decimetres,sky,run}=value
  if(via.length>3||run&&run.gates.length>maximumGates)return ''
  const size=base+via.length*16
  const bytes=new Uint8Array(size+(run?3+4*run.gates.length:0))
  const view=new DataView(bytes.buffer)
  const flags=Number(loop)+(style==='scenic'?2:0)+(run?4:0)
  bytes.set([version,flags,field,via.length,modes.indexOf(sky.weather),sky.cycle])
  view.setUint32(6,decimetres)
  const numbers=[origin.x,origin.z,origin.heading,target.x,target.z,sky.hour,sky.phase]
  via.forEach(p=>numbers.push(p.x,p.z))
  numbers.forEach((v,i)=>view.setFloat64(10+i*8,v))
  if(run){
    bytes.set([run.driver,setups.indexOf(run.setup),run.difficulty],size)
    run.gates.forEach((s,i)=>view.setUint32(size+3+i*4,Math.round(s*1000)))
  }
  return fragment(bytes)
}

/** The fragment never supplies race geometry, HTML, paths or filenames.
 * Validate the bounded numeric packet before consulting the road network. */
export function readRace(hash:string):Invitation|undefined{
  if(!hash.startsWith(raceFragment)||hash.length>4300)return
  const data=hash.slice(raceFragment.length)
  if(!/^[A-Za-z0-9_-]+$/.test(data)||data.length%4===1)return
  const bytes=Uint8Array.from(atob(data.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  if(bytes.length<base||bytes[0]!==version||fragment(bytes)!==hash)return
  const view=new DataView(bytes.buffer)
  const flags=bytes[1],field=grids.find(n=>n===bytes[2]),n=bytes[3],weather=modes[bytes[4]],cycle=bytes[5]
  if(flags>7||!field||n>3||!weather||!dayLengths.includes(cycle))return
  const size=base+n*16
  if(size>bytes.length)return
  const decimetres=view.getUint32(6)
  if(decimetres<1000||decimetres>1500000)return
  const at=(i:number)=>view.getFloat64(10+i*8)
  const point=(i:number)=>({x:at(i),z:at(i+1)})
  const inbound=({x,z}:XZ)=>x>=0&&x<=WIDTH&&z>=0&&z<=DEPTH
  const from=point(0),heading=at(2),target=point(3),hour=at(5),phase=at(6)
  const via=Array.from({length:n},(_,i)=>point(7+i*2))
  if(![from,target,...via].every(inbound)||!(Math.abs(heading)<1e6))return
  const sky={weather,cycle,hour,phase}
  const parsed=readPlan(sky,sky)
  if(parsed===sky||parsed.phase!==phase)return
  const plan:Invitation={origin:{...from,heading},target,via,sky,decimetres,field,
    loop:!!(flags&1),style:flags&2?'scenic':'quick'}
  if(flags&4){
    const count=(bytes.length-size-3)/4
    if(!Number.isInteger(count)||count<1||count>maximumGates)return
    const driver=bytes[size],setup=setups[bytes[size+1]],difficulty=bytes[size+2]
    if(!VEHICLES[driver]||!setup||difficulty>2)return
    const gates:number[]=[]
    for(let i=0;i<count;i++){
      const time=view.getUint32(size+3+i*4)/1000
      if(time<=(gates.at(-1)??0)||time>86400)return
      gates.push(time)
    }
    plan.run={driver,setup,difficulty,gates}
  }else if(bytes.length!==size)return
  return plan
}

export function invite(p:PinPlanner,sky:SkyPlan,run?:SharedRun){
  const {origin,target,event,route}=p
  if(!origin||!target||!event||!route)return ''
  const field=grids.find(n=>n===event.field)
  if(!field||run&&event.gates.length!==run.gates.length)return ''
  return encodeRace({origin:{...origin,heading:origin.heading??0},target,field,via:p.via,loop:p.loop,
    style:route.style,decimetres:Math.round(event.length*10),sky,run})
}

/** Rebuild both alternatives in the normal planner. Do not silently
 * substitute another style or shrink the grid if a road has changed. */
export function accept(plan:Invitation,d:Drive,p:PinPlanner){
  p.start(d,plan.target,plan.via,plan.loop,plan.origin)
  p.adjust('pin-'+plan.style)
  p.adjust('pin-'+plan.field)
  const event=p.event
  if(!event||event.special?.kind!=='pin'||event.field!==plan.field||p.route?.style!==plan.style||
      Math.round(event.length*10)!==plan.decimetres||plan.run&&plan.run.gates.length!==event.gates.length){
    p.active=false
    return false
  }
  d.career.pinForecast={id:event.id,plan:{...plan.sky}}
  if(plan.run)event.special.benchmark=plan.run
  return true
}

export function sharedSplit(run:SharedRun,gates:readonly number[]){
  const i=gates.length-1
  if(i<0||i>=run.gates.length)return null
  return (Math.round(gates[i]*1000)-Math.round(run.gates[i]*1000))/1000
}
