import {distance,type XZ} from '../math'
import {subline,type Network} from '../world/network'
import {project,sample,type RouteSample} from './line'
import type {Sight} from './sights'

interface Itinerary {
  id:string
  name:string
  region:string
  note:string
  stops:string[]
}
export interface Trip extends Omit<Itinerary,'stops'> {
  stops:Sight[]
  /** Public roads between consecutive stops. Approach to stop one and
   * the last few metres into each yard are left to the live guide. */
  legs:RouteSample[][]
  length:number
  gravel:number
}
export type TripBook=Partial<Record<string,{next:number,done:boolean}>>

const itineraries:Itinerary[]=[
  {id:'east',name:'Smokehouse Road',region:'East coast',
    note:'Follow the harbour chimneys from Svaneke Fyr. Loop inland to Årsdale and take the coastal sweep to Melsted.',
    stops:['svaneke','roegeri','vandtaarn','aarsdale','melsted']},
  {id:'villages',name:'Windmill to Church',region:'Gudhjem',
    note:'Drop past the windmill to the fishing boats. Climb Brøddegade, then head for the round church and the lanes of Bromme.',
    stops:['gudhjem_moelle','gudhjem_town','osterlars','bromme']},
  {id:'granite',name:'Granite Coast',region:'Hammeren',
    note:'Descend from Hammeren Fyr past the quarry lake. Crest the hill at Hammershus and take the gravel down to Vang.',
    stops:['hammerfyr','opal','hammershus','vang']},
  {id:'west',name:'The Last Ferry',region:'West coast',
    note:'Take the farm roads to Hasle and swing inland to Nyker. Follow Nørregade into Rønne for the run to the ferry ramp.',
    stops:['rutsker_gard','hasle','nyker','roenne','faerge']},
  {id:'south',name:'Pines to Sand',region:'South coast',
    note:'Take the gravel through Ekkodalen, cross the market square and follow the coast from Nexø to the dunes.',
    stops:['lookout','echo','aakirke','oele','dueodde']}
]

/** Scenic approaches keyed by destination. Nodes are enough in open country.
 * Aim for mid-block on Brøddegade (43) and Nørregade (16) to stay on the
 * market streets instead of cutting back down the approach road. */
const via:Record<string,(string|number)[]>={
  aarsdale:['listed','ibsr'],
  melsted:['sydvest','listed'],
  osterlars:[43],
  roenne:['nykirke',16,'sydhavn'],
  aakirke:['krattet','laesaa'],
  dueodde:['havn','stranden']
}

function node(net:Network,key:string){
  const [x,z]=net.data.nodes[key]
  return {x,z}
}

/** Entering Årsdale from the west, the coast road junction is already in
 * the mill's discovery radius. The usual lay-by would add a 39 m backtrack. */
function approach(net:Network,spot:Sight){
  return spot.id==='aarsdale'?node(net,'aarsdale'):spot.approach
}

function join(out:RouteSample[],leg:RouteSample[]){
  for(const p of leg){
    const last=out.at(-1),d=last?distance(last,p):0
    if(!last||d>.1)out.push({...p,s:(last?.s??0)+d})
  }
  return out
}

function road(net:Network,from:Sight,to:Sight){
  const leg:RouteSample[]=[]
  let origin:XZ=approach(net,from)
  for(const point of via[to.id]??[]){
    let dest:XZ
    if(typeof point==='number'){
      const way=net.ways[point][0]
      dest=sample(way.line,way.length/2)
    }else dest=node(net,point)
    join(leg,net.navigate(origin,dest))
    origin=dest
  }
  return join(leg,net.navigate(origin,approach(net,to)))
}

export function tripDestination(trip:Trip,index:number){
  const p=trip.stops[index]
  const {x,z}=index?trip.legs[index-1].at(-1)!:trip.legs[0][0]
  return {x:p.end?.[0]??x,z:p.end?.[1]??z,via:{x,z},name:p.name,spot:p.id,trip:trip.id}
}

export function makeTrips(net:Network,places:Sight[]):Trip[]{
  return itineraries.map(def=>{
    const stops=def.stops.map(id=>places.find(p=>p.id===id)!)
    const legs=stops.slice(1).map((to,i)=>road(net,stops[i],to))
    let length=0,gravel=0
    for(const leg of legs){
      length+=leg.at(-1)!.s
      for(let i=1;i<leg.length;i++)
        if(leg[i].surface==='gravel')gravel+=leg[i].s-leg[i-1].s
    }
    return {...def,stops,legs,length,gravel}
  })
}

/** Trim an in-progress leg on reload or recovery. A driver entering a
 * landmark's radius before its turn still needs directions up to the turn.
 * A bigger detour (e.g. racing elsewhere) routes straight to the next stop. */
export function tripRoad(net:Network,origin:XZ,trip:Trip,index:number){
  const leg=trip.legs[index-1]
  if(leg){
    const snap=net.nearest(origin.x,origin.z)
    const p=project(leg,snap.x,snap.z,0,Infinity),end=leg.at(-1)!.s
    if(p.distance<2)return subline(leg,p.s,end)
    const previous=trip.stops[index-1]
    if(distance(origin,previous)<previous.r+30){
      // Another street can enter the radius beyond the junction, especially
      // on the quays. Aim down the new road to avoid doubling back to its start.
      const entry=Math.min(p.s+90,end)
      return join(net.navigate(origin,sample(leg,entry)),subline(leg,entry,end))
    }
  }
  return net.navigate(origin,approach(net,trip.stops[index]))
}

/** Past stops must already be discovered. A completed trip keeps its stamp
 * when the player starts over. Old careers have no bookmarks. */
export function readTrips(raw:TripBook|undefined,active:unknown,spots:string[]){
  const book:{trips:TripBook,activeTrip?:string}={trips:{}}
  for(const {id,stops} of itineraries){
    const record=raw?.[id]
    if(!record)continue
    const {next,done}=record
    if(!Number.isInteger(next)||next<0||next>stops.length||typeof done!=='boolean'||(!done&&next===stops.length))continue
    if(!stops.slice(0,done?stops.length:next).every(s=>spots.includes(s)))continue
    book.trips[id]={next,done}
    if(active===id&&next<stops.length)book.activeTrip=id
  }
  return book
}
