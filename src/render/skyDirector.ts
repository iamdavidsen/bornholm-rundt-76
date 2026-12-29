import type * as T from 'three/webgpu'
import {angle,clamp,damp,distance,ease,mix,type XYZ} from '../math'
import type {FlightFrame} from './makoFrame'
import type {Craft,FlightKind,Listener,Shot} from '../race/airspace'
import type {Island} from '../world/terrain'

export type SkyPhoto=FlightKind|'portal'
type Subject='director'|'jet'|'visitor'|SkyPhoto
type Setup='pursuit'|'crossing'|'eclipse'|'intercept'|'talon'|'anvil'|'needle'
const sequence:Setup[]=['pursuit','eclipse','anvil','intercept','talon','crossing','needle','intercept']
const names:Record<FlightKind,string>={lark:'Lark',mako:'Mako',needle:'Needle',talon:'Talon',anvil:'Anvil'}
// Camera ranges in metres. The Anvil gun bay alone is 66 m ahead of its pivot.
const range:Record<FlightKind,number>={lark:24,mako:26,needle:31,talon:40,anvil:199}
const {sin,cos,atan2,hypot}=Math
const bearing=(from:XYZ,to:XYZ)=>atan2(to.x-from.x,from.z-to.z)
const facing=(from:Craft,to:XYZ)=>Math.cos(bearing(from,to)-from.heading)

/** The sky tape restores poses and rounds into a reusable Airspace. Follow
 * identities and epochs only. Recorded pilots have no live steering goals,
 * so a chase is composed from the actual formation and incoming rounds. */
export class SkyDirector {
  readonly mic:Listener&{vy:number,tripod?:boolean,tripodHeading?:number}={
    x:0,y:0,z:0,vx:0,vy:0,vz:0,heading:0,tripod:false
  }
  label=''
  private subject?:Subject
  private setup:Setup='pursuit'
  private cue?:'iris'|'pass'|'recoil'
  private index=0
  private begin=0
  private span=0
  private last=-Infinity
  private mode=0
  private id=-1
  private epoch=-1
  private target=-1
  private targetEpoch=-1
  private shot=-1
  private born=0
  private side=1
  private azimuth=0
  private arc=0
  private sweep=0
  private high=0
  private hull?:number
  private launch=false
  // -1 is the standard camera, 0 the runway, 1–3 the timed crossings.
  private pass=-1
  private split=0
  private pan=0
  private tilt=0
  private elevation=0
  private roll=0
  private clearance=0
  private lost=Infinity
  private readonly point={x:0,y:0,z:0}
  private readonly velocity={x:0,y:0,z:0}
  private readonly centre={x:0,y:0,z:0}

  constructor(private lens:T.PerspectiveCamera,private ground:Island){}

  /** Only offer subjects actually present in this frozen frame. */
  subjects(a:FlightFrame){
    const choices:SkyPhoto[]=[]
    if(a.mode){
      for(const f of a.aircraft)if(f.active&&f.size>=.68&&!choices.includes(f.kind))choices.push(f.kind)
      if(this.portal(a))choices.push('portal')
    }
    return choices
  }
  title(subject?:SkyPhoto){return subject==='portal'?'Eclipse':subject?names[subject]:'Car'}
  private portal(a:FlightFrame){
    return a.mode===2&&a.gate.radius>.17&&(!a.gate.closing||a.gate.radius>.64)
  }
  // Avoid inbound jets still thousands of metres from the action.
  // The replay carries neither the road camera nor a live player cursor.
  private formation(a:FlightFrame){
    let n=0,x=0,z=0
    for(const f of a.aircraft)if(f.engaged){
      x+=f.x;z+=f.z;n++
    }
    const ref=a.aircraft.find(f=>f.active)??a.gate
    this.centre.x=n?x/n:ref.x
    this.centre.z=n?z/n:ref.z
  }
  private incoming(a:FlightFrame){
    let best=-Infinity,chosen:Shot|undefined
    for(const s of a.shots){
      if(!s.live||!s.guided||s.spent||!s.target?.engaged||s.target.epoch!==s.epoch)continue
      const d=distance(s,s.target)
      if(d<95||d>835||distance(this.centre,s.target)>775)continue
      if(s.target.kind==='anvil'&&distance(s.target,a.gate)<370)continue
      const score=Math.min(d,460)-110*(a.time-s.born)+(s.kind==='missile'?48:0)
      if(score>best){best=score;chosen=s}
    }
    return chosen
  }
  /** The Anvil can cross directly in front of the Eclipse. At the cut,
   * test several arcs around the gate against its projected flight path.
   * Keep the chosen arc fixed for the take to avoid hunting on a turn. */
  private reveal(a:FlightFrame,auto:boolean){
    const g=a.gate,ship=a.aircraft.find(f=>f.active&&f.kind==='anvil')
    this.sweep=0;this.high=0
    if(!ship||distance(g,ship)>680)return
    let best=-Infinity
    for(const pan of [0,.38,-.38,.71,-.71])for(const high of [0,.3,-.24]){
      let score=0
      for(let i=0;i<7;i++){
        const u=auto?i/6:.46,t=auto?u*this.span:0
        const yaw=g.heading+pan+this.side*mix(-.44,.38,u)
        const lift=high+mix(.19,.012,u)
        const dx=-sin(yaw)*cos(lift),dy=sin(lift),dz=cos(yaw)*cos(lift)
        const x=ship.x-g.x+ship.vx*t,y=ship.y-g.y+ship.vy*t-12,z=ship.z-g.z+ship.vz*t
        const d=clamp(x*dx+y*dy+z*dz,0,mix(348,288,u))
        const gap=hypot(x-d*dx,(y-d*dy)*1.48,z-d*dz)
        score+=Math.min(1,gap/158)-2*ease((94-gap)/53)
      }
      score-=Math.abs(pan)+Math.abs(high)*2
      if(score>best){best=score;this.sweep=pan;this.high=high}
    }
  }
  private quarry(a:FlightFrame,pilot:Craft){
    if(a.mode!==2)return
    let best=0,chosen:Craft|undefined
    for(const f of a.aircraft){
      if(!f.engaged||f.alien===pilot.alien)continue
      const d=distance(f,pilot)
      if(d<65||d>540)continue
      const score=facing(pilot,f)-.61-d*.0004-Math.abs(f.y-pilot.y)*.001
      if(score>best){best=score;chosen=f}
    }
    return chosen
  }
  private pilot(a:FlightFrame,alien:boolean,kind:Setup,preferred?:FlightKind){
    let best=-Infinity,chosen:Craft|undefined
    const anvil=a.aircraft.find(f=>f.active&&f.kind==='anvil')
    for(const f of a.aircraft){
      if(!f.active||f.alien!==alien||f.size<.68||preferred&&preferred!==f.kind)continue
      const d=distance(f,this.centre)
      if(!preferred&&!f.engaged&&d>770)continue
      const opponent=kind==='pursuit'&&this.quarry(a,f)
      // The first meters of a breach are inside the ring. Prefer a
      // clear silhouette and a short streaming move between equal pilots.
      const byRing=a.mode===2&&distance(f,a.gate)<134*a.gate.radius*(a.gate.showcase||1)
      const byHull=anvil&&anvil!==f&&distance(f,anvil)<103&&Math.abs(f.y-anvil.y)<71
      const travel=this.id<0&&this.index===0?0:Math.max(0,distance(this.mic,f)-210)
      const departure=kind==='crossing'&&d<555&&(f.phase==='climb'||f.phase==='launch'&&f.speed>28)
      const score=(kind===f.kind?8:0)+(opponent?2+facing(f,opponent):0)
        +(f.phase==='breach'?.72:0)+(f.engaged?.55:0)+Math.abs(f.turn)*.47
        +(departure?3.5:0)-d*.0025-(this.id===f.id?1.33:0)
        -(byRing||byHull?3.8:0)-Math.min(1.7,travel*.0028)
      if(score>best){best=score;chosen=f}
    }
    return chosen
  }
  /** Read the actual recorded sortie, even if the driver rewound or
   * arrived minutes later. Keep the two pilots and the pressure wave in
   * one take instead of following a random tracer during the crossover. */
  private moment(a:FlightFrame){
    const g=a.gate
    if(a.mode!==2||!g.showcase)return
    if(g.finale){
      if(g.closing&&g.age<2.53||!g.closing&&g.radius>.75&&
        a.aircraft.some(f=>f.phase==='inbound'&&distance(g,f)<522))return 'recoil'
    }else{
      const ship=a.aircraft[14]
      if(ship?.phase==='breach'&&ship.size>.6)return 'pass'
      if(!g.closing&&g.age<4.6)return 'iris'
    }
  }
  private select(a:FlightFrame,subject:Subject,reset:boolean,round?:Shot){
    this.formation(a)
    if(reset){this.index=0;this.id=-1}
    const auto=subject==='director'
    let setup:Setup=auto?sequence[this.index%sequence.length]:subject==='portal'?'eclipse':'crossing'
    if(a.mode===1)setup=auto&&this.index%2===0?'pursuit':'crossing'
    const cue=this.cue=auto?this.moment(a):undefined
    if(cue)setup=cue==='pass'?'anvil':'eclipse'
    const rocket=setup==='intercept'&&a.mode===2?(round??this.incoming(a)):undefined
    if(setup==='intercept'&&!rocket)setup='pursuit'
    const preferred=subject==='director'||subject==='portal'||subject==='jet'||subject==='visitor'?undefined:subject
    const visitor=a.mode===2&&(subject==='visitor'||preferred==='talon'||preferred==='anvil'||preferred==='needle'||
      setup==='talon'||setup==='needle'||setup==='anvil')
    let f=cue==='pass'?a.aircraft[14]:rocket?.target
    if(!cue&&!(setup==='eclipse'&&this.portal(a)&&(!auto||!a.gate.closing))){
      f??=this.pilot(a,visitor,setup,preferred)??(a.mode===2?this.pilot(a,!visitor,setup):undefined)
      if(!f&&!this.portal(a))f=a.aircraft.find(p=>p.active&&!p.alien)
      if(setup==='eclipse')setup='crossing'
    }
    this.begin=a.time
    this.subject=subject
    this.mode=a.mode
    this.setup=f?setup:'eclipse'
    this.id=f?.id??-1
    this.epoch=f?.epoch??a.gate.serial
    this.shot=rocket?a.shots.indexOf(rocket):-1
    this.born=rocket?.born??0
    const other=f&&setup==='pursuit'?this.quarry(a,f):undefined
    this.target=other?.id??-1
    this.targetEpoch=other?.epoch??-1
    this.side=this.index%3===1?-1:1
    this.launch=auto&&!!f&&(f.phase==='launch'||f.phase==='climb')
    // Keep this bearing even if the gate relocates during the pan.
    this.hull=f?.kind==='anvil'&&distance(f,a.gate)<448?bearing(f,a.gate):undefined
    this.lost=Infinity
    this.label=f?(rocket?'Intercept · ':'')+names[f.kind]:'The Eclipse'
    const waiting=auto&&a.mode===2&&sequence[(this.index+1)%sequence.length]==='intercept'
    this.span=!f?4.7:rocket?3.12:f.kind==='anvil'?5.66:setup==='pursuit'?4.14:waiting?5.36:3.88
    if(this.launch)this.span=f?.origin==='deck'?4.32:6.16
    this.pass=-1
    // Keep an approach and its crossing in the same take, including
    // when the replay starts mid-race or jumps to the final eight seconds.
    if(auto&&a.route&&a.car&&a.elapsed!==undefined){
      if(a.elapsed<2.6){
        this.pass=0
        this.span=clamp(3.35-a.elapsed,3.56,6.35)
      }else for(let i=0;i<a.route.crossings.length;i++){
        const until=a.route.crossings[i]-a.elapsed
        if(until<-.16)continue
        if(until<5.4){
          this.pass=i+1
          this.split=a.route.crossings[i]
          this.span=Math.max(2.87,until+.23)
        }else this.span=Math.max(2.87,Math.min(this.span,until-3.18))
        break
      }
    }
    if(!f)this.reveal(a,auto)
    if(cue)this.span=6.4
    this.index++
  }

  /** Position the camera on a moving arc. Filter the direction and bank
   * separately from translation so a fast pass never trails its mark. */
  private compose(a:FlightFrame,f:Craft|undefined,dt:number,edit:boolean,orbit:number,pitch:number,zoom:number){
    const auto=this.subject==='director',g=a.gate,t=a.time-this.begin
    const u=auto?mix(t/this.span,ease(t/this.span),.38):.46
    const side=this.side,p=this.point,v=this.velocity
    let yaw=g.heading,alt=.15,arc=this.sweep+side*mix(-.44,.38,u),radius=mix(348,288,u)
    let fov=43,bank=0,lead=0,rise=.017
    if(Number.isFinite(this.lost)){
      // Let the camera coast through the burst. The same slot may later
      // taxi on a completely different part of the island.
      const age=a.time-this.lost
      const k=dt*.52*Math.exp(-3.64*age)
      p.x+=v.x*k;p.y+=v.y*k;p.z+=v.z*k
      yaw=this.azimuth;alt=this.elevation;arc=this.arc
      radius=this.arm*(1+Math.exp(-1.78*age)*dt*(this.arm>125?.19:1.55))
      fov=damp(this.field,52,1.35,dt)
      lead=this.look;rise=this.lift
    }else if(!f){
      p.x=g.x;p.y=g.y;p.z=g.z
      v.x=v.y=v.z=0
      if(this.cue==='recoil'){
        radius=342-40*u;arc=-.16+.29*u
        alt=.084+.076*u
      }else radius*=(this.cue?1:.68+.32*g.radius)*(g.showcase||1)
      alt=this.high+mix(.19,.012,u)
      fov=48
    }else{
      p.x=f.x;p.y=f.y;p.z=f.z
      v.x=f.vx;v.y=f.vy;v.z=f.vz
      const big=f.kind==='anvil'
      yaw=f.heading
      radius=range[f.kind]*mix(1.23,.9,u)
      bank=auto?clamp(-f.bank*.17,-.22,.22):0
      alt=(big?.19:.24)-.52*f.pitch
      if(this.pass>=0&&a.car&&a.elapsed!==undefined){
        const wide=ease((this.lens.aspect-.58)/1.08)
        const left=this.split-a.elapsed
        if(this.pass===0){
          // A moving nose camera, looking back through the start arch.
          const phase=ease((a.elapsed+3)/6.7)
          arc=Math.PI+mix(.27+.36*wide,.11+.25*wide,phase)
          radius=mix(26,32,phase)
          alt=mix(.19,.084,phase)
          fov=42
        }else if(this.pass<3){
          // Bank across the course, keeping the approaching car beyond
          // the wing. Each pass comes from a different side of the road.
          const phase=ease((3.1-left)/3.2),first=this.pass===1
          arc=(first?mix(-.748,-.53,wide):mix(.76,.56,wide))*atan2(first?178:130,145*left)
          radius=mix(first?29:40,34,phase)
          alt=first?mix(.14,.43,phase):mix(.39,.55,phase)
          fov=40+phase*6
        }else{
          // Look down the approach behind the Mako. Rise to see the
          // car and timing line beneath the aircraft at the crossover.
          const phase=ease((3.17-left)/3.11)
          arc=mix(-1.04,-.62,phase)*(.77+.23*wide)
          radius=mix(26,39-6*wide,phase)
          alt=mix(.16,.31,phase)
          fov=39+13*ease(1-(left+.1)/(2.82-1.38*wide))
        }
        radius*=clamp(.643/this.lens.aspect,1,2.4)
      }else if(this.setup==='pursuit'){
        const q=a.aircraft[this.target]
        if(q?.active&&q.epoch===this.targetEpoch){
          const d=distance(f,q),delta=angle(bearing(f,q)-f.heading)
          const align=ease((d-47)/69)*ease((1.38-Math.abs(delta))/.65)
          yaw+=delta*.78*align
          alt=mix(alt,.086-atan2(q.y-f.y,d),align*.84)
        }
        arc=side*mix(.37,-.13,u)
        radius*=1.08
        fov=46
        lead=side*.095;rise=.062
      }else if(this.setup==='intercept'){
        // Reverse angle on the pursued aircraft. Keep the approaching
        // missile in the upper frame, hold the line as it crosses the lens.
        const s=a.shots[this.shot]
        if(s?.live&&s.born===this.born&&distance(f,s)>62){
          yaw=bearing(f,s);alt=.082-atan2(s.y-f.y,distance(f,s))
        }else{yaw=this.azimuth;alt=this.elevation}
        arc=side*mix(-.31,.45,u)
        radius*=mix(1.08,1.52,ease(u))
        fov=47
        lead=side*.112;rise=.055
      }else if(this.launch){
        // Start ahead of the nose with the catapult or strip behind it,
        // then let the jet draw level and show the wheels folding away.
        arc=side*mix(2.84,.93,u)
        alt=mix(.19,.37,u)
        radius*=1.24
        lead=-sin(arc)*.09
        fov=40
      }else if(big){
        // Frame the carrier-sized hull against the portal on exit.
        // The hull is deepest below its pivot and long along the nose.
        yaw=this.hull??f.heading
        arc=side*(auto?mix(-.77,.62,u):.63)
        alt=auto?mix(.24,.062,u):.19
        rise=-.058
        fov=44
      }else{
        arc=side*(auto?mix(1.68,.37,u):.76)
        alt+=auto?mix(.24,-.086,u):.12
        lead=-sin(arc)*.114
        rise=.012
        fov=f.alien?40:37
      }
    }
    this.arm=radius;this.field=fov;this.look=lead;this.lift=rise;this.arc=arc
    if(edit){
      this.azimuth=yaw;this.elevation=alt;this.roll=bank
    }else{
      const step=Math.min(1.7,196/radius)*dt
      this.azimuth+=clamp(angle(yaw-this.azimuth)*(1-Math.exp(-5.3*dt)),-step,step)
      this.elevation+=clamp(damp(this.elevation,alt,4.1,dt)-this.elevation,-step,step)
      this.roll=damp(this.roll,bank,3.8,dt)
    }
    const heading=this.azimuth+arc+orbit
    const lift=clamp(this.elevation+pitch,-1.16,1.34)
    const arm=radius*cos(lift),x=p.x-sin(heading)*arm,z=p.z+cos(heading)*arm
    const y=p.y+radius*sin(lift)
    // A boom low over an escarpment needs clearance along the sightline
    // too. Raise immediately, float back down after clearing the ridge.
    const min=f?.phase==='launch'||f?.phase==='climb'?2.5:19
    let clear=0
    for(let i=0;i<6;i++){
      const w=i/6
      const floor=Math.max(0,this.ground.height(mix(x,p.x,w),mix(z,p.z,w)))
      clear=Math.max(clear,(floor+min*(1-w)-mix(y,p.y,w))/(1-w))
    }
    this.clearance=edit||!dt?clear:Math.max(clear,damp(this.clearance,clear,3.8,dt))
    const lens=this.lens
    if(lens.view?.enabled)lens.clearViewOffset()
    lens.near=.22
    const ratio=clamp(1.55/lens.aspect,1,1.83)
    const scale=clamp(zoom,.34,4)
    lens.fov=clamp(Math.atan(Math.tan(fov*Math.PI/360)*ratio/scale)*360/Math.PI,10,89)
    lens.position.set(x,y+this.clearance,z)
    if(this.pass>=0&&a.car){
      // Nudge the composition toward the real car without throwing the
      // jet off screen if the player misses a turn or returns to the road.
      const car=a.car,dx=car.x-x,dz=car.z-z
      const turn=angle(atan2(dx,-dz)-heading)
      const dip=atan2(car.y+.66-lens.position.y,hypot(dx,dz))+lift
      const weight=.41*ease((1.87-Math.abs(turn))/.9)
      const safe=clamp(.78*lens.aspect*Math.tan(lens.fov*Math.PI/360)-7.78/radius,.055,.212)
      const pan=clamp(turn*weight,-safe,safe)
      const tilt=clamp(dip*weight,-.29,.168)
      const rate=dt*.44
      lead=this.pan=edit?pan:this.pan+clamp(damp(this.pan,pan,8,dt)-this.pan,-rate,rate)
      rise=this.tilt=edit?tilt:this.tilt+clamp(damp(this.tilt,tilt,8,dt)-this.tilt,-rate,rate)
    }
    const right=radius*lead/scale
    lens.lookAt(p.x+cos(heading)*right,p.y+radius*rise/scale,p.z+sin(heading)*right)
    lens.rotateZ(this.roll)
    lens.updateProjectionMatrix()
    lens.updateMatrixWorld()
  }
  private arm=0
  private field=0
  private look=0
  private lift=0

  /** Orbit and elevation are in radians, zoom is optical magnification.
   * A cut zeroes the listener's velocity and invalidates temporal history. */
  shoot(a:FlightFrame,dt:number,cut:boolean,subject:Subject,orbit=0,pitch=0,zoom=1):boolean{
    const auto=subject==='director',age=a.time-this.begin
    let edit=cut||this.mode!==a.mode||this.subject!==subject||a.time<this.last-.001||a.time-this.last>.5
    const f=a.aircraft[this.id]
    if(edit)this.select(a,subject,true)
    else{
      const cue=auto?this.moment(a):undefined
      const missing=this.id<0?a.gate.serial!==this.epoch||!this.cue&&a.gate.radius<.13:
        !f?.active||f.epoch!==this.epoch
      if(auto&&missing&&!Number.isFinite(this.lost)){
        this.lost=a.time
        this.span=Math.min(this.span,Math.max(2.84,age+(this.id<0?0:1.12)))
      }
      const wanted=subject==='portal'&&this.id>=0&&this.portal(a)||
        subject==='visitor'&&!f?.alien&&a.mode===2&&a.aircraft.some(p=>p.alien&&p.active&&p.size>=.68)
      const rocket=auto&&age>=2.86&&sequence[this.index%sequence.length]==='intercept'&&a.mode===2?
        this.incoming(a):undefined
      const catapult=auto&&a.mode===1&&age>=2.86&&this.setup==='pursuit'&&
        a.aircraft.some(p=>p.origin==='deck'&&p.phase==='launch'&&p.speed>60&&distance(p,this.mic)<650)
      if(wanted||auto&&(cue!==this.cue||!cue&&(age>=this.span||rocket||catapult))||missing&&!auto){
        this.select(a,subject,false,rocket)
        edit=true
      }
    }
    this.compose(a,a.aircraft[this.id],Math.max(0,dt),edit,orbit,pitch,zoom)
    this.last=a.time
    const {position:p,matrixWorld}=this.lens,m=this.mic
    if(edit||dt<=0)m.vx=m.vy=m.vz=0
    else{
      m.vx=(p.x-m.x)/dt;m.vy=(p.y-m.y)/dt;m.vz=(p.z-m.z)/dt
      if(hypot(m.vx,m.vy,m.vz)>540){edit=true;m.vx=m.vy=m.vz=0}
    }
    m.x=p.x;m.y=p.y;m.z=p.z
    m.heading=atan2(-matrixWorld.elements[8],matrixWorld.elements[10])
    return edit
  }
}
