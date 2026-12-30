import {onDeck} from '../front/deck'
import type { Surface } from '../drive/spec'
import type { BattleShot, BattleUnit } from '../front/battleTypes'
import type { CombatAudioFrame } from '../front/combatAudio'
import { clamp, ease, random, sat, type XYZ } from '../math'
import { travel } from './acoustics'
import { Arsenal, passing, shadow, spatial, type Clip, type Ear } from './arsenal'
import type { Reflectors } from './street'

const steps={
  road:['road0','road1','road2','road3'],grit:['grit0','grit1','grit2','grit3'],grass:['grass0','grass1','grass2','grass3'],
  sand:['sand0','sand1','sand2','sand3'],water:['water0','water1','water2','water3']
} as const
export function stepFor(surface:Surface,wet:boolean,right:boolean,alternate=false):Clip {
  const name=wet?'water':surface==='rock'||surface==='asphalt'?'road':surface==='gravel'?'grit':surface
  return steps[name][Number(right)+2*Number(alternate)]
}

/** Shared with the animation's contact distances. The floating drone
 * does not plant a foot, nor do passengers inside a moving vehicle. */
export function plant(unit:BattleUnit) {
  if(unit.vehicle||unit.hp<=0||unit.state==='dead'||unit.state==='aboard'||unit.kind==='drone')return -1
  const length=unit.kind==='heavy'?1.08:unit.kind==='hunter'?1.23:unit.kind==='brute'?1.34:1.10
  return Math.floor(unit.gait/length)
}

export class Footsteps {
  private last=new Map<number,{epoch:number,plant:number}>()
  private random=random(86194)
  private x=0
  private z=0
  private y=0
  private grounded=true
  private fall=0
  private walking=false
  private swimming=false
  private step=0
  private right=false
  private idle=0
  private next=0
  constructor(private audio:Arsenal){}

  private sound(frame:CombatAudioFrame,pos:XYZ,right:boolean){
    const terrain=pos.y>18&&onDeck(pos.x,pos.z)?'asphalt':frame.island.surface(pos.x,pos.z)
    const damp=Number(frame.wet??0)
    const wet=pos.y<.03||(damp>.39&&(terrain==='asphalt'||terrain==='rock')&&this.random()<damp*.67)
    return stepFor(terrain,wet,right,this.random()<.5)
  }

  private walk(at:number,frame:CombatAudioFrame,dt:number){
    const p=frame.player
    if(p.hp<=0||(p.ride&&p.ride!=='foot')){this.walking=false;return}
    const d=Math.hypot(p.x-this.x,p.z-this.z)
    const vy=p.vy??(p.y-this.y)/Math.max(.001,dt)
    this.x=p.x;this.z=p.z;this.y=p.y
    if(!this.walking||d>Math.max(1.7,dt*(this.grounded?18:37))||dt<0){
      this.walking=true
      this.step=this.fall=0
      this.idle=.4
      this.grounded=!p.airborne
      this.swimming=!!frame.swimming
      return
    }
    const tone=p.side==='alien'?.884:1
    if(p.airborne){
      if(this.grounded&&vy>1.17)this.audio.play(at,'leap',.163,tone,-.09,0,'near')
      this.grounded=false
      // Braking under a canopy can turn a steep dive into a soft landing.
      this.fall=Math.max(frame.gliding?0:this.fall,-vy)
      return
    }
    if(!this.grounded){
      const force=ease((Math.max(-vy,this.fall)-.73)/8)
      if(frame.swimming){
        this.audio.play(at,'swim0',.248+.207*force,.86,-.22,0,'near')
        this.audio.play(at+.061,'swim1',.217+.168*force,.739,.26,0,'near')
      }else if(force>.012){
        this.audio.play(at,'land',.139+.41*force,tone*(1.053-.214*force),0,0,'near')
        this.audio.play(at+.007,this.sound(frame,p,this.right),.221+.162*force,tone*.93,.09,0,'near')
      }
      this.step=0
      this.swimming=!!frame.swimming
      this.next=at+(this.swimming?.32:.16)
      this.fall=this.idle=0
      this.grounded=true
      return
    }
    if(dt<=0)return
    const speed=d/dt
    if(!!frame.swimming!==this.swimming){
      this.swimming=!!frame.swimming
      this.step=this.swimming?.87:0
    }
    if(speed<.32){
      this.idle+=dt
      return
    }
    const crouch=sat(p.crouch??0)
    if(this.idle>.17)this.step=.861
    this.idle=0
    if(this.swimming){
      this.step+=d/1.83
      if(this.step>=1&&at>=this.next){
        this.step=(this.step%1)+.179*(this.random()-.5)
        this.next=at+.338
        this.right=!this.right
        this.audio.play(at,this.right?'swim1':'swim0',(.097+.07*sat(speed/3.5))*(.95+.19*this.random()),
          .714+.229*this.random(),this.right?.347:-.347,0,'near')
      }
      return
    }
    this.step+=d/((.842+.133*Math.min(9,speed))*(1-.225*crouch))
    if(this.step<1||at<this.next)return
    this.step=(this.step%1)+.076*(this.random()-.5)
    this.next=at+.155
    this.right=!this.right
    const pitch=(.883+.153*sat(speed/6)+.102*this.random())*tone
    const level=(.088+.103*sat(speed/7))*(1-.56*crouch)*(.91+.14*this.random())
    this.audio.play(at,this.sound(frame,p,this.right),level,pitch,this.right?.156:-.156,0,'near')
  }

  frame(at:number,frame:CombatAudioFrame,ear:Ear,dt:number,field?:Reflectors){
    this.walk(at,frame,dt)
    for(const u of frame.battle.units){
      const contact=plant(u)
      const prev=this.last.get(u.id)
      if(!prev){
        this.last.set(u.id,{epoch:u.epoch,plant:contact})
        continue
      }
      const sounded=prev.epoch===u.epoch&&prev.plant>=0&&contact>prev.plant
      prev.epoch=u.epoch
      prev.plant=contact
      if(!sounded||(u.x-ear.x)**2+(u.z-ear.z)**2>21**2||!this.audio.available('world'))continue
      const d=Math.max(1,travel(u,ear))
      const {side,behind}=spatial(u,ear,d)
      const mass=u.kind==='brute'?1.52:u.kind==='heavy'?1.16:1
      const level=(u.side===frame.player.side?.159:.239)*mass*(1-.54*u.crouch)*(1-ease((d-13)/8))/(1+(d/5)**1.39)
      if(level<.016)continue
      const shade=shadow(frame,ear,u,d,field)
      this.audio.play(at,this.sound(frame,u,contact%2===1),level*(1-.76*shade),
        (.941+.129*this.random())*(u.side==='alien'?.92:1)/Math.sqrt(mass),side,6500*(1-.52*behind)*(1-.68*shade))
    }
  }
}

interface Track extends XYZ {id:number; passed:boolean}

/** Track the actual simulated projectiles. Checking a swept segment
 * catches a crossing between video frames even for fast rounds. */
export class NearMiss {
  private tracks=new WeakMap<BattleShot,Track>()
  private next=0
  focus=0
  constructor(private audio:Arsenal){}
  frame(at:number,frame:CombatAudioFrame,ear:Ear){
    let best=0,level=0,pan=0,sweep=0
    let pass:BattleShot|undefined
    for(const s of frame.battle.shots){
      if(s.source===-1)continue
      let previous=this.tracks.get(s)
      if(!previous||previous.id!==s.id){
        if(!s.live)continue
        // At entry or resume, do not replay a round which already passed.
        const dt=clamp(frame.battle.time-s.born,0,.053)
        previous={id:s.id,passed:false,x:s.x-s.vx*dt,y:s.y-s.vy*dt,z:s.z-s.vz*dt}
        this.tracks.set(s,previous)
      }
      if(!s.live)this.tracks.delete(s)
      if(previous.passed)continue
      const miss=passing(previous,s,ear)
      previous.x=s.x;previous.y=s.y;previous.z=s.z
      if(!miss)continue
      previous.passed=true
      if(at<this.next||travel(s.origin,ear)<4)continue
      // Several lanes may cross the listener on one frame. A recycling
      // slot belonging to an ally must not hide an incoming near miss.
      const friendly=s.side===frame.player.side
      const volume=(.174+.329*(1-ease(miss.distance/3.3)))*(friendly?.48:1)
      const weight=volume+(friendly?0:.126)
      if(weight<=best)continue
      pass=s;best=weight;level=volume;pan=.79*miss.side;sweep=.67*miss.across
    }
    if(!pass)return
    this.next=at+.094
    if(pass.side!==frame.player.side)this.focus=at+.13+.37*level
    const energy=pass.kind==='drone'||pass.kind==='hunter'||pass.kind==='brute'||pass.kind==='skimmer'
    const shell=pass.kind==='tank'||pass.kind==='skimmer'||pass.kind==='heavy'
    this.audio.play(at,energy?'streak':'pass',level,(shell?.635:.867)+.337*(pass.id*.618%1),
      clamp(pan-sweep,-.95,.95),0,'near',false,pan+sweep)
  }
}
