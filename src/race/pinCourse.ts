import type {Drive} from './drive'
import {checkpoints,type Event as RaceEvent,type Card,type Gate} from './events'
import {grids,maxVia,pinRoutes,type PinField,type PinRoute,type PinRoutes,type PinStyle} from './pinRace'
import {sample,lineIndex} from './line'
import {angle,distance,mod,type XZ} from '../math'

export {grids,maxVia}

export function surfaceName(length:number,gravel:number){
  return gravel<15?'Road':gravel>length-15?'Gravel':'Mixed'
}

// Time each chosen stop. At a junction the beam belongs on its exit,
// not diagonally across both roads. Fill the intervening sections with
// ordinary controls, keeping room for recovery and a 20-car start.
function viaGates(route:PinRoute,stops:number[]){
  const {line,length}=route,gates:Gate[]=[]
  function clear(s:number,lo:number,hi:number){
    for(let i=Math.max(1,lineIndex(line,s-26));i<line.length-1&&line[i].s<=s+24;i++){
      const bend=line[i].s
      if(Math.abs(angle(sample(line,bend+2).heading-sample(line,bend-2).heading))<=.3)continue
      if(bend+28<=hi&&bend+28>=lo)return bend+28
      if(bend-30>=lo&&bend-30<=hi)return bend-30
    }
    return s
  }
  let begin=0
  for(const stop of [...stops,length]){
    const end=stop===length?length:clear(stop,begin+103,Math.min(length-103,stop+32))
    const count=Math.ceil((end-begin)/228)
    for(let i=1;i<=count;i++){
      const t=begin+(end-begin)*i/count
      const s=i===count?end:clear(t,(gates.at(-1)?.s??0)+102,end-102*(count-i))
      const p=sample(line,s),finish=s===length
      gates.push({...p,radius:p.width*.5+(finish?3:5),finish,lap:1})
    }
    begin=end
  }
  return gates
}

/** A custom course earns distance-based prize money once per finish.
 * Keep ad-hoc routes out of the season standings and timed record book. */
export function pinEvent(route:PinRoute,field:PinField):RaceEvent{
  const {style,from,to,line,marker,length,gravel,finish}=route
  if(field>route.maxField||!grids.includes(field))throw Error('Unsupported grid for this route')
  const key=[marker.x,marker.z,marker.heading*100,finish.x,finish.z,length].map(v=>Math.round(v*10).toString(36)).join('.')
  const name=route.turnaround?from+' Loop':from===to?to+' Dash':to+' Run'
  const points=route.via?.map(p=>p.s)??[]
  if(route.turnaround)points.push(route.turnaround.s)
  const suffix=points.length?'.v'+points.map(s=>Math.round(s).toString(36)).join('.'):''
  const ratio=gravel/length
  const road=gravel<15?'Tarmac all the way.':gravel>length-15?'Loose gravel from start to finish.':
    `${Math.max(1,Math.min(99,Math.round(ratio*100)))}% gravel. Watch for changes in grip.`
  const description=`${style==='scenic'?'The scenic run':'A sprint'} from ${from}${from===to?'':' to '+to}. ${road}`
  const notes=points.length?`Pass ${points.length} marked ${points.length===1?'stop':'stops'}${route.turnaround?' and race back to the start':' on the way to '+to}. ${road}`:description
  const card:Card={
    id:'pin-'+style+'-'+key+suffix,name,place:from,description:notes,field,legs:[],start:0,
    prize:50*Math.round(Math.min(18000,length*(.8+.08*ratio))/50),
    kind:field===2?'duel':ratio>=.3?'rally':'sprint'
  }
  return {...card,line,marker,length,lapLength:length,gates:points.length?viaGates(route,points):checkpoints(line,length,card),
    special:{kind:'pin',gravel}}
}

/** The map holds the draft. Resizing or panning only redraws the two polylines. */
export class PinPlanner{
  active=false
  private requested:PinField=6
  private style:PinStyle='quick'
  private town=0
  private towns:XZ[]=[]
  target?:XZ
  origin?:XZ & {heading?:number}
  readonly via:XZ[]=[]
  loop=false
  routes:PinRoutes={}
  event?:RaceEvent
  get route(){return this.routes[this.style]??this.routes.quick}
  get alternate(){return this.route===this.routes.quick?this.routes.scenic:this.routes.quick}
  get field(){return this.event?.field}
  private assemble(){
    const route=this.route
    if(!route){this.event=undefined;return}
    const field=Math.min(route.maxField,this.requested) as PinField
    // A repeat tap must leave the attached race challenge intact.
    if(this.event?.line===route.line&&this.event.field===field)return
    this.event=pinEvent(route,field)
  }
  start(d:Drive,point?:XZ,via:readonly XZ[]=[],loop=false,origin:XZ & {heading?:number}=d.car){
    this.active=true
    this.origin={x:origin.x,z:origin.z,heading:origin.heading}
    this.via.splice(0,this.via.length,...via.slice(0,maxVia+1).map(p=>({x:p.x,z:p.z})))
    this.loop=loop
    const bearing=(p:XZ)=>Math.atan2(p.x-4165,4580-p.z)
    this.towns=d.net.towns.slice().sort((a,b)=>bearing(a)-bearing(b))
    const suggested=this.towns.slice().sort((a,b)=>Math.abs(distance(origin,a)-2800)-Math.abs(distance(origin,b)-2800))
    if(point){this.pick(d,point);return}
    for(const town of suggested.slice(0,5)){
      this.pick(d,town)
      if(this.route)break
    }
  }
  pick(d:Drive,p:XZ){
    this.target={x:p.x,z:p.z}
    this.town=this.towns.reduce((best,q,i)=>distance(p,q)<distance(p,this.towns[best])?i:best,0)
    this.plan(d)
  }
  private plan(d:Drive){
    const target=this.target
    this.routes=!target||this.via.some(p=>distance(p,target)<.01)?{reason:'finish'}:
      pinRoutes(d.net,d.island,d.obstacles,this.origin??d.car,target,{via:this.via,loop:this.loop})
    this.assemble()
  }
  add(d:Drive,p=this.target){
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.z)||this.via.length>=maxVia||this.via.some(q=>distance(p,q)<.01))return false
    this.via.push({x:p.x,z:p.z})
    this.plan(d)
    return true
  }
  remove(d:Drive,index=this.via.length-1){
    if(!Number.isInteger(index)||index<0||index>=this.via.length)return false
    this.via.splice(index,1)
    this.plan(d)
    return true
  }
  toggleLoop(d:Drive){
    this.loop=!this.loop
    this.plan(d)
  }
  clear(d:Drive){
    this.via.length=0
    this.loop=false
    this.plan(d)
  }
  cycle(d:Drive,dir:number){
    for(let i=0;i<this.towns.length;i++){
      this.pick(d,this.towns[mod(this.town+dir,this.towns.length)])
      // Skip a locked stop, but don't search the whole island if an
      // earlier leg is impossible. The next click still advances.
      if(this.route||this.via.length&&this.routes.reason!=='finish')break
    }
  }
  adjust(key:string){
    if(key==='pin-quick'||key==='pin-scenic'){
      const style=key==='pin-quick'?'quick':'scenic'
      if(this.routes[style])this.style=style
    }else{
      const field=grids.find(f=>key==='pin-'+f)
      if(!field||!this.route||field>this.route.maxField)return
      this.requested=field
    }
    this.assemble()
  }
}
