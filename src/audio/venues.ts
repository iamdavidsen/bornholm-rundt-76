import {clamp,distSq,ease,sat,type XZ} from '../math'
import type {Car} from '../drive/physics'
import type {Session} from '../race/session'
import {sample,type RoutePoint} from '../race/line'
import {soundSpeed} from './acoustics'
import type {Listening} from './driving'
import {venueBank} from './venueBank'
import {filter,gain,move,pan,type Stage} from './voices'

type Clip=keyof typeof venueBank
const hz=48000
type Place=XZ&{clip:Clip,pitch:number}

/** Uncompressed in memory only after the driver has entered a scene.
 * The ordinary field and motor banks are independent of this download. */
export async function loadVenues(ctx:BaseAudioContext){
  const res=await fetch('./sound/venues.ogg')
  if(!res.ok)throw Error('Missing island effects')
  return ctx.decodeAudioData(await res.arrayBuffer())
}

// Berths in world/harbours.ts and the island's five church towers.
export const places:readonly Place[]=[
  {x:513,z:5590,clip:'ferry',pitch:1},
  {x:655,z:5588,clip:'mast',pitch:.95},
  {x:5067,z:2622,clip:'berth',pitch:1.04},
  {x:7955,z:4989,clip:'mast',pitch:1.08},
  {x:4890,z:3781,clip:'bell',pitch:.926},
  {x:665,z:5741,clip:'bell',pitch:.77},
  {x:5003,z:2724,clip:'bell',pitch:1.124},
  {x:1818,z:4653,clip:'bell',pitch:1.196},
  {x:4226,z:6594,clip:'bell',pitch:.839}
]

/** Even at 300 km/h the optional bank has several seconds to arrive. */
export function nearVenue(car:XZ){
  return places.some(place=>distSq(place,car)<590**2)
}

// Source trim, reference distance, audible radius, height over the road.
const space={
  ferry:[.46,92,357,16], bell:[.43,83,271,17],
  mast:[.249,43,123,5], berth:[.249,42,123,4],
  pennant:[.24,21,71,3], banner:[.35,16,56,4], stripe:[.318,17,56,4],
  reflex:[.354,16,48,1], winder:[.134,8,36,1]
} as const

class Voice {
  private readonly head:StereoPannerNode
  private readonly shade:BiquadFilterNode
  private readonly level:GainNode
  private readonly sound:AudioBufferSourceNode
  readonly end:number
  constructor(bus:AudioNode,bank:AudioBuffer,readonly place:Place,at:number,
    private amount:number){
    const [offset,length]=venueBank[place.clip]
    this.head=pan(bus)
    this.shade=filter(this.head,10000)
    this.level=gain(this.shade,0)
    const src=this.sound=bus.context.createBufferSource()
    src.buffer=bank
    src.connect(this.level)
    src.playbackRate.value=place.pitch
    src.start(at,offset/hz,length/hz)
    this.end=at+length/(hz*place.pitch*.75)
    src.onended=()=>{this.done=true}
  }
  done=false
  follow(at:number,car:Car,heading:number,cabin:boolean){
    const p=this.place, x=p.x-car.x,z=p.z-car.z
    const [trim,near,far,height]=space[p.clip]
    const d=Math.hypot(x,height,z)
    const ahead=(x*Math.sin(heading)-z*Math.cos(heading))/d
    const right=(x*Math.cos(heading)+z*Math.sin(heading))/d
    const speed=(car.vx*x+car.vz*z)/d
    const level=trim*this.amount*(1-ease((d/far-.65)/.35))/(1+(d/near)**1.43)
    const hz=(1250+10600/(1+d*.017))*(1-.38*sat(-ahead))*(cabin?.43:1)
    move(this.level.gain,level*(cabin?.51:1),at,.026)
    move(this.head.pan,clamp(right,-.89,.89),at,.024)
    move(this.shade.frequency,hz,at,.052)
    move(this.sound.playbackRate,p.pitch*clamp(1+speed/soundSpeed,.75,1.26),at,.022)
  }
  stop(at:number){
    if(this.done)return
    move(this.level.gain,0,at,.009)
    this.sound.stop(at+.055)
    this.done=true
  }
}

type Markers={start:RoutePoint,grid:boolean,launch:boolean,seen:Set<number>}
function rail(p:RoutePoint,side:number,clip:Clip,pitch:number):Place{
  const v=side*(p.width*.5+1.12)
  return {x:p.x+Math.cos(p.heading)*v,z:p.z+Math.sin(p.heading)*v,clip,pitch}
}

/** Keep session markers across menu pauses, photo mode, rewinds and
 * recoveries. A clock crossing alone cannot replay a start or a lap. */
export class VenueMix {
  private readonly races=new WeakMap<Session,Markers>()
  private readonly active:Voice[]=[]
  private readonly next=new Map<Place,number>()
  private check=0
  private follow=0
  private town=0
  private launch=0
  private last?:XZ
  constructor(readonly stage:Stage,private readonly bank:AudioBuffer){}
  get busy(){return !!this.last}
  private play(at:number,p:Place,amount=1){
    if(this.active.length>=5)return
    this.active.push(new Voice(this.stage.world,this.bank,p,at,amount))
    this.follow=0
  }
  /** A loose line at a new berth. Keep these taps out of the way
   * of an existing ferry, bell, start or finish signal. */
  rigging(at:number,p:XZ,amount:number,pitch:number){
    if(this.active.length)return false
    const metal=amount>.67||pitch>1.01
    this.play(at,{x:p.x,z:p.z,clip:metal?'mast':'berth',pitch},amount*(metal ? .62 : 1))
    return true
  }
  private local(at:number,car:Car,night:number,wind:number){
    if(this.check>at)return
    this.check=at+.094
    for(const p of places){
      if((this.next.get(p)??0)>at)continue
      const horn=p.clip==='ferry',bell=p.clip==='bell',deck=!horn&&!bell
      if(bell&&night>.53||!deck&&this.town>at)continue
      const radius=horn?179:bell?122:84
      const d2=distSq(car,p)
      if(d2>radius*radius)continue
      this.play(at+Math.sqrt(d2)/soundSpeed,p,deck?.74+.46*wind:1)
      if(!deck)this.town=at+14
      this.next.set(p,at+(horn?137:bell?184:14.5+3*p.pitch))
    }
  }
  private track(at:number,r:Session,car:Car){
    const {event,elapsed}=r
    if(event.field<2||r.result)return
    let m=this.races.get(r)
    if(!m){
      // Same start arch as render/raceDay.ts. Every event has its own grid length.
      const s=3+(event.field-1)*3.94+(event.field<4?12.42:6.96)
      this.races.set(r,m={start:sample(event.line,s),grid:false,launch:false,seen:new Set()})
    }
    if(!m.grid&&elapsed>=-2.84&&elapsed<-.63){
      m.grid=true
      if(at>=this.launch){
        this.play(at,rail(m.start,-1,'pennant',.846),.82)
        if(event.field>=6)this.play(at+.27,rail(sample(event.line,r.player.s+4),1,'winder',.85),.73)
        this.launch=at+2.7
      }
    }
    if(!m.launch&&elapsed>0&&r.player.s>=m.start.s-Math.max(9,car.speed*.44)){
      m.launch=true
      if(distSq(m.start,car)<28**2)this.play(at,rail(m.start,1,'banner',1.22))
    }
    const gate=r.gate
    const line=gate.finish||Math.abs(gate.s-gate.lap*event.lapLength)<.001
    if(!line||car.speed<6||m.seen.has(r.player.next))return
    if(distSq(gate,car)>Math.max(14,car.speed*.68)**2)return
    m.seen.add(r.player.next)
    this.play(at,rail(gate,-1,'stripe',1.07))
    const delay=Math.max(0,Math.min(.46,(gate.s-r.player.s)/car.speed-.416))
    this.play(at+delay,rail(gate,1,'reflex',1.05))
  }
  frame(at:number,car:Car,o:Listening){
    if(this.last&&distSq(this.last,car)>180**2)this.clear(at)
    const last=this.last??={x:car.x,z:car.z}
    last.x=car.x;last.z=car.z
    if(o.race)this.track(at,o.race,car)
    if(!o.race||o.race.elapsed>1.3)this.local(at,car,o.night??0,o.wind??0)
    if(at<this.follow||!this.active.length)return
    this.follow=at+.021
    const cabin=o.view?.toLowerCase()==='cockpit',heading=o.heading??car.heading
    let n=0
    for(const voice of this.active){
      if(voice.done||voice.end<=at)continue
      voice.follow(at,car,heading,cabin)
      this.active[n++]=voice
    }
    this.active.length=n
  }
  clear(at:number){
    for(const voice of this.active)voice.stop(at)
    this.active.length=0
    this.last=undefined
    this.follow=0
  }
}
