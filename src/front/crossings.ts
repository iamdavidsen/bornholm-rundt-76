import {clamp,distSq,type XYZ} from '../math'
import {sample} from '../race/line'
import type {BattlePlayer,BattlePoint,BattlePose,BattleUnit,Crossing,Side} from './battleTypes'
import {alive,enemy} from './armature'
import {district,linked} from './lines'
import type {Sectors} from './sectors'

export type RelaySave=Pick<Crossing,'key'|'id'|'born'|'owner'|'capture'|'contested'|'human'|'alien'|'changedAt'|'captureRate'|'next'>
const sides=['human','alien'] as const
const relayRadius=35
const key=(a:number,b:number)=>a*100+b
const atMast=(q:Crossing,p:XYZ)=>distSq(p,q)<q.radius**2&&Math.abs(p.y-q.y)<19

/** Survey a real road where it crosses the control boundary. Reject
 * indirect routes through a third district, blocked shoulders and sea.
 * A pre-survey also keeps a fallen tree from moving a relay after a save. */
function survey(land:Sectors,human:number,alien:number){
  const line=land.path(human,alien),end=line.at(-1)!.s
  const {island,points}=land
  let score=Infinity,best:{post:BattlePose;stage:Record<Side,BattlePose>}|undefined
  for(let s=185;s<end-185;s+=12){
    const at=sample(line,s),ha=distSq(at,points[human]),aa=distSq(at,points[alien])
    const offset=Math.abs(Math.sqrt(ha)-Math.sqrt(aa))
    if(offset>72||offset>score)continue
    for(const sign of [-1,1]){
      const {x,z,heading}=sample(line,s,sign*(at.width*.5+5.9))
      if(!land.open(x,z,2.4)||island.shoulder(x,z)<2.6)continue
      const y=island.height(x,z)
      let slope=0
      for(const i of [-1.6,1.6])for(const j of [-1.6,1.6])
        slope=Math.max(slope,Math.abs(island.height(x+i,z+j)-y))
      const weight=offset+slope*84
      if(slope>.49||weight>=score)continue
      const stage=(id:number,dir:number)=>{
        for(const d of [75,88,62,104]){
          const p=sample(line,s+d*dir)
          const h=p.heading+(dir>0?Math.PI:0)
          const t=land.stand(p,p.width*.5+4,h+1.57,1.35,h)
          if(district(points,t).id!==id||!land.open(t.x,t.z,1.35)||distSq(at,t)>109**2||
              distSq(at,t)<53**2)continue
          return {...t,heading:h}
        }
      }
      const a=stage(human,-1),b=stage(alien,1)
      if(!a||!b)continue
      score=weight
      best={post:{x,y,z,heading},stage:{human:a,alien:b}}
    }
  }
  return best
}

/** One forward post per active road, at most three across the island.
 * They cease to be objectives when the two supplied armies no longer
 * meet there. The larger sectors determine strategic ownership. */
export class Crossings {
  readonly active:Crossing[]=[]
  private readonly spots=new Map<number,ReturnType<typeof survey>>()
  private readonly points:BattlePoint[]
  constructor(land:Sectors){
    this.points=land.points
    for(const a of this.points)for(const b of a.links){
      if(a.id>b)continue
      const site=survey(land,a.id,b)
      if(!site)continue
      const {post,stage}=site
      this.spots.set(key(a.id,b),site)
      this.spots.set(key(b,a.id),{post:{...post,heading:post.heading+Math.PI},stage:{human:stage.alien,alien:stage.human}})
    }
  }

  private opposing(human:number,alien:number){
    return linked(this.points[human],'human')&&linked(this.points[alien],'alien')
  }
  private create(road:number,id:number,now:number){
    const site=this.spots.get(road)
    if(!site)return
    const human=Math.floor(road/100),alien=road%100
    if(!this.opposing(human,alien))return
    const a=this.points[Math.min(human,alien)],b=this.points[Math.max(human,alien)]
    const relay:Crossing={...site.post,key:road,id,source:{human,alien},stage:site.stage,
      label:'◆',name:a.label+'–'+b.label+' relay',links:[human,alien],owner:'neutral',
      radius:relayRadius,capture:0,contested:false,human:0,alien:0,born:now,changedAt:now,
      next:{human:now,alien:now},attackable:{human:true,alien:true}}
    this.active.push(relay)
    return relay
  }
  refresh(now:number){
    const {active,points}=this
    for(let i=active.length-1;i>=0;i--){
      const {human,alien}=active[i].source
      if(!this.opposing(human,alien))active.splice(i,1)
    }
    while(active.length<3){
      let best=-Infinity,choice=-1
      // Give distant stretches of the front their own relay before
      // doubling up. Keep a live fight in place until the border moves.
      for(const [road,site] of this.spots){
        const a=Math.floor(road/100),b=road%100
        if(!site||!this.opposing(a,b))continue
        const reach=active.reduce((r,j)=>Math.min(r,distSq(site.post,j)),4400**2)
        if(reach<660**2)continue
        const spread=points[a].base||points[b].base?0:1
        const score=Math.sqrt(reach)+spread*400-Math.sqrt(distSq(points[a],points[b]))*.13
        if(score>best){best=score;choice=road}
      }
      if(choice<0)return
      let id=points.length
      while(active.some(p=>p.id===id))id++
      this.create(choice,id,now)
    }
  }
  between(from:number,to:number){
    return this.active.find(a=>a.source.human===from&&a.source.alien===to||a.source.human===to&&a.source.alien===from)
  }
  ready(q:Crossing,side:Side,units:BattleUnit[]){
    if(q.owner===enemy(side)||!linked(this.points[q.source[side]],side))return false
    let count=0
    for(const u of units){
      if(u.side!==side||u.squad<0||!alive(u)||u.state==='parked')continue
      // The capture circle straddles the district boundary. Defenders
      // patrolling a secured mast still support their own staging area.
      const defending=q.owner===side&&atMast(q,u)
      if(!defending&&(distSq(u,q.stage[side])>=108**2||distSq(u,q)>=115**2||
          district(this.points,u).id!==q.source[side]))continue
      count+=u.vehicle?2:1
      if(count>=2)return true
    }
    return false
  }
  /** A player is worth one small team, but still needs to get out of
   * the air. Cut the enemy transmitter at zero, secure at full control. */
  hold(q:Crossing,dt:number,now:number,units:BattleUnit[],p:BattlePlayer|undefined){
    q.human=q.alien=0
    let scouts=0
    for(const u of units)if(alive(u)&&u.state!=='parked'&&atMast(q,u)){
      if(u.kind==='drone')scouts++
      q[u.side]++
    }
    const present=p&&p.hp>0&&!p.airborne&&p.ride!=='jet'&&p.ride!=='fighter'&&atMast(q,p)
    if(present)q[p.side]++
    q.contested=!!q.human&&!!q.alien
    const old=q.owner
    const diff=q.human-q.alien+(present?(p.side==='human'?1.5:-1.5):0)
    // Scouts harass and contest, but need an operator at the mast
    // to change its frequency. A player on the ground also qualifies.
    const watching=diff<0&&scouts===q.alien
    const rate=diff&&!watching?Math.sign(diff)*(.09+Math.min(3,Math.abs(diff))*.036)*(q.contested?.61:1):0
    q.captureRate=rate
    q.capture=clamp(q.capture+rate*dt,-1,1)
    if(q.capture>=1)q.owner='human'
    else if(q.capture<=-1)q.owner='alien'
    else if(q.capture>=0&&old==='alien'||q.capture<=0&&old==='human')q.owner='neutral'
    if(old===q.owner)return
    q.changedAt=now
    if(q.owner!=='neutral')return {side:q.owner,player:present&&p.side===q.owner}
  }
  snapshot():RelaySave[]{
    return this.active.map(({key,id,born,owner,capture,contested,human,alien,changedAt,captureRate,next})=>
      ({key,id,born,owner,capture,contested,human,alien,changedAt,captureRate,next}))
  }
  restore(data:RelaySave[],now:number){
    this.active.length=0
    for(const item of data){
      const q=this.create(item.key,item.id,item.born)
      if(!q)continue
      q.human=item.human;q.alien=item.alien;q.owner=item.owner;q.capture=item.capture
      q.contested=item.contested;q.changedAt=item.changedAt;q.next=item.next
      if(item.captureRate!==undefined)q.captureRate=item.captureRate
    }
    this.refresh(now)
  }
}
