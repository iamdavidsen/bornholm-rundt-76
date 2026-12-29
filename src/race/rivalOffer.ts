import {distance} from '../math'
import {VEHICLES,type VehicleSpec} from '../render/vehicles'
import type {Drive} from './drive'
import type {Event as RaceEvent} from './events'
import {sample} from './line'
import {pinRoutes} from './pinRace'
import {pinEvent} from './pinCourse'

export interface RivalOffer {
  event:RaceEvent
  rival:VehicleSpec
  destination:RaceEvent
}

export type FinishLink=RivalOffer|{destination:RaceEvent}

/** Compute once on the final tick, including after a retry. The two-car
 * leg deposits both drivers on the actual trigger of the next race. */
export function finishLink(d:Drive):FinishLink|undefined{
  const s=d.session
  if(!s?.result||d.trial||d.career.data.activeTrip)return
  const tag=s.event.special
  if(tag?.kind!=='pin')return rivalOffer(d)
  if(!tag.nextStart)return
  const destination=d.starts.find(e=>e.id===tag.nextStart)
  if(destination&&distance(sample(s.event.line,s.event.length-2,1.9),destination.marker)<39)return {destination}
}

// Circuits return to their own grid. Take the nearest good road out and
// offer an alternative if the player already found the preferred start.
// A short staging offset gives a clear approach to the next turn.
// A return leg lines them up in the other direction at the old finish.
type Leg=[target:string,note:string,grid?:number|'return']
const continuations:Record<string,Leg[]>={
  fyr:[['kirke','Start on Brøddegade and brake for the last left at Østerlars.',64]],
  harbour:[['kirke','Climb out of Gudhjem. Leave room for the last left.',64],
    ['hammer','Turn right above the harbour and hold your line on the gravel.',64]],
  kirke:[['mill','Brake early for the right off Bølshavn, then left towards Årsdale.',40],
    ['rundt','Use the tow on Bølshavn and brake early for the left.',64]],
  hammer:[['eclipse','Carry speed over the rise on the run south to Hasle.']],
  vang:[['harvest','Leave the gravel to the right, then turn left at Nyker.']],
  coastal:[['valley','Line up on Rønnevej. Save some grip for the gravel finish.',64],
    ['express','A short dash across Rønne. Left, then right for the line.']],
  town:[['valley','Take the road east and watch for the loose finish.'],
    ['harvest','Leave town side by side for a straight fight on Rønnevej.'],
    ['forest','Turn inland and pick your line on the last stretch of gravel.']],
  express:[['mill','Brake early for the first left out of Nexø.'],
    ['strand','Swing right towards Pedersker and finish on the gravel.',84]],
  forest:[['strand','Follow two right turns out of Nexø to the tracks near Pedersker.',84],
    ['duel','Brake for the right turn, then chase the coast south.',84]],
  valley:[['kirke','Turn left off the gravel and build speed on the road.'],
    ['harbour','Left off the gravel, then right towards Gudhjem.']],
  strand:[['tide','Race back across the dunes to the coast road. Keep left at the junction.','return']],
  duel:[['mill','Race back down the coast. Watch for the late right into Årsdale.','return'],
    ['kirke','Leave the coast on the left and race through the fields.']],
  mill:[['rundt','Race back to Kystvejen and turn left for Svaneke.','return']],
  tide:[['strand','Take the road north, then cut inland on the gravel.'],
    ['mill','Hold speed through Nexø and brake before the left into Årsdale.']],
  harvest:[['valley','Race back along Snellemark. It’s loose all the way.','return']],
  lakes:[['vang','Keep left below Hammeren Fyr. Brake for the drop to Vang.'],
    ['hammer','Turn right past the lighthouse for the run back to Tejn.']],
  rutsker:[['kirke','Watch for the right turn at Døndalen and the last left.',64],
    ['hammer','Carry your speed downhill and leave room over the crest.',64]],
  summit:[['harvest','Find grip in the forest before the road opens up.']],
  rundt:[['mill','Head inland from Listed, then turn left for the windmill.']],
  eclipse:[['harbour','Stay close along the cliffs. Brake early for the right into Gudhjem.'],
    ['kirke','Turn right above Gudhjem and climb to the round church.']],
  split:[['mill','Carry speed out of Svaneke and brake for the late right into Årsdale.'],
    ['kirke','Turn right in Svaneke and race inland to the round church.'],
    ['harbour','Race back through Listed. Watch for the left above Gudhjem.','return']],
  mako:[['tide','Follow Kystvejen east and make your move on the long sweep.'],
    ['strand','Brake before the left off Kystvejen. The last stretch is gravel.']]
}

/** Read the classification once on the result screen. Only accepting the
 * invitation starts a new session. The usual road discovery and Quick
 * race rules handle travel, earnings and replay. */
export function rivalOffer(d:Drive):RivalOffer|undefined{
  const s=d.session
  if(!s?.result||d.trial||d.career.data.activeTrip)return
  const {event,player}=s,show=event.special?.kind
  if(show&&show!=='eclipse'&&show!=='mako'&&show!=='split')return
  // Challenge the driver who beat us, or our nearest pursuer after a win.
  // A jet has no road entry. Holm or Vang picks up the race at Boderne.
  const order=s.standings,place=order.indexOf(player)
  const id=show==='mako'?(player.id===1?0:1):order[place>0?place-1:1]?.id
  const rival=VEHICLES[id]
  if(!rival||id===player.id)return
  const exit=sample(event.line,event.length-2,1.9)
  // Don't retire the roads when the player has explored the island.
  // Prefer new starts, then unfinished events and races still to win.
  const data=d.career.data
  const rank=([to]:Leg)=>{
    if(!data.visited.includes(to))return -2
    if(to==='eclipse'){
      const records=Object.values(data.eclipse)
      return records.some(r=>r.medal)?1:records.length?0:-1
    }
    const result=data.records[to]
    return !result?-1:result.place>1?0:result.runs
  }
  const legs=continuations[event.id]??[]
  for(const [to,note,grid] of [...legs].sort((a,b)=>rank(a)-rank(b))){
    const destination=d.starts.find(e=>e.id===to)
    if(!destination)continue
    const plan=(from:typeof exit)=>pinRoutes(d.net,d.island,d.obstacles,from,destination.marker,'duel').quick
    let origin=grid==='return'?{...exit,heading:exit.heading+Math.PI}:exit
    let route=plan(origin)
    if(route&&typeof grid==='number'){
      origin=sample(route.line,grid)
      route=plan(origin)
    }
    if(!route||route.length<700||route.length>3800||distance(exit,route.marker)>76||
       Math.cos(route.marker.heading-origin.heading)<.75||distance(route.finish,destination.marker)>28)continue
    const duel=pinEvent(route,2)
    if(duel.kind!=='duel')continue
    return {rival,destination,event:{...duel,id:duel.id.replace('pin-quick-','pin-rival-'+id+'-'),
      special:{kind:'pin',gravel:route.gravel,nextStart:to},
      rival:id,name:'Beat #'+rival.number,description:'Race '+rival.driver+' to the start of '+destination.name+'. '+note}}
  }
}
