import type {Drive} from './drive'
import {checkpoints,type Event as RaceEvent,type Card} from './events'
import {grids,pinRoutes,type PinField,type PinRoute,type PinRoutes,type PinStyle} from './pinRace'
import {distance,mod,type XZ} from '../math'

export {grids}

export function surfaceName(length:number,gravel:number){
  return gravel<15?'Road':gravel>length-15?'Gravel':'Mixed'
}

/** A custom course earns distance-based prize money once per finish.
 * Keep ad-hoc routes out of the season standings and timed record book. */
export function pinEvent(route:PinRoute,field:PinField):RaceEvent{
  const {style,from,to,line,marker,length,gravel,finish}=route
  if(field>route.maxField||!grids.includes(field))throw Error('Unsupported grid for this route')
  const key=[marker.x,marker.z,marker.heading*100,finish.x,finish.z,length].map(v=>Math.round(v*10).toString(36)).join('.')
  const name=from===to?to+' Dash':to+' Run'
  const ratio=gravel/length
  const road=gravel<15?'Tarmac all the way.':gravel>length-15?'Loose gravel from start to finish.':
    `${Math.max(1,Math.min(99,Math.round(ratio*100)))}% gravel. Watch for changes in grip.`
  const description=`${style==='scenic'?'The scenic run':'A sprint'} from ${from}${from===to?'':' to '+to}. ${road}`
  const card:Card={
    id:'pin-'+style+'-'+key,name,place:from,description,field,legs:[],start:0,
    prize:50*Math.round(Math.min(18000,length*(.8+.08*ratio))/50),
    kind:field===2?'duel':ratio>=.3?'rally':'sprint'
  }
  return {...card,line,marker,length,lapLength:length,gates:checkpoints(line,length,card),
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
  routes:PinRoutes={}
  event?:RaceEvent
  get route(){return this.routes[this.style]??this.routes.quick}
  get alternate(){return this.route===this.routes.quick?this.routes.scenic:this.routes.quick}
  get field(){return this.event?.field}
  private assemble(){
    const route=this.route
    this.event=route?pinEvent(route,Math.min(route.maxField,this.requested) as PinField):undefined
  }
  start(d:Drive,point?:XZ){
    this.active=true
    const bearing=(p:XZ)=>Math.atan2(p.x-4165,4580-p.z)
    this.towns=d.net.towns.slice().sort((a,b)=>bearing(a)-bearing(b))
    const suggested=this.towns.slice().sort((a,b)=>Math.abs(distance(d.car,a)-2800)-Math.abs(distance(d.car,b)-2800))
    if(point){this.pick(d,point);return}
    for(const town of suggested.slice(0,5)){
      this.pick(d,town)
      if(this.route)break
    }
  }
  pick(d:Drive,p:XZ){
    this.target=p
    this.town=this.towns.reduce((best,q,i)=>distance(p,q)<distance(p,this.towns[best])?i:best,0)
    this.routes=pinRoutes(d.net,d.island,d.obstacles,d.car,p)
    this.assemble()
  }
  cycle(d:Drive,dir:number){
    for(let i=0;i<this.towns.length;i++){
      this.pick(d,this.towns[mod(this.town+dir,this.towns.length)])
      if(this.route)break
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
