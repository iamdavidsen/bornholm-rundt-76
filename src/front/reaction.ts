import {clamp,distSq,type XYZ,type XZ} from '../math'
import {sample} from '../race/line'
import type {Network} from '../world/network'
import type {Actor} from './combat'
import type {BattlePlayer,Side} from './battleTypes'
import {alive,enemy} from './armature'
import {bearing} from './movement'
import type {Sectors} from './sectors'
import type {Transfer} from './records'
import {district,border,linked,openTo} from './lines'

export interface Intercept {
  side:Side
  destination:XYZ
  approach:number
  seconds:number
  sweep?:XYZ
}

/** Predict along the actual road, including the next few bends. The
 * helicopter cannot know which exit the driver will choose at a junction.
 * Bias toward the through road. A U-turn can leave a patrol far behind. */
function ahead(net:Network,p:XZ,yaw:number,travel:number){
  const n=net.nearest(p.x,p.z)
  const alignment=Math.cos(n.heading-yaw)
  if(n.distance>n.road.width*.5+4||Math.abs(alignment)<.54)return
  let road=n.road,sign=alignment>0?1:-1,s=n.s+travel*sign
  for(let hop=0;hop<8;hop++){
    if(s>=0&&s<=road.length)break
    let choice,score=-Infinity
    const north=s<0
    const remaining=north?-s:s-road.length
    const h=sample(road.line,north?0:road.length).heading+(north?Math.PI:0)
    for(const link of net.graph.get(north?road.a:road.b)??[]){
      const e=link.edge
      if(e===road)continue
      const exit=sample(e.line,link.forward?12:e.length-12).heading+(link.forward?0:Math.PI)
      const grade=Math.cos(h-exit)+(e.way===road.way?.43:e.kind===road.kind?.09:0)
      if(grade>score){score=grade;choice=link}
    }
    if(!choice)break
    road=choice.edge
    sign=choice.forward?1:-1
    s=sign>0?remaining:road.length-remaining
  }
  const q=sample(road.line,s)
  return {x:q.x,z:q.z,heading:q.heading+(sign<0?Math.PI:0)}
}

/** A car can cross a sector during the flight. Meet it on the contested
 * side of the border. A quiet inland road attracts no pursuit on its own. */
export function approachSector(land:Sectors,net:Network,p:BattlePlayer){
  const here=district(land.points,p)
  if(!linked(here,p.side)||border(here))return here
  const vx=p.vx??0,vz=p.vz??0,speed=Math.hypot(vx,vz)
  if(speed<=10||p.ride==='foot')return
  const reach=6.8*Math.min(speed,56)+93
  const at=ahead(net,p,Math.atan2(vx,-vz),reach)??
    {x:p.x+vx*reach/speed,z:p.z+vz*reach/speed}
  const front=district(land.points,at)
  if(border(front))return front
}

/** Choose a real, dry landing zone. The infantry is committed at takeoff,
 * never snapped back to the player. Approach from opposite sides to
 * make the inbound shuttles readable even at road speed. */
function zone(land:Sectors,net:Network,p:BattlePlayer,yaw:number,range:number,flank:number,side:Side){
  const lane=ahead(net,p,yaw,range)
  for(const delta of [0,.48,-.48,.96,-.96,1.58,-1.58,2.1,-2.1]){
    const h=yaw+delta
    const q=delta===0&&lane?lane:{x:p.x+range*Math.sin(h),z:p.z-range*Math.cos(h),heading:h}
    if(distSq(p,q)<30**2)continue
    const shoulder=q.heading+flank*Math.PI*.5
    const x=q.x+7*Math.sin(shoulder),z=q.z-7*Math.cos(shoulder)
    if(land.island.height(x,z)<land.island.waterline(x,z)-1)continue
    const site=land.stand(q,9,shoulder,1.18,0)
    // The dry shoulder may be across a supply boundary. Try the other
    // available bearings before giving up a requested rendezvous.
    if(!land.open(site.x,site.z,1.05)||!openTo(district(land.points,site),side))continue
    const slope=Math.abs(site.y-land.island.height(site.x+3,site.z+1))+
      Math.abs(site.y-land.island.height(site.x-1,site.z+3))
    if(slope<3.1)return {site,angle:q.heading}
  }
}

/** A mobile reserve backs up real island battles. Ignore units already
 * passed at speed. Keep both sides in the encounter, leaving a rest after
 * an assault on foot. Only the finite reserve squads can answer. */
export function response(land:Sectors,net:Network,p:BattlePlayer,units:Actor[],drops:Transfer[],time:number,
    random:()=>number,apron:boolean){
  const vx=p.vx??0,vz=p.vz??0,speed=clamp(Math.hypot(vx,vz),0,56)
  const rushing=speed>10,walking=p.ride==='foot'
  // Inside a firefight for a flag, even troops behind the runner are
  // fighting for the same ground. Keep the entire garrison in the count.
  const sprint=walking&&speed>5.2&&!land.points.some(q=>q.contested&&distSq(q,p)<q.radius**2)
  const yaw=speed>(walking?2.3:4)?Math.atan2(vx,-vz):p.aimHeading??p.heading
  const dx=Math.sin(yaw),dz=-Math.cos(yaw)
  let hostile=0,allies=0,busy=0,immediate=0
  let nearest:Actor|undefined,best=Infinity
  const radius=walking?142:186+speed*3.6
  for(const a of units){
    if(!alive(a)||a.state==='parked')continue
    const d=distSq(a,p)
    if(d>radius**2)continue
    const along=(a.x-p.x)*dx+(a.z-p.z)*dz
    // A squad behind a sprinter in the next street is no roadblock.
    // Count point-blank contacts and pursuers even after passing them.
    if(sprint&&d>36**2&&along<.27*Math.sqrt(d)&&a.target!==-1)continue
    if(a.side!==p.side&&d<74**2)immediate++
    if(rushing?along<speed*2.35:along<-44&&d>96**2)continue
    if(a.side===p.side)allies++
    else{
      if(d<best){nearest=a;best=d}
      hostile++
    }
    if(time-a.lastShot<3.2)busy++
  }
  for(const d of drops){
    if(d.eta-time>8||distSq(p,d.destination)>(radius+speed*4)**2)continue
    if(d.side===p.side)allies+=4
    else hostile+=4
  }
  const needOpposition=!apron&&hostile<2&&(!immediate||rushing||!busy)
  const needHelp=allies<2&&(hostile>1||needOpposition)||hostile>5&&allies<hostile*.55
  if(!needOpposition&&!needHelp)return
  const jobs:Intercept[]=[]
  const flank=random()>.5?1:-1
  const seconds=5.9+random()*1.7
  const offset=sprint?46+random()*24:walking?59+random()*34:75+random()*36
  const course=nearest&&!needOpposition&&!rushing?bearing(p,nearest):yaw
  const lead=speed*seconds
  if(needOpposition){
    const place=zone(land,net,p,course,lead+offset,flank,enemy(p.side))
    if(place){
      const job:Intercept={side:enemy(p.side),destination:place.site,approach:place.angle+flank*1.14,seconds}
      // A landing is only a staging area. A search patrol pushes beyond
      // it to the last reported approach. Commit before the actual flight,
      // so staying silent and doubling back can shake the patrol.
      if(walking){
        const aim={x:p.x+dx*lead,z:p.z+dz*lead}
        const h=bearing(aim,place.site)
        const site=land.stand(aim,24+6*flank,h+flank*.51,1.05,h)
        if(land.open(site.x,site.z,1.05)&&distSq(site,place.site)<110**2)job.sweep=site
      }
      jobs.push(job)
    }
  }
  if(needHelp){
    const place=zone(land,net,p,course+(rushing?0:-flank*1.01),lead+(rushing?21:34),-flank,p.side)
    if(place&&(!jobs.length||distSq(place.site,jobs[0].destination)>32**2))
      jobs.push({side:p.side,destination:place.site,approach:place.angle-flank*1.22,seconds:seconds-.65})
  }
  return jobs.length?jobs:undefined
}

/** A radio call from an isolated infantryman requests an allied lift on
 * a shoulder, in front of one wing. Use only a site a short run away. */
export function rendezvous(land:Sectors,net:Network,p:BattlePlayer,flank:number):Intercept|undefined{
  const yaw=p.heading+flank*.91,place=zone(land,net,p,yaw,36,flank,p.side)
  if(place&&distSq(p,place.site)<60**2)return {
    side:p.side,destination:place.site,approach:place.angle+flank*1.14,seconds:5.7
  }
}
