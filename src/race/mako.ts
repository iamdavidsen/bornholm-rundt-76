import {distance,type XZ} from '../math'
import {airfield} from '../world/airfield'
import {subline,type Network} from '../world/network'
import {checkpoints,type Card,type Event} from './events'
import {project,sample,type RouteSample} from './line'
import {makoSplits} from './makoFlight'

/** Runway 29 westbound, out through the hangars onto Kystvejen.
 * The jet flies its own course and never enters the car collision grid. */
export function makoEvent(net:Network):Event{
  const {pos,uv,lane,entrance}=airfield
  const line:RouteSample[]=[]
  function add(p:XZ,width=11.6){
    const last=line.at(-1),d=last?distance(last,p):0
    if(last&&d<.01)return
    line.push({x:p.x,z:p.z,width,surface:'asphalt',s:(last?.s??0)+d})
  }
  // The Mako's half-span is 5.60 m. Keep the start arch and first
  // timing posts inside the car lane until the aircraft has rotated.
  const runway=-31,radius=54,turn=lane+radius
  add(pos(408,runway),8.4)
  add(pos(58,runway),8.4)
  add(pos(turn,runway))
  for(let i=1;i<=38;i++){
    const a=i*Math.PI/76
    add(pos(turn-radius*Math.sin(a),runway-radius*(1-Math.cos(a))))
  }
  // Blend the apron spur into the real road, tangent at each end.
  // Keep the last 160 m before Boderne available for the run-out.
  const coast=net.course([[0,'arnager','boderne']])
  const entry=project(coast,entrance.x,entrance.z,0,180).s
  const merge=23,a=pos(lane,uv(entrance.x,entrance.z).v+merge)
  const b=sample(coast,entry),c=sample(coast,entry+merge)
  add(a)
  for(let i=1;i<=22;i++){
    const t=i/22,w=1-t
    add({x:a.x*w*w+2*w*t*b.x+c.x*t*t,z:a.z*w*w+2*w*t*b.z+c.z*t*t})
  }
  for(const p of subline(coast,entry+merge,coast.at(-1)!.s-160))add(p,p.width)
  const card:Card={
    id:'mako',name:'Runway 29',kind:'sprint',place:airfield.name,field:1,prize:5200,
    description:'Race the Mako off the runway and down the coast. Beat the jet to Boderne.',
    start:0,legs:[]
  }
  const length=line.at(-1)!.s,gates=checkpoints(line,length,card)
  // The actual flag crossings are the two transponder splits. Space
  // the neighbouring controls evenly either side of the second pass.
  const move=(i:number,s:number)=>Object.assign(gates[i],sample(line,s))
  for(const s of makoSplits){
    const i=gates.findIndex(g=>g.s>=s-110)
    move(i,s)
    if(gates[i+1].s-s<160){
      move(i-1,(gates[i-2].s+s)*.5)
      move(i+1,(s+gates[i+2].s)*.5)
    }
  }
  return {...card,special:{kind:'mako'},line,length,lapLength:length,marker:sample(line,0),
    gates}
}
