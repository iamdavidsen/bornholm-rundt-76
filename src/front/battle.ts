import {clamp,distSq,mix,type XYZ} from '../math'
import {airfield} from '../world/airfield'
import {project} from '../race/line'
import {carrier,deckHeight} from '../world/flotilla'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {Offensive,BattleCommand,BattlePlayer,BattlePoint,BattlePose,BattleScore,BattleSpawn,BattleView,Side,UnitKind,VehicleKind} from './battleTypes'
import {alive,enemy,kit,sign} from './armature'
import {member,nobody,type Actor} from './combat'
import {bearing,occupied,type Group} from './movement'
import {home} from './sectors'
import {Tactics} from './tactics'
import {columns,founders,extraPatrols,originalUnits,type Column} from './columns'
import {rendezvous,response,type Intercept} from './reaction'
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
  human:[[4,5,74],[3,7,81],[2,6,65],[4,6],[0,5],[3,7],[4,5],[2,6],[3,7],[5,9]],
  hammershus:[[3,7,81],[0,5,88],[2,6,65],[4,6],[3,7],[4,5],[4,5],[2,6],[3,7],[5,9]],
  alien:[[8,5,68],[9,6,86],[11,7,62],[9,5],[10,6],[12,7],[8,5],[9,6],[11,7],[6,4]]
}

/** One persistent ground theatre. All movement, reinforcement, ownership
 * and scores advance on this clock, including fronts beyond draw distance. */
export class Battle extends Tactics implements BattleView {
  readonly drops:Transfer[]=[]
  readonly score:BattleScore={human:0,alien:0,limit:4500}
  private fraction=0
  private cycle=0
  private supply=0
  private nextResponse=3
  private nextRally={human:0,alien:0}
  private readonly formations:Column[]=[]
  private readonly reserves:Group[]=[]
  private readonly relief:Group[]=[]
  private nextAttack=20
  private lastPoint=-1
  offensive?:Offensive
  private readonly initialCount:number
  command?:BattleCommand

  constructor(island:Island,private readonly net:Network,obstacles:Obstacles,private readonly seed=76){
    super(island,net,obstacles,seed)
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
    // Give each team a second column twenty seconds out at cruise speed.
    // Turns, traffic and contact still determine its actual arrival.
    const distance=approach??(wave<0?0:wave<6?20*kit[roster[0]].pace:wave<9?1170:560)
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
    const anchor=sweep??drop??plan?.anchor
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
    let guard=0,choir=0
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
      const old=p.owner
      const diff=humans-aliens
      const gain=Math.abs(diff)<.03?0:Math.sign(diff)*(.057+.031*Math.min(4,Math.abs(diff)))
      const empty=!p.human&&!p.alien
      const defend=old==='neutral'?0:sign(old)
      const rate=empty?clamp(defend-p.capture,-.042,.042):gain*(p.contested?.61:1)
      p.capture=clamp(p.capture+rate*dt,-1,1)
      if(p.capture>=1)p.owner='human'
      else if(p.capture<=-1)p.owner='alien'
      else if(defend*p.capture<=0)p.owner='neutral'
      if(old!==p.owner){
        const side=rate>0?'human':'alien',source=present&&a.side===side?-1:nobody
        this.cue(p.owner==='neutral'?'neutral':'capture',p,side,'none',source,nobody,1,0,p.id)
      }
      if(p.owner==='human')guard++
      else if(p.owner==='alien')choir++
    }
    if(dt>0)this.advanceFront(dt)
    const s=this.score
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
      this.cue('victory',this.player??this.points[6],s.winner)
    }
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
      if(now<a.eta)return
      const q=this.points[a.point]
      if(a.supportAt!==undefined&&now>=a.supportAt)this.supportWave(a,q)
      a.held=q.owner===a.side?a.held+dt:0
      // A capture on the horn deserves the remaining part of its hold.
      // Losing the flag ends overtime immediately. Neutral is a draw.
      if(a.held<4&&(now<a.until||a.held>0&&now<a.until+4))return
      const result=a.held>=4?'breakthrough':q.owner===enemy(a.side)?'defence':'stalemate'
      const victor=result==='defence'?enemy(a.side):a.side
      const helped=result!=='stalemate'&&p?.side===victor&&a.contributor===victor&&a.effort===1
      this.cue(result,q,victor,'none',helped?-1:nobody,nobody,1,0,q.id)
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
    const plan=counterattack(this.land,this.relief,p,now,this.lastPoint,this.random)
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
      const base=portal?this.points[post.z<5600?10:11]:deck?carrier:airfield.pad
      const h=bearing(destination,base)
      // The visible leg is flown by a patrol already circling the front.
      const origin={x:d.x+Math.sin(h)*1370,y:destination.y+172,z:d.z-Math.cos(h)*1370}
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

  /** Prefer an under-supported objective one hop from friendly supply.
   * A defended sector can call reinforcements instead of losing every
   * column to an uncontested opposite shore. No use of the score gap. */
  private objective(g:Group,origin?:number){
    const side=g.side,other=enemy(side)
    let best=-Infinity,from=origin??home(side)[g.id%5],point=from
    for(const a of this.points){
      if(origin!==undefined?origin!==a.id:a.owner!==side)continue
      for(const id of a.links){
        const b=this.points[id],held=b.owner===side
        const danger=b[other]>0
        if(held&&!danger&&!b.links.some(i=>this.points[i].owner!==side))continue
        let inbound=0
        for(const v of this.squads){
          if(v===g||v.side!==side||v.point!==id||!v.alive&&v.order!=='reserve')continue
          const wing=this.formations[v.id]?.wing
          if(wing!=='road'&&wing!=='reserve')inbound++
        }
        const length=this.land.path(a.id,id).at(-1)!.s
        const priority=(held?0:b.owner==='neutral'?3.2:2.55)+(danger&&held?3.8:0)+
          Math.min(1.3,b[other]*.27)-inbound*1.35-length*.00035+this.random()*.82
        if(priority>best){best=priority;from=a.id;point=id}
      }
    }
    if(point===from&&origin===undefined){
      const homeSector=this.points.find(b=>b.owner===side)
      if(homeSector)from=point=homeSector.id
      else point=this.points[from].links[0]
    }
    return {from,point,priority:best}
  }

  private send(g:Group){
    const plan=this.formations[g.id]
    const patrol=plan?.wing==='road'
    let {from,point}=patrol?plan:this.objective(g)
    if(!patrol&&(!g.mobile||from===point)){
      const safe=this.points.filter(p=>p.owner===g.side)
      let best=-Infinity
      for(const p of safe){
        const strength=p[enemy(g.side)]-p[g.side]+this.random()+p.links.filter(n=>this.points[n].owner!==g.side).length
        if(strength>best){best=strength;from=point=p.id}
      }
    }
    g.previous=-1;g.from=from;g.point=point;g.order='reserve';g.readyAt=Number.MAX_SAFE_INTEGER
    const p=this.points[point]
    const road=from!==point?this.land.path(from,point):undefined
    const remaining=!road?0:patrol?Math.min(road.at(-1)!.s-18,plan.distance+16+this.random()*54):
      Math.min(road.at(-1)!.s*.76,plan?128+this.random()*104:430+this.random()*480)
    const s=road?road.at(-1)!.s-remaining:0
    const location=road?this.land.lane(road,s,'tank'):p
    const destination={x:location.x,y:this.land.island.height(location.x,location.z),z:location.z}
    const portal=g.side==='alien'
    const ship=!portal&&(p.z<4500||this.points[3].owner!=='human')
    const source=portal?this.points[p.z<5600?10:11]:ship?carrier:airfield.pad
    const origin={x:source.x,z:source.z,y:portal?168:ship?deckHeight:10}
    const heading=bearing(origin,destination)
    const duration=4.8+Math.sqrt(distSq(origin,destination))/(plan?245:160)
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
      if(this.time>=d.eta){
        this.drops.splice(i,1)
        this.deploy(g,d.remaining,this.formations[g.id]?.wing==='reserve'?d.destination:undefined,d.sweep)
        continue
      }
      const t=(this.time-d.born)/(d.eta-d.born)
      d.x=mix(d.origin.x,d.destination.x,t);d.z=mix(d.origin.z,d.destination.z,t)
      d.y=mix(d.origin.y,d.destination.y,t)+Math.sin(Math.PI*t)*175
    }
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
      u.routeS=project(line,u.x,u.z,0,reverse?Infinity:u.vehicle?180:520).s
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

  get backup(){
    const p=this.player
    if(!p||p.hp<=0||p.ride!=='foot'||p.airborne||this.squadLift||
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
    if(!p||p.hp<=0||pointId!==undefined&&!this.points[pointId])return
    let best=Infinity,unit:Actor|undefined
    for(const a of this.units){
      if(a.squad<0||!alive(a)||a.side!==p.side)continue
      const d=distSq(p,a)
      if(d<best){best=d;unit=a}
    }
    // Regrouping with a patrol several towns away would outlast the
    // order. If isolated on land, meet a real inbound squad or request
    // one available reserve flight. The landing is fixed once committed.
    if(pointId===undefined&&p.ride==='foot'&&!p.airborne&&best>105**2&&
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
    if(!unit||pointId===undefined&&p.ride==='foot'&&!p.airborne&&best>145**2)return
    const squad=this.squads[unit.squad]
    const point=pointId===undefined?undefined:this.points[pointId]
    // A foot patrol can spend longer crossing one winding road than an
    // armoured column spends crossing half the island. Base the order on
    // road distance and the squad's actual transport, not straight-line range.
    let seconds=45
    if(point){
      const transport=this.units[squad.transport]
      const riding=transport?.squad===squad.id&&transport.hp>0
      const start=unit
      const distanceFrom=(id:number)=>Math.sqrt(distSq(start,this.points[id]))+
        this.land.towards(id,point.id).distance
      const route=Math.min(distanceFrom(squad.from),distanceFrom(squad.point))
      seconds=86+route/(riding?11:3.85)
    }
    this.command={squad:squad.id,point:point?.id??-1,side:p.side,until:this.time+seconds,
      mode:!point?'assist':point.owner===p.side?'guard':'advance'}
    this.direct(squad,this.command)
    return squad
  }

  private direct(g:Group,q:BattleCommand){
    const p=this.player
    this.rallies.delete(g.id)
    let waypoint=q.point
    const vehicle=this.units[g.transport]
    const anchor=vehicle&&vehicle.squad===g.id&&vehicle.hp>0?vehicle:g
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
        this.dispatch(g,this.land.towards(g.point,waypoint).next)
      }else if(g.boardAt<=this.time){
        const via=this.land.towards(g.point,waypoint).distance
        const direct=this.land.towards(g.from,waypoint).distance
        const road=this.land.path(g.from,g.point)
        const s=project(road,anchor.x,anchor.z,0,Infinity).s
        if(s+direct+30<road.at(-1)!.s-s+via)this.dispatch(g,g.from,true)
      }
    }
    if(q.point>=0){
      q.mode=this.points[q.point].owner===q.side?'guard':'advance'
      if(q.point===goal.id&&here)q.until=Math.min(q.until,this.time+75)
    }
    g.order=q.mode
  }

  private assign(){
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
      if(this.rallies.has(g.id)){g.order='patrol';continue}
      const goal=this.points[g.point]
      const present=distSq(g,goal)<(goal.radius+20)**2
      if(!present||goal.owner!==g.side||goal[enemy(g.side)]){
        g.arrived=0;g.order='advance'
        continue
      }
      if(!g.arrived)g.arrived=this.time
      g.order=g.mobile?'patrol':'guard'
      const vehicle=this.units[g.transport]
      if(escort===g||!g.mobile||!this.formations[g.id]&&(!vehicle||vehicle.hp<=0||vehicle.squad!==g.id)||g.reconsider>this.time||
          this.time-g.arrived<11||g.escort)continue
      g.reconsider=this.time+13+this.random()*11
      const destination=this.objective(g,g.point)
      if(destination.point===g.point||destination.priority<-.72)continue
      this.dispatch(g,destination.point)
    }
    if(escort){escort.escort=true;escort.order='assist'}
    if(p&&p.hp>0&&p.ride&&!p.airborne&&p.ride!=='jet'&&p.ride!=='fighter'&&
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
          p&&distSq(p,g)<780**2||this.points.some(q=>(q.contested||q.id===this.offensive?.point)&&distSq(q,g)<165**2))continue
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
    const jobs=response(this.land,this.net,p,this.units,this.drops,this.time,this.random,apron)
    if(!jobs)return
    let dispatched=false
    for(const job of jobs){
      if(stand&&job.side!==p.side&&distSq(stand,job.destination)<152**2)continue
      if(this.airPatrol(job))dispatched=true
    }
    if(dispatched){
      const pace=Math.hypot(p.vx??0,p.vz??0)
      this.nextResponse=this.time+(pace>10?8.5+this.random()*3:21+this.random()*9)
    }
  }

  private airPatrol({side,destination,approach,seconds,sweep}:Intercept){
    const g=this.reserves.find(q=>q.side===side&&!q.alive&&q.readyAt<=this.time)
    if(!g)return
    let nearest=this.points[0]
    for(const q of this.points)if(distSq(q,destination)<distSq(nearest,destination))nearest=q
    g.previous=-1;g.from=g.point=nearest.id;g.order='reserve';g.readyAt=Number.MAX_SAFE_INTEGER
    const origin={x:destination.x-Math.sin(approach)*1030,z:destination.z+Math.cos(approach)*1030,
      y:destination.y+172}
    this.drops.push({...origin,id:++this.supply,squad:g.id,side,origin,destination,heading:approach,
      remaining:0,sweep,from:side==='alien'?'portal':destination.z<4500?'deck':'ronne',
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

  /** A guard post stays available even if its defenders have fallen.
   * For an assault we need live boots or a crew assigned to this point. */
  canSpawn(side:Side,pointId:number){
    const p=this.points[pointId]
    return !!p&&(p.owner===side||this.units.some(u=>this.onPoint(side,u,p)))
  }

  /** The deployment panel and the live insertion use one decision. */
  front(side:Side,pointId?:number){
    const wanted=pointId===undefined?undefined:this.points[pointId]
    const explicit=wanted&&this.canSpawn(side,wanted.id)?wanted:undefined
    let best=-Infinity,ally:Actor|undefined
    for(const u of this.units){
      if(!alive(u)||u.side!==side||u.state==='parked'||u.squad<0)continue
      const g=this.squads[u.squad],goal=this.points[g.point]
      if(explicit&&(explicit.owner===side?distSq(explicit,u)>explicit.radius**2:!this.onPoint(side,u,explicit)))continue
      let hostile=Infinity,contacts=0,close=0,firing=0
      for(const other of this.units)if(other.side!==side&&alive(other)&&other.state!=='parked'){
        const sq=distSq(u,other)
        if(sq<164**2)contacts++
        if(sq<122**2){close++;if(this.time-other.lastShot<4)firing++}
        hostile=Math.min(hostile,sq)
      }
      const range=Math.min(10000,Math.sqrt(hostile)),d=Math.sqrt(distSq(u,goal))
      let score=(range>36&&range<160?4:range<25?-5:0)-Math.abs(range-92)*.004+
        (goal.owner!==side?1:0)+(goal.id===6?.18:0)-d*.006
      if(!explicit){
        // The fresh island has no firing history. Later deployments
        // favour a live exchange over a column still marching to town.
        // Wait for real contact before prioritising a declared offensive.
        if(!this.time)score+=Math.min(10,contacts)*.08
        else{
          score+=Math.min(11,close)*.18+Math.min(7,firing)*.28+
            (this.time-u.lastShot<4?.65:0)+(goal.contested?.54:0)-
            (goal.owner!==side&&d>goal.radius+42?1.2:0)-(range>115?2:0)
          if(this.offensive?.point===goal.id&&d<160&&contacts>=3)
            score+=this.time>=this.offensive.eta?4.5:2.4
        }
      }
      if(score>best){ally=u;best=score}
    }
    const goal=explicit??(ally?this.points[this.squads[ally.squad].point]:this.points.find(p=>p.owner===side))
      ??this.points[side==='human'?3:10]
    return {goal,ally,explicit}
  }

  /** Recheck a foothold when leaving the map. A stale selection falls back
   * to the current front rather than opening a back door behind the enemy. */
  spawn(side:Side,pointId?:number):BattleSpawn{
    const {goal,explicit,ally}=this.front(side,pointId)
    const assault=goal.owner!==side&&(!!explicit||!ally)
    const base=ally??goal
    const direction=ally?bearing(goal,ally):side==='human'?-Math.PI*.5:Math.PI*.5
    let spawn={x:base.x,y:base.y,z:base.z,heading:direction+Math.PI,point:goal.id},grade=-Infinity
    let secure=false
    for(let i=0;i<36;i++){
      // Try near the squad first. If it is surrounded or deep on a flag,
      // search the perimeter, preferring its own side of the approach.
      if(i===16&&secure)break
      const p=i<16?this.land.stand(base,7+2.6*(i%5),direction+i*2.4,.65,0):
        this.land.stand(goal,goal.radius+9+(i%3)*7,direction+(i-16)*2.4,.65,0)
      if(!this.land.open(p.x,p.z,.63))continue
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
      const approach=goal.owner!==side&&margin>4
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
        -(safe?0:100)-(assault&&!approach?60:0)
      if(ranking>grade){
        secure=safe&&(!assault||approach)
        grade=ranking;spawn={...p,heading:bearing(p,goal),point:goal.id}
      }
    }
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
      command:this.command,units:this.units,squads:this.squads,drops:this.drops,shots,
      nextAttack:this.nextAttack,offensive:this.offensive,lastPoint:this.lastPoint,
      nextResponse:this.nextResponse,nextRally:this.nextRally,heard:this.heard,
      rallies:Array.from(this.rallies,([squad,{x,y,z}])=>({squad,site:{x,y,z}})),
      points:this.points.map(({owner,capture,contested,human,alien})=>({owner,capture,contested,human,alien}))})
  }
  restore(data:unknown){
    const old=(data as BattleSave)?.squads?.length
    if(old===founders||old===this.squads.length-extraPatrols*2){
      const size=old===founders?originalUnits:this.squads[old].members[0]
      if(!validRecord(data,this.points,this.squads.slice(0,old),this.units,size,this.shots,this.score))return false
      const fresh=new Battle(this.land.island,this.net,this.land.obstacles,this.seed)
      data=expand(data,fresh.snapshot(),size)
    }
    if(!validRecord(data,this.points,this.squads,this.units,this.initialCount,this.shots,this.score))return false
    const a=structuredClone(data)
    this.cycle=a.cycle;this.fraction=a.fraction;this.time=this.cycle*tick
    this.serial=a.serial;this.supply=a.supply;this.sequence.seed=a.sequence
    this.score.human=a.score.human;this.score.alien=a.score.alien;this.score.winner=a.score.winner
    this.command=a.command
    this.nextAttack=a.nextAttack??this.time+20
    this.offensive=a.offensive
    this.lastPoint=a.lastPoint??-1
    this.nextResponse=a.nextResponse??this.time+3
    this.nextRally=a.nextRally??{human:0,alien:0}
    this.heard=a.heard
    this.rallies.clear()
    for(const {squad,site} of a.rallies??[]){
      const g=this.squads[squad]
      const radius=this.formations[squad].wing==='reserve'?35:45
      this.rallies.set(squad,{...site,owner:g.side,radius,contested:false})
    }
    a.points.forEach((p,i)=>{
      const post=this.points[i]
      post.owner=p.owner;post.capture=p.capture;post.contested=p.contested
      post.human=p.human;post.alien=p.alien
    })
    this.units.length=a.units.length
    a.units.forEach((u,i)=>{if(this.units[i])Object.assign(this.units[i],u);else this.units[i]=u})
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
