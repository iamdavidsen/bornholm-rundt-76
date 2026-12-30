import {distSq,nextRandom,type XYZ} from '../math'
import type {BattleContact,BattleEvent,BattleEventKind,BattleExtra,BattlePlayer,BattleShot,
  BattleUnit,Side,UnitKind} from './battleTypes'
import {alive,kit,mid,nozzle,vehicle} from './armature'
import {Sight} from './sight'
import {UnitGrid} from './unitGrid'
import {regular,type Opposition} from './opposition'

const past=-1e4
const small=new Set(['rifle','pulse','marksman','shotgun','pistol','hunter','drone'])
const position=(p:XYZ)=>({x:p.x,y:p.y,z:p.z})
export const nobody=-2

// Position last seen through this soldier's own sights. Members can
// relay this observation, never their target's subsequent movements.
export function watch(){
  return {x:0,y:0,z:0,pinned:0,masked:0,run:false}
}

/** Numeric decisions are kept with the actor so a suspended match can
 * resume an interrupted manoeuvre, reload or retreat. */
export function member(id:number,kind:UnitKind,side:Side,squad:number){
  const k=kit[kind]
  const body:BattleUnit={
    id,kind,side,squad,vehicle:vehicle(kind),epoch:0,hp:0,maxHp:k.hp,
    x:0,y:0,z:0,pitch:0,roll:0,heading:0,aimHeading:0,aimPitch:0,
    vx:0,vy:0,vz:0,gait:vehicle(kind)||kind==='drone'?0:(id*.381966%1)*2.2,crouch:0,born:past,died:past,hitAt:past,
    lastShot:past,reloadAt:past,reloadEnd:past,target:nobody,carrier:nobody,state:'dead'
  }
  return {...body,watch:watch(),ammo:k.magazine,nextShot:0,readAt:0,lastSeen:past,attacker:nobody,
    exposed:0,coverUntil:0,coverX:0,coverZ:0,toX:0,toZ:0,pace:0,stopAt:0,post:0,
    moveAt:0,blocked:0,routeS:0,wantDuck:0,seenEpoch:0,divertX:0,divertZ:0,divertUntil:0}
}
export type Actor=ReturnType<typeof member>
export interface Round extends BattleShot {expires:number}

/** The player, live battle and imported aircraft use the same hit events.
 * No object references escape an actor's life into a delayed shot. */
export class Combat {
  opposition:Opposition=regular
  time=0
  readonly units:Actor[]=[]
  readonly shots:Round[]=[]
  readonly events:BattleEvent[]=[]
  extra:BattleExtra[]=[]
  mounted?:Actor
  protected player?:BattlePlayer
  protected serial=0
  protected sequence={seed:0}
  protected random=()=>nextRandom(this.sequence)
  readonly sight:Sight
  protected readonly grid=new UnitGrid()
  protected indexed=false
  private readonly path:Actor[]=[]
  constructor(sight:Sight,seed:number){
    this.sight=sight
    this.sequence.seed=seed
    for(let i=0;i<384;i++){
      this.shots.push({id:0,live:false,kind:'rifle',side:'human',source:nobody,target:nobody,
        born:past,expires:0,origin:{x:0,y:0,z:0},x:0,y:0,z:0,vx:0,vy:0,vz:0})
    }
  }

  protected actor(id:number):BattleUnit|BattlePlayer|BattleExtra|undefined{
    return id===-1?this.player:id>=10000?this.extra.find(a=>a.id===id):this.units[id]
  }

  protected cue(kind:BattleEventKind,p:XYZ,side:Side,weapon='none',source=nobody,
      target=nobody,size=1,damage=0,point=-1,end?:XYZ){
    const e:BattleEvent={id:++this.serial,time:this.time,kind,side,weapon,source,target,point,
      damage,size,x:p.x,y:p.y,z:p.z}
    if(end)e.end=position(end)
    // Keep a rolling history long enough for an audio or display frame
    // with an upper bound even during the busiest multi-sector exchange.
    if(this.events.length>=384)this.events.splice(0,64)
    this.events.push(e)
    return e
  }
  emit(kind:'fire'|'reload',at:XYZ,weapon:string,end?:XYZ,size=1,source=-1){
    const side=this.actor(source)?.side??'human'
    this.cue(kind,at,side,weapon,source,nobody,size,0,-1,end)
    // A handheld beam ends at its first physical contact. Launch cues
    // for heavy rounds are only predictions and cannot suppress anyone.
    if(source===-1&&kind==='fire'&&end&&small.has(weapon))this.pass(this.units,side,at,end)
    if(source===-1&&this.mounted){
      if(kind==='fire')this.mounted.lastShot=this.time
      else{this.mounted.reloadAt=this.time;this.mounted.reloadEnd=this.time+size}
    }
  }

  /** Respond only to the part of a hostile round that actually flew
   * past the soldier. No shooter position or target id is inferred. */
  private pass(local:Actor[],side:Side,at:XYZ,end:XYZ){
    const dx=end.x-at.x,dz=end.z-at.z,dy=end.y-at.y
    const d=dx*dx+dy*dy+dz*dz
    if(d<1e-6)return
    const rx=Math.abs(dx)+2.4,rz=Math.abs(dz)+2.4
    for(const a of local){
      if(a.side===side||a.vehicle||Math.abs(a.x-at.x)>rx||Math.abs(a.z-at.z)>rz||
          a.watch.pinned>this.time+.68||!alive(a))continue
      const x=a.x-at.x,y=mid(a)-at.y,z=a.z-at.z
      const t=(dx*x+dy*y+dz*z)/d
      if(t<0||t>1)continue
      const near=(x-dx*t)**2+(z-dz*t)**2+1.6*(y-dy*t)**2
      if(near>2.25**2)continue
      if(a.watch.pinned<=this.time){
        a.readAt=Math.min(a.readAt,this.time+.11)
        a.nextShot=Math.max(a.nextShot,this.time+.13)
      }
      a.watch.pinned=Math.round((this.time+1.26-near*.095)*10)/10
    }
  }

  trace(from:XYZ,to:XYZ,source=-1){
    return this.sight.trace(from,to,source,this.actor(source)?.side,this.units,this.player,this.extra)
  }
  /** Solid hulls provide cover even when empty. A passing soldier can
   * stop a round but does not hide a squad or absorb the whole blast. */
  protected clearLine(from:XYZ,to:XYZ,source:number,target:number){
    const hit=this.sight.trace(from,to,source,undefined,this.indexed?this.grid.hulls:this.units,this.player,this.extra,true)
    return !hit||hit.target===target
  }
  protected onDeath(_u:Actor){}
  protected onStrike(_at:XYZ,_damage:number){}

  /** Central ownership check for direct damage and all splash contacts. */
  private damage(id:number,power:number,weapon:string,source:number,side:Side,at?:XYZ){
    const a=this.actor(id)
    if(!a||side===a.side||!(power>0&&Number.isFinite(power)))return 0
    const location=at??a
    if('hit' in a){
      if(a.radius<=0)return 0
      if(source<10000&&small.has(weapon)){
        // Player rifles hit instantly. Account for the heavier Guard hull
        // so either side can cripple a fighter with one perfect magazine.
        if(source===-1&&a.airborne&&!a.transport)power*=a.side==='human' ? .27 : .19
        else power*=.39
      }
      const killed=a.hit(power,this.actor(source),source)
      if(source===-1)this.onStrike(location,power)
      this.cue('hit',location,side,weapon,source,id,1,power)
      if(killed)this.cue('kill',location,side,weapon,source,id,4.6,power)
      return power
    }
    const unit=id>=0?this.units[id]:undefined
    if(!unit&&this.player?.invulnerable||a.hp<=0||unit&&!alive(unit))return 0
    const machine=unit?.vehicle??(this.player?.ride!==undefined&&this.player.ride!=='foot')
    // Keep rifle fire useful against heavy units while leaving room for
    // an infantry player to escape the first vehicle blast.
    if(machine&&source<10000&&small.has(weapon))power*=!unit&&this.player?.ride==='car'?.19:.39
    if(!unit&&!machine&&source>=0&&source<10000)power*=this.units[source].vehicle?.54:.78
    const damage=Math.min(a.hp,power)
    a.hp-=damage
    if(unit){
      unit.hitAt=this.time
      unit.attacker=source
      unit.readAt=Math.min(unit.readAt,this.time+.11)
    }
    if(source===-1)this.onStrike(location,damage)
    this.cue('hit',location,side,weapon,source,id,machine?1.9:1,damage)
    if(a.hp<=0){
      this.cue('kill',a,side,weapon,source,id,machine?4.6:1,damage)
      if(machine)this.cue('explosion',a,side,weapon,source,id,5.4)
      if(unit){
        unit.died=this.time;unit.state='dead'
        unit.vx=unit.vy=unit.vz=unit.pace=0
        unit.target=nobody
        this.onDeath(unit)
      }
    }
    return damage
  }

  hit(id:number,power:number,weapon:string,source=-1){
    return this.damage(id,power,weapon,source,this.actor(source)?.side??'human')
  }
  private contact(c:BattleContact,damage:number,weapon:string,source:number,side:Side){
    const actor=this.actor(c.target)
    if(c.target!==nobody&&(!actor||('epoch' in actor?actor.epoch??0:0)!==c.epoch))return 0
    this.cue('impact',c,side,weapon,source,c.target,c.head?1.25:1).material=c.material
    // A shell at a blind corner should still leave a full-health infantry
    // player a chance to move. Match the Manta's critical hit (~77 HP).
    const cannon=c.target===-1&&source>=0&&this.units[source]?.kind==='tank'
    return this.damage(c.target,damage*(c.head?cannon?1.25:1.9:1),weapon,source,side,c)
  }
  impact(c:BattleContact,power:number,weapon:string,source=-1){
    return this.contact(c,power,weapon,source,this.actor(source)?.side??'human')
  }
  private burst(at:XYZ,radius:number,damage:number,weapon:string,source:number,side:Side,skip:number){
    if(!(radius>0&&damage>0))return
    this.cue('explosion',at,side,weapon,source,skip,radius)
    // Start just off the struck surface, towards the source. A wall that
    // stops the first hit must shelter anyone behind it from the burst too.
    const emitter=this.actor(source)
    const f=emitter?.x??at.x,g=emitter?.z??at.z
    const n=.06/Math.max(.06,Math.hypot(f-at.x,g-at.z))
    const origin={x:at.x+(f-at.x)*n,y:at.y+.12,z:at.z+(g-at.z)*n}
    const touch=(a:BattleUnit|BattlePlayer|BattleExtra,id:number)=>{
      if(id===skip||a.side===side||distSq(at,a)>(radius+5)**2)return
      const center={x:a.x,y:'hit' in a?a.y:mid(a),z:a.z}
      const extent='hit' in a?a.radius:'kind' in a?kit[a.kind].radius:.33
      const d=Math.hypot(center.x-at.x,center.y-at.y,center.z-at.z)-extent
      if(d<radius&&this.clearLine(origin,center,source,id))
        this.damage(id,damage*(1-.82*Math.max(0,d)/radius),weapon,source,side,center)
    }
    if(this.player&&this.player.hp>0)touch(this.player,-1)
    for(const a of this.units)if(alive(a))touch(a,a.id)
    for(const a of this.extra)touch(a,a.id)
  }
  blast(at:XYZ,radius:number,power:number,weapon:string,source=-1,exclude=nobody){
    this.burst(at,radius,power,weapon,source,this.actor(source)?.side??'human',exclude)
  }

  protected fire(u:Actor,aim:XYZ){
    if(u.nextShot>this.time||u.reloadEnd>this.time)return
    const k=kit[u.kind]
    if(u.vehicle&&distSq(u,aim)<(k.nose+.65)**2&&aim.y<u.y+k.up+1)return
    if(u.ammo===0){
      u.ammo=k.magazine;u.reloadAt=this.time;u.reloadEnd=this.time+k.reload
      this.cue('reload',u,u.side,u.kind,u.id,nobody,k.reload)
      return
    }
    const shot=this.shots.find(s=>!s.live)
    if(!shot)return
    const from=nozzle(u,u.ammo,shot.origin)
    // A long muzzle can reach through a hull. A player can also get
    // behind cover between perception updates and the next burst.
    const base={x:u.x,y:u.y+k.up-u.crouch*k.duck,z:u.z}
    const p=this.player
    if(!this.clearLine(base,from,u.id,u.target)){
      u.nextShot=this.time+.21;u.readAt=this.time;return
    }
    // Let a crossing ally clear the muzzle. If the firing lane remains
    // blocked, the covering element makes a short step to one side.
    // Never use a stale sighting to shoot through the far side of a wall.
    const target=this.actor(u.target)
    if(target&&!('hit' in target)){
      const local=this.indexed?this.grid.near(u.x,u.z,Math.sqrt(distSq(u,target)),this.path):this.units
      const stop=this.sight.trace(base,{x:target.x,y:mid(target),z:target.z},u.id,u.side,local,p,this.extra)
      // Scenery, empty hulls and parked aircraft still shield the target
      // even when the owner of the obstacle is on the other side.
      if(stop&&(stop.friendly||stop.target!==u.target&&
          (stop.target===nobody||stop.target>=10000||this.units[stop.target]?.vehicle))){
        if(stop.friendly&&!u.vehicle){
          u.watch.masked=Math.round((this.time+.83)*10)/10
          if(!u.watch.run)u.stopAt=0
        }
        u.nextShot=this.time+.21;u.readAt=this.time;return
      }
    }
    const dx=aim.x-from.x,dy=aim.y-from.y,dz=aim.z-from.z
    const distance=Math.max(1,Math.sqrt(dx*dx+dy*dy+dz*dz))
    const transit=u.target===-1&&p?.ride==='car'?Math.min(1,Math.hypot(p.vx??0,p.vz??0)/32):0
    const dispersion=u.target===-1?this.opposition.spread:1
    const shaken=u.watch.pinned>this.time?1.26:1
    const spread=k.spread*Math.min(128,distance)*(u.crouch>.55?.77:1)*dispersion*shaken+transit*(u.vehicle?2.25:4.7)
    const off=(this.random()+this.random()-1)*spread*2.15
    const x=dx+Math.cos(u.aimHeading)*off,z=dz+Math.sin(u.aimHeading)*off
    const y=dy+(this.random()+this.random()-1)*spread*1.52
    const boost=k.speed/Math.max(.1,Math.sqrt(x*x+y*y+z*z))
    const e=this.cue('fire',from,u.side,u.kind,u.id,u.target,u.vehicle?2.1:1,0,-1,
      {x:from.x+x,y:from.y+y,z:from.z+z})
    shot.id=e.id;shot.live=true;shot.source=u.id;shot.kind=u.kind;shot.side=u.side
    shot.vx=x*boost;shot.vy=y*boost;shot.vz=z*boost
    shot.x=from.x;shot.y=from.y;shot.z=from.z
    shot.target=u.target;shot.born=this.time
    shot.expires=this.time+(u.kind==='aa'?590:k.range*1.48)/k.speed
    u.lastShot=this.time;u.ammo--
    const pause=k.magazine>=12&&u.ammo%4===0?.34+this.random()*.42:0
    u.nextShot=this.time+k.interval+pause
  }

  protected advanceShots(dt:number){
    const dest={x:0,y:0,z:0}
    for(const s of this.shots){
      if(!s.live)continue
      if(s.expires<this.time){s.live=false;continue}
      dest.x=s.x+s.vx*dt;dest.y=s.y+s.vy*dt;dest.z=s.z+s.vz*dt
      // A 60 Hz round moves at most five metres per step. Include the
      // hull extent and dismount radius in addition to the tick margin.
      const local=this.indexed?this.grid.near(s.x,s.z,23,this.path):this.units
      const contact=this.sight.trace(s,dest,s.source,s.side,local,this.player,this.extra)
      this.pass(local,s.side,s,contact??dest)
      if(!contact){s.x=dest.x;s.y=dest.y;s.z=dest.z;continue}
      s.x=contact.x;s.y=contact.y;s.z=contact.z;s.live=false
      const k=kit[s.kind]
      this.contact(contact,k.power,s.kind,s.source,s.side)
      if(k.area)this.burst(contact,k.area,k.power*.8,s.kind,s.source,s.side,contact.target)
    }
  }
}
