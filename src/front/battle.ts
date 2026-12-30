import {clamp,distSq,mix,type XYZ} from '../math'
import {airfield} from '../world/airfield'
import {project} from '../race/line'
import {carrier,deckHeight} from '../world/flotilla'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {Offensive,Directive,Crossing,BattleCommand,BattleEvent,BattlePlayer,BattlePoint,BattlePose,BattleScore,BattleSpawn,BattleView,Side,UnitKind,VehicleKind} from './battleTypes'
import {alive,enemy,kit,sign} from './armature'
import {member,nobody,watch,type Actor} from './combat'
import {bearing,occupied,type Group} from './movement'
import {Crossings} from './crossings'
import {battleLimit,control,controlSeconds,controlSectors} from './victory'
import {approach,detachment,insertion} from './orders'
import {Frontline,linked,openTo,district,headquarters,border} from './lines'
import {home} from './sectors'
import {Tactics} from './tactics'
import {columns,initiative,founders,extraPatrols,originalUnits,type Column} from './columns'
import {approachSector,rendezvous,response,type Intercept} from './reaction'
import {counterattack,flank} from './offensive'
import {expand,validRecord,type BattleSave,type Transfer} from './records'
export type {BattleSave} from './records'

export type * from './battleTypes'

const sides=['human','alien'] as const
const tick=1/60
// The lead columns start just outside each flag. Each shoulder is offset
// from its junction, so the remaining road distance differs by approach.
// On alternate campaigns the Guard approaches Rø from Hammershus
// with AA first. Keep each slot's vehicle and crew identities intact
// so either opening can restore the same mid-battle checkpoint.
const initial={
  human:[[4,5,74],[3,7,81],[2,6,65],[4,6],[0,5],[3,7],[4,5],[2,6],[3,7],[0,5]],
  hammershus:[[3,7,81],[0,5,88],[2,6,65],[4,6],[3,7],[4,5],[4,5],[2,6],[3,7],[0,5]],
  alien:[[8,5,68],[9,6,86],[11,7,62],[9,5],[10,6],[12,7],[8,5],[9,6],[11,7],[9,5]]
}

/** One persistent ground theatre. All movement, reinforcement, ownership
 * and scores advance on this clock, including fronts beyond draw distance. */
export class Battle extends Tactics implements BattleView {
  readonly lines:Frontline
  readonly bridges:Crossings
  get crossings():readonly Crossing[]{return this.bridges.active}
  post(id:number){return this.points[id]??this.crossings.find(q=>q.id===id)}
  readonly drops:Transfer[]=[]
  readonly score:BattleScore={human:0,alien:0,limit:battleLimit}
  private fraction=0
  private cycle=0
  private supply=0
  private nextResponse=3
  private nextRally={human:0,alien:0}
  private nextColumn={human:0,alien:0}
  private readonly formations:Column[]=[]
  private readonly sentries=new Set<number>()
  private readonly reserves:Group[]=[]
  private readonly relief:Group[]=[]
  private nextAttack=20
  private lastPoint=-1
  offensive?:Offensive
  private readonly initialCount:number
  command?:BattleCommand
  directive?:Directive

  constructor(island:Island,private readonly net:Network,obstacles:Obstacles,private readonly seed=76){
    super(island,net,obstacles,seed)
    this.lines=new Frontline(this.land)
    this.bridges=new Crossings(this.land)
    for(const side of sides){
      for(const post of home(side))this.form(side,post,post,-1)
      const waves=side==='human'&&seed%2!==0?initial.hammershus:initial[side]
      for(const [i,[from,to,approach]] of waves.entries())this.form(side,from,to,i,approach)
    }
    for(const c of columns(this.land,seed))this.form(c.side,c.from,c.point,c.wing==='defenders'?-1:0,c.distance,c)
    this.initialCount=this.units.length
    this.assign()
    this.hold(0)
  }

  private form(side:Side,from:number,point:number,wave:number,approach?:number,column?:Column){
    const id=this.squads.length,mobile=wave>=0
    const name=side==='human'?'Skylark':'Vesper'
    const g:Group={id,side,previous:-1,name:name+' '+(id%15+1),from,point,mobile,order:mobile?'advance':'guard',
      members:[],transport:nobody,alive:0,x:0,y:0,z:0,readyAt:0,boardAt:0,reconsider:0,arrived:0,escort:false}
    this.squads.push(g)
    if(!mobile&&point===headquarters(side))this.sentries.add(id)
    const roster:UnitKind[]=column?.roster??(side==='human'?['rifle','heavy','rifle']:
      ['hunter',mobile?'brute':'hunter','drone'])
    if(column){
      this.formations[id]=column
      g.name=(side==='human'?'Kite ':'Wisp ')+(id-founders+1)
    }else if(mobile)roster.unshift(side==='alien'?'skimmer':wave%3===1?'aa':'tank')
    for(const kind of roster){
      const u=member(this.units.length,kind,side,id)
      this.units.push(u);g.members.push(u.id)
      if(u.vehicle)g.transport=u.id
    }
    if(column?.wing==='reserve'||column?.wing==='relief'){
      if(column.wing==='reserve')this.reserves.push(g)
      else this.relief.push(g)
      g.order='reserve'
      return
    }
    // The second column follows the infantry timetable on this road.
    // Turns, traffic and contact still determine its actual arrival.
    const tempo=initiative(this.seed,side,point)
    const seconds=tempo>0?13:tempo<0?25:20
    const distance=approach??(wave<0?0:wave<6?seconds*kit[roster[0]].pace:wave<9?1170:560)
    this.deploy(g,distance)
  }

  private deploy(g:Group,distance:number,drop?:XYZ,sweep?:XYZ){
    g.previous=-1
    const p=this.points[g.point],path=g.from===g.point?undefined:this.land.path(g.from,g.point)
    const s=path?Math.max(3,path.at(-1)!.s-distance):0
    const driver=this.units[g.transport]
    // Taking an AI vehicle must not leave the original squad walking for
    // every subsequent life. Supply may reclaim its slot only after the
    // abandoned hull has been quiet and is beyond the player's view.
    const recover=driver?.state==='parked'&&this.time-Math.max(driver.moveAt,driver.hitAt)>20&&
      (!this.player||distSq(this.player,driver)>720**2)
    const lead=driver&&(driver.squad===g.id||driver.state==='dead'||recover)?driver:undefined
    const lane=path?this.land.lane(path,s,lead?.kind??'aa'):undefined
    const plan=this.formations[g.id]
    const destination=drop??(lane?{x:lane.x,y:this.land.island.height(lane.x,lane.z),z:lane.z}:p)
    const facing=sweep??this.player
    const heading=lane?.heading??(drop&&facing?bearing(drop,facing):0)
    const anchor=sweep??drop
    if(anchor)this.rallies.set(g.id,{...anchor,owner:g.side,radius:drop?35:45,contested:false})
    else this.rallies.delete(g.id)
    g.order=path?'advance':'guard';g.boardAt=0;g.readyAt=0;g.arrived=0
    g.reconsider=this.time+10+this.random()*15
    for(const id of g.members){
      const u=this.units[id]
      if(u.state==='mounted'||u.squad!==g.id&&u.hp>0&&u!==lead)continue
      u.squad=g.id;u.side=g.side
      if(u.vehicle)g.transport=id
      let place:XYZ=destination
      if(!u.vehicle&&!lead){
        const radius=kit[u.kind].radius+.08
        const range=plan?.wing==='defenders'||!plan?p.radius*(.25+this.random()*.38):4+this.random()*7
        for(let i=0;i<8;i++){
          place=this.land.stand(destination,range+i*.55,u.id*2.39+i*1.14,radius,heading)
          if(!occupied(this.units,this.player,u,place.x,place.z,heading))break
        }
      }
      this.bring(u,{x:place.x,y:place.y,z:place.z,heading})
      u.routeS=s
      if(!u.vehicle&&lead)this.ride(u,lead)
    }
    if(lead&&(distance<112||anchor&&distSq(lead,anchor)<107**2))this.unload(lead)
    if(this.time>0)this.cue('reinforce',destination,g.side,'none',nobody,nobody,1,0,g.point)
  }

  private hold(dt:number){
    const {lines}=this
    let breach:BattleEvent|undefined
    lines.refresh()
    for(const p of this.points){
      let humans=0,aliens=0
      p.human=p.alien=0
      for(const u of this.units){
        if(!alive(u)||u.state==='parked'||distSq(u,p)>p.radius*p.radius)continue
        const power=u.vehicle?1.38:1
        if(u.side==='human'){humans+=power;p.human++}else{aliens+=power;p.alien++}
      }
      const a=this.player
      const present=a&&a.hp>0&&!a.airborne&&a.ride!=='jet'&&a.ride!=='fighter'&&
        distSq(a,p)<p.radius*p.radius&&a.y-this.land.island.height(a.x,a.z)<4
      if(present){
        if(this.offensive?.point===p.id)this.contribute(a.side,dt*.5)
        if(a.side==='human'){humans+=2.15;p.human++}else{aliens+=2.15;p.alien++}
      }
      p.contested=humans>0&&aliens>0
      if(p.base)continue
      const old=p.owner
      const diff=humans-aliens
      const side=diff>0?'human':'alien'
      // Defenders in an isolated pocket can hold on, but they cannot
      // launch a capture. A deep raid is still free to hunt aircraft or armour.
      const canPress=old===side||openTo(p,side)
      const gain=!canPress||Math.abs(diff)<.03?0:Math.sign(diff)*(.048+.018*Math.min(4,Math.abs(diff)))
      const empty=!p.human&&!p.alien
      const defend=old==='neutral'?0:sign(old)
      const rate=empty||!canPress?clamp(defend-p.capture,-.028,.028):gain*(p.contested?.64:1)
      if(old!=='neutral'&&p.capture*defend>=.95&&(p.capture+rate*dt)*defend<.95)this.coverJunction(p,old)
      p.captureRate=rate
      p.capture=clamp(p.capture+rate*dt,-1,1)
      if(p.capture>=1)p.owner='human'
      else if(p.capture<=-1)p.owner='alien'
      else if(defend*p.capture<=0)p.owner='neutral'
      if(old!==p.owner){
        p.changedAt=this.time
        const source=present&&a.side===side?-1:nobody
        const event=this.cue(p.owner==='neutral'?'neutral':'capture',p,side,'none',source,nobody,1,0,p.id)
        const {cut,restore}=lines.stakes({...p,owner:old},side)
        if(old===this.score.control?.side&&p.supplied&&(!breach||source===-1))breach=event
        if(p.owner==='neutral'&&cut)event.cut=cut
        if(p.owner!=='neutral'&&restore)event.restored=restore
      }
    }
    // A cut applies to the whole graph together, including income and
    // pending launches. New links can start a capture from the next tick.
    lines.refresh()
    this.bridges.refresh(this.time)
    for(const q of this.crossings){
      const gain=this.bridges.hold(q,dt,this.time,this.units,this.player)
      if(gain){
        const column=this.breakout(q,gain.side)
        this.cue('relay',q,gain.side,column?'column':'none',gain.player?-1:nobody)
      }
      for(const side of sides)if(q.next[side]<=this.time)this.contest(q,side)
    }
    const guard=lines.income('human'),choir=lines.income('alien')
    const s=this.score,old=s.control
    const hold=control(s,this.points,lines,this.time)
    if(!s.winner&&old!==hold){
      if(old){
        const id=breach?.point??old.point
        // Credit the junction that actually stopped the clock. It may
        // differ from the recommended target. Two towns can fall on the
        // same tick, so verify that restoring this one alone would suffice.
        if(breach&&lines.income(old.side)+1+lines.stakes(this.points[id],old.side).restore>=controlSectors){
          breach.stopped=Math.max(1,Math.ceil(old.since+controlSeconds-this.time))
        }
        this.cue('broken',this.points[id]??this.points[6],enemy(old.side),'none',nobody,nobody,1,0,id)
      }
      if(hold){
        this.cue('control',this.points[hold.point]??this.points[6],hold.side,'none',nobody,nobody,1,0,hold.point)
        // Mobilise a counterattack without interrupting an ongoing siege.
        this.nextAttack=Math.min(this.nextAttack,this.time+5)
      }
    }
    if(dt>0)this.advanceFront(dt)
    if(s.winner)return
    // Both counters can reach the limit in one capture tick. Stop at
    // the first crossing. A true draw waits for a change in control.
    const human=guard?(s.limit-s.human)/guard:Infinity
    const alien=choir?(s.limit-s.alien)/choir:Infinity
    if(human===alien&&human<=dt){s.human=s.alien=s.limit-dt;return}
    const elapsed=Math.min(dt,human,alien)
    s.human+=guard*elapsed;s.alien+=choir*elapsed
    if(human<=dt||alien<=dt){
      s.winner=human<alien?'human':'alien'
      s[s.winner]=s.limit
      delete s.control
    }else if(hold&&this.time-hold.since>=controlSeconds)s.winner=hold.side
    if(s.winner)this.cue('victory',this.player??this.points[6],s.winner)
  }

  /** When a major junction starts slipping, commit a real patrol already
   * circling on its friendly side. Equally available to both armies.
   * If supply is cut in flight the team returns to the reserve queue. */
  private coverJunction(q:BattlePoint,side:Side){
    if(q[side]>=6||!linked(q,side)||!border(q)||this.lines.stakes(q,enemy(side)).cut<2||
        this.reserves.filter(g=>g.side===side&&!g.alive&&g.readyAt<=this.time).length<3)return
    const plan=approach(this,side,q,undefined,this.player,true)
    if(!plan||!this.airPatrol({...plan,seconds:6.6}))return
    this.drops.at(-1)!.launch=plan.source
    this.cue('rally',q,side,'reserve',nobody,nobody,1,0,q.id)
  }

  /** A finite patrol flies to its own shoulder and then assaults the
   * transmitter on foot. Give a wiped team time to regroup. */
  private contest(q:Crossing,side:Side){
    const now=this.time
    q.next[side]=now+4
    let friends=0,foes=0
    for(const u of this.units)if(alive(u)&&u.state!=='parked'&&distSq(u,q)<136**2){
      if(u.side===side)friends++
      else foes++
    }
    const friendly=q.owner===side
    if(friends>=(friendly&&foes<4?2:5)||this.drops.some(d=>d.side===side&&distSq(q,d.destination)<125**2))return
    const site=q.stage[side]
    if(this.player&&this.player.hp>0&&distSq(this.player,site)<34**2)return
    const sweep={x:q.x,y:q.y,z:q.z},destination={x:site.x,y:site.y,z:site.z}
    if(this.airPatrol({side,destination,approach:site.heading,seconds:7.6+this.random()*2.2,sweep},q))
      q.next[side]=now+(friendly?32:22)
  }

  /** Securing a road brings a real, interceptible armoured column up
   * behind the transmitter. It still has to drive the entire approach. */
  private breakout(q:Crossing,side:Side){
    const from=q.source[side],point=q.source[enemy(side)]
    const g=this.relief.find(v=>v.side===side&&!v.alive&&v.transport>=0&&v.readyAt<=this.time)
    if(!g||this.points[point].base)return false
    const line=this.land.path(from,point)
    const s=Math.max(65,project(line,q.x,q.z,0,Infinity).s-118)
    const d=this.land.lane(line,s,this.units[g.transport].kind)
    if(!this.land.fits(d,this.units[g.transport].kind,d.heading))return false
    const destination={x:d.x,y:this.land.island.height(d.x,d.z),z:d.z}
    const origin={...this.points[from],y:this.points[from].y+110}
    g.previous=-1;g.from=from;g.point=point;g.order='reserve';g.readyAt=Number.MAX_SAFE_INTEGER
    this.drops.push({...destination,x:origin.x,y:origin.y,z:origin.z,id:++this.supply,squad:g.id,side,
      remaining:line.at(-1)!.s-s,heading:bearing(origin,destination),from:side==='alien'?'portal':d.z<4500?'deck':'ronne',
      origin:{x:origin.x,y:origin.y,z:origin.z},destination,point,born:this.time,
      eta:this.time+5+Math.sqrt(distSq(origin,destination))/162})
    return true
  }

  /** Two seconds contesting the actual flag or 42 damage in its fight.
   * Passing through the wider reporting radius alone earns no credit. */
  private contribute(side:Side,amount:number){
    const a=this.offensive
    if(!a)return
    if(a.contributor!==side){a.contributor=side;a.effort=0}
    a.effort=Math.min(1,(a.effort??0)+amount)
  }

  protected override onStrike(at:XYZ,damage:number){
    const a=this.offensive,p=this.player
    if(a&&p&&distSq(this.points[a.point],at)<165**2)this.contribute(p.side,damage/42)
  }

  /** Both teams get an occasional narrated, timed objective in the same
   * physical world. It never flips a sector, teleports a squad or modifies
   * the scoring rate. Reuse an old relief patrol only far out of sight. */
  private advanceFront(dt:number){
    const now=this.time,a=this.offensive,p=this.player
    if(a){
      const q=this.points[a.point],cut=!openTo(q,a.side)
      if(!cut&&now<a.eta)return
      if(!cut&&a.supportAt!==undefined&&now>=a.supportAt)this.supportWave(a,q)
      a.held=linked(q,a.side)?a.held+dt:0
      // A capture on the horn deserves the remaining part of its hold.
      // Losing the flag ends overtime immediately. Neutral is a draw.
      if(!cut&&a.held<4&&(now<a.until||a.held>0&&now<a.until+4))return
      const result=a.held>=4?'breakthrough':linked(q,enemy(a.side))?'defence':'stalemate'
      const victor=result==='defence'?enemy(a.side):a.side
      const helped=result!=='stalemate'&&p?.side===victor&&a.contributor===victor&&a.effort===1
      this.cue(result,q,victor,cut?'cutoff':'none',helped?-1:nobody,nobody,1,0,q.id)
      this.offensive=undefined
      this.nextAttack=now+14+this.random()*13
      return
    }
    if(now<this.nextAttack)return
    for(const g of this.relief){
      if(!g.alive||this.command?.squad===g.id||p&&distSq(p,g)<1150**2||
        this.points.some(q=>q.contested&&distSq(q,g)<160**2))continue
      if(g.members.some(i=>{
        const u=this.units[i]
        return u.hp>0&&(u.squad!==g.id||u.target!==nobody||now-u.born<78||
          now-Math.max(u.hitAt,u.lastShot)<21||p&&distSq(p,u)<1040**2)
      }))continue
      this.recall(g)
    }
    const plan=counterattack(this.land,this.relief,p,now,this.lastPoint,this.random,p&&this.priority(p.side),
      !this.score.winner?this.score.control?.point:undefined)
    if(!plan){this.nextAttack=now+6;return}
    const {side,point}=this.offensive=plan.objective
    this.lastPoint=point
    const post=this.points[point]
    for(const {g,from,remaining,seconds} of plan.waves){
      g.previous=-1;g.from=from;g.point=point;g.order='reserve';g.readyAt=Number.MAX_SAFE_INTEGER
      const road=this.land.path(from,point),d=this.land.lane(road,road.at(-1)!.s-remaining,this.units[g.transport]?.kind??'aa')
      const destination={x:d.x,y:this.land.island.height(d.x,d.z),z:d.z}
      const portal=g.side==='alien'
      const deck=!portal&&post.z<4500
      const base=this.points[from]
      const h=bearing(destination,base)
      // The visible leg is flown by a patrol already circling the front.
      const approach=Math.min(1370,Math.sqrt(distSq(base,destination)))
      const origin={x:d.x+Math.sin(h)*approach,y:destination.y+172,z:d.z-Math.cos(h)*approach}
      this.drops.push({...origin,id:++this.supply,squad:g.id,side:g.side,remaining,
        heading:bearing(origin,destination),from:portal?'portal':deck?'deck':'ronne',
        origin,destination,point,born:now,eta:now+seconds})
    }
    this.cue('attack',post,side,'none',nobody,nobody,1,0,point)
  }

  private supportWave(a:Offensive,q:BattlePoint){
    const first=!a.waves
    a.waves=first?1:2
    a.supportAt=first&&a.plan==='siege'?a.eta+14.2:undefined
    const count={human:0,alien:0}
    for(const u of this.units)
      if(alive(u)&&u.state!=='parked'&&distSq(u,q)<182**2)count[u.side]++
    // Destroy the arriving craft or wipe out the lead patrol to deny
    // support. No automatic catch-up for a defeated force.
    if(!count[a.side]||!count[enemy(a.side)]||count.human+count.alien>36||a.held>0)return
    this.releaseReserves(this.player)
    let joined=false
    for(const side of sides){
      // Leave patrols for the roads. An extended siege can otherwise
      // tie up all the mobile reserves in one corner of the island.
      const free=this.reserves.filter(g=>g.side===side&&!g.alive&&g.readyAt<=this.time).length
      if(count[side]>=20||free<=2+extraPatrols)continue
      const plan=flank(this.land,q,a,side,this.player,this.drops)
      if(plan&&this.airPatrol(plan))joined=true
    }
    if(joined)this.cue('rally',q,a.side,'none',nobody,nobody,1,0,q.id)
  }

  /** A player can mark a whole campaign route. The next open link, not
   * the distant end marker, receives the weight of the moving reserves. */
  priority(side:Side){
    const d=this.directive
    return d&&d.side===side&&d.until>this.time?this.lines.next(side,d.goal):undefined
  }

  orderedRelay(side:Side){
    const d=this.directive
    if(!d||d.side!==side||d.until<=this.time||d.road===undefined)return
    return this.crossings.find(q=>q.key===d.road)
  }

  /** Move mobile columns off a secured objective and down an actual road.
   * Count living squads and committed flights, so one breach draws several
   * columns while there are still reserves to protect the other approaches. */
  private objective(g:Group,origin?:number){
    const side=g.side,other=enemy(side),marked=this.priority(side)
    let best=-Infinity,from=origin??headquarters(side),point=from
    for(const a of this.points){
      if(!linked(a,side)||origin!==undefined&&origin!==a.id)continue
      for(const id of a.links){
        const b=this.points[id],held=linked(b,side)
        if(!openTo(b,side)||b.base&&b!==marked)continue
        const danger=b[other]>0
        if(held&&!danger&&b!==marked&&!border(b)){
          // A rear column may have two or three friendly links to travel.
          // Only go forwards, never oscillate between two quiet posts.
          if(origin===undefined)continue
          const toLine=(at:number)=>Math.min(...this.points.map(q=>q===marked||border(q)?
            this.land.towards(at,q.id).distance:Infinity))
          if(toLine(id)>=toLine(a.id))continue
        }
        let inbound=0,via=0
        for(const v of this.squads){
          if(v===g||v.side!==side||v.point!==id||!v.alive&&v.readyAt!==Number.MAX_SAFE_INTEGER)continue
          if(this.rallies.has(v.id)&&distSq(v,b)>280**2)continue
          inbound+=v.alive?Math.min(1,v.alive*.36):1
          if(v.from===a.id)via++
        }
        const {cut,restore}=this.lines.stakes(b,side)
        const length=this.land.path(a.id,id).at(-1)!.s
        const road=this.bridges.between(a.id,id)
        const leverage=road&&road.owner!=='neutral'?road.owner===side?2:-2.2:0
        const decisive=!this.score.winner&&id===this.score.control?.point
        const priority=leverage+(decisive?this.score.control!.side===side?1.9:4:0)+(held?danger?4.7:border(b)?1.8:0:b.owner==='neutral'?4.4:3.85)+
          (b===marked?4.3:0)+(this.offensive?.point===id?1.52:0)+Math.min(4,cut*.85+restore*1.72)+
          Math.min(2,b[other]*.27)-inbound*.8-via*.22-length*.00026+this.random()*.95
        if(priority>best){best=priority;from=a.id;point=id}
      }
    }
    return {from,point,priority:best}
  }

  private send(g:Group){
    let {from,point}=this.objective(g)
    if(!g.mobile||from===point){
      let best=-Infinity
      for(const p of this.points){
        // Only the two home crews may retire to a permanent base.
        // When cut off, keep the open road chosen above: the field
        // garrison has to reopen a town before it can settle there.
        if(!linked(p,g.side)||!!p.base!==this.sentries.has(g.id))continue
        const strength=Math.min(5,p[enemy(g.side)])-p[g.side]*.62+this.random()+(border(p)?2.4:0)
        if(strength>best){best=strength;from=point=p.id}
      }
      // A threatened garrison is reinforced from its own side of the
      // perimeter, never by creating defenders on top of the attackers.
      const source=this.points[point].links.find(i=>linked(this.points[i],g.side))
      if(source!==undefined&&border(this.points[point]))from=source
    }
    g.previous=-1;g.from=from;g.point=point;g.order='reserve';g.readyAt=Number.MAX_SAFE_INTEGER
    const p=this.points[point]
    const road=from!==point?this.land.path(from,point):undefined
    const armour=g.transport>=0
    const relay=this.bridges.between(from,point)
    const held=relay?.owner===g.side?relay:undefined
    const block=relay?.owner===enemy(g.side)?relay:undefined
    const remaining=!road?0:block?road.at(-1)!.s-Math.max(44,project(road,block.x,block.z,0,Infinity).s-172):
      Math.min(road.at(-1)!.s*.76,
      armour?335+this.random()*229:p.radius+65+this.random()*118)
    const s=road?road.at(-1)!.s-remaining:0
    const location=road?this.land.lane(road,s,'tank'):p
    const destination={x:location.x,y:this.land.island.height(location.x,location.z),z:location.z}
    const portal=g.side==='alien'
    const ship=!portal&&(p.z<4500||this.points[3].owner!=='human')
    const source=held?held.stage[g.side]:portal?this.points[10]:ship?carrier:airfield.pad
    const origin={x:source.x,z:source.z,y:held?held.y+123:portal?168:ship?deckHeight:10}
    const heading=bearing(origin,destination)
    const duration=4.8+Math.sqrt(distSq(origin,destination))/(held?238:armour?218:255)
    this.drops.push({...origin,remaining,id:++this.supply,squad:g.id,side:g.side,from:portal?'portal':ship?'deck':'ronne',
      origin,destination,heading,point,born:this.time,eta:this.time+duration})
  }

  /** A destroyed troop carrier cannot also deliver a squad. Return just
   * this formation to its own reserve queue. No synthetic passenger kills. */
  intercept(d:Transfer,at:XYZ&{id:number},source=nobody){
    const i=this.drops.indexOf(d)
    if(i<0||this.time>=d.eta||d.integrity!==0)return false
    this.drops.splice(i,1)
    const group=this.squads[d.squad]
    if(this.command?.squad===group.id)this.command=undefined
    group.readyAt=this.time+14
    group.order='reserve'
    this.cue('explosion',at,d.side,'transport',source,at.id,9.4)
    return true
  }

  private transit(){
    for(let i=this.drops.length-1;i>=0;i--){
      const d=this.drops[i],g=this.squads[d.squad]
      const lost=!openTo(this.points[d.point],d.side)||g.from!==g.point&&!linked(this.points[g.from],d.side)||
        d.launch!==undefined&&!linked(this.points[d.launch],d.side)
      if(lost||this.time>=d.eta){
        this.drops.splice(i,1)
        if(lost){
          // The depot fell during the flight. Its reserve crew returns
          // to the queue instead of materialising behind the new line.
          g.readyAt=this.time+5
          if(this.command?.squad===g.id)this.command=undefined
          continue
        }
        this.deploy(g,d.remaining,this.formations[g.id]?.wing==='reserve'?d.destination:undefined,d.sweep)
        continue
      }
      const t=(this.time-d.born)/(d.eta-d.born)
      d.x=mix(d.origin.x,d.destination.x,t);d.z=mix(d.origin.z,d.destination.z,t)
      d.y=mix(d.origin.y,d.destination.y,t)+Math.sin(Math.PI*t)*175
    }
  }

  /** A column crossing a hostile road stops and takes the transmitter.
   * Direct orders and escorts can force a breakthrough. */
  protected override station(g:Group){
    const fixed=super.station(g)
    if(fixed||g.from===g.point||this.command?.squad===g.id||g.escort)return fixed
    const relay=this.bridges.between(g.from,g.point)
    if(relay&&relay.source[g.side]===g.from&&relay.owner!==g.side&&distSq(relay,g)<110**2&&
        g.members.some(id=>{
          const u=this.units[id]
          return u.squad===g.id&&u.hp>0&&u.kind!=='drone'
        }))return relay
  }

  /** Start the next adjacent leg. Project from the actual pose, including
   * the approach lane, rather than snapping a group to a route endpoint. */
  private dispatch(g:Group,point:number,reverse=false){
    const from=g.from
    g.previous=reverse?-1:from
    g.from=g.point;g.point=point;g.order='advance';g.arrived=0
    g.boardAt=this.time+(reverse?1.5:6.5)
    const line=this.land.path(g.from,g.point,g.previous)
    for(const id of g.members){
      const u=this.units[id]
      if(u.hp<=0||u.squad!==g.id)continue
      // Favour the junction on winding roads, but patrols leaving a
      // captured transmitter may already be halfway down this leg.
      let at=project(line,u.x,u.z,0,reverse?Infinity:u.vehicle?180:520)
      if(!reverse&&at.distance>85){
        const road=project(line,u.x,u.z,0,Infinity)
        if(road.distance<74)at=road
      }
      u.routeS=at.s
      if(u.vehicle)u.divertX=u.divertZ=u.divertUntil=0
      u.stopAt=u.post=0;u.readAt=this.time
    }
  }

  get squadLift(){
    const id=this.command?.squad
    return id===undefined?undefined:this.drops.find(d=>d.squad===id)
  }

  private approaching(p:BattlePlayer){
    return this.drops.find(d=>d.side===p.side&&d.eta-this.time<=9&&distSq(d.destination,p)<92**2)
  }

  inRange(side:Side,at:Pick<XYZ,'x'|'z'>){return openTo(district(this.points,at),side)}

  get backup(){
    const p=this.player
    if(!p||p.hp<=0||p.ride!=='foot'||p.airborne||this.squadLift||!this.inRange(p.side,p)||
        this.land.island.height(p.x,p.z)<=this.land.island.waterline(p.x,p.z)||
        this.units.some(u=>u.squad>=0&&u.side===p.side&&alive(u)&&distSq(u,p)<=105**2))return
    if(this.approaching(p))return 'join'
    if(this.time>=this.nextRally[p.side]&&this.reserves.some(g=>g.side===p.side&&!g.alive&&g.readyAt<=this.time))
      return 'call'
  }

  /** Q stays attached to an existing squad. A new destination can reverse
   * the current trip or require several hops. No actor is moved here. */
  order(pointId?:number){
    const p=this.player
    this.lines.refresh()
    if(!p||p.hp<=0)return
    const relay=this.crossings.find(q=>q.id===pointId)
    if(relay){
      pointId=relay.source[enemy(p.side)]
      if(this.points[pointId].base)pointId=relay.source[p.side]
    }
    if(pointId!==undefined&&!this.lines.next(p.side,pointId))return
    const target=pointId===undefined?undefined:this.lines.next(p.side,pointId)
    this.directive=target&&pointId!==undefined?{
      side:p.side,goal:pointId,until:this.time+270,assault:!linked(this.points[pointId],p.side),
      ...(relay?{road:relay.key}:{})
    }:undefined
    const {unit,best}=detachment(this,p.side,p,relay??target)
    if(this.directive)this.reinforceOrder(this.directive)
    // Regrouping with a patrol several towns away would outlast the
    // order. If isolated on land, meet a real inbound squad or request
    // one available reserve flight. The landing is fixed once committed.
    if(pointId===undefined&&p.ride==='foot'&&!p.airborne&&best>105**2&&this.inRange(p.side,p)&&
        this.land.island.height(p.x,p.z)>this.land.island.waterline(p.x,p.z)){
      const flight=this.approaching(p)
      let patrol=flight?this.squads[flight.squad]:undefined
      if(!patrol&&this.time>=this.nextRally[p.side]){
        const flank=this.supply%2?1:-1
        const plan=rendezvous(this.land,this.net,p,flank)??rendezvous(this.land,this.net,p,-flank)
        if(plan)patrol=this.airPatrol(plan)
        if(patrol)this.nextRally[p.side]=this.time+40
      }
      if(patrol){
        this.command={squad:patrol.id,side:p.side,mode:'assist',point:-1,until:this.time+51}
        return patrol
      }
    }
    if(!unit||pointId===undefined&&p.ride==='foot'&&!p.airborne&&best>145**2){this.command=undefined;return}
    const squad=this.squads[unit.squad]
    const point=target
    // A foot patrol can spend longer crossing one winding road than an
    // armoured column spends crossing half the island. Base the order on
    // road distance and the squad's actual transport, not straight-line range.
    let seconds=45
    if(point){
      const transport=this.units[squad.transport]
      const riding=transport?.squad===squad.id&&transport.hp>0
      seconds=this.orderDuration(squad,unit,point,relay,riding)
    }
    if(this.directive)this.directive.until=Math.max(this.directive.until,this.time+seconds)
    this.command={squad:squad.id,goal:pointId,road:relay?.key,point:point?.id??-1,side:p.side,until:this.time+seconds,
      mode:!point?'assist':point.owner===p.side?'guard':'advance'}
    this.direct(squad,this.command)
    return squad
  }

  /** A safe post already under friendly control doesn't need another
   * detachment. Replacements can still respond if it comes under attack. */
  get guardedPost(){
    const d=this.directive
    if(!d)return
    const next=this.orderedRelay(d.side)??this.priority(d.side)
    if(next?.owner===d.side&&!next.contested)return next
  }

  get reliefFlight(){
    const id=this.directive?.flight
    return id?this.drops.find(f=>f.id===id):undefined
  }
  private reinforceOrder(d:Directive){
    const {side}=d
    if(this.time<this.nextColumn[side])return
    const post=this.priority(side)
    if(!post||post.id===d.sent)return
    this.nextColumn[side]=this.time+4
    const plan=approach(this,side,post,this.orderedRelay(side),this.player)
    // Keep at least two uncommitted patrols for the local road fights.
    if(!plan||this.reserves.filter(q=>q.side===side&&!q.alive&&q.readyAt<=this.time).length<3)return
    if(!this.airPatrol(plan,plan.relay))return
    const flight=this.drops.at(-1)!
    flight.launch=plan.source;flight.origin=plan.origin
    flight.x=plan.origin.x;flight.y=plan.origin.y;flight.z=plan.origin.z
    flight.heading=bearing(plan.origin,plan.destination)
    d.sent=post.id;d.flight=flight.id
    this.nextColumn[side]=this.time+48
  }

  private handingOver(d:Directive){
    const {side}=d
    if(this.command||d.until<=this.time+7||d.replaceAt&&this.time<d.replaceAt)return
    if(d.replaceAt===undefined){d.replaceAt=this.time+6;return}
    const q=this.priority(side),relay=this.orderedRelay(side)
    const target=relay??q
    if(!q||!target||target.owner===side&&!target.contested)return
    d.replaceAt=this.time+3
    const {unit}=detachment(this,side,target,target)
    if(!unit||distSq(target,unit)>610**2)return
    const g=this.squads[unit.squad]
    delete d.replaceAt
    this.command={squad:g.id,goal:d.goal,point:q.id,road:d.road,side,until:d.until,mode:'advance'}
    this.direct(g,this.command)
  }

  private orderDuration(squad:Group,at:XYZ,point:BattlePoint,relay:Crossing|undefined,riding:boolean){
    if(distSq(at,relay??point)<142**2)return 90
    const id=relay?.source[squad.side]??point.id
    const distanceFrom=(from:number)=>Math.sqrt(distSq(at,this.points[from]))+
      (this.lines.leg(squad.side,from,id)??this.land.towards(from,id)).distance
    const extra=relay?project(this.land.path(id,relay.source[enemy(squad.side)]),relay.x,relay.z,0,Infinity).s:0
    return 86+(Math.min(distanceFrom(squad.from),distanceFrom(squad.point))+extra)/(riding?11:3.85)
  }

  /** A defensive assignment finishes with the squad's actual watch.
   * Do not leave a second, invisible timer asking for replacement crews. */
  private watchPost(q:BattleCommand){
    q.until=Math.min(q.until,this.time+75)
    const d=this.directive
    if(d&&!d.assault&&d.side===q.side&&d.goal===q.goal&&d.road===q.road&&d.goal===q.point){
      d.until=Math.min(d.until,q.until)
    }
  }

  private direct(g:Group,q:BattleCommand){
    const p=this.player
    this.rallies.delete(g.id)
    const vehicle=this.units[g.transport]
    const anchor=vehicle&&vehicle.squad===g.id&&vehicle.hp>0?vehicle:g
    if(q.point>=0){
      const target=this.lines.next(q.side,q.goal??q.point)
      if(!target){this.command=undefined;return}
      if(target.id!==q.point){
        q.point=target.id
        q.until=Math.max(q.until,this.time+this.orderDuration(g,anchor,target,undefined,anchor===vehicle))
        if(this.directive)this.directive.until=Math.max(this.directive.until,q.until)
      }
    }
    let waypoint=q.point
    if(q.road!==undefined){
      const road=this.crossings.find(v=>v.key===q.road)
      const stronghold=road&&this.points[road.source[enemy(q.side)]].base
      if(!road||!stronghold&&road.owner===q.side&&!road.contested){
        q.road=undefined
        // A squad already at the relay only got a short local order.
        // Price the remaining leg from this mast before they leave it.
        const d=this.directive
        if(road&&d&&d.side===q.side&&d.goal===q.goal&&q.point===road.source[enemy(q.side)]){
          const line=this.land.path(road.source[q.side],q.point)
          const remaining=line.at(-1)!.s-project(line,road.x,road.z,0,Infinity).s
          q.until=d.until=Math.max(q.until,d.until,this.time+86+remaining/(anchor===vehicle?11:3.85))
        }
      }else{
        const near=road.source[q.side],far=road.source[enemy(q.side)]
        if(distSq(anchor,road)<142**2){
          this.rallies.set(g.id,{x:road.x,y:road.y,z:road.z,owner:g.side,radius:road.radius,contested:road.contested})
          g.boardAt=0;g.order=q.mode=road.owner===q.side?'guard':'advance'
          if(anchor===vehicle)this.unload(vehicle)
          if(stronghold&&q.mode==='guard')this.watchPost(q)
          return
        }
        // Approach on the specified road, even when the far end is
        // protected. At the transmitter the column dismounts and holds.
        if(g.from===near&&g.point===far){g.order=q.mode='advance';return}
        if(g.point===near&&(g.from===far||g.from===near||distSq(anchor,this.points[near])<(this.points[near].radius+20)**2)){
          this.dispatch(g,far,g.from===far)
          g.order=q.mode='advance'
          return
        }
        waypoint=near
      }
    }
    if(waypoint<0&&p){
      if(distSq(anchor,p)<142**2){
        g.order='assist';g.escort=true;g.boardAt=0
        if(anchor===vehicle)this.unload(vehicle)
        return
      }
      let nearest=Infinity
      for(const post of this.points){
        const d=distSq(p,post)
        if(d<nearest){nearest=d;waypoint=post.id}
      }
    }
    if(waypoint<0)return
    const goal=this.points[g.point],here=distSq(anchor,goal)<(goal.radius+20)**2
    if(g.point!==waypoint){
      if(here||g.from===g.point){
        const corridor=this.lines.leg(g.side,g.point,waypoint)
        this.dispatch(g,corridor?.next??this.land.towards(g.point,waypoint).next)
      }else if(g.boardAt<=this.time){
        const via=this.lines.leg(g.side,g.point,waypoint)
        const direct=this.lines.leg(g.side,g.from,waypoint)
        const road=this.land.path(g.from,g.point)
        const s=project(road,anchor.x,anchor.z,0,Infinity).s
        if(direct&&(!via||s+direct.distance+30<road.at(-1)!.s-s+via.distance))this.dispatch(g,g.from,true)
      }
    }
    if(q.point>=0){
      q.mode=q.road===undefined&&this.points[q.point].owner===q.side?'guard':'advance'
      if(q.road===undefined&&q.point===goal.id&&here&&linked(goal,g.side))this.watchPost(q)
    }
    g.order=q.mode
  }

  /** End an offensive order only after a linked hold. If the route is
   * severed on the last second the squad must reopen it and hold again. */
  private currentOrder(){
    if(this.directive&&this.directive.until<=this.time)this.directive=undefined
    const d=this.directive
    if(d?.assault){
      const post=this.points[d.goal]
      if(!linked(post,d.side))delete d.heldSince
      else if(d.heldSince===undefined)d.heldSince=this.time
      else if(this.time-d.heldSince>=12){
        this.cue('secured',post,d.side,'none',nobody,nobody,1,0,post.id)
        this.command=this.directive=undefined
        return
      }
    }
    if(d?.road!==undefined){
      const q=this.orderedRelay(d.side)
      if(!q||q.owner===d.side&&!q.contested&&!this.points[q.source[enemy(d.side)]].base)delete d.road
    }
    return d
  }

  private assign(){
    const d=this.currentOrder()
    let escort:Group|undefined,nearest=98**2
    const p=this.player
    if(this.command&&(this.command.until<=this.time||p&&p.side!==this.command.side||
        this.command.point<0&&(!p||p.hp<=0)))this.command=undefined
    for(const g of this.squads){
      let x=0,y=0,z=0,n=0
      for(const id of g.members){
        const u=this.units[id]
        if(u.squad!==g.id||u.hp<=0)continue
        x+=u.x;y+=u.y;z+=u.z;n++
      }
      g.alive=n;g.escort=false
      if(!n){
        if(this.command?.squad===g.id){
          if(this.squadLift)continue
          this.command=undefined
        }
        const wing=this.formations[g.id]?.wing
        if(wing==='reserve'||wing==='relief'){
          this.rallies.delete(g.id)
          if(g.order!=='reserve')g.readyAt=this.time+8
          g.order='reserve'
          continue
        }
        if(!g.readyAt)g.readyAt=this.time+(wing?5:9)+this.random()*8
        if(this.time>=g.readyAt)this.send(g)
        continue
      }
      g.x=x/n;g.y=y/n;g.z=z/n
      if(this.command?.squad===g.id){this.direct(g,this.command);continue}
      const d=p?distSq(g,p):Infinity
      if(!this.command&&p&&p.side===g.side&&p.hp>0&&!p.airborne&&d<nearest){escort=g;nearest=d}
      if(this.rallies.has(g.id)){
        if(this.formations[g.id]?.wing==='reserve'){g.order='patrol';continue}
        this.rallies.delete(g.id)
      }
      const goal=this.points[g.point]
      // A column overtaken by a severed line can turn around and fight
      // for its last supply stop. Leave local defenders and firefights alone.
      if(goal.base===enemy(g.side)&&g.from!==g.point){this.dispatch(g,g.from,true);continue}
      if(g.mobile&&g.from!==g.point&&!openTo(goal,g.side)&&goal.owner!==g.side&&
          openTo(this.points[g.from],g.side)&&!g.members.some(i=>{
            const u=this.units[i]
            return alive(u)&&(u.target!==nobody||this.time-Math.max(u.hitAt,u.lastShot)<4)
          })){
        this.dispatch(g,g.from,true)
        continue
      }
      const present=distSq(g,goal)<(goal.radius+20)**2
      if(!present||goal.owner!==g.side||goal[enemy(g.side)]){
        g.arrived=0;g.order='advance'
        continue
      }
      if(!g.arrived)g.arrived=this.time
      g.order=g.mobile?'patrol':'guard'
      // Older saves may have every displaced garrison sitting at HQ.
      // Let those squads walk back out on the roads once the base is safe.
      const stranded=goal.base&&!this.sentries.has(g.id)
      if(escort===g||!g.mobile&&!stranded||!linked(goal,g.side)||g.reconsider>this.time||
          this.time-g.arrived<11||g.escort)continue
      g.reconsider=this.time+13+this.random()*11
      const destination=this.objective(g,g.point)
      if(destination.point===g.point||destination.priority<-4.6&&this.points[destination.point].owner===g.side)continue
      this.dispatch(g,destination.point)
    }
    if(d){this.reinforceOrder(d);this.handingOver(d)}
    if(escort&&!this.command){escort.escort=true;escort.order='assist'}
    if(this.squads.length&&p&&p.hp>0&&p.ride&&!p.airborne&&p.ride!=='jet'&&p.ride!=='fighter'&&
        this.time>=this.nextResponse&&this.land.island.height(p.x,p.z)>this.land.island.waterline(p.x,p.z))
      this.reinforce(p)
  }

  private recall(g:Group){
    for(const id of g.members){
      const u=this.units[id]
      if(u.hp>0&&u.squad===g.id){u.hp=0;u.state='dead';u.died=-1e4}
    }
    this.rallies.delete(g.id)
    g.alive=0;g.order='reserve';g.readyAt=0
  }

  private releaseReserves(p:BattlePlayer|undefined){
    // Once a reserve patrol is beyond the infantry horizon and out of
    // combat, return it to the air pool. Never retire an ordered squad,
    // a soldier in a firefight or a patrol contesting a flag.
    for(const g of this.reserves){
      if(!g.alive||this.command?.squad===g.id||
          p&&distSq(p,g)<780**2||this.crossings.some(q=>distSq(g,q)<158**2)||this.points.some(q=>(q.contested||q.id===this.offensive?.point)&&distSq(q,g)<165**2))continue
      if(g.members.some(id=>{
        const u=this.units[id]
        return u.hp>0&&(u.target!==nobody||p&&distSq(p,u)<744**2||
          this.time-Math.max(u.hitAt,u.lastShot,u.born)<12)
      }))continue
      this.recall(g)
    }
  }

  private reinforce(p:BattlePlayer){
    this.releaseReserves(p)
    // Keep an active friendly launch apron clear of artificial ambushes.
    // Regular attacks on the sector, enemy patrols in transit and calls
    // for friendly help still apply. A pilot cannot create a safe zone by
    // landing and leaving a personal aircraft in a field.
    const stand=p.ride==='foot'?this.extra.find(a=>a.stand&&a.side===p.side&&a.radius>0&&distSq(a,p)<135**2):undefined
    // Once a runner is leaving at over 4 m/s, a patrol can meet them
    // beyond the perimeter. Walking toward the aircraft stays protected.
    const radial=stand?(p.x-stand.x)*(p.vx??0)+(p.z-stand.z)*(p.vz??0):0
    const apron=!!stand&&(distSq(stand,p)<58**2||radial<4*Math.sqrt(distSq(stand,p)))
    const region=approachSector(this.land,this.net,p)
    this.nextResponse=this.time+2.4
    if(!region)return
    const jobs=response(this.land,this.net,p,this.units,this.drops,this.time,this.random,apron)
    if(!jobs)return
    let dispatched=false
    for(const job of jobs){
      if(!openTo(region,job.side)||stand&&job.side!==p.side&&distSq(stand,job.destination)<152**2)continue
      const site=district(this.points,job.destination)
      if(job.side!==site.owner&&site.owner!=='neutral'&&distSq(job.destination,site)<(site.radius+45)**2)continue
      if(this.airPatrol(job))dispatched=true
    }
    if(dispatched){
      const pace=Math.hypot(p.vx??0,p.vz??0)
      this.nextResponse=this.time+(pace>10?8.5+this.random()*3:21+this.random()*9)
    }
  }

  private airPatrol({side,destination,approach,seconds,sweep}:Intercept,relay?:Crossing){
    const g=this.reserves.find(q=>q.side===side&&!q.alive&&q.readyAt<=this.time)
    if(!g)return
    const nearest=district(this.points,destination)
    // A survey mast can be just inside a protected district (D–H).
    // Only its patrol can cross that edge on foot, never at the drop.
    if(!openTo(nearest,side)||sweep&&distSq(destination,sweep)>115**2)return
    if(relay){
      if(nearest.id!==relay.source[side]||!sweep||distSq(relay,sweep)>0||!this.crossings.includes(relay))return
    }else if(sweep&&!this.inRange(side,sweep))return
    g.previous=-1;g.from=g.point=nearest.id;g.order='reserve';g.readyAt=Number.MAX_SAFE_INTEGER
    const origin={x:destination.x-Math.sin(approach)*1030,z:destination.z+Math.cos(approach)*1030,
      y:destination.y+172}
    this.drops.push({...origin,id:++this.supply,squad:g.id,side,origin,destination,heading:approach,
      remaining:0,sweep,launch:relay?.source[side],from:side==='alien'?'portal':destination.z<4500?'deck':'ronne',
      point:g.point,born:this.time,eta:this.time+seconds})
    return g
  }

  protected override onDeath(u:Actor){
    if(u.vehicle)this.unload(u)
  }

  private onPoint(side:Side,u:Actor,p:BattlePoint){
    return u.side===side&&u.squad>=0&&alive(u)&&u.state!=='parked'&&
      this.squads[u.squad].point===p.id&&distSq(p,u)<=(p.radius+42)**2
  }

  /** An active friendly launch site or a real assault on a linked neutral
   * sector. A lone straggler can never open a spawn on a hostile flag. */
  canSpawn(side:Side,pointId:number){
    this.lines.refresh()
    const p=this.points[pointId]
    if(!p){
      const cross=this.crossings.find(q=>q.id===pointId)
      return !!cross&&this.bridges.ready(cross,side,this.units)
    }
    if(!openTo(p,side))return false
    if(p.owner!=='neutral')return linked(p,side)
    let weight=0
    for(const u of this.units)if(this.onPoint(side,u,p)){
      weight+=u.vehicle?2:1
      if(weight>=2)return true
    }
    return false
  }

  /** The deployment panel and the live insertion use one decision. */
  front(side:Side,pointId?:number){
    this.lines.refresh()
    if(pointId===undefined){
      const order=this.priority(side)
      if(order)pointId=insertion(this,side,order)
    }
    const wanted=pointId===undefined?undefined:this.points[pointId]
    const launch=wanted?this.lines.route(side,wanted.id)[0]:undefined
    const legal=this.points.map(p=>this.canSpawn(side,p.id))
    const explicit=wanted&&legal[wanted.id]?wanted:launch!==undefined?this.points[launch]:undefined
    let best=-Infinity,ally:Actor|undefined,post:BattlePoint|undefined
    for(const u of this.units){
      if(!alive(u)||u.side!==side||u.state==='parked'||u.squad<0)continue
      const goal=explicit??district(this.points,u)
      if(!legal[goal.id]||(goal.owner===side?distSq(goal,u)>(goal.radius+(explicit?0:74))**2:!this.onPoint(side,u,goal)))continue
      let hostile=Infinity,contacts=0,close=0,firing=0
      for(const other of this.units)if(other.side!==side&&alive(other)&&other.state!=='parked'){
        const sq=distSq(u,other)
        if(sq<164**2)contacts++
        if(sq<122**2){close++;if(this.time-other.lastShot<4)firing++}
        hostile=Math.min(hostile,sq)
      }
      const range=Math.min(10000,Math.sqrt(hostile)),d=Math.sqrt(distSq(u,goal))
      let score=(range>36&&range<160?4:range<25?-.8:0)-Math.abs(range-92)*.008+
        (goal.owner!==side?1:0)+(border(goal)?.55:0)+(goal.id===6?.18:0)-d*.006
      if(!explicit){
        // The fresh island has no firing history. Later deployments
        // favour a live exchange over a column still marching to town.
        // Wait for real contact before prioritising a declared offensive.
        if(!this.time){
          // Rotate the opening fight with the campaign seed. Never
          // privilege an empty flank or a deployment under an enemy gun.
          const lane=5+Math.abs(this.seed%3)
          score+=Math.min(10,contacts)*.08+(goal.id===lane&&contacts>=3&&range>32?2.45:0)
        }
        else{
          score+=Math.min(11,close)*.18+Math.min(7,firing)*.28+
            (this.time-u.lastShot<4?.65:0)+(goal.contested?.54:0)-
            (goal.owner!==side&&d>goal.radius+42?1.2:0)-(range>115?2:0)
          if(!this.score.winner&&this.score.control?.point===goal.id&&d<158&&contacts>=3)score+=3
          if(this.offensive?.point===goal.id&&d<160&&contacts>=3)
            score+=this.time>=this.offensive.eta?4.5:2.4
        }
      }
      if(score>best){ally=u;post=goal;best=score}
    }
    let relay:Crossing|undefined
    if(!explicit)for(const q of this.crossings){
      if(!this.bridges.ready(q,side,this.units))continue
      if(q.id===pointId){relay=q;break}
      let hostiles=0
      for(const u of this.units)if(u.side!==side&&alive(u)&&u.state!=='parked'&&distSq(q,u)<140**2)hostiles++
      const score=hostiles?3.7+.23*Math.min(hostiles,9):-2.5
      if(score>best){best=score;relay=q}
    }
    // A town can still be supplied after its last defender falls. If
    // nobody is in contact, compare all legal approaches, including empty
    // garrisons and the actual friendly side of a quiet transmitter.
    // Never reroute a player's choice or a standing operation.
    if(pointId===undefined&&best<0){
      const distance=(at:XYZ)=>{
        let d=Infinity
        for(const u of this.units)if(u.side!==side&&alive(u)&&u.state!=='parked')d=Math.min(d,distSq(at,u))
        return Math.sqrt(d)
      }
      const selected=relay?.stage[side]??ally??post
      let nearest=selected?distance(selected):Infinity
      if(nearest>175){
        const consider=(q:BattlePoint,road?:Crossing)=>{
          const d=distance(road?.stage[side]??q)
          // Small differences aren't worth leaving the nearby squad.
          if(d+28>=nearest)return
          nearest=d;post=q;relay=road;ally=undefined
        }
        for(const q of this.points)if(linked(q,side))consider(q)
        for(const q of this.crossings)if(this.bridges.ready(q,side,this.units))consider(q,q)
      }
    }
    if(relay)return {goal:relay,ally:undefined,explicit:undefined,relay}
    const goal=explicit??post
      ??this.points.find(p=>legal[p.id]&&border(p))??this.points[headquarters(side)]
    return {goal,ally,explicit,relay}
  }

  /** Recheck a foothold when leaving the map. A stale selection falls back
   * to the current front rather than opening a back door behind the enemy. */
  spawn(side:Side,pointId?:number):BattleSpawn{
    const {goal,ally,relay}=this.front(side,pointId)
    const assault=goal.owner!==side||!!relay
    const base=relay?.stage[side]??ally??goal
    const direction=ally||relay?bearing(goal,base):side==='human'?-Math.PI*.5:Math.PI*.5
    const point=relay?relay.source[side]:goal.id
    let spawn:BattleSpawn={x:base.x,y:base.y,z:base.z,heading:direction+Math.PI,point},grade=-Infinity
    let secure=false
    for(let i=0;i<36;i++){
      // Try near the squad first. If it is surrounded or deep on a flag,
      // search the perimeter, preferring its own side of the approach.
      if(i===16&&secure)break
      const p=i<16?this.land.stand(base,7+2.6*(i%5),direction+i*2.4,.65,0):
        this.land.stand(goal,goal.radius+9+(i%3)*7,direction+(i-16)*2.4,.65,0)
      if(!this.land.open(p.x,p.z,.63)||relay&&district(this.points,p).id!==point)continue
      let clear=85,space=8
      for(const a of this.units)if(alive(a)){
        const d=Math.sqrt(distSq(a,p))
        space=Math.min(space,d-(a.vehicle?4.7:1))
        if(a.side!==side&&a.state!=='parked')clear=Math.min(clear,d)
      }
      // A fresh deployment should still have an approach to play.
      // Prefer a clear shoulder just outside the active capture area,
      // with safety and the presence of allies taking precedence.
      const margin=Math.sqrt(distSq(p,goal))-goal.radius
      const approach=assault&&margin>4
      if(assault&&!approach)continue
      const safe=clear>=26&&space>.75
      const bonus=approach?(this.land.island.shoulder(p.x,p.z)>0?2.1:2)-Math.min(11,Math.max(0,margin-9)*.48):0
      // Leave space for a first step and a readable view of the street.
      // Keep safety and squad proximity ahead of visual preference.
      const confined=!this.land.open(p.x,p.z,1.15)?14:!this.land.open(p.x,p.z,1.9)?2.4:0
      let blocked=0
      const h=bearing(p,goal)
      for(let d=1.5;d<23;d+=1.25){
        if(!this.land.open(p.x+d*Math.sin(h),p.z-d*Math.cos(h),.49)){
          blocked=9-d*.25
          break
        }
      }
      const ranking=Math.min(space,3)*5+clear*.28-Math.sqrt(distSq(p,base))*(i<16?.1:.27)+bonus-confined-blocked
        -(safe?0:100)
      if(ranking>grade){
        secure=safe
        grade=ranking;spawn={...p,heading:bearing(p,goal),point}
      }
    }
    if(relay)spawn.crossing=relay.id
    return spawn
  }

  spawnVehicle(kind:VehicleKind,side:Side,pose:BattlePose):Actor{
    // Keep occupied seats and the original squad formations intact. At a
    // deployment cut, rotate old spare hulls out of a crowded motor pool.
    // A reused slot gets a fresh epoch, invalidating old hits and loadouts.
    const spare=this.units.slice(this.initialCount)
    const idle=spare.filter(a=>a.state==='parked').sort((a,b)=>a.moveAt-b.moveAt||a.epoch-b.epoch)
    const nearby=idle.filter(a=>distSq(pose,a)<120**2)
    const wrecks=spare.filter(a=>a.state==='dead').sort((a,b)=>a.died-b.died)
    let u=nearby.length>=4?nearby[0]:wrecks.find(a=>a.died<this.time-12)
    if(!u&&spare.length>=24)u=idle[0]??wrecks[0]
    if(u){u.kind=kind;u.side=side}
    else{u=member(this.units.length,kind,side,-1);this.units.push(u)}
    this.bring(u,pose)
    u.state='parked'
    return u
  }

  mount(uid:number){
    const u=this.units[uid]
    if(this.mounted||!u?.vehicle||!alive(u))return
    this.unload(u)
    u.squad=-1;u.state='mounted';u.target=nobody
    if(this.player)u.side=this.player.side
    this.mounted=u
    return u
  }

  private sync(u:Actor,p:BattlePlayer){
    u.x=p.x;u.y=p.y;u.z=p.z;u.heading=p.heading
    u.pitch=p.pitch??0;u.roll=p.roll??0
    u.vx=p.vx??0;u.vy=p.vy??0;u.vz=p.vz??0
    u.aimHeading=p.aimHeading??p.heading;u.aimPitch=p.aimPitch??0
    u.side=p.side;u.hp=clamp(p.hp,0,u.maxHp)
  }
  leave(player:BattlePlayer){
    const u=this.mounted
    if(!u)return
    this.sync(u,player)
    u.vx=u.vy=u.vz=u.pace=0
    u.moveAt=this.time;u.readAt=this.time+.4
    // A vacated seat is available to either side. An empty hull still
    // blocks bodies and shells, but has no crew to fire or hold ground.
    u.state=u.hp>0?'parked':'dead'
    if(u.hp<=0)u.died=this.time
    this.mounted=undefined
  }
  /** Fresh JSON data. Persist decisions and live shots, never past sounds,
   * callbacks, static scenery, or the player's separately owned profile. */
  snapshot():BattleSave{
    const shots:BattleSave['shots']=[]
    this.shots.forEach((round,slot)=>{if(round.live)shots.push({slot,round})})
    return structuredClone({version:1,cycle:this.cycle,fraction:this.fraction,serial:this.serial,
      supply:this.supply,sequence:this.sequence.seed,mounted:this.mounted?.id??-1,score:this.score,
      command:this.command,directive:this.directive,units:this.units,squads:this.squads,drops:this.drops,shots,
      crossings:this.bridges.snapshot(),nextAttack:this.nextAttack,offensive:this.offensive,lastPoint:this.lastPoint,
      nextResponse:this.nextResponse,nextRally:this.nextRally,nextColumn:this.nextColumn,heard:this.heard,
      // Scouts act on the squad's last report until the next order tick.
      // The transmitter itself may already have changed hands.
      rallies:Array.from(this.rallies,([squad,{x,y,z,contested}])=>({squad,site:{x,y,z},...(contested?{contested}:{})}))
        .filter(({squad})=>squad>=founders||squad===this.command?.squad&&this.command.road!==undefined),
      points:this.points.map(({owner,capture,contested,human,alien,changedAt})=>({owner,capture,contested,human,alien,changedAt}))})
  }
  restore(data:unknown){
    const old=(data as BattleSave)?.squads?.length
    if(old===founders||old===this.squads.length-extraPatrols*2){
      const size=old===founders?originalUnits:this.squads[old].members[0]
      if(!validRecord(data,this.points,this.squads.slice(0,old),this.units,size,this.shots))return false
      const fresh=new Battle(this.land.island,this.net,this.land.obstacles,this.seed)
      data=expand(data,fresh.snapshot(),size)
    }
    if(!validRecord(data,this.points,this.squads,this.units,this.initialCount,this.shots))return false
    const a=structuredClone(data)
    this.cycle=a.cycle;this.fraction=a.fraction;this.time=this.cycle*tick
    this.serial=a.serial;this.supply=a.supply;this.sequence.seed=a.sequence
    this.score.human=a.score.human;this.score.alien=a.score.alien;this.score.winner=a.score.winner
    this.score.limit=a.score.limit
    if(a.score.control)this.score.control=a.score.control
    else delete this.score.control
    this.command=a.command
    this.directive=a.directive
    this.nextAttack=a.nextAttack??this.time+20
    this.offensive=a.offensive
    this.lastPoint=a.lastPoint??-1
    this.nextResponse=a.nextResponse??this.time+3
    this.nextRally=a.nextRally??{human:0,alien:0}
    this.nextColumn=a.nextColumn??{human:0,alien:0}
    this.heard=a.heard
    this.rallies.clear()
    for(const {squad,site,contested=false} of a.rallies??[]){
      const g=this.squads[squad]
      const radius=this.formations[squad]?.wing==='reserve'||a.command?.squad===squad&&a.command.road!==undefined?35:45
      this.rallies.set(squad,{...site,owner:g.side,radius,contested})
    }
    a.points.forEach((p,i)=>{
      const post=this.points[i]
      post.owner=p.owner;post.capture=p.capture;post.contested=p.contested
      post.human=p.human;post.alien=p.alien;post.changedAt=p.changedAt??0
    })
    this.lines.refresh()
    this.bridges.restore(a.crossings??[],this.time)
    this.units.length=a.units.length
    a.units.forEach((u,i)=>{
      u.watch??=watch()
      if(this.units[i])Object.assign(this.units[i],u);else this.units[i]=u
    })
    a.squads.forEach((g,i)=>Object.assign(this.squads[i],g))
    this.drops.length=0;this.drops.push(...a.drops)
    for(const s of this.shots)s.live=false
    for(const {slot,round} of a.shots)Object.assign(this.shots[slot],round)
    this.events.length=0;this.mounted=this.units[a.mounted]
    this.player=undefined
    return true
  }
  update(dt:number,player:BattlePlayer){
    this.player=player
    // A redeployment binds a new team before the first live tick. Its
    // map and checkpoint must not inherit orders from the opposite side.
    if(this.command&&this.command.side!==player.side)this.command=undefined
    if(this.directive?.side!==player.side)this.directive=undefined
    const a=this.offensive
    if(a?.contributor&&a.contributor!==player.side){
      a.contributor=undefined;a.effort=0
    }
    if(this.mounted)this.sync(this.mounted,player)
    if(!(dt>0&&Number.isFinite(dt)))return
    this.fraction+=dt
    while(this.fraction+1e-10>=tick){
      this.fraction-=tick;this.cycle++;this.time=this.cycle*tick
      this.transit()
      this.grid.refresh(this.units)
      this.indexed=true
      this.stepUnits()
      this.advanceShots(tick)
      this.indexed=false
      if(this.cycle%15===0)this.hold(.25)
      if(this.cycle%30===0)this.assign()
    }
    if(Math.abs(this.fraction)<1e-10)this.fraction=0
    if(this.mounted)this.sync(this.mounted,player)
  }
}
