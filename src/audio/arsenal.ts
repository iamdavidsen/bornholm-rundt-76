import { clamp, ease, type XYZ } from '../math'
import type { BattleEvent, Ride, Side } from '../front/battleTypes'
import type { Listener } from '../race/airspace'
import type { CombatAudioFrame } from '../front/combatAudio'
import { dockScreen } from './harbour'
import type { Reflectors } from './street'
import { earHeight, obstruction, soundSpeed, travel } from './acoustics'
import { dryClips } from './bank'
import { frontBank, frontHz } from './frontBank'
import { filter, gain, loadMono, pan, type Stage } from './voices'

export type Clip = keyof typeof frontBank
export const frontEnd = Math.max(...Object.values(frontBank).map(([a,b])=>a+b))/frontHz
export const loadCombat = (ctx:BaseAudioContext) => loadMono(ctx,'front',frontEnd)
export type Ear = Listener & {vy:number, speed:number}

interface Gun {
  clips: readonly Clip[]
  level: number
  pitch: number
  reach: number
}
const rifle:Gun={clips:['rifle0','rifle1','rifle2'],level:.83,pitch:1,reach:35}
const pulse:Gun={clips:['pulse0','pulse1','pulse2','pulse3','pulse4','pulse5'],level:.722,pitch:1,reach:37}
const plasma:Gun={clips:['plasma0','plasma1'],level:.88,pitch:1,reach:75}
const flak:Gun={clips:['flak0','flak1'],level:.77,pitch:1,reach:61}
const tank:Gun={clips:['cannon0'],level:1.04,pitch:1,reach:98}
const guns:Readonly<Record<string,Gun>>={
  rifle,pulse,plasma,flak,tank,cannon:tank,aa:flak,skimmer:plasma,
  heavy:{clips:['launcher'],level:.73,pitch:1.123,reach:47},
  drone:{clips:['drone0','drone1'],level:.67,pitch:1,reach:33},
  hunter:{...pulse,pitch:.934},
  brute:{...plasma,pitch:.804,reach:56},
  shotgun:{clips:['shotgun0','shotgun1'],level:1,pitch:1,reach:57},
  marksman:{clips:['marksman0','marksman1'],level:1,pitch:1,reach:87},
  pistol:{clips:['pistol0','pistol1'],level:.75,pitch:1,reach:27},
  vulcan:{clips:['vulcan0','vulcan1'],level:.68,pitch:1,reach:61},
  missile:{clips:['missile'],level:.79,pitch:1,reach:93},
  launcher:{clips:['launcher'],level:.93,pitch:1,reach:71},
  grenade:{clips:['grenade'],level:.31,pitch:1,reach:7},
}
const spire:Gun={...guns.vulcan,clips:['spire0','spire1','spire2']}
const torpedo:Gun={...guns.missile,clips:['torpedo']}
// The faction identifies the weapon in the player's hands. The hull
// identifies a mounted weapon, including after a change of crew.
const resonators:Readonly<Record<string,Gun>>={
  shotgun:{...guns.shotgun,clips:['splinter0','splinter1'],level:.909},
  marksman:{...guns.marksman,clips:['lumen0','lumen1'],level:.938},
  pistol:{...guns.pistol,clips:['whisper0','whisper1'],level:.643},
  launcher:{...guns.launcher,clips:['torpedo'],pitch:.832},
  grenade:{...guns.grenade,clips:['echo'],level:.239}
}
export function report(weapon:string,ride?:Ride,side?:Side):Gun {
  if(weapon==='vulcan'&&ride==='fighter')return spire
  if(weapon==='missile'&&(ride==='fighter'||ride==='skimmer'))return torpedo
  if(side==='alien'&&Object.hasOwn(resonators,weapon))return resonators[weapon]
  return Object.hasOwn(guns,weapon)?guns[weapon]:rifle
}

/** The simulation emits an effect radius in metres. A flak fragment
 * must fall silent much sooner than a large vehicle explosion. */
export function blast(size:number,variation:number) {
  const scale=clamp(size,.5,8)
  const clip:Clip=scale<1.6?(variation?'burst1':'burst0'):
    scale<3.65?(variation?'shell1':'shell0'):(variation?'blast1':'blast0')
  const force=Math.sqrt(scale/4.7)
  return {clip,reach:21+13.8*scale,level:.824*force,pitch:1/Math.sqrt(.69+.31*force)}
}

/** A segment must pass the listener at ear height. An extension beyond
 * the impact point, a shot into the sky and a point-blank muzzle all fail. */
export function passing(from:XYZ,to:XYZ,ear:Ear) {
  const x=to.x-from.x,y=to.y-from.y,z=to.z-from.z
  const dx=from.x-ear.x,dy=from.y-ear.y-earHeight,dz=from.z-ear.z
  const span=x*x+y*y+z*z
  if(span<.000001)return
  const t=-(dx*x+dy*y+dz*z)/span
  if(t<0||t>1)return
  const a=dx+t*x,b=dy+t*y,c=dz+t*z
  const distance=Math.hypot(a,b,c)
  if(distance>3.32)return
  const cos=Math.cos(ear.heading),sin=Math.sin(ear.heading)
  const side=(a*cos+c*sin)/Math.max(.5,distance)
  const across=(x*cos+z*sin)/Math.sqrt(span)
  return {distance,side,across}
}

export function spatial(origin:XYZ,ear:Ear,range:number) {
  const x=origin.x-ear.x,z=origin.z-ear.z
  const s=Math.sin(ear.heading),c=Math.cos(ear.heading)
  return {side:clamp((c*x+s*z)/range*1.14,-.94,.94),behind:ease((c*z-s*x)/range)}
}

/** Use the same collision footprints as the harbour for sound through
 * buildings. At long range the contour of the land is more important. */
export function shadow(frame:CombatAudioFrame,ear:Ear,origin:XYZ,d:number,field?:Reflectors) {
  const hill=obstruction(frame.island,ear,origin)
  if(!field||hill>.95||d<2.8)return hill
  const a=Math.min(1,80/d)
  const target=a===1?origin:{x:ear.x+(origin.x-ear.x)*a,z:ear.z+(origin.z-ear.z)*a}
  const wall=dockScreen(ear,target,field,ear.y+earHeight+(origin.y-ear.y-earHeight)*a)
  return Math.max(hill,wall)
}

const rank={horizon:-.34,world:0,distant:.087,incoming:.894,near:1,seat:1.13,hands:2,feedback:3}
export type FieldLane='world'|'distant'|'incoming'|'horizon'
// Leave space for a report from another sector and two immediate
// threats. All three still draw from the same refill rate.
const required:Record<FieldLane,number>={horizon:5,world:4,distant:3,incoming:1}
interface Strike {
  node:AudioBufferSourceNode
  level:GainNode
  end:number
  rank:number
  scope:'hands'|'seat'|'free'
}
function retire(sound:Strike,at:number) {
  if(sound.end<=at)return
  sound.level.gain.setTargetAtTime(0,at,.004)
  sound.node.stop(Math.min(sound.end,at+.025))
}

/** A limit across the entire ground battle, including delayed ejects.
 * Leave headroom for a trigger pull, a hit and a reload over distant fire. */
export class Arsenal {
  private strikes:Strike[]=[]
  private allowance=8
  private last=-1
  bank?:AudioBuffer
  chassis?:AudioBuffer
  readonly far:GainNode
  constructor(readonly stage:Stage,readonly exterior:AudioNode=stage.motor){
    this.far=gain(exterior,1)
  }
  advance(at:number) {
    this.allowance=Math.min(8,this.allowance+Math.max(0,at-this.last)*39)
    this.last=at
    let n=0
    for(const s of this.strikes)if(s.end>at)this.strikes[n++]=s
    this.strikes.length=n
  }
  available(lane:FieldLane){return this.allowance>=required[lane]}
  get pressure(){return clamp((6-this.allowance)/2.5,0,1)}
  play(at:number,clip:Clip|'hatch',level:number,pitch=1,side=0,hz=0,lane:keyof typeof rank='world',mechanical=false,tail?:number) {
    const hatch=clip==='hatch'
    const bank=hatch?this.chassis:this.bank
    const field=lane==='world'||lane==='distant'||lane==='incoming'||lane==='horizon'
    if(!bank||level<.011||field&&!this.available(lane))return false
    const weight=rank[lane]+Math.min(.99,level)
    if(this.strikes.length>=28){
      let victim=0
      for(let j=1;j<this.strikes.length;j++)
        if(this.strikes[j].rank<this.strikes[victim].rank)victim=j
      if(this.strikes[victim].rank>=weight)return false
      retire(this.strikes[victim],this.last)
      this.strikes.splice(victim,1)
    }
    if(field)this.allowance--
    const outside=field||clip==='pass'||clip==='streak'
    const bus=lane==='feedback'?this.stage.world:lane==='horizon'?this.far:outside?this.exterior:this.stage.motor
    const head=pan(bus,side)
    if(tail!==undefined)head.pan.setTargetAtTime(clamp(tail,-.95,.95),at+.006,.021)
    const amp=gain(hz?filter(head,hz):head,level)
    const node=bus.context.createBufferSource()
    const [offset,length]=hatch?dryClips.bang:frontBank[clip], rate=hatch?32000:frontHz
    node.buffer=bank
    node.playbackRate.value=pitch
    node.connect(amp)
    node.start(at,offset/rate)
    const end=at+length/rate/pitch
    node.stop(end)
    this.strikes.push({node,level:amp,end,rank:weight,scope:mechanical?'hands':lane==='seat'?'seat':'free'})
    return true
  }
  cancel(at:number,scope:'hands'|'seat'|'all'='hands') {
    let n=0
    for(const s of this.strikes){
      if(scope==='all'||s.scope===scope)retire(s,at)
      else this.strikes[n++]=s
    }
    this.strikes.length=n
  }
}

interface Reflection extends XYZ {
  time:number
  clip:Clip
  amount:number
  pitch:number
}

/** Early reflections come from the room bus. A distant façade or a cut
 * in the hillside can answer a burst later, from its actual bearing.
 * Keep just the strongest return and charge it to the world voice pool. */
export class Reflections {
  private next=0
  private pending:Reflection[]=[]
  constructor(private audio:Arsenal){}

  fire(f:CombatAudioFrame,source:BattleEvent,ear:Ear,field?:Reflectors){
    const {time,id,weapon}=source
    if(time<this.next||!this.audio.bank||f.player.airborne||weapon==='grenade'||weapon==='missile')return
    this.next=time+.186
    let best=0,distance=0,x=0,z=0
    for(let i=0;i<8;i++){
      const a=ear.heading+i*Math.PI*.25
      const u=Math.sin(a),v=-Math.cos(a)
      let last=source.y
      for(let d=6;d<=154;d+=d<76?5:13){
        const bx=source.x+u*d,bz=source.z+v*d
        const rise=f.island.height(bx,bz)
        let face=rise>source.y+.55?ease((rise-last)/(d<=76?2.67:5.54))*.89:0
        last=rise
        if(!face&&field&&d<81){
          const walls=field.bins.get((bx>>5)+1024*(bz>>5))
          if(walls)for(const o of walls){
            if(o.kind!=='building'||o.top<source.y||o.y>source.y||o.light||o.asset?.motion)continue
            const dx=bx-o.x,dz=bz-o.z
            if(Math.abs(dx*o.cos-dz*o.sin)>o.hx||Math.abs(dx*o.sin+dz*o.cos)>o.hz)continue
            face=ease(o.radius/5)*ease((o.top-source.y+.5)/2.5)
            break
          }
        }
        if(!face)continue
        const strength=face/(1+(d/58)**1.37)
        if(d>17&&strength>best){
          best=strength;distance=d-2.5
          x=source.x+u*distance;z=source.z+v*distance
        }
        break
      }
    }
    if(best<.127)return
    const gun=report(weapon,f.player.ride,f.player.side)
    this.pending.push({x,y:source.y,z,time:time+distance/soundSpeed,
      clip:gun.clips[id%gun.clips.length],amount:best*gun.level*.217,pitch:gun.pitch*.937})
  }

  update(at:number,f:CombatAudioFrame,ear:Ear){
    let n=0
    for(const echo of this.pending){
      const d=Math.max(1,travel(echo,ear))
      const wait=echo.time+d/soundSpeed-f.battle.time
      if(wait>.018){
        if(f.battle.time-echo.time<1.16)this.pending[n++]=echo
      }else if(wait>-.113){
        const pos=spatial(echo,ear,d)
        this.audio.play(at+Math.max(0,wait),echo.clip,echo.amount,echo.pitch,pos.side,
          (1-.43*pos.behind)*(640+1310/(1+(d/41)**1.3)))
      }
    }
    this.pending.length=n
  }
}
