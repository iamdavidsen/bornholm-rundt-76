import type {Drive} from '../race/drive'
import type {Island} from './terrain'
import type {Obstacles} from './obstacles'
import {fieldClearings} from './clearings'
import {TAU,random,distSq,clamp} from '../math'
import circuits from './defence-routes.json'

export type GroundUnit='tank'|'aaa'|'sam'
/** A measured strip and signed turn radius in island coordinates. A zero
 * radius marks a narrow defensive position, where tracks run in reverse. */
export type Circuit=[x:number,z:number,heading:number,length:number,radius:number]
export type Patrol={path:Circuit,x:number,z:number,range:number,speed:number,phase:number,
  units:GroundUnit[],spacing:number,span:number}
export type PatrolPose={x:number,z:number,heading:number,turn:number}
export const runLength=([,,,l,r]:Circuit)=>2*l+TAU*Math.abs(r)

/** Arc length on the two field straights and connecting half circles. */
export function poseOn(path:Circuit,distance:number):PatrolPose{
  const [x,z,h,l,r]=path
  const loop=runLength(path),half=loop*.5,sign=Math.sign(r)
  const s=((distance%loop)+loop)%loop
  const back=s>=half
  const d=back?s-half:s
  const theta=d<=l||!r?0:(d-l)/Math.abs(r)
  const u=r*(1-Math.cos(theta))
  const v=Math.min(l,d)+Math.abs(r)*Math.sin(theta)
  const right=back?2*r-u:u,forward=back?l-v:v
  const a=Math.sin(h),b=Math.cos(h)
  return {x:x+right*b+forward*a,z:z+right*a-forward*b,
    heading:h+sign*((back?Math.PI:0)+theta),turn:theta?1/r:0}
}

/** Test a whole swept corridor against the same surface, trees, buildings,
 * road verges and off-road stages the player sees. This also protects
 * existing saves if a later terrain pass adds buildings to a former field. */
export function clearPatrol(path:Circuit,island:Island,obstacles:Obstacles,reserved:(x:number,z:number)=>boolean){
  const guard=path[4]?3.55:2.55
  const range=path[4]?runLength(path):path[3]
  for(let i=0;i<=Math.ceil(range/1.5);i++){
    const {x,z}=poseOn(path,i*range/Math.ceil(range/1.5))
    if(island.shoulder(x,z)<guard+1.6||reserved(x,z)||obstacles.at(x,z,guard))return false
    const y=island.height(x,z)
    if(y<island.waterline(x,z)+1)return false
    const dx=island.height(x+2,z)-island.height(x-2,z)
    const dz=island.height(x,z+2)-island.height(x,z-2)
    if(dx*dx+dz*dz>.61**2)return false
  }
  return true
}

export function createPatrols({island,obstacles,net,events}:Pick<Drive,'island'|'obstacles'|'net'|'events'>){
  const reserved=fieldClearings(net)
  const rows:Patrol[]=[]
  const add=(path:Circuit,speed:number,phase:number,units:GroundUnit[],spacing:number)=>{
    if(!clearPatrol(path,island,obstacles,reserved))return false
    const [,,h,l,r]=path
    const center=poseOn(path,l*.5),span=runLength(path)
    rows.push({path,units,phase,spacing,speed,span,range:l*.5+Math.abs(r)+5,
      x:center.x+r*Math.cos(h),z:center.z+r*Math.sin(h)})
    return true
  }
  // Svaneke, the strip of land between the lighthouse approach and Kystvejen.
  // It is too narrow for a turning circle. Two tracked machines shuttle
  // between the trees. The launcher covers them from a separate clearing.
  const gate=events[0].marker
  const entry=net.nearest(gate.x-19*Math.sin(gate.heading),gate.z+19*Math.cos(gate.heading))
  const a=Math.sin(entry.heading),b=Math.cos(entry.heading)
  const verge=(s:number,u:number,bearing:number,l:number):Circuit=>
    [entry.x+a*s+b*u,entry.z-b*s+a*u,entry.heading+bearing,l,0]
  // Find clear strips again after all town planting. A turn-out is at least
  // a body width beyond the playing surface, with no overlapping patrols.
  const place=(unit:GroundUnit,paths:Circuit[],phase:number,speed:number)=>{
    for(const path of paths){
      if(rows.some(row=>{
        for(let i=0;i<=path[3];i+=2){
          const p=poseOn(path,i)
          for(let j=0;j<=row.path[3];j+=2)if(distSq(p,poseOn(row.path,j))<6.4**2)return true
        }
        return false
      }))continue
      if(add(path,speed,phase,[unit],0))return true
    }
    return false
  }
  const aligned:Circuit[]=[],crossing:Circuit[]=[]
  for(const u of [10.76,11.54,12.65,14.1,17.22,18.4,19.7]){
    for(const s of [-3,6,13,19,25,30,35,39])aligned.push(verge(s,u,0,60-s))
  }
  for(const s of [52,46,57,38,44,16]){
    for(const start of [50,43,37])for(const end of [21.3,24,28.5]){
      if(start-end>14)crossing.push(verge(s,start,-Math.PI/2,start-end))
    }
  }
  const paired=aligned.some(path=>path[3]>=40&&add(path,3.7,.32,['tank','aaa'],18))
  if(!paired){
    place('tank',aligned,-.72,2.52)
    place('aaa',aligned.concat(crossing),.17,2.11)
  }
  place('sam',crossing,-.6,1.7)
  const rand=random(196711)
  const sections:GroundUnit[][]=[['tank','aaa','sam'],['aaa','tank'],['sam','aaa'],
    ['tank','sam','aaa'],['aaa','sam','tank'],['tank','aaa'],['sam','tank']]
  for(const path of circuits as Circuit[]){
    if(distSq({x:path[0],z:path[1]},entry)<420**2)continue
    const units=sections[Math.floor(rand()*sections.length)]
    if(path[4])add(path,Math.sqrt(Math.abs(path[4])*(1.9+rand()*1.14)),rand()*10,units,18+rand()*11)
    else add(path,3.8+rand()*2.2,rand()*TAU,units.slice(0,2),18+rand()*6)
  }
  return rows
}

/** Convoys share one clock to maintain separation. The Svaneke sentries
 * ease gently to a stop before backing down their surveyed strips. */
export function patrolDistance(row:Patrol,index:number,time:number){
  const [, , ,l,r]=row.path
  if(r)return row.phase*row.span+time*row.speed+row.spacing*index
  const reach=(l-11-row.spacing*(row.units.length-1))*.5
  return 5.5+row.spacing*index+reach*(1+Math.sin(row.phase+time*row.speed/reach))
}

/** Fit six tyre/track contacts in the local driving frame. Ground follows
 * the actual terrain triangles even over a crest. */
export function suspension(island:Island,p:PatrolPose,unit:GroundUnit){
  const a=Math.sin(p.heading),b=Math.cos(p.heading)
  const side=unit==='tank'?1.52:unit==='aaa'?1.32:1.102
  const span=unit==='tank'?2.96:unit==='aaa'?2.48:3.15
  const contact=(x:number,z:number)=>island.height(p.x+b*x+a*z,p.z+a*x-b*z)
  const fl=contact(-side,span),fr=contact(side,span)
  const ml=contact(-side,0),mr=contact(side,0)
  const rl=contact(-side,-span),rr=contact(side,-span)
  const pitch=Math.atan((fl+fr-rl-rr)/(4*span))
  const roll=Math.atan((fr+mr+rr-fl-ml-rl)/(6*side))
  const y=(fl+fr+ml+mr+rl+rr)/6
  const crown=(ml+mr)*.5-y
  return {pitch,roll,y:y+clamp(.65*crown,0,.066)-.018}
}
