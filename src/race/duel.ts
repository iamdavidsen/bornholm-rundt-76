import {angle,clamp,distance,distSq,type XZ} from '../math'
import {VEHICLES} from '../render/vehicles'
import type {Cruise} from './cruise'
import type {Drive} from './drive'
import type {Event as RaceEvent} from './events'
import {project,sample} from './line'
import {pinEvent} from './pinCourse'
import {pinRoutes} from './pinRace'

type Rival=Cruise['entrants'][number]

/** Match on the driver's actual road, including its direction through
 * junctions. A nearby car on a crossing road or a hairpin is not a rival. */
export function duelRival(d:Drive,cruise:Cruise,previous?:number):number|undefined{
  const c=d.car
  if(d.session||d.trial||d.nearby||d.atAirfield||!c.grounded||c.forwardSpeed<-.5||
      c.surface!=='asphalt'&&c.surface!=='gravel')return
  let best=Infinity,choice:number|undefined
  for(const {id,car,trip,s} of cruise.entrants){
    const keep=id===previous,range=keep?124:118
    if(id===d.career.data.current||distSq(c,car)>range*range||!car.grounded||car.forwardSpeed<-.5)continue
    const line=trip.line,p=project(line,c.x,c.z,s,range+12)
    const gap=s-p.s
    if(gap<-(keep?34:10)||gap>range||p.distance>line[p.index].width*.5||
       Math.cos(p.heading-c.heading)<.75||Math.cos(car.heading-c.heading)<.36)continue
    const q=project(line,car.x,car.z,s,10)
    if(q.distance>line[q.index].width*.5||Math.cos(q.heading-car.heading)<.72)continue
    // At cruising speed it can take a while to catch a team on a straight.
    // Give a moving player an extra 20 m of notice with a clear sightline.
    if(!keep&&gap>98){
      const mid=sample(line,p.s+gap*.5)
      const x=(car.x+c.x)*.5,z=(car.z+c.z)*.5
      if(c.forwardSpeed<4||Math.cos(car.heading-c.heading)<.91||
         Math.hypot(x-mid.x,z-mid.z)>mid.width*.5||d.island.height(x,z)>(c.y+car.y)*.5+1)continue
    }
    // Let the player finish an overtake without the prompt changing
    // identity between seeing the number and pressing the button.
    if(keep)return id
    const score=Math.abs(gap)+(gap<0?8:0)
    if(score<best){best=score;choice=id}
  }
  return choice
}

/** Follow this driver's visible path, then prefer flowing continuations
 * of the same road. No extending or re-seeding the live traffic trip. */
function targets(d:Drive,foe:Rival){
  const line=foe.trip.line
  const here=project(line,d.car.x,d.car.z,foe.s,145)
  const origin=sample(line,here.s),snap=d.net.nearest(origin.x,origin.z)
  const ideal=(origin.surface==='gravel'?1410:snap.road.kind==='street'?1320:1810)+foe.id*317%640
  const goals:{point:XZ,s:number}[]=[]
  const used=new Set<number>()
  let road=snap.road,forward=Math.cos(snap.heading-origin.heading)>=0
  let begin=forward?-snap.s:snap.s-road.length
  while(!used.has(road.id)){
    used.add(road.id)
    const end=begin+road.length
    if(end>920&&road.length>70){
      for(const offset of [0,-280,320]){
        const s=clamp(ideal+offset,begin+35,end-35)
        if(s<880||s>2750||goals.some(g=>Math.abs(g.s-s)<10))continue
        goals.push({point:sample(road.line,forward?s-begin:end-s),s})
      }
    }
    if(end>ideal+360)break
    const out=sample(road.line,forward?road.length:0).heading+(forward?0:Math.PI)
    const exits=d.net.graph.get(forward?road.b:road.a)!
    let best=Infinity,next:typeof exits[number]|undefined
    for(const exit of exits){
      const {edge,forward:f}=exit
      if(used.has(edge.id))continue
      const turn=Math.abs(angle(sample(edge.line,f?0:edge.length).heading+(f?0:Math.PI)-out))
      if(turn>1.92)continue
      const look=Math.min(68,edge.length*.8)
      const p=sample(edge.line,f?look:edge.length-look)
      const ahead=here.s+end+look
      const match=ahead<line.at(-1)!.s?Math.min(3,distance(p,sample(line,ahead))/10):0
      const cost=match+turn*turn+(edge.way===road.way?0:.32)+(p.surface===origin.surface?0:.87)
      if(cost<best){best=cost;next=exit}
    }
    if(!next)break
    begin=end;road=next.edge;forward=next.forward
  }
  return {origin,goals:goals.sort((a,b)=>Math.abs(a.s-ideal)-Math.abs(b.s-ideal))}
}

/** Build only on acceptance. An expired invitation must never switch
 * opponents silently or turn into a different event. */
export function duelEvent(d:Drive,cruise:Cruise,id:number):RaceEvent|undefined{
  if(!VEHICLES[id]||duelRival(d,cruise,id)!==id)return
  const foe=cruise.entrants.find(e=>e.id===id)!
  const {origin,goals}=targets(d,foe)
  const quickTo=(target:XZ)=>pinRoutes(d.net,d.island,d.obstacles,origin,target,'duel').quick
  for(const {point} of goals){
    let quick=quickTo(point)
    // A turn restriction can send the shortest legal route round the
    // outside of town. Capture a nearer finish on its outbound leg.
    if(quick&&quick.length>2900)quick=quickTo(sample(quick.line,1860))
    if(!quick||quick.length<800||quick.length>2900||distance(quick.marker,d.car)>76||
       Math.cos(quick.marker.heading-origin.heading)<.55)continue
    const race=pinEvent(quick,2),v=VEHICLES[id]
    if(race.kind!=='duel')continue
    const surface=quick.gravel<15?'All tarmac.':quick.gravel>quick.length-15?'Gravel all the way.':
      'Watch for the change in grip between tarmac and gravel.'
    return {...race,id:race.id.replace('pin-quick-','pin-duel-'+id+'-'),rival:id,name:'Beat #'+v.number,
      description:v.driver+' accepts. First across the line at '+quick.to+' wins. '+surface}
  }
}
