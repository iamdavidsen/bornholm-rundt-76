import {angle,clamp,damp,ease,mix,mod,random,sat,TAU,type XYZ} from '../math'
import type {BattleView,Side} from './battleTypes'
import type {CombatAction} from './combatAudio'
import type {Operator} from './operator'
import {along,armour,floorRig,flying,look,step,toward,type Kit,type Orders} from './sides'
import {Ballistics,intercept,shells,target,type Round,type SmallArm,type Weapon} from './ballistics'
import {KickAxis,tube} from './handling'

export const loadouts:Record<Side,Record<Kit,{role:string,gear:string,weapon:SmallArm}>>={
  human:{
    line:{role:'Ranger',gear:'Automatic rifle',weapon:'rifle'},
    breach:{role:'Breaker',gear:'Pump shotgun',weapon:'shotgun'},
    recon:{role:'Lookout',gear:'Scoped rifle',weapon:'marksman'}
  },
  alien:{
    line:{role:'Chorus',gear:'Pulse carbine',weapon:'pulse'},
    breach:{role:'Shatter',gear:'Shard thrower',weapon:'shotgun'},
    recon:{role:'Watcher',gear:'Focusing lance',weapon:'marksman'}
  }
}
export const kits:Kit[]=['line','breach','recon']
const human:Record<Weapon,string>={
  rifle:'Vang A4',pulse:'Chime',shotgun:'Fjord 8',marksman:'Sølv 73',pistol:'Kyst P9',
  launcher:'Skjold',grenade:'Frag',cannon:'Vagt siege',plasma:'Manta arc',flak:'Lyn twin',
  vulcan:'Mako rotary',missile:'Gale'
}
const alien:Record<Weapon,string>={...human,pulse:'Resonance',shotgun:'Splinter',marksman:'Lumen',
  pistol:'Whisper',launcher:'Sundering',grenade:'Echo',vulcan:'Vesper pulse',missile:'Seeker'}
export const arms={human,alien}
type Handheld=SmallArm|'launcher'
interface Profile {
  /** Cycle, draw and shoulder in seconds. Spread and recoil in radians. */
  clip:number;stock:number;load:number;cycle:number;auto:boolean
  hip:number;aimed:number;power:number;recoil:number;fade:number;reach:number
  draw:number;shoulder:number;returnRate:number
  tube?:boolean
  /** A shouldered scatter weapon concentrates its pattern over a longer distance. */
  aimedFade?:number
  aimedStride?:number
}
export const profiles:Record<Handheld,Profile>={
  rifle:{clip:30,stock:150,load:1.67,cycle:60/660,auto:true,hip:.0114,aimed:.00112,power:28,recoil:.0128,fade:73,reach:430,
    draw:.217,shoulder:.164,returnRate:31},
  pulse:{clip:36,stock:144,load:1.55,cycle:.077,auto:true,hip:.0121,aimed:.00133,power:24,recoil:.0098,fade:61,reach:390,
    draw:.196,shoulder:.144,returnRate:35},
  shotgun:{clip:8,stock:40,load:tube.duration(8),cycle:.591,auto:true,hip:.059,aimed:.015,power:21,recoil:.058,fade:16,aimedFade:41,reach:95,
    draw:.231,shoulder:.163,returnRate:17,tube:true,aimedStride:.34},
  marksman:{clip:9,stock:54,load:2.03,cycle:.39,auto:false,hip:.019,aimed:.00029,power:86,recoil:.042,fade:205,reach:712,
    draw:.264,shoulder:.226,returnRate:22},
  pistol:{clip:14,stock:Infinity,load:1.16,cycle:.159,auto:false,hip:.0108,aimed:.0024,power:35,recoil:.0205,fade:49,reach:285,
    draw:.148,shoulder:.107,returnRate:27},
  launcher:{clip:1,stock:3,load:2.15,cycle:.76,auto:false,hip:.005,aimed:.0004,power:1,recoil:.058,fade:100,reach:610,
    draw:.401,shoulder:.21,returnRate:17}
}
// The Choir sends lighter volleys in quicker succession, with less muzzle rise.
const splinter:Profile={...profiles.shotgun,clip:10,stock:50,load:1.92,cycle:.467,aimed:.0145,power:17,recoil:.046,aimedFade:43,
  tube:false,draw:.21,shoulder:.154,returnRate:20}
const lumen:Profile={...profiles.marksman,clip:11,stock:55,load:1.83,cycle:.317,fade:168,power:82,recoil:.032,
  shoulder:.193,returnRate:25}
const whisper:Profile={...profiles.pistol,clip:18,load:1.049,cycle:.126,hip:.0116,aimed:.0028,power:27,recoil:.0155,
  shoulder:.1,returnRate:32}
const choir:Partial<Record<Handheld,Profile>>={shotgun:splinter,marksman:lumen,pistol:whisper}
export function armProfile(kind:Handheld,side:Side){
  return side==='alien'?choir[kind]??profiles[kind]:profiles[kind]
}
// Directional climb is indexed by the burst, independent of the random
// stream used to distribute rounds inside the reticle.
const drift=[.074,.12,.19,.32,.39,.255,-.12,-.36,-.43,-.29,-.13,.14]
export class Magazine {
  loaded:number
  reserve:number
  readyAt=0
  constructor(readonly weapon:Handheld,readonly profile:Profile=profiles[weapon]){
    this.loaded=profile.clip;this.reserve=profile.stock
  }
  topUp(partial:boolean){
    const before=this.reserve
    if(!Number.isFinite(before))return false
    this.reserve=Math.min(this.profile.stock,before+(partial?this.profile.clip:this.profile.stock))
    return this.reserve!==before
  }
  load(limit=Infinity){
    const n=Math.min(limit,this.reserve,this.profile.clip-this.loaded)
    this.loaded+=n;this.reserve-=n
  }
}
function belt(side:Side,kit:Kit):[Magazine,Magazine,Magazine]{
  const pack=(kind:Handheld)=>new Magazine(kind,armProfile(kind,side))
  return [pack(loadouts[side][kit].weapon),pack('pistol'),pack('launcher')]
}

/** Logical aim stays at the centre of the optic. Accumulated aim kick
 * settles back independently of user motion. The shoulder rig is visual. */
export class Arsenal {
  readonly actions:CombatAction[]=[]
  private pick=random(101)
  belt=belt('human','line')
  slot=0
  grenades=2
  fireWait=0
  trigger=0
  drawn=0
  loading=0
  loadTime=0
  shotAt=-10
  shotCount=0
  throwAt=-10
  private pitch=new KickAxis()
  private yaw=new KickAxis()
  private burst=0
  private returnRate=0
  private fed=0
  private reloadWait=0
  kick=0
  spread=0
  bloom=0
  private held=false
  private drawPress=false
  private dry=0
  get mag(){return this.belt[this.slot]}
  get weapon(){return this.mag.weapon}
  get recoil(){return this.pitch.offset}
  get recoilX(){return this.yaw.offset}
  get reload(){return this.loading>0?1-this.loading/this.loadTime:0}
  get shell(){
    if(!this.loading||!this.mag.profile.tube)return 0
    return this.loading<=tube.finish?1:sat(tube.progress(this.loadTime-this.loading)-this.fed)
  }
  get shellSeated(){return this.fed>0}
  get scoped(){return this.weapon==='marksman'}
  get hasSpace(){return this.mag.loaded<this.mag.profile.clip&&this.mag.reserve>0}
  get ready(){return this.loading<=0&&this.drawn<=0}
  aim(p:Operator){
    return look(p.aimHeading+this.recoilX,p.aimPitch+this.recoil)
  }
  /** One input path for mouse, touch and stick. The lens, reticle and
   * bullet all follow the same shoulder state, including during reload. */
  steer(p:Operator,a:Orders,dt:number){
    const sensitivity=mix(1,this.scoped?.24:.56,ease(p.ads))
    p.heading=p.aimHeading=angle(p.heading+this.yaw.counter(a.yaw*sensitivity))
    p.aimPitch=clamp(p.aimPitch+this.pitch.counter(a.pitch*sensitivity),-1.47,1.44)
    const raise=a.aim&&!p.glide&&!this.loading&&this.drawn<.071
    p.ads=sat(p.ads+dt*(raise?1/this.mag.profile.shoulder:-10.8))
  }
  reset(side:Side,kit:Kit){
    this.holster()
    this.belt=belt(side,kit)
    this.slot=0;this.grenades=2
    this.shotAt=this.throwAt=-10
    this.actions.length=0
    this.drawn=.26
  }
  holster(){
    if(this.loading>0)this.actions.push({kind:'cancel',weapon:this.weapon})
    this.held=this.drawPress=false
    this.pitch.clear();this.yaw.clear()
    this.shotAt=-10
    this.trigger=this.fireWait=this.drawn=this.loading=this.bloom=this.kick=this.dry=0
    this.fed=this.reloadWait=this.burst=this.returnRate=this.spread=0
  }
  supply(partial:boolean){
    let changed=false
    if(this.grenades<2){changed=true;this.grenades=partial?this.grenades+1:2}
    for(const m of this.belt)if(m.topUp(partial))changed=true
    if(changed)this.actions.push({kind:'pickup',weapon:this.weapon})
    return changed
  }
  private draw(slot:number,b:Ballistics,p:Operator,time:number){
    if(slot===this.slot||slot>=this.belt.length||slot<0)return
    const held=this.held
    this.holster()
    this.held=held
    this.slot=slot
    // Cycling slots must not reset a pump stroke or skip the throw.
    this.drawn=Math.max(this.mag.profile.draw,.5-(time-this.throwAt))
    this.fireWait=Math.max(0,this.mag.readyAt-time)
    p.ads=0
    b.tracker.clear()
    this.actions.push({kind:'equip',weapon:this.weapon})
  }
  private reloadNow(p:Operator,war:BattleView){
    if(!this.hasSpace||!this.ready)return
    const m=this.mag,g=m.profile
    this.fed=this.reloadWait=0
    this.loadTime=this.loading=g.tube?tube.duration(Math.min(m.reserve,g.clip-m.loaded)):g.load*(m.loaded>0?.84:1)
    war.emit('reload',p.eye,this.weapon,undefined,this.loadTime)
    this.trigger=0
  }
  private reloadStep(dt:number){
    const m=this.mag
    this.loading=Math.max(0,this.loading-dt)
    if(m.profile.tube){
      // Only a shell already pushed through the loading gate is usable
      // after a swap, a throw, or pulling the trigger mid-reload.
      const count=Math.floor(tube.progress(this.loadTime-this.loading))
      if(count>this.fed){m.load(count-this.fed);this.fed=count}
    }else if(!this.loading)m.load()
    // Holding fire on an empty pump spends the first shell as soon as
    // it seats. Releasing during the return stroke still stops the shot.
    const chamber=this.held&&this.fed===1&&m.loaded===1
    if((this.trigger||chamber)&&m.loaded&&this.loading>.094){
      this.loading=0;this.drawn=.094
      if(this.trigger)this.trigger=.135
      this.actions.push({kind:'cancel',weapon:this.weapon})
    }
  }
  private shoot(war:BattleView,p:Operator,b:Ballistics){
    const mag=this.mag,g=mag.profile,w=mag.weapon,eye=p.eye
    const yaw=p.aimHeading+this.recoilX,pitch=p.aimPitch+this.recoil
    if(w==='launcher'){
      b.launch(war,p.side,eye,b.spread(yaw,pitch,this.spread),'launcher')
      b.tracker.clear()
    }else{
      const n=w==='shotgun'?11:1
      // The range increase follows the same shoulder motion as the HUD ring.
      // Tapping aim on the firing frame still gives a close-range fan.
      const fade=g.aimedFade===undefined?g.fade:mix(g.fade,g.aimedFade,ease(p.ads))
      let first:XYZ|undefined
      // Rotate a uniform-density fan for each shell. Keep one pellet at
      // the bead and give each remaining pellet its own annulus, so a
      // well-placed shot cannot randomly put them all on the same side.
      const start=n>1?this.pick()*TAU:0
      for(let i=0;i<n;i++){
        const a=start+i*2.39996323,r=i?this.spread*Math.sqrt((i-.75+.5*this.pick())/(n-1)):0
        const d=i===0?b.spread(yaw,pitch,this.spread*(n>1?.12:1)):
          look(yaw+Math.cos(a)*r/Math.max(.12,Math.cos(pitch)),pitch+Math.sin(a)*r)
        const hit=b.ray(war,p.side,eye,d,w,g.power,g.reach,fade,i<3)
        if(i===0)first=hit
      }
      war.emit('fire',eye,w,first)
    }
    const rapid=w==='rifle'||w==='pulse'
    this.burst=rapid&&war.time-this.shotAt<.207?this.burst+1:1
    const run=ease((this.burst-2)/4)
    const lift=g.recoil*(1-.35*p.crouch)*(1-.354*p.ads)*(1+.23*p.stride+.38*p.land)
    const amount=lift*(rapid?mix(.68,1.135,run):1)
    const rate=this.returnRate=g.returnRate*(1-.343*run)
    const side=drift[(this.burst-1)%drift.length]*(p.side==='alien'?-.83:1)
    this.pitch.impulse(amount,rate)
    this.yaw.impulse(amount*side,rate)
    this.kick=clamp(this.kick+lift*30+.203,0,1.27)
    this.bloom=Math.min(.026,this.bloom+amount*(w==='pulse'?.411:.319)*(1+.36*run))
    mag.loaded--
    this.fireWait+=g.cycle
    mag.readyAt=war.time+this.fireWait
    this.trigger=0
    this.shotAt=war.time
    this.shotCount++
    p.protect(0)
  }
  update(war:BattleView,p:Operator,b:Ballistics,a:Orders,dt:number){
    const pause=war.time-this.shotAt>.104
    this.kick=damp(this.kick,0,19,dt)
    this.bloom=damp(this.bloom,0,pause?14.4:7.3,dt)
    const rate=this.returnRate*(pause?1.31:1)
    this.pitch.settle(rate,dt);this.yaw.settle(rate,dt)
    this.drawn=Math.max(0,this.drawn-dt);this.dry=Math.max(0,this.dry-dt)
    this.fireWait=this.fireWait>0?this.fireWait-dt:0
    this.trigger=Math.max(0,this.trigger-dt)
    this.reloadWait=Math.max(0,this.reloadWait-dt)
    if(a.slot>=0||a.swap)this.draw(a.slot>=0?a.slot:mod(this.slot+Math.sign(a.swap),3),b,p,war.time)
    const mag=this.mag,g=mag.profile
    const ask=a.firePressed||a.fire&&!this.held
    this.held=a.fire
    // A deliberate press during a slow draw can outlive the short tap
    // buffer. Never transfer a held trigger from the previous slot.
    if(ask){
      this.trigger=.16
      this.drawPress=this.drawn>0&&!g.auto
    }
    if(!a.fire)this.drawPress=false
    if(!this.drawn&&this.drawPress){
      this.trigger=Math.max(this.trigger,dt)
      this.drawPress=false
    }
    if(a.reload&&this.hasSpace&&!this.loading)this.reloadWait=g.tube?.38:.19
    if(this.loading>0)this.reloadStep(dt)
    const aim=ease(p.ads)
    const motion=p.stride*mix(.68,g.aimedStride??.68,aim)+p.sprint*.85+(p.airborne?.94:0)+p.land*.62
    this.spread=mix(g.hip,g.aimed,aim)*(1+motion-p.crouch*.26)+this.bloom*mix(.95,.39,aim)
    if(aim&&this.weapon!=='shotgun'){
      const brace=sat((war.time-this.shotAt-.116)*9)*(1-sat(p.stride*3+p.land*4+Number(p.airborne)))
      this.spread+=aim*(.006*Number(p.airborne)+p.land*.0032+p.stride*.0012
        -brace*g.aimed*(this.scoped?.716:.479))
    }
    if(this.weapon==='launcher'&&a.aim&&this.ready&&mag.loaded)
      b.tracker.update(war,dt,p.side,p.eye,this.aim(p),522,.106,.64)
    else b.tracker.clear()
    if(a.grenade&&this.grenades&&war.time-this.throwAt>.79){
      if(this.loading)this.actions.push({kind:'cancel',weapon:this.weapon})
      this.drawPress=false
      this.trigger=this.reloadWait=this.loading=0;this.grenades--
      b.tracker.clear()
      this.drawn=.5;this.throwAt=war.time
      const d=look(p.heading,Math.min(1.48,p.aimPitch+.17))
      b.launch(war,p.side,p.eye,d,'grenade',{x:p.vx*.48,y:p.vy*.24,z:p.vz*.48})
      p.protect(0)
      return
    }
    if(!this.ready)return
    if((this.reloadWait||!mag.loaded&&war.time-this.shotAt>.202)&&(!g.tube||war.time-this.shotAt>.359))
      this.reloadNow(p,war)
    if(!this.ready||this.fireWait>0||!(this.trigger>0||g.auto&&a.fire))return
    if(mag.loaded)this.shoot(war,p,b)
    else if(!this.dry&&(ask||!mag.reserve)){
      this.dry=.45
      this.actions.push({kind:'empty',weapon:this.weapon})
    }
  }
}

export type MainGun=Extract<Round,'cannon'|'flak'|'plasma'|'vulcan'>
export const guns:Record<MainGun,{span:number,mag:number,load:number,cone:number,reach:number}>={
  cannon:{span:1.55,mag:4,load:3.74,cone:.00087,reach:628},
  plasma:{span:.59,mag:7,load:2.72,cone:.0027,reach:445},
  flak:{span:.087,mag:38,load:2.9,cone:.0098,reach:821},
  vulcan:{span:.061,mag:65,load:2.6,cone:.0101,reach:985}
}

export class Turret {
  weapon:MainGun='cannon'
  stock=0
  next=0
  loading=0
  missiles=2
  refill=0
  salvo=0
  shotAt=-10
  shotCount=0
  kick=0
  trigger=0
  secondary=false
  get profile(){return guns[this.weapon]}
  get reload(){return this.loading>0?1-this.loading/this.profile.load:0}
  reset(p:Operator){
    this.weapon=p.ride==='tank'?'cannon':p.ride==='aa'?'flak':p.ride==='skimmer'?'plasma':'vulcan'
    this.stock=this.profile.mag
    this.next=this.trigger=this.loading=this.kick=this.shotCount=this.refill=this.salvo=0
    this.shotAt=-10;this.missiles=2;this.secondary=false
  }
  /** A parked hull finishes its existing cooldowns. Swapping seats
   * cannot create a fresh magazine or a second set of missiles. */
  idle(seconds:number){
    this.next=Math.max(0,this.next-seconds)
    this.salvo=Math.max(0,this.salvo-seconds)
    this.kick=this.trigger=0
    this.secondary=false
    if(this.loading>0){
      this.loading=Math.max(0,this.loading-seconds)
      if(!this.loading)this.stock=this.profile.mag
    }
    while(this.refill>0){
      if(seconds<this.refill){this.refill-=seconds;break}
      seconds-=this.refill
      this.missiles++
      this.refill=this.missiles<2?8:0
    }
  }
  origin(p:Operator):XYZ{
    if(armour(p.ride))return {x:p.x,y:p.y+floorRig[p.ride].pivot,z:p.z}
    return {x:p.x,y:p.y+(p.ride==='car'?1.2:0),z:p.z}
  }
  aim(p:Operator){return look(p.aimHeading,p.aimPitch)}
  /** A slight convergence of the two barrels towards the optical centre.
   * Check the intervening wall even if a long barrel protrudes through it. */
  private exit(war:BattleView,p:Operator,base:XYZ,d:XYZ,rocket:boolean){
    const side=this.shotCount&1?1:-1
    const l=armour(p.ride)?floorRig[p.ride].reach:p.ride==='jet'?5.83:3.7
    const offset=rocket?side*2.7:this.weapon==='flak'?side*1.22:this.weapon==='vulcan'?side*.81:0
    const at=step(base,d,l)
    at.x+=Math.cos(p.aimHeading)*offset
    at.z+=Math.sin(p.aimHeading)*offset
    const blocker=war.trace(base,at)
    if(blocker)return {at:base,d:toward(base,blocker)}
    const end=step(base,d,flying(p.ride)?345:137)
    return {at,d:toward(at,end)}
  }
  update(war:BattleView,p:Operator,b:Ballistics,a:Orders,dt:number){
    const g=this.profile,air=flying(p.ride),canLock=air||p.ride==='aa'||p.ride==='skimmer'
    const dir=this.aim(p),base=this.origin(p)
    this.kick=damp(this.kick,0,9,dt)
    this.next=this.next>0?this.next-dt:0
    this.trigger=a.fire?.12:Math.max(0,this.trigger-dt)
    this.salvo=Math.max(0,this.salvo-dt)
    if(this.refill>0){
      this.refill=Math.max(0,this.refill-dt)
      if(!this.refill){
        this.missiles++
        if(this.missiles<2)this.refill=air?6.6:8
      }
    }
    if(canLock)b.tracker.update(war,dt,p.side,base,dir,g.reach,air?.20:.126,air?.53:.68)
    else b.tracker.clear()
    if(canLock&&a.jump&&!this.secondary&&this.missiles&&this.salvo<=0){
      const q=this.exit(war,p,base,dir,true)
      b.launch(war,p.side,q.at,q.d,'missile')
      this.salvo=.61;this.missiles--
      if(!this.refill)this.refill=air?6.6:8
      p.protect(0)
    }
    this.secondary=a.jump
    if(this.loading>0){
      this.loading=Math.max(0,this.loading-dt)
      if(!this.loading)this.stock=g.mag
      else return
    }
    if((a.reload&&this.stock<g.mag)||(!this.stock&&war.time-this.shotAt>.12)){
      this.loading=g.load
      war.emit('reload',base,this.weapon,undefined,g.load)
      return
    }
    if(this.next>0||!this.stock||!this.trigger)return
    let d=b.spread(p.aimHeading,p.aimPitch,g.cone*(1-p.ads*.5))
    if(b.tracker.locked&&a.aim){
      const t=target(war,b.tracker.id)
      if(t&&t.epoch===b.tracker.epoch){
        const lead=toward(base,intercept(base,t,shells[this.weapon].speed))
        const alignment=along(lead,d)
        let f=clamp((alignment-.94)*17,0,.92)
        if(t.airborne){
          // A lock paints the lead point. The gun still needs the pilot
          // to put the nose on the crossing hull or the lead marker.
          const centred=sat((along(dir,toward(base,t))-.9974)/.0016)
          const ahead=sat((along(dir,lead)-.994)/.0052)
          const cross=air?.967*centred*sat((alignment-.925)*31):.58*centred
          f=Math.max(.82*ahead,cross)
        }
        d=toward({x:0,y:0,z:0},{x:mix(d.x,lead.x,f),y:mix(d.y,lead.y,f),z:mix(d.z,lead.z,f)})
      }
    }
    const q=this.exit(war,p,base,d,false)
    b.launch(war,p.side,q.at,q.d,this.weapon)
    this.stock--;this.trigger=0
    this.shotAt=war.time;this.shotCount++
    this.next+=g.span
    this.kick=this.weapon==='cannon'?1:this.weapon==='plasma'?.53:.16
    p.protect(0)
  }
}
