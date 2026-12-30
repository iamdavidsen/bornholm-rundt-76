import {angle,clamp,damp,mix,mod,random,sat,type XYZ} from '../math'
import type {BattleView,Side} from './battleTypes'
import type {CombatAction} from './combatAudio'
import type {Operator} from './operator'
import {along,armour,floorRig,flying,look,step,toward,type Kit,type Orders} from './sides'
import {Ballistics,intercept,shells,target,type Round,type SmallArm,type Weapon} from './ballistics'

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
  /** Cycle in seconds. Bloom, spread and recoil are in radians. */
  clip:number;stock:number;load:number;cycle:number;auto:boolean
  hip:number;aimed:number;power:number;recoil:number;fade:number;reach:number
  /** A shouldered scatter weapon concentrates its pattern over a longer distance. */
  aimedFade?:number
}
export const profiles:Record<Handheld,Profile>={
  rifle:{clip:30,stock:150,load:1.75,cycle:60/660,auto:true,hip:.0114,aimed:.0018,power:28,recoil:.0128,fade:73,reach:430},
  pulse:{clip:36,stock:144,load:1.61,cycle:.077,auto:true,hip:.0121,aimed:.0021,power:24,recoil:.0098,fade:61,reach:390},
  shotgun:{clip:8,stock:40,load:2.35,cycle:.67,auto:true,hip:.059,aimed:.016,power:21,recoil:.058,fade:16,aimedFade:40,reach:95},
  marksman:{clip:9,stock:54,load:2.1,cycle:.39,auto:false,hip:.019,aimed:.00029,power:81,recoil:.042,fade:205,reach:712},
  pistol:{clip:14,stock:Infinity,load:1.19,cycle:.166,auto:false,hip:.014,aimed:.0038,power:35,recoil:.0205,fade:49,reach:285},
  launcher:{clip:1,stock:3,load:2.15,cycle:.76,auto:false,hip:.005,aimed:.0004,power:1,recoil:.058,fade:100,reach:610}
}
// The Choir sends lighter volleys in quicker succession, with less muzzle rise.
const splinter:Profile={...profiles.shotgun,clip:10,stock:50,load:2.08,cycle:.49,aimed:.015,power:17,recoil:.046,aimedFade:42}
export class Magazine {
  loaded:number
  reserve:number
  constructor(readonly weapon:Handheld,readonly profile:Profile=profiles[weapon]){
    this.loaded=profile.clip;this.reserve=profile.stock
  }
  topUp(partial:boolean){
    const before=this.reserve
    if(!Number.isFinite(before))return false
    this.reserve=Math.min(this.profile.stock,before+(partial?this.profile.clip:this.profile.stock))
    return this.reserve!==before
  }
  load(){
    const n=Math.min(this.reserve,this.profile.clip-this.loaded)
    this.loaded+=n;this.reserve-=n
  }
}
const initial=():[Magazine,Magazine,Magazine]=>[new Magazine('rifle'),new Magazine('pistol'),new Magazine('launcher')]

/** Logical aim stays at the centre of the optic. Accumulated aim kick
 * settles back independently of user motion. The shoulder rig is visual. */
export class Arsenal {
  readonly actions:CombatAction[]=[]
  private pick=random(101)
  belt=initial()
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
  recoil=0
  recoilX=0
  kick=0
  spread=0
  bloom=0
  private held=false
  private dry=0
  get mag(){return this.belt[this.slot]}
  get weapon(){return this.mag.weapon}
  get reload(){return this.loading>0?1-this.loading/this.loadTime:0}
  get scoped(){return this.weapon==='marksman'}
  get hasSpace(){return this.mag.loaded<this.mag.profile.clip&&this.mag.reserve>0}
  get ready(){return this.loading<=0&&this.drawn<=0}
  aim(p:Operator){
    return look(p.aimHeading+this.recoilX,p.aimPitch+this.recoil)
  }
  reset(side:Side,kit:Kit){
    this.belt=initial()
    const primary=loadouts[side][kit].weapon
    this.belt[0]=new Magazine(primary,side==='alien'&&primary==='shotgun'?splinter:undefined)
    this.slot=0;this.grenades=2
    this.shotAt=this.throwAt=-10
    this.actions.length=0
    this.holster()
    this.drawn=.26
  }
  holster(){
    if(this.loading>0)this.actions.push({kind:'cancel',weapon:this.weapon})
    this.held=false
    this.trigger=this.fireWait=this.drawn=this.loading=this.recoil=this.recoilX=this.bloom=this.kick=this.dry=0
  }
  supply(partial:boolean){
    let changed=false
    if(this.grenades<2){changed=true;this.grenades=partial?this.grenades+1:2}
    for(const m of this.belt)if(m.topUp(partial))changed=true
    if(changed)this.actions.push({kind:'pickup',weapon:this.weapon})
    return changed
  }
  private draw(slot:number,b:Ballistics){
    if(slot===this.slot||slot>=this.belt.length||slot<0)return
    this.holster()
    this.slot=slot
    this.drawn=this.weapon==='launcher'?.43:.24
    b.tracker.clear()
    this.actions.push({kind:'equip',weapon:this.weapon})
  }
  private reloadNow(p:Operator,war:BattleView){
    if(!this.hasSpace||!this.ready)return
    this.loadTime=this.loading=this.mag.profile.load*(this.mag.loaded>0?.87:1)
    war.emit('reload',p.eye,this.weapon,undefined,this.loadTime)
    this.trigger=0
  }
  private shoot(war:BattleView,p:Operator,b:Ballistics){
    const mag=this.mag,g=mag.profile,w=mag.weapon,eye=p.eye
    const yaw=p.aimHeading+this.recoilX,pitch=p.aimPitch+this.recoil
    if(w==='launcher'){
      b.launch(war,p.side,eye,b.spread(yaw,pitch,this.spread),'launcher')
    }else{
      const n=w==='shotgun'?11:1
      // The range increase follows the same shoulder motion as the HUD ring.
      // Tapping aim on the firing frame still gives a close-range fan.
      const fade=g.aimedFade===undefined?g.fade:mix(g.fade,g.aimedFade,p.ads**1.4)
      let first:XYZ|undefined
      for(let i=0;i<n;i++){
        const d=b.spread(yaw,pitch,this.spread*(n>1&&i===0?.12:1))
        const hit=b.ray(war,p.side,eye,d,w,g.power,g.reach,fade,i<3)
        if(i===0)first=hit
      }
      war.emit('fire',eye,w,first)
    }
    const lift=g.recoil*(1-.35*p.crouch)*(1-.32*p.ads)
    this.kick=clamp(this.kick+lift*31+.16,0,1.3)
    this.recoil=Math.min(.11,this.recoil+lift*(.72+this.pick()*.42))
    this.recoilX=clamp(this.recoilX+(this.pick()-.5)*lift*.64,-.036,.036)
    this.bloom=Math.min(.025,this.bloom+lift*.36)
    mag.loaded--
    this.fireWait+=g.cycle
    this.trigger=0
    this.shotAt=war.time
    this.shotCount++
    p.protect(0)
  }
  update(war:BattleView,p:Operator,b:Ballistics,a:Orders,dt:number){
    this.kick=damp(this.kick,0,16,dt)
    this.bloom=damp(this.bloom,0,6.1,dt)
    this.recoil=damp(this.recoil,0,8.36,dt)
    this.recoilX=damp(this.recoilX,0,8.85,dt)
    this.drawn=Math.max(0,this.drawn-dt);this.dry=Math.max(0,this.dry-dt)
    this.fireWait=this.fireWait>0?this.fireWait-dt:0
    this.trigger=Math.max(0,this.trigger-dt)
    if(a.slot>=0||a.swap)this.draw(a.slot>=0?a.slot:mod(this.slot+Math.sign(a.swap),3),b)
    const mag=this.mag,g=mag.profile
    const ask=a.fire&&!this.held
    this.held=a.fire
    if(ask)this.trigger=.16
    if(this.loading>0){
      this.loading=Math.max(0,this.loading-dt)
      p.ads=damp(p.ads,0,45,dt)
      if(!this.loading)mag.load()
      else if(ask&&mag.loaded>0){
        this.loading=0;this.drawn=.105
        this.actions.push({kind:'cancel',weapon:this.weapon})
      }
    }
    const aim=p.ads**1.4
    this.spread=mix(g.hip,g.aimed,aim)*(1+p.stride*.68+p.sprint*.85+(p.airborne?.94:0)-p.crouch*.26)+
      this.bloom*mix(.95,.36,aim)
    if(this.weapon==='launcher'&&a.aim&&this.ready)
      b.tracker.update(war,dt,p.side,p.eye,this.aim(p),522,.106,.64)
    else b.tracker.clear()
    if(a.grenade&&this.grenades&&war.time-this.throwAt>.79){
      if(this.loading)this.actions.push({kind:'cancel',weapon:this.weapon})
      this.loading=0;this.grenades--
      this.drawn=.5;this.throwAt=war.time
      const d=look(p.heading,Math.min(1.48,p.aimPitch+.17))
      b.launch(war,p.side,p.eye,d,'grenade',{x:p.vx*.48,y:p.vy*.24,z:p.vz*.48})
      p.protect(0)
      return
    }
    if(!this.ready)return
    if(a.reload||(!mag.loaded&&war.time-this.shotAt>.24))this.reloadNow(p,war)
    if(!this.ready||this.fireWait>0||!(this.trigger>0||g.auto&&a.fire))return
    if(mag.loaded)this.shoot(war,p,b)
    else if(!this.dry){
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
        if(air&&t.airborne){
          // A crossing flight can need 15° of lead with its hull dead
          // centre. Preserve manual aim near the lead marker. Assist a
          // centred hull separately, fading from 4° to 6° off the nose.
          const centred=sat((along(dir,toward(base,t))-.9945)/.003)
          const crossing=sat((.992-alignment)*140)*sat((alignment-.935)*31)
          f=mix(f,.965,centred*crossing)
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
