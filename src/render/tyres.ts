import * as T from 'three/webgpu'
import {Quads} from './effectQuads'
import {Rain} from './rain'
import {attribute,cameraPosition,mix as blend,positionGeometry,smoothstep,step,texture,uniform,varying,vec3} from 'three/tsl'
import {clamp,ease,mix,random,sat,TAU} from '../math'
import type {Car} from '../drive/physics'
import type {Strike} from '../world/breakaway'
import type {Island} from '../world/terrain'
import type {SkyFrame} from '../world/conditions'
import type {VehicleVisual} from './vehicles'
import {SUN,lakeLight,lakeSparkle,twilight} from './lighting'

type Entrant={car:Car,rig:VehicleVisual}
type Wheel=Car['wheels'][number]
const path=(import.meta.env?.BASE_URL??'/')+'fx/'
const MARKS=4096, PARTICLES=1152

// Two reusable draws for the entire field. Falling rain adds one batch.
// Each windscreen has its own layer only in the driver's view.
class Contact {
  mx=0;mz=0;rx=0;rz=0
  marking=false
  opacity=0
  ink=0
  wear=0
  heat=0
  pickup=0
  puff=0
  grit=0
  x:number
  z:number
  ground:Wheel['surface']|null
  constructor(w:Wheel,rng:()=>number){
    this.x=w.x;this.z=w.z
    this.ground=w.grounded?w.surface:null
    this.wear=4*rng()
    this.puff=rng()
    this.grit=rng()
  }
}

// Wheel heights give the road grade independently of acceleration and
// braking. As in roadSurface, standing water drains off a steep slope.
// Vary broad patches smoothly in metres rather than changing per cell or
// relying on a GPU readback of the fine puddle texture.
function roadWater(car:Car,w:Wheel){
  if(w.surface!=='asphalt'||w.rain>=1)return 1
  const wheels=car.wheels,a=wheels[0].y,b=wheels[1].y,c=wheels[2].y,d=wheels[3].y
  const grade=(a+b-c-d)/2/car.spec.wheelbase,bank=(b+d-a-c)/2/car.spec.track
  const level=1-ease((grade*grade+bank*bank-.0007)/.0111)
  const basin=.5+.3*Math.sin(w.x*.147+w.z*.093)+.2*Math.sin(w.z*.24-w.x*.16)
  return mix(.36+.34*basin*level,1,w.rain)
}

class Tracks {
  readonly batch:Quads
  private readonly time=uniform(0)
  private readonly head=uniform(0)
  private readonly range=uniform(0)
  private serial=0
  private expires=0
  constructor(scene:T.Scene,private island:Island){
    const tread=new T.TextureLoader().load(path+'tread.webp')
    tread.wrapT=T.RepeatWrapping
    tread.anisotropy=8
    const material=new T.MeshBasicNodeMaterial({color:0x100e0e,polygonOffset:true,
      polygonOffsetFactor:-.7,polygonOffsetUnits:-1})
    // Ink contains pressure, surface, expiry and write index. Fade before
    // overwriting even when an entire pack lays down tracks on the same bend.
    const ink=attribute('ink','vec4'),mask=texture(tread)
    // The local atlas packs independent linear masks. A sharp raised lip
    // borders compacted sand. Lateral slip erases the tread pattern.
    const loose=step(.5,ink.y),grass=step(3.5,ink.y),deposit=step(4.5,ink.y)
    const sand=step(1.5,ink.y).mul(grass.oneMinus())
    const smudge=ink.y.sub(2).saturate()
    const rim=mask.a.oneMinus().mul(sand)
    const compressed=blend(mask.b,mask.g.mul(.92),smudge.mul(.82))
    const grain=blend(blend(mask.r,mask.g,loose),compressed,sand)
    const rubber=vec3(.006,.005,.005)
    const earth=blend(vec3(.041,.025,.018),vec3(.044,.045,.009),grass)
    const dry=blend(blend(rubber,earth,loose),vec3(.38,.275,.17),deposit)
    const beach=blend(vec3(.192,.128,.073),vec3(1.32,1.115,.842),smoothstep(.03,.31,rim))
    material.colorNode=blend(dry,beach,sand)
    const age=smoothstep(0,blend(6,2,loose.mul(sand.oneMinus())),ink.z.sub(this.time))
    const slot=smoothstep(0,384,ink.w.add(MARKS).sub(this.head))
    const distance=positionGeometry.sub(cameraPosition).length().div(this.range)
    const fade=varying(ink.x.mul(age).mul(slot).mul(smoothstep(.64,1,distance).oneMinus()))
    material.opacityNode=fade.mul(grain.add(rim.mul(.59)).saturate())
    this.batch=new Quads(scene,MARKS,'Rubber, compacted ruts & sand shoulders',-5,tread,material)
  }
  private pair(i:number,x:number,z:number,rx:number,rz:number,s:number,alpha:number,kind:number,end:number){
    for(let k=0;k<2;k++){
      const px=x+(k?rx:-rx),pz=z+(k?rz:-rz)
      this.batch.vertex(i+k*9,px,this.island.height(px,pz)+.009,pz,k,s,alpha,kind,end,this.serial)
    }
  }
  trace(p:Contact,w:Wheel,width:number,opacity:number,deposit:boolean){
    if(!p.marking && !opacity)return
    if(!p.marking){
      p.mx=p.x;p.mz=p.z
      p.rx=p.rz=p.opacity=0
    }
    const dx=w.x-p.mx,dz=w.z-p.mz,length=Math.sqrt(dx*dx+dz*dz)
    p.marking=opacity>0
    const sand=w.surface==='sand'
    const kind=opacity===0?p.ink:deposit?5:w.surface==='asphalt'?0:sand?2+w.slip:w.surface==='grass'?4:1
    p.ink=kind
    const step=sand?.42:kind?.55:.39
    if(length<(opacity?step:.025))return
    const flip=dx*p.rz-dz*p.rx<0?-1:1
    const rx=-dz/length*width*flip,rz=dx/length*width*flip
    if(!p.rx&&!p.rz){p.rx=rx;p.rz=rz}
    // Distance sampling keeps curvature and decal density independent of fps.
    const n=opacity?Math.floor(length/step):Math.ceil(length/step)
    const segment=opacity?step:length/n
    // Wheel paths through a thin film re-wet quickly. Reuse the rubber
    // grooves and fade curve, with the tyre circumference driving the UV.
    const washed=w.damp>.076&&kind===0
    const end=this.time.value+(washed?3.26:kind===0?38:sand?32:kind===4?8:13)
    this.expires=Math.max(this.expires,end)
    const a=p.opacity
    for(let k=1;k<=n;k++){
      const i=(this.serial%MARKS)*36
      this.pair(i,p.mx,p.mz,p.rx,p.rz,p.wear,p.opacity,kind,end)
      p.mx+=dx*segment/length;p.mz+=dz*segment/length
      p.rx=rx;p.rz=rz
      p.wear+=segment/(sand||washed?TAU*w.spec.radius:2.87)
      p.opacity=mix(a,opacity,k/n)
      this.pair(i+18,p.mx,p.mz,rx,rz,p.wear,p.opacity,kind,end)
      p.wear%=1
      this.serial++
    }
  }
  update(dt:number,quality:number){
    this.time.value+=dt
    this.range.value=112*quality
    if(this.expires<this.time.value){
      if(this.serial)this.clear()
      return
    }
    const start=this.head.value
    this.batch.commit(Math.min(MARKS,this.serial),start%MARKS,this.serial-start)
    this.head.value=this.serial
  }
  clear(){
    this.batch.commit(0)
    this.serial=this.head.value=this.time.value=this.expires=0
  }
}

class Driver {
  readonly contacts:Contact[]
  readonly rng:()=>number
  readonly rig:VehicleVisual
  x=0;z=0;vx=0;vz=0
  frame=0
  gear=0
  peak=0
  impact=0
  impactStamp=0
  landing=0
  lastHit=1
  lastPop=1
  flame=0
  delay=0
  event=0
  constructor({car,rig}:Entrant){
    this.rig=rig
    this.rng=random(1976+rig.spec.id*371)
    this.contacts=car.wheels.map(w=>new Contact(w,this.rng))
  }
  remember(car:Car,frame:number,dt:number){
    this.x=car.x;this.z=car.z
    this.vx=car.vx;this.vz=car.vz
    this.gear=car.gear
    this.peak=Math.max(car.throttle,this.peak*Math.exp(-dt*2.8))
    this.impact=car.impact
    this.impactStamp=car.impactStamp
    this.landing=car.landing
    this.frame=frame
  }
}

class Particle {
  x=0;y=0;z=0
  vx=0;vy=0;vz=0
  r=0;g=0;b=0;alpha=0
  age=0;life=0
  size=0;spin=0;angle=0
  tile=0;next=-1;tail=-1
}

/** Call once per rendered simulation frame after posing the camera and rigs.
 * The scene keeps both buffers across restarts. clear() drops all history. */
export class TyreEffects {
  private readonly tracks:Tracks
  private readonly spray:Quads
  private readonly particles=Array.from({length:PARTICLES},()=>new Particle())
  private readonly bins=new Int32Array(320)
  private readonly right=new T.Vector3()
  private readonly up=new T.Vector3()
  private readonly view=new T.Vector3()
  private readonly axis=new T.Vector3()
  private readonly across=new T.Vector3()
  private readonly origin=new T.Vector3()
  private drivers=new WeakMap<Car,Driver>()
  private count=0
  private drawn=0
  private frame=0
  private rng=random(7607)
  private shower?:Rain
  get wiperPhase(){return this.shower?.wiperPhase??0}
  private conditions?:SkyFrame
  private cockpit=false
  private preview?:Entrant
  private skyTime=0
  private water?:T.Texture
  private wet=false
  private clock=0
  private readonly tint=new T.Color()
  private lampX=0;private lampZ=0;private along=0;private acrossRoad=0;private night=0
  private lamps=false
  private readonly tails=new Float32Array(32)
  private readonly hit=new WeakSet<Strike>()
  private readonly settled=new WeakSet<Strike>()
  private readonly eyePrev=new T.Vector3()
  private readonly eyeVelocity=new T.Vector3()
  constructor(private scene:T.Scene,private island:Island){
    this.tracks=new Tracks(scene,island)
    const map=new T.TextureLoader().load(path+'wake.webp')
    map.flipY=false
    const mat=new T.MeshBasicNodeMaterial({map,vertexColors:true})
    // Interpolate signed clearance above the local terrain. This softens the
    // dust/road intersection without a scene depth copy or an extra pass.
    mat.opacityNode=smoothstep(.017,.30,attribute('clearance','float'))
    this.spray=new Quads(scene,PARTICLES+192,'Tyre haze, stones & exhaust',2,map,mat)
  }
  setConditions(frame:SkyFrame,cockpit:boolean,preview?:Entrant){
    this.preview=preview
    this.conditions=frame
    this.cockpit=cockpit
  }
  private quad(tile:number,x:number,y:number,z:number,ux:number,uy:number,uz:number,
    vx:number,vy:number,vz:number,r:number,g:number,b:number,a:number,ground?:Island){
    if(this.drawn>=this.spray.capacity)return
    const i=40*this.drawn++,u=(tile&3)*.25+.004,v=(tile>>2)*.125+.002
    this.spray.vertex(i,   x-ux-vx,y-uy-vy,z-uz-vz,u,     v+.121,r,g,b,a,ground)
    this.spray.vertex(i+10,x+ux-vx,y+uy-vy,z+uz-vz,u+.242,v+.121,r,g,b,a,ground)
    this.spray.vertex(i+20,x-ux+vx,y-uy+vy,z-uz+vz,u,     v,     r,g,b,a,ground)
    this.spray.vertex(i+30,x+ux+vx,y+uy+vy,z+uz+vz,u+.242,v,     r,g,b,a,ground)
  }
  private billboard(tile:number,x:number,y:number,z:number,w:number,h:number,angle:number,
    r:number,g:number,b:number,a:number){
    const c=Math.cos(angle),s=Math.sin(angle),u=this.right,v=this.up
    if(tile>=16&&tile<24||tile>=28){
      // Long stalks and sand fans rotate as a whole. Clouds merely
      // rotate their detail within a broader, horizontally spread volume.
      this.quad(tile,x,y,z,(u.x*c+v.x*s)*w,(u.y*c+v.y*s)*w,(u.z*c+v.z*s)*w,
        (v.x*c-u.x*s)*h,(v.y*c-u.y*s)*h,(v.z*c-u.z*s)*h,r,g,b,a,tile>=28?this.island:undefined)
      return
    }
    this.quad(tile,x,y,z,u.x*c*w+v.x*s*h,u.y*c*w+v.y*s*h,u.z*c*w+v.z*s*h,
      v.x*c*h-u.x*s*w,v.y*c*h-u.y*s*w,v.z*c*h-u.z*s*w,r,g,b,a,tile<8||tile===11||tile>=24?this.island:undefined)
  }
  private emit(p:Contact,w:Wheel,car:Car,dt:number,lod:number,load:number,slip:number){
    const road=w.surface==='asphalt',grass=w.surface==='grass',sand=w.surface==='sand'
    const rear=!w.front,speed=Math.min(48,car.speed)
    // Friction power feeds a short-lived heat reservoir. A warm spinning
    // driven tyre can smoke at walking pace. A momentary lock-up only puffs.
    const work=road?w.scrubbing*Math.hypot(w.fx,w.fy):0
    const target=ease((work-2900)/25100)
    p.heat+=(target-p.heat)*(1-Math.exp(-dt*(target>p.heat?2.45:1.9)))
    const spin=Math.abs(car.forwardSpeed-w.tread)
    const burnout=road&&rear?ease((spin-3)/6)*ease((14-speed)/7):0
    const speedFactor=sat((speed+Math.min(spin,12)-.9)/12)
    const rub=ease((slip-.24)/.7)
    const strength=load*speedFactor*(road?rub:grass?.48:w.surface==='rock'?.20:1)
    if(strength<.012)return
    const heading=car.heading+w.steer,c=Math.cos(heading),s=Math.sin(heading),side=Math.sign(w.right)
    const rnd=this.rng,scatter=1+.8*slip,toss=ease((speed-24)/21)
    const id=this.island.cell(w.x,w.z),land=this.island.cover?.[id]
    const crop=grass&&(land===2||land===9),tree=grass&&land===3
    const heat=road?p.heat:0,backward=Math.sign(w.tread||car.forwardSpeed)
    const shade=this.island.shade[id]/255
    // Fractional emission debt is independent per wheel. Backdate births
    // along the swept tread to avoid bands of clumped particles at low fps.
    const landing=road?0:ease((car.landing-1.57)/3.9)
    const rate=13+speed*2.08+burnout*(18+18*heat)+landing*82
    // Leave room for near-wheel detail even when a large field bunches
    // up. Distant cars still contribute the fine dust over the race line.
    const budget=1-.63*ease((this.count-.61*PARTICLES)/(.27*PARTICLES))*(1-lod)
    const count=dt*rate*(rear||road?1:.38)*(.12+.88*lod)*Math.sqrt(strength)*budget
    p.puff+=count
    while(p.puff>=1&&this.count<PARTICLES){
      const f=1-(p.puff-=1)/count
      const q=this.particles[this.count++]
      const low=rnd()<(road?.32:sand?.62:.5)*lod
      const lateral=side*(.35+rnd()*1.7)*scatter+(car.yawRate*w.arm)*.16
      const back=(.3+speed*(low?.14:.042)+Math.min(spin,20)*(low?.16:.076))*backward
      const advect=low?.32:.28
      q.x=mix(p.x,w.x,f)+side*c*rnd()*.086
      q.z=mix(p.z,w.z,f)+side*s*rnd()*.086
      const base=this.island.height(q.x,q.z)
      q.y=base+(low?.094:.165)+(crop?.19:0)
      q.vx=car.vx*advect-s*back+c*lateral
      q.vz=car.vz*advect+c*back+s*lateral
      // Launch tangentially to the grade so the wake clears steep quarry climbs.
      const rise=(this.island.height(q.x+.08*q.vx,q.z+.08*q.vz)-base)/.08
      q.vy=1.44*landing+(.56+rnd()*(low?1.14:1.75))*(road?1.21+.28*heat:sand?1.64:1+.45*toss)+clamp(rise,-.61,2.4)
      q.age=-dt*f
      q.life=(low?.25+rnd()*.13:1.02+rnd()*.71)*(road?.81+.68*heat+.32*burnout:sand?.89:1)
      q.size=(low?.48+.52*rnd():1.26+1.37*rnd())*(.78+.22*speedFactor+.13*toss+.13*heat)
      q.angle=rnd()*TAU
      q.spin=(rnd()-.5)*(low?3.5:1.75)
      q.tile=low?(sand?28+(rnd()*4|0):6+(rnd()*2|0)):road?24+(rnd()*4|0):(rnd()*6|0)
      const light=(.77+rnd()*.46)*(1-.59*shade)*(low?sand?.49:.68:1)
      q.r=(road?.81:grass?.51:sand?1.15:.75)*light
      q.g=(road?.88:grass?.38:sand?.91:.52)*light
      q.b=(road?1:grass?.21:sand?.621:.32)*light
      const density=road?.49+.315*heat+.09*burnout:grass?.87:sand?low?1.59:1.23:1.08
      q.alpha=(low?.39:.27)*Math.sqrt(strength)*(rear||road?1:.72)*scatter*density
    }
    p.puff%=1
    if(road||lod<.17)return
    // Sand leaves short, bright fans of grains, stone bounces, and torn
    // leaves stay aloft much longer than the grit from a gravel road.
    const chips=dt*(12+speed*1.22)*lod*strength*scatter*(rear?1:.42)*(grass?1.92:sand?1.27:1)
    p.grit+=chips
    while(p.grit>=1&&this.count<PARTICLES){
      const f=1-(p.grit-=1)/chips
      const q=this.particles[this.count++]
      const lateral=side*(rnd()*5-1)*scatter
      const kick=(1+rnd()*speed*.24+Math.min(spin,25)*.21)*backward
      q.x=mix(p.x,w.x,f);q.z=mix(p.z,w.z,f)
      q.y=this.island.height(q.x,q.z)+(crop?.42:grass?.196:.068)
      q.vx=c*lateral-s*kick
      q.vz=s*lateral+c*kick
      q.vy=.62+rnd()*(1.55+speed*.052)*scatter
      q.age=-dt*f
      q.angle=rnd()*TAU
      q.spin=(rnd()-.5)*53
      if(grass){
        // A grass blade travels with the car before peeling away in
        // the slipstream. This places a comet of chaff above tall grain.
        const gust=.35+.44*rnd()
        q.vx+=car.vx*gust;q.vz+=car.vz*gust
        q.vy+=crop?3.16:2.06
        q.life=.56+rnd()*.38
        q.size=.041+rnd()*.097
        q.tile=crop?(rnd()<.41?19:17):16+(rnd()*3|0)
        const light=(1.08-.46*shade)*(.41+rnd()*.97)
        q.r=(crop?.97:tree?.205:.415)*light
        q.g=(crop?.573:tree?.243:.433)*light
        q.b=(crop?.112:.066)*light
        q.alpha=1
      }else if(sand){
        q.vx+=car.vx*.48;q.vz+=car.vz*.48
        q.vy+=.48+1.23*rnd()
        q.life=.23+rnd()*.174
        q.size=.115+rnd()*.214
        q.tile=20+(rnd()*4|0)
        const light=.21+rnd()**2*1.72
        q.r=light;q.g=light*.804;q.b=light*.595;q.alpha=.88
      }else{
        q.life=.32+rnd()*.31
        q.size=.013+rnd()**2*.035
        q.tile=rnd()<.48?13:14
        const l=.06+rnd()**2*.54
        q.r=l;q.g=l*.76;q.b=l*.5;q.alpha=.96
      }
    }
    p.grit%=1
  }
  // Light through a short sheet of water picks up the sky, with the
  // strongest forward scattering when driving towards the low sun.
  private lightWater(vehicles:readonly Entrant[]){
    const player=vehicles[0]?.car
    this.lamps=!!vehicles[0]?.rig.lampsOn
    const sky=lakeLight.value,glint=lakeSparkle.value
    const night=this.night=twilight.value
    const light=1-.29*night
    this.tails.fill(0)
    if(player&&night>.05){
      for(const {car,rig} of vehicles)this.tails[rig.spec.id]=night*((rig.lampsOn?.089:0)+.25*car.brake)
      this.lampX=player.x;this.lampZ=player.z
      this.along=Math.sin(player.heading);this.acrossRoad=Math.cos(player.heading)
    }
    const halo=.13+1.58*ease((SUN.dot(this.view)-.51)/.49)**2
    this.tint.setRGB(.63*light*sky.x+glint.x*halo+.046*night,.77*light*sky.y+glint.y*halo+.059*night,.96*light*sky.z+glint.z*halo+.069*night)
  }
  // Warm pools on suspended droplets in the driver's headlight cone.
  private beam(x:number,z:number){
    if(!this.lamps||this.night<=.05)return 0
    const px=x-this.lampX,pz=z-this.lampZ
    const distance=px*this.along-pz*this.acrossRoad
    if(distance<1.6||distance>35)return 0
    const side=Math.abs(px*this.acrossRoad+pz*this.along)
    return this.night*ease(1.47-side/(.86+distance*.276))*(1-ease((distance-6)/29))
  }
  private rainContact(d:Driver,car:Car,dt:number,lod:number,range:number){
    for(let i=0;i<4;i++){
      const p=d.contacts[i],w=car.wheels[i]
      if(w.grounded&&w.wet&&p.ground===w.surface){
        const road=w.surface==='asphalt',sand=w.surface==='sand'
        const load=Math.sqrt(sat(w.load/w.rest))
        const trace=range<(road?68:112)&&car.speed>.6&&(!w.front||w.slip>.3)
        const alpha=!trace||w.surface==='rock'?0:road?.86+.13*w.slip:sand?.74:(w.surface==='grass'?.43:.61)*(.87+.53*w.slip)
        const width=(w.front?.145:.165)*(sand?1.56:road?1.1:1.28)
        const water=ease((w.damp-.076)/.87)
        this.tracks.trace(p,w,width,alpha*load*(road?water:1),false)
        this.atomize(p,w,car,dt,lod,load*Math.sqrt(water*roadWater(car,w)),w.front?-1:d.rig.spec.id)
      }else p.marking=false
      p.x=w.x;p.z=w.z;p.ground=w.grounded&&w.wet?w.surface:null
    }
  }
  private atomize(p:Contact,w:Wheel,car:Car,dt:number,lod:number,load:number,tail:number){
    // Displaced water scales with swept distance, even under a locked
    // wheel. A spinning driven wheel can also fling a jet at low speed.
    const speed=Math.min(48,Math.max(car.speed,.63*Math.abs(w.tread)))
    const spray=load*ease((speed-2.7)/19)
    if(spray<.02)return
    const paved=w.surface==='asphalt'||w.surface==='rock'
    const grass=w.surface==='grass',sand=w.surface==='sand'
    const a=car.heading+w.steer,c=Math.cos(a),s=Math.sin(a)
    const outer=Math.sign(w.right),backward=Math.sign(w.tread||car.forwardSpeed||1)
    const id=this.island.cell(w.x,w.z),land=this.island.cover?.[id]
    const crop=grass&&(land===2||land===9)
    const light=1-.52*this.island.shade[id]/255
    const rnd=this.rng,swirl=1+.56*w.slip
    const budget=1-.79*ease((this.count-.55*PARTICLES)/(.32*PARTICLES))*(1-lod)
    const count=dt*(17+1.14*speed)*spray*(w.front?.42:1)*(.13+.87*lod)*budget
    p.puff+=count
    while(p.puff>=1&&this.count<PARTICLES){
      const f=1-(p.puff-=1)/count
      const q=this.particles[this.count++]
      q.tail=tail
      const near=rnd()<.48*lod
      const side=outer*(.46+rnd()*(w.front?3.5:2.22))*swirl
      const kick=(speed*.044+.12*Math.min(Math.abs(w.tread),38))*backward
      const advect=near?.63:.36
      q.x=mix(p.x,w.x,f);q.z=mix(p.z,w.z,f)
      const floor=this.island.height(q.x,q.z)
      q.y=floor+(near?.069:.155)
      q.vx=car.vx*advect-s*kick+c*side
      q.vz=car.vz*advect+c*kick+s*side
      const rise=(this.island.height(q.x+.08*q.vx,q.z+.08*q.vz)-floor)/.08
      q.vy=(.78+rnd()*(near?1.84:2.8))*spray+clamp(rise,-.9,3)
      q.age=-f*dt
      q.life=near?.22+.097*rnd():.57+.36*rnd()
      q.size=(near?.63+.49*rnd():1.06+1.37*rnd())*swirl
      q.angle=rnd()*TAU
      q.spin=(rnd()-.5)*1.4
      q.tile=near?6+(rnd()*2|0):rnd()*6|0
      const brightness=light*(.69+rnd()*.54)*(near?.74:1)*(paved?1:.64)
      q.r=(paved?1:grass?.52:.70)*brightness
      q.g=(paved?1:grass?.35:sand?.47:.36)*brightness
      q.b=(paved?1:grass?.13:sand?.22:.16)*brightness
      q.alpha=(near?.51:.29)*spray*(w.front?.78:1)*(paved?1:grass?.36:.52)
    }
    p.puff%=1
    // Larger drops keep their momentum longer, breaking into fine
    // streaks. Wet gravel throws heavy flecks, wet grass torn stems.
    if(!lod)return
    const drops=dt*(12+speed*1.14)*spray*(w.front?.57:1)*lod*budget
    p.grit+=drops
    while(p.grit>=1&&this.count<PARTICLES){
      const f=1-(p.grit-=1)/drops
      const q=this.particles[this.count++]
      const side=outer*(rnd()*4.1-.58)*swirl
      const kick=(1+.32*rnd()*Math.min(Math.abs(w.tread),42))*backward
      q.x=mix(p.x,w.x,f);q.z=mix(p.z,w.z,f)
      q.y=this.island.height(q.x,q.z)+(crop?.46:.098)
      q.vx=.52*car.vx-s*kick+c*side
      q.vz=.52*car.vz+c*kick+s*side
      q.vy=(1.68+rnd()*(2.14+.049*speed))*spray*swirl
      q.age=-f*dt;q.life=.212+.288*rnd()
      q.angle=rnd()*TAU;q.spin=(rnd()-.5)*38
      if(!paved&&rnd()<(grass?.67:.43)){
        q.tile=grass?(crop?19:16+(rnd()*3|0)):(rnd()<.5?13:14)
        q.size=grass?.04+.084*rnd():.012+(sand?.017:.038)*rnd()
        const l=(.29+rnd()*.56)*light*lakeLight.value.y
        q.r=(grass?(crop?.63:.19):.13)*l;q.g=(grass?.25:.085)*l;q.b=.031*l
        q.alpha=.96
      }else{
        q.tile=20+(rnd()*4|0)
        q.tail=tail
        q.size=.112+rnd()*.289
        const l=(.33+rnd()**2*2.7)*light
        q.r=(paved?1:.40)*l;q.g=(paved?1:.23)*l;q.b=(paved?1:.09)*l
        q.alpha=.81
      }
    }
    p.grit%=1
  }
  private jets(car:Car,d:Driver,camera:T.PerspectiveCamera,quality:number){
    const eye=camera.position,x=car.x-eye.x,z=car.z-eye.z
    const range=Math.sqrt(x*x+z*z)/quality
    if(range>50)return
    const lod=1-ease((range-20)/30)
    for(let i=0;i<4;i++){
      const w=car.wheels[i]
      if(!w.grounded||!w.wet)continue
      const speed=Math.max(car.speed,.63*Math.abs(w.tread))
      const force=ease((speed-2.7)/19)*Math.sqrt(sat(w.load/w.rest)*ease((w.damp-.076)/.87))
      if(force<.02)continue
      const rolling=car.heading+w.steer,c=Math.cos(rolling),s=Math.sin(rolling)
      const back=Math.sign(w.tread||car.forwardSpeed||1),outer=Math.sign(w.right)
      const floor=this.island.height(w.x,w.z)
      const shade=this.island.shade[this.island.cell(w.x,w.z)]/255
      const paved=w.surface==='asphalt'||w.surface==='rock'
      const light=(1-.52*shade)*(paved?1:w.surface==='grass'?.25:.35)
      const cone=this.beam(w.x,w.z),ruby=w.front?0:this.tails[d.rig.spec.id]
      const r=(this.tint.r+ruby+cone*.59)*light
      const g=(this.tint.g+cone*.47)*light*(paved?1:.58)
      const b=(this.tint.b+cone*.29)*light*(paved?1:.26)
      const water=roadWater(car,w)
      const scale=(.39+.61*force)*(.66+Math.min(speed,48)*.013)*(.44+.56*water)
      const intensity=force*water*lod*(w.front?.67:1)*(paved?1:.77)
      // Two water sheets leave each contact, one grazing the ground and
      // one climbing the tread. Cross the axis with the current eye ray
      // to retain a slim silhouette in chase, orbit and oncoming views.
      for(let j=0;j<(w.front||range>26?1:2);j++){
        const phase=this.clock*(28+3.86*i)+i*4.43+d.rig.spec.id*2.35+6*j
        const wave=.5+water*(.36*Math.sin(phase)+.14*Math.sin(phase*2.13))
        const length=(w.front?1.26:j?1.93:2.86)*scale*(.86+.33*wave)
        const side=outer*(w.front?.74:j?.29:.48)*scale*(1+.66*w.slip)
        const base=(j?.117:.057)
        const dx=(c*side-s*back*length),dz=(s*side+c*back*length)
        const rise=this.island.height(w.x+dx,w.z+dz)-floor
        const dy=rise+(j?.43+.37*wave:.18+.19*wave)*scale
        const px=w.x+dx*.5,py=floor+base+dy*.5,pz=w.z+dz*.5
        const dir=this.axis.set(dx,dy,dz)
        const eyeRay=this.origin.set(px-eye.x,py-eye.y,pz-eye.z)
        if(eyeRay.dot(this.view)<.49)continue
        const width=.53*scale
        const u=this.across.crossVectors(eyeRay,dir).normalize().multiplyScalar(width)
        const tile=(j?24:28)+((d.rig.spec.id+i*3+j)&3)
        this.quad(tile,px,py,pz,dx*.5,dy*.5,dz*.5,u.x,u.y,u.z,r,g,b,
          intensity*(j?.50:.91)*(.83+.17*wave),this.island)
      }
    }
  }
  private drawWater(q:Particle,t:number,range:number,fade:number,eye:T.Vector3,depth:number){
    const drops=q.tile>=20
    const drift=this.right,lift=this.up
    // Project velocity relative to the moving camera. As water falls
    // behind the car, the drops near the lens spread radially outwards.
    const delta=this.eyeVelocity
    const x=q.vx-delta.x,y=q.vy-delta.y,z=q.vz-delta.z
    const perspective=(x*this.view.x+y*this.view.y+z*this.view.z)/depth
    const u=x-(q.x-eye.x)*perspective,v=y-(q.y-eye.y)*perspective,depthSpeed=z-(q.z-eye.z)*perspective
    const vx=u*drift.x+v*drift.y+depthSpeed*drift.z
    const vy=u*lift.x+v*lift.y+depthSpeed*lift.z
    const angle=Math.atan2(vy,vx)+.148*Math.sin(q.angle+q.age*q.spin)
    const cone=this.beam(q.x,q.z)
    const ruby=q.tail<0?0:this.tails[q.tail]
    const r=q.r*(this.tint.r+.54*cone+.51*ruby*(1-t))
    const g=q.g*(this.tint.g+.46*cone),b=q.b*(this.tint.b+.34*cone)
    if(drops){
      const alpha=q.alpha*fade*ease((range-1.42)/2.02)*ease((1-t)*2.1)
      if(alpha>.018&&q.size>range*.003)this.billboard(q.tile,q.x,q.y,q.z,q.size,.73*q.size,angle,r,g,b,alpha)
      return
    }
    const size=.21+q.size*(1-(1-t)**2)
    const near=ease((range-(1.26+size*.51))/(1.45+size*.63))
    // Thin suspended mist on the racing line, especially where a whole
    // field ahead of the cockpit would accumulate along one sightline.
    const veil=(1-.91*ease((depth/range-.87)/.127)*ease((size-.17)/.71))*(this.cockpit?.69:1)
    const alpha=q.alpha*near*fade*veil*ease(q.age/.036)*(1-ease(t))
    if(alpha<.0085)return
    const w=1.17*size,h=(q.tile<6?.69:.51)*size
    const c=Math.cos(angle),s=Math.sin(angle)
    this.quad(q.tile,q.x,q.y,q.z,(drift.x*c+lift.x*s)*w,(drift.y*c+lift.y*s)*w,(drift.z*c+lift.z*s)*w,
      (lift.x*c-drift.x*s)*h,(lift.y*c-drift.y*s)*h,(lift.z*c-drift.z*s)*h,r,g,b,alpha,this.island)
  }
  private contact(d:Driver,car:Car,dt:number,lod:number,range:number){
    for(let i=0;i<4;i++){
      const p=d.contacts[i],w=car.wheels[i]
      if(w.grounded&&p.ground===w.surface){
        const load=Math.sqrt(sat(w.load/w.rest))
        const slip=w.slip
        const asphalt=w.surface==='asphalt',sand=w.surface==='sand'
        if(!asphalt&&w.surface!=='rock')p.pickup=sat(p.pickup+dt*car.speed*.23)
        else p.pickup=Math.max(0,p.pickup-dt*car.speed*.14)
        const deposit=asphalt&&slip<.2&&p.pickup>.02
        let opacity=0
        if(range<112&&car.speed>.6){
          if(asphalt)opacity=deposit?p.pickup*.46:.86*ease((slip-.22)/.64)
          else if(w.surface!=='rock'&&(!w.front||slip>.3)){
            opacity=sand?.707+.18*slip:(w.surface==='grass'?.28:.39)*(.78+.78*slip)
          }
        }
        const width=(w.front?.145:.165)*(sand?1.56:asphalt?1:1.27)
        this.tracks.trace(p,w,width,opacity*load,deposit)
        // Suppress dry airborne dust progressively during the leading
        // edge of a shower, before the water sheet can support a jet.
        this.emit(p,w,car,dt,lod,w.damp?load*(1-ease(w.damp/.076)):load,slip)
      }else{p.marking=false;p.heat*=Math.exp(-dt*1.9)}
      p.x=w.x;p.z=w.z;p.ground=w.grounded?w.surface:null
    }
  }
  private strike(d:Driver,car:Car,dt:number){
    d.lastHit+=dt
    const hit=car.impact>Math.max(6.7,d.impact*1.12)
    const skidPlate=car.landing>Math.max(7.2,d.landing*1.12)&&car.surface==='asphalt'&&car.speed>8
    if(d.lastHit<.21||!hit&&!skidPlate)return
    const s=Math.sin(car.heading),c=Math.cos(car.heading)
    const dx=d.vx-car.vx,dz=d.vz-car.vz,speed=Math.hypot(dx,dz)
    let nx=0,nz=0,x=0,z=0
    const underbody=!hit&&skidPlate
    if(underbody){
      x=car.x-s*car.spec.wheelbase*.51
      z=car.z+c*car.spec.wheelbase*.51
      nx=c;nz=s
    }else{
      // Prefer the actual point of contact, even for an offset strike.
      // Centre impulses have no surface point, so use the change in
      // velocity to project them onto the struck face of the chassis.
      const offset=Math.hypot(car.impactX-car.x,car.impactZ-car.z)
      if(car.impactStamp!==d.impactStamp&&offset>.3){
        x=car.impactX;z=car.impactZ
      }else{
        const reach=2*Math.max(Math.abs(s*dx-c*dz)/car.spec.length,Math.abs(c*dx+s*dz)/car.spec.width)
        if(reach<.1)return
        x=car.x+dx/reach;z=car.z+dz/reach
      }
      nx=speed>.12?dx/speed:(x-car.x)/offset
      nz=speed>.12?dz/speed:(z-car.z)/offset
    }
    d.lastHit=0
    const y=Math.max(car.y,this.island.height(x,z))+(underbody?.078:.32)
    const scrape=(car.vx*nz-car.vz*nx)*(underbody?.22:.49)
    const n=underbody?7:5+Math.min(14,car.impact*.63|0),rnd=this.rng
    for(let i=0;i<n&&this.count<PARTICLES;i++){
      const q=this.particles[this.count++]
      const shift=(rnd()-.5)*(underbody?1.18:.21)
      q.x=x+nx*shift;q.z=z+nz*shift;q.y=y
      const kick=(rnd()-(underbody?.5:.23))*(underbody?4:6.48)
      const along=scrape+(rnd()-.5)*(underbody?9:21)
      q.vx=nx*kick+nz*along
      q.vz=nz*kick-nx*along
      q.vy=(rnd()-.22)*(underbody?2.54:6.61)
      q.tile=12;q.life=.14+rnd()*.29;q.age=-dt*.48
      q.size=.014+rnd()*.013
      q.alpha=.59+rnd()*.41
    }
  }
  private engine(d:Driver,car:Car,dt:number){
    // Match the gear-cut and closed-throttle transients in audio/motor.
    d.lastPop+=dt
    if(d.lastPop>.23)d.flame=0
    const rev=car.rpm/car.spec.redline
    const change=car.gear!==d.gear,up=car.gear>d.gear&&d.gear>0
    const lift=d.peak>.61&&car.throttle<.20&&d.lastPop>.47&&d.rig.quality==='hero'
    if(change||lift&&rev>.48&&car.gear>0){
      d.flame=0
      const hot=rev>.54&&car.gear>0
      const down=change&&!up&&d.gear>0&&rev>.72&&car.speed>11
      if(hot&&(change?up&&d.peak>.36||down:lift&&rev>.62)){
        const r=d.rng()
        if(!d.event&&!down||r<(up?.78:down?.46:.61)){
          d.flame=(up?.89:down?.61:.69)+r*.26
          // A slow frame can already contain the entire ignition transient.
          d.delay=dt>.079?0:change?.023:.044
        }
        d.event++
      }
      d.peak=0
      d.lastPop=0
    }
  }
  private exhaust(d:Driver){
    const t=d.lastPop-d.delay
    if(!d.flame||t<0||t>.18)return
    const rig=d.rig
    rig.body.updateWorldMatrix(true,false)
    const m=rig.body.matrixWorld
    const axis=this.axis.set(0,0,1).transformDirection(m)
    const side=this.across.crossVectors(this.view,axis).normalize()
    const head=Math.abs(axis.dot(this.view))
    const pipes=rig.spec.exhausts
    const close=pipes.length>1&&Math.abs(pipes[0][0]-pipes[1][0])<.28
    const glow=close?.68:1
    for(let k=0;k<pipes.length;k++){
      // Adjacent outlets share one small pulse, separated banks spit a
      // few milliseconds apart. A hot shift may leave a second ember.
      const late=(k+d.event)&1
      const elapsed=t-late*(close?.003:.009)
      if(elapsed<0)continue
      const repeat=d.event%3===1&&elapsed>.099
      const pulse=repeat?.46*sat(1-(elapsed-.099)/.056):sat(1-elapsed/.089)
      if(!pulse)continue
      const pos=this.origin.fromArray(pipes[k]).applyMatrix4(m)
      const power=d.flame*Math.sqrt(pulse)*(.93-.14*late+.136*Math.sin(337*t+4*k+d.event))
      const len=(close?.187:.232)*power,w=.103*Math.sqrt(power)
      const x=pos.x+axis.x*len,y=pos.y+axis.y*len,z=pos.z+axis.z*len
      const tile=8+((t*68+k+d.event|0)%3)
      this.quad(tile,x,y,z,axis.x*len,axis.y*len,axis.z*len,side.x*w,side.y*w,side.z*w,
        5.3,2.4,2.7,sat(1.7*power))
      // Short blue kernel at the lip, amber bloom and warm bounce on
      // the tarmac. No per-car light or shadow render is needed.
      const core=.087*Math.sqrt(power)
      this.billboard(11,pos.x,pos.y,pos.z,core*1.62,core*1.62,0,2.8,3.2,6.6,.64*power)
      this.billboard(15,x,y,z,core,core,2*k+75*t,6.1,3.65,1.52,sat(head*head*1.4*power))
      this.billboard(11,x,y,z,3.51*w,3.51*w,0,4,.58,.047,.19*power*glow)
      const road=this.island.height(x,z)
      if(y-road<.57){
        const r=.49*power
        const sx=.5*(this.island.height(x+r,z)-this.island.height(x-r,z))
        const sz=.5*(this.island.height(x,z+r)-this.island.height(x,z-r))
        this.quad(11,x,road+.016,z,r,sx,0,0,sz,r,3.4,.51,.074,.18*power*glow)
      }
    }
  }
  private drift(dt:number,camera:T.PerspectiveCamera,quality:number){
    this.bins.fill(-1)
    const view=this.view,eye=camera.position
    for(let i=0;i<this.count;){
      const q=this.particles[i]
      q.age+=dt
      if(q.age>=q.life){
        this.particles[i]=this.particles[--this.count]
        this.particles[this.count]=q
        continue
      }
      const step=Math.min(dt,q.age)
      if(q.tile<8||q.tile>=24){
        // The initial wheel jet relaxes into a slower, wind-borne cloud.
        const drag=q.tile>=28?6:q.tile>=24?1.74:q.tile<6?2.45:4.7,e=Math.exp(-drag*step),d=(1-e)/drag
        q.x+=q.vx*d+.83*step;q.z+=q.vz*d+.24*step
        q.y+=q.vy*d+(q.tile>=28?-.26:q.tile>=24?.51:.36)*step
        q.vx*=e;q.vy*=e;q.vz*=e
      }else{
        if(q.tile>=16){
          // Air resistance on blades and grains quickly arrests the jet.
          const e=Math.exp(-step*(q.tile<20?3.1:1.38))
          q.vx=q.vx*e+.85*(1-e);q.vz=q.vz*e+.26*(1-e)
          q.vy*=e
        }
        q.x+=q.vx*step;q.z+=q.vz*step
        q.y+=(q.vy-4.905*step)*step
        q.vy-=9.81*step
        const ground=this.island.height(q.x,q.z)+.014
        if(q.y<ground){
          q.y=ground
          if(this.wet&&q.tile>=20)q.life=Math.min(q.life,q.age+.021)
          q.vy=Math.abs(q.vy)*.34;q.vx*=.67;q.vz*=.67
          if(q.vy<.48)q.life=Math.min(q.life,q.age+.064)
        }
      }
      const x=q.x-eye.x,y=q.y-eye.y,z=q.z-eye.z
      // The reverse camera can see the same geometry in the live mirrors.
      const depth=Math.abs(x*view.x+y*view.y+z*view.z)
      if(depth<148*quality){
        const k=clamp(Math.floor(depth*2),0,this.bins.length-1)
        q.next=this.bins[k];this.bins[k]=i
      }
      i++
    }
    for(let i=this.bins.length-1;i>=0;i--){
      for(let k=this.bins[i];k>=0;k=this.particles[k].next){
        const q=this.particles[k],t=q.age/q.life
        const dx=q.x-eye.x,dy=q.y-eye.y,dz=q.z-eye.z
        const range=Math.sqrt(dx*dx+dy*dy+dz*dz)
        const fade=ease((148-range/quality)/53)
        if(!fade)continue
        if(this.wet&&(q.tile<8||q.tile>=20)){
          const depth=dx*view.x+dy*view.y+dz*view.z
          if(depth<.64)continue
          this.drawWater(q,t,range,fade,eye,depth)
        }else if(q.tile<8||q.tile>=24){
          const low=q.tile>=28||q.tile===6||q.tile===7
          const size=(low?.25:.28)+q.size*(1-(1-t)**2)
          const near=ease((range-(.66+size*.66))/(1.65+size*.68))
          // Thin the large overlapping clouds along the racing sightline.
          const sight=Math.abs(dx*view.x+dy*view.y+dz*view.z)/Math.max(.01,range)
          const veil=1-.81*ease((size-.45)/.72)*ease((sight-.79)/.195)
          // From chase view a completed orbit can put an old plume
          // directly between the camera and the rear window.
          const glass=q.tile>=24&&q.tile<=27?1-.62*ease((sight-.924)/.067):1
          const thinning=1-ease(t)
          const alpha=q.alpha*near*fade*veil*glass*ease(q.age/.044)*thinning*Math.sqrt(thinning)
          if(alpha<.0085)continue
          if(q.tile>=28){
            const r=this.right,u=this.up
            const angle=Math.atan2(q.vx*u.x+q.vy*u.y+q.vz*u.z,q.vx*r.x+q.vy*r.y+q.vz*r.z)
            this.billboard(q.tile,q.x,q.y,q.z,1.18*size,.52*size,angle+.14*Math.sin(q.angle),q.r,q.g,q.b,alpha)
          }else this.billboard(q.tile,q.x,q.y,q.z,size,size*(low?.47:.72),q.angle+q.age*q.spin,q.r,q.g,q.b,alpha)
        }else if(q.tile===12){
          const width=q.size*(1-.55*t),len=(.007+q.alpha*.011)*(1-.61*t)
          const dir=this.across.set(q.vx,q.vy,q.vz).cross(view).normalize()
          this.quad(12,q.x,q.y,q.z,q.vx*len,q.vy*len,q.vz*len,dir.x*width,dir.y*width,dir.z*width,
            8.6,3.7-3.49*t,.85-.82*t,q.alpha*fade*(1-t*t))
        }else{
          const a=q.alpha*ease((1-t)*4)*ease((range-.8)/1.4)*fade
          if(a<.013||q.size*quality<range*.00053)continue
          this.billboard(q.tile,q.x,q.y,q.z,q.size,(q.tile>=16&&q.tile<20?.59:.84)*q.size,q.angle+q.age*q.spin,q.r,q.g,q.b,a)
        }
      }
    }
  }
  private cloud(m:Strike,land:boolean,camera:T.Camera){
    const used=land?this.settled:this.hit
    if(used.has(m)||land&&!m.landed)return
    used.add(m)
    const age=m.age-(land?m.landed:0)
    if(this.wet||age>.16||(m.x-camera.position.x)**2+(m.z-camera.position.z)**2>86**2)return
    const reach=land&&m.tree?m.radius*.8:0
    const x=land?m.x+m.dx*reach:m.hitX
    const z=land?m.z+m.dz*reach:m.hitZ
    const n=land?9:15,rnd=this.rng
    const strength=(1-this.island.damp*.61)*sat(m.speed/18)*sat(m.size*2)
    for(let i=0;i<n&&this.count<PARTICLES;i++){
      const a=TAU*rnd(),v=1+3.1*rnd(),r=land?.97:.32
      const q=this.particles[this.count++]
      q.x=x+Math.sin(a)*r;q.z=z+Math.cos(a)*r
      q.y=this.island.height(q.x,q.z)+.076+rnd()*.27
      q.age=age;q.life=.69+rnd()*.86;q.tile=rnd()*6|0
      q.size=1+rnd()*1.37;q.spin=rnd()*3-1.5;q.angle=TAU*rnd()
      q.vx=Math.sin(a)*v+m.dx*(land?1:m.speed*.18)
      q.vz=Math.cos(a)*v+m.dz*(land?1:m.speed*.18)
      q.vy=.62+rnd()*2.2
      const f=.68+rnd()*.47
      q.r=(m.tree?.44:.62)*f;q.g=(m.tree?.29:.54)*f;q.b=(m.tree?.138:.43)*f
      q.alpha=(land?.27:.42)*strength
    }
  }
  update(dt:number,camera:T.PerspectiveCamera,vehicles:readonly Entrant[],quality=1,strikes?:readonly Strike[]):void{
    const wet=this.island.wet===true&&(this.island.damp??1)>.076
    if(wet!==this.wet){
      this.clear()
      this.wet=wet
      if(wet&&!this.water){
        this.water=new T.TextureLoader().load(path+'water.webp')
        this.water.flipY=false
      }
      this.spray.mesh.material.map=wet?this.water!:this.spray.map
    }else if(dt>.32)this.clear()
    dt=clamp(dt,0,.32)
    quality=clamp(quality,.4,1.5)
    if(strikes&&dt)for(const m of strikes){this.cloud(m,false,camera);this.cloud(m,true,camera)}
    this.frame++
    this.drawn=0
    camera.getWorldDirection(this.view)
    if(wet){
      if(this.clock&&dt){
        this.eyeVelocity.subVectors(camera.position,this.eyePrev).multiplyScalar(1/dt)
        if(this.eyeVelocity.lengthSq()>10000)this.eyeVelocity.set(0,0,0)
      }
      this.eyePrev.copy(camera.position)
      this.clock+=dt
      this.lightWater(vehicles)
    }
    this.right.setFromMatrixColumn(camera.matrixWorld,0)
    this.up.setFromMatrixColumn(camera.matrixWorld,1)
    for(const entry of vehicles){
      const {car,rig}=entry
      const x=car.x-camera.position.x,z=car.z-camera.position.z
      const range=Math.sqrt(x*x+z*z)/quality
      if(range>149)continue
      let d=this.drivers.get(car)
      if(!d||d.rig!==rig||this.frame-d.frame!==1||
         (car.x-d.x)**2+(car.z-d.z)**2>(2.4+dt*(6+1.25*Math.max(car.speed,Math.sqrt(d.vx*d.vx+d.vz*d.vz))))**2){
        d=new Driver(entry)
        this.drivers.set(car,d)
      }else if(dt>0){
        const lod=1-ease((range-9)/54)
        if(wet)this.rainContact(d,car,dt,lod,range)
        else this.contact(d,car,dt,lod,range)
        this.strike(d,car,dt)
        this.engine(d,car,dt)
      }
      d.remember(car,this.frame,dt)
    }
    this.tracks.update(dt,quality)
    this.drift(dt,camera,quality)
    for(const {car} of vehicles){
      const d=this.drivers.get(car)
      if(d?.frame!==this.frame)continue
      if(wet)this.jets(car,d,camera,quality)
      if(d.flame)this.exhaust(d)
    }
    this.spray.commit(this.drawn)
    const frame=this.conditions
    if(frame&&(frame.rain>.01||this.shower?.active)){
      this.shower??=new Rain(this.scene,this.island)
      const elapsed=this.preview?clamp(frame.time-this.skyTime,0,.1):dt
      this.shower.update(elapsed,frame,camera,this.preview??vehicles[0],quality,this.cockpit)
      this.skyTime=frame.time
    }
  }
  clear():void{
    this.shower?.clear()
    this.drivers=new WeakMap()
    this.clock=this.count=this.drawn=0
    this.eyeVelocity.set(0,0,0)
    this.tracks.clear()
    this.spray.commit(0)
    this.rng=random(7607)
  }
  dispose():void{
    this.clear()
    this.tracks.batch.dispose()
    this.spray.dispose()
    this.water?.dispose()
    this.shower?.dispose()
  }
}
