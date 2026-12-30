import {binary} from '../assets'
import * as T from 'three/webgpu'
import {attribute,dot,fract,mix,positionGeometry,positionWorld,screenCoordinate,smoothstep,texture,uniform,vec2} from 'three/tsl'
import type {Drive} from '../race/drive'
import type {Island} from '../world/terrain'
import type {Wake} from './wake'
import {Quads} from './effectQuads'
import {angle,clamp,damp,distSq,ease,type XYZ} from '../math'
import {createPatrols,patrolDistance,poseOn,suspension,type GroundUnit,type Patrol,type PatrolPose} from '../world/defence'
import {twilight,wetness} from './lighting'

export type GroundFire=(kind:GroundUnit,origin:T.Vector3,target:XYZ)=>void
type FlightTarget=XYZ&{vx?:number,vy?:number,vz?:number}
type Info={quant:number,palette:number[][],parts:Record<string,[number,number,number]>}
const fadeStart=516,fadeEnd=638,drawRange=fadeEnd+10,warmRange=drawRange+84

/** All four axles, gun slides, turrets and radars use their film pivots.
 * Share both levels of detail between every patrol on the island. */
export class MotorPool {
  readonly parts=new Map<string,T.BufferGeometry>()
  readonly material=new T.MeshStandardNodeMaterial({side:T.DoubleSide})
  readonly eye=uniform(new T.Vector2())
  constructor(data:ArrayBuffer,map:T.Texture){
    const header=new DataView(data).getUint32(0,true)
    const info:Info=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,header)))
    for(const [name,[start,n,count]] of Object.entries(info.parts)){
      const byte=4+header+start,raw=new DataView(data,byte,n*12)
      const point=new Float32Array(n*3),normal=new Float32Array(n*3)
      const base=new Float32Array(n*4),surface=new Uint8Array(n*4)
      for(let j=0;j<n;j++){
        const at=j*12,[r,g,b,rough,metal,glow,camo]=info.palette[raw.getUint8(at+9)]
        const ao=raw.getUint8(at+10)/255
        for(let i=0;i<3;i++){
          point[3*j+i]=raw.getInt16(at+2*i,true)/info.quant
          normal[3*j+i]=raw.getInt8(at+6+i)/127
        }
        // One material handles lacquer, smoked glass, bare metal and lit bulbs.
        const stain=camo===2?.76:1
        base[j*4]=r*ao;base[j*4+1]=g*ao;base[j*4+2]=b*ao;base[j*4+3]=ao*stain
        surface[4*j]=rough*255;surface[4*j+1]=metal*255;surface[4*j+2]=Math.min(255,glow*40)
        surface[4*j+3]=camo?255:0
      }
      const geo=new T.BufferGeometry()
      geo.name='Beredskab • '+name
      geo.setAttribute('position',new T.BufferAttribute(point,3))
      geo.setAttribute('normal',new T.BufferAttribute(normal,3))
      geo.setAttribute('enamel',new T.BufferAttribute(base,4))
      geo.setAttribute('alloy',new T.BufferAttribute(surface,4,true))
      const Index=n<65536?Uint16Array:Uint32Array
      geo.setIndex(new T.BufferAttribute(new Index(data,byte+12*n,count),1))
      geo.computeBoundingSphere()
      this.parts.set(name,geo)
    }
    map.wrapS=map.wrapT=T.RepeatWrapping
    map.anisotropy=4;map.colorSpace=T.SRGBColorSpace
    const base=attribute('enamel','vec4'),surface=attribute('alloy','vec4'),p=positionGeometry
    // Continuous skew projection in each part's own unrotated bind space.
    const sheet=vec2(p.x.add(p.z.mul(.774)),p.y.sub(p.z.mul(.58)).add(p.x.mul(.162))).mul(.248)
    const felt=texture(map,sheet).rgb
    this.material.name='Vagt • worn field paint and lacquer'
    this.material.colorNode=mix(base.rgb,felt.mul(base.a),surface.a)
    this.material.roughnessNode=surface.r.mul(wetness.mul(-.29).add(1))
    this.material.metalnessNode=surface.g
    this.material.emissiveNode=base.rgb.mul(surface.b).mul(twilight.mul(5.29).add(1.63))
    // Opaque dither avoids a second glassy pass and keeps the normal and
    // velocity buffers intact. All view and shadow passes use the same eye.
    const ray=positionWorld.xz.sub(this.eye)
    const hash=fract(fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715))).mul(52.982))
    this.material.maskNode=hash.greaterThanEqual(smoothstep(fadeStart**2,fadeEnd**2,dot(ray,ray)))
  }
}

const unpack=()=>binary('./defence/patrol.bin.gz')

// Upper return section and contact run measured from the tracked rig. The
// lower links move backwards relative to the chassis so they grip the earth.
const belt=[[-3.626,.773],[-3.56,.503],[-3.216,.199],[-2.575,.062],[2.367,.062],
  [3.126,.285],[3.417,.63],[3.402,.878],[3.113,1.17],[-3.289,1.17],[-3.626,.773]]
const loop=[0]
for(let j=1;j<belt.length;j++)loop.push(loop[j-1]+Math.hypot(belt[j][0]-belt[j-1][0],belt[j][1]-belt[j-1][1]))
const beltLength=loop.at(-1)!,shoeCount=Math.round(beltLength/.161)
const axles=[-2.76,-1.06,1.96,3.54]
const position=new T.Vector3(),inverse=new T.Quaternion(),line=new T.Vector3()
const matrix=new T.Matrix4(),spin=new T.Matrix4()

// Footprints are a pair of shared draws: terrain-conforming contact and
// tread imprints, followed by low dust and the warm blackout lamps.
function contactSheet(){
  const pixels=new Uint8Array(256*128*4)
  for(let j=0;j<128;j++)for(let i=0;i<256;i++){
    const u=((i%128)+.5)/64-1,v=(j+.5)/64-1
    const contact=1/(1+(Math.abs(u)/.586)**6+(Math.abs(v)/.716)**10)
    const ribs=1-.52*ease(Math.abs(Math.cos(v*Math.PI*3+Math.abs(u)*.6))*1.6-.42)
    const alpha=i<128?contact*ease((1-Math.max(Math.abs(u),Math.abs(v)))*8):
      ribs*ease((1-Math.abs(u))*5)*(.71+.29*Math.cos(i*3.13+j*4.86))
    pixels.set([255,255,255,255*alpha],(i+j*256)*4)
  }
  const map=new T.DataTexture(pixels,256,128)
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter
  map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true
  return map
}
interface Contact {x:number,z:number,heading:number,s:number,time:number,reverse:boolean}
export class Dust {
  private ground:Quads
  private mist:Quads
  private count=0
  private billboards=0
  constructor(parent:T.Group,private island:Island){
    const mount=new T.Scene(),ink=contactSheet()
    this.ground=new Quads(mount,512,'Vagt • contact and cleat marks',-5,ink,
      new T.MeshBasicNodeMaterial({map:ink,vertexColors:true,polygonOffset:true,
        polygonOffsetFactor:-.82,polygonOffsetUnits:-2}))
    const cloud=new T.TextureLoader().load('./fx/wake.webp')
    cloud.flipY=false
    const mat=new T.MeshBasicNodeMaterial({map:cloud,vertexColors:true})
    mat.opacityNode=smoothstep(.018,.28,attribute('clearance','float'))
    this.mist=new Quads(mount,192,'Vagt • wheel haze and signal lamps',2,cloud,mat)
    parent.add(this.ground.mesh,this.mist.mesh)
  }
  begin(){this.count=this.billboards=0}
  end(){this.ground.commit(this.count);this.mist.commit(this.billboards)}
  private quad(x:number,z:number,h:number,w:number,l:number,r:number,g:number,b:number,alpha:number,trail=false){
    const a=Math.sin(h),c=Math.cos(h),nx=trail?1:3,nz=trail?1:6
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      if(this.count>=this.ground.capacity)return
      const slot=this.count++*40
      for(let k=0;k<4;k++){
        const u=(i+(k&1))/nx,v=(j+(k>>1))/nz
        const dx=(u-.5)*w,dz=(v-.5)*l
        const px=x+c*dx+a*dz,pz=z+a*dx-c*dz
        const y=this.island.height(px,pz)+.018
        this.ground.vertex(slot+10*k,px,y,pz,(trail?.51:.01)+.48*u,.01+.98*v,r,g,b,alpha)
      }
    }
  }
  private haze(camera:XYZ,tile:number,x:number,y:number,z:number,w:number,h:number,r:number,g:number,b:number,alpha:number){
    if(this.billboards>=this.mist.capacity||alpha<.004)return
    const d=w/Math.max(1,Math.hypot(x-camera.x,z-camera.z)),dx=(camera.z-z)*d,dz=(x-camera.x)*d
    const slot=this.billboards++*40
    for(let k=0;k<4;k++){
      const u=k&1,v=k>>1,side=u?1:-1
      this.mist.vertex(slot+k*10,x+dx*side,y+(v?1:-1)*h,z+dz*side,
        (tile&3)*.25+.004+.242*u,(tile>>2)*.125+.002+(1-v)*.121,r,g,b,alpha,this.island)
    }
  }
  draw(model:Chassis,camera:XYZ,p:PatrolPose,time:number){
    const truck=model.kind==='sam',history=model.traces,night=twilight.value
    const light=1-.91*night,scale=model.scale
    const a=Math.sin(p.heading),c=Math.cos(p.heading)
    const rut=(truck?1.102:1.30)*scale
    this.quad(p.x,p.z,p.heading,5.94*scale,(truck?12.4:10.1)*scale,.005,.006,.007,.93)
    for(const side of [-1,1]){
      if(night>.08){
        const x=truck?.901:1.195,h=truck?1.56:1.655,f=truck?4.51:3.164
        const px=p.x+scale*(f*a+c*x*side),pz=p.z+scale*(-f*c+a*x*side)
        this.quad(px+a*4.15,pz-c*4.15,p.heading,4.35,9.12,.52,.33,.13,.26*night)
        const face=clamp(((camera.x-px)*a-(camera.z-pz)*c)/4,0,1)
        this.haze(camera,11,px+.06*a,model.root.position.y+h*scale,pz-.06*c,.58,.58,4.2,2.38,.8,night*face*.62)
        const tail=position.set((truck?.87:1.094)*side,1.16,truck?4.56:3.93)
          .multiplyScalar(scale).applyQuaternion(model.root.quaternion).add(model.root.position)
        const back=clamp(((tail.x-camera.x)*a-(tail.z-camera.z)*c)/4,0,1)
        this.haze(camera,11,tail.x,tail.y,tail.z,.34,.22,4.6,.062,.015,night*back*.65)
      }
      for(let i=1;i<history.length;i++){
        const prev=history[i-1],hit=history[i],age=time-hit.time
        if(age>6.2)continue
        const radius=side*rut
        const px=prev.x+Math.cos(prev.heading)*radius,pz=prev.z+Math.sin(prev.heading)*radius
        const x=hit.x+Math.cos(hit.heading)*radius,z=hit.z+Math.sin(hit.heading)*radius
        const h=prev.heading+angle(hit.heading-prev.heading)*.5
        const fade=ease((6.2-age)*.59)
        this.quad((x+px)*.5,(z+pz)*.5,h,truck?.484:.68*scale,Math.hypot(x-px,z-pz)+.026,
          light*.047,light*.031,light*.017,.55*fade,true)
        if(age>1.92)continue
        const drift=((hit.s*71|0)&7)/7
        const t=age/(1.3+.59*drift)
        const lift=ease((1-t)*1.44)*ease(age*12)
        const opacity=lift*(.128+drift*.091)*(1-.84*this.island.damp)
        const rear=(hit.reverse?1:-1)*(2.68+age)*scale
        const u=x+Math.sin(hit.heading)*rear+age*(this.island.wind*2.7+.37*side)
        const v=z-Math.cos(hit.heading)*rear+age*.53*side
        const size=.68+age*(.91+drift)
        this.haze(camera,(hit.s*17|0)&3,u,this.island.height(u,v)+.27+age*.57,v,
          size,size*.68,.56*light,.397*light,.207*light,opacity)
      }
    }
  }
}

export class Chassis {
  readonly traces:Contact[]=[]
  frame=0
  readonly root=new T.Group()
  readonly az=new T.Group()
  readonly elevation=new T.Group()
  readonly head=new T.Group()
  readonly slide=new T.Group()
  readonly scale:number
  private readonly models=new Map<string,T.Mesh>()
  private readonly running:T.InstancedMesh
  private readonly hubs?:T.InstancedMesh
  private near=false
  private recoil=0
  private fired=0
  private ready=0
  private target?:FlightTarget
  private traverse=0
  private pitch=.25
  private travelled=0
  private yaw=0
  private previous=0
  private lastHeading=0
  private time=-1
  constructor(readonly index:number,readonly kind:GroundUnit,private pool:MotorPool){
    this.root.name='Vagt • '+kind
    const tank=kind==='tank',sam=kind==='sam'
    this.scale=tank?1.165:1
    this.root.scale.setScalar(this.scale)
    const attach=(name:string,parent:T.Group)=>{
      const mesh=new T.Mesh(pool.parts.get(name+'Lo')!,pool.material)
      mesh.castShadow=mesh.receiveShadow=true
      parent.add(mesh)
      this.models.set(name,mesh)
    }
    this.root.add(this.az)
    this.az.add(this.elevation)
    this.elevation.add(this.slide)
    if(sam){
      attach('cab',this.root)
      this.az.position.set(0,2.607,3.32)
      attach('sam',this.slide)
    }else{
      attach('hull',this.root)
      this.az.position.y=1.774
      attach(tank?'heavy':'az',this.az)
      this.elevation.position.set(0,tank?.743:.655,tank?-1.467:-.153)
      attach(tank?'bore':'el',this.slide)
      if(!tank){
        this.head.position.set(0,2.133,1.624)
        this.az.add(this.head)
        attach('array',this.head)
      }
    }
    this.running=new T.InstancedMesh(pool.parts.get(sam?'tyreLo':'shoe')!,pool.material,sam?8:shoeCount*2)
    this.running.name=sam?'Four driven axles':'Continuous steel tracks'
    this.running.castShadow=this.running.receiveShadow=true
    this.running.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.running.boundingSphere=new T.Sphere(new T.Vector3(0,.64,0),4.8)
    this.root.add(this.running)
    if(!sam){
      this.hubs=new T.InstancedMesh(pool.parts.get('hub')!,pool.material,18)
      this.hubs.name='Vagt • rotating road wheels'
      this.hubs.receiveShadow=true
      this.hubs.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.hubs.boundingSphere=this.running.boundingSphere
      this.root.add(this.hubs)
    }
  }
  private tread(){
    let n=0
    for(const side of [-1,1]){
      const travel=this.travelled-side*1.3*this.yaw
      for(let j=0;j<9;j++){
        const end=j===0||j===8
        matrix.makeRotationX(-travel/(end?.34:.376))
        if(side<0)matrix.multiply(spin.makeRotationY(Math.PI))
        this.hubs!.setMatrixAt(j+(side<0?0:9),matrix.setPosition(side*1.558,end?.731:.439,.124-(j-4)*.789))
      }
      const phase=(((-travel)%beltLength)+beltLength)%beltLength
      let k=1
      for(let j=0;j<shoeCount;j++){
        const d=(j*beltLength/shoeCount+phase)%beltLength
        if(d<loop[k-1])k=1
        while(d>loop[k])k++
        const [u,h]=belt[k-1],[v,t]=belt[k]
        const f=(d-loop[k-1])/(loop[k]-loop[k-1])
        matrix.makeRotationX(Math.atan2(t-h,v-u)).setPosition(side*1.30,h+f*(t-h),-u-f*(v-u))
        this.running.setMatrixAt(n++,matrix)
      }
    }
    this.running.instanceMatrix.needsUpdate=true
    this.hubs!.instanceMatrix.needsUpdate=true
  }
  private wheels(turn:number){
    let n=0
    for(const side of [-1,1])for(const forward of axles){
      const lock=forward<0?0:Math.atan((forward+1.91)*turn)
      // Rotate the left wheel, never mirror an instance with negative scale.
      matrix.makeRotationY((side<0?Math.PI:0)-lock)
      matrix.multiply(spin.makeRotationX(-side*this.travelled/.574))
      this.running.setMatrixAt(n++,matrix.setPosition(side*1.102,.58,-forward))
    }
    this.running.instanceMatrix.needsUpdate=true
  }
  private aim(time:number,dt:number,reset:boolean,targets:readonly FlightTarget[],onFire?:GroundFire){
    const tank=this.kind==='tank',sam=this.kind==='sam'
    const from=this.root.position
    let best=Infinity,chosen:FlightTarget|undefined
    const y=from.y+(sam?2.607:tank?2.517:2.429)*this.scale
    for(const t of targets){
      if(t.y-y<9)continue
      const horizontal=distSq(t,from)
      const d2=horizontal+(t.y-y)**2
      const steep=tank?Math.max(0,(t.y-y)**2-horizontal*.64):0
      const score=(d2+steep*6)*(t===this.target?.72:1)
      if(score<best){best=score;chosen=t}
    }
    this.target=chosen
    const idle=Math.sin(this.index*17+time*.28)*1.12
    let az=idle,alt=sam?.94:tank?.15:.37
    if(chosen){
      inverse.copy(this.root.quaternion).invert()
      // Match the central trajectory used by Airspace.fire. Muzzle spread
      // stays in the effects layer. Only the local direction is offset so
      // the original craft identity always reaches the projectile pool.
      line.set(chosen.x-from.x,chosen.y-y,chosen.z-from.z)
      const range=line.length(),lead=range*(sam?.46/282:tank?1/338:1/494)
      line.x+=(chosen.vx??0)*lead
      line.y+=(chosen.vy??0)*lead+(sam?range*.65:0)
      line.z+=(chosen.vz??0)*lead
      line.applyQuaternion(inverse)
      az=Math.atan2(-line.x,-line.z)
      alt=Math.atan2(line.y,Math.hypot(line.x,line.z))
    }
    const bearing=sam?clamp(angle(az),-.48,.48):az
    const height=clamp(alt,sam?.94:.045,sam?1.31:tank?.77:1.415)
    const rate=(sam?.5:tank?1.31:3.26)*dt
    this.traverse=reset?bearing:this.traverse+clamp(angle(bearing-this.traverse),-rate,rate)
    this.pitch=reset?height:this.pitch+clamp(height-this.pitch,-rate,rate)
    this.az.rotation.y=this.traverse
    this.elevation.rotation.x=this.pitch
    this.head.rotation.y=time*2.88+this.index
    this.recoil*=Math.exp(-dt*(tank?6.75:19))
    const aligned=sam||Math.abs(angle(this.traverse-az))<.085&&Math.abs(this.pitch-alt)<.13
    if(onFire&&chosen&&aligned&&time>=this.ready&&!reset&&dt>0){
      const j=this.fired++
      const local=sam?position.set(((j%4)-1.5)*.589,((j>>2)%2-.5)*.603,-4.13):
        tank?position.set(0,0,-4.9):position.set(j%2?-1.22:1.22,0,-4.396)
      this.elevation.localToWorld(local)
      this.ready=time+(tank?3.81:sam?5.33:this.fired%8===0?2.36:.139)
      this.recoil=tank?.399:sam?0:.118
      onFire(this.kind,local.clone(),chosen)
    }
    this.slide.position.z=this.recoil
  }
  /** A combat turret uses the simulated line of fire, corrected for
   * hull roll on a slope. The everyday patrols retain autonomous aim. */
  sight(heading:number,pitch:number,kick:number){
    const c=Math.cos(pitch)
    inverse.copy(this.root.quaternion).invert()
    line.set(Math.sin(heading)*c,Math.sin(pitch),-Math.cos(heading)*c).applyQuaternion(inverse)
    this.az.rotation.y=Math.atan2(-line.x,-line.z)
    this.elevation.rotation.x=Math.atan2(line.y,Math.hypot(line.x,line.z))
    this.slide.position.z=kick*(this.kind==='tank'?.43:.127)
  }
  dispose(){
    this.running.dispose()
    this.hubs?.dispose()
  }
  update(drive:Pick<Drive,'island'>,p:PatrolPose,time:number,s:number,d2:number,targets:readonly XYZ[],onFire?:GroundFire,wake?:Wake){
    const dt=time-this.time
    const initial=this.time===-1||dt<0,reset=initial||dt>1
    this.time=time
    if(initial){
      this.fired=0;this.ready=time+.23+((this.index*71)%47)*.026
      this.target=undefined
    }
    if(reset){
      this.recoil=0;this.yaw=0
      this.traces.length=0
      this.travelled=s/this.scale
    }else{
      this.travelled+=(s-this.previous)/this.scale
      this.yaw+=angle(p.heading-this.lastHeading)
    }
    const reverse=s<this.previous
    this.previous=s;this.lastHeading=p.heading
    const near=d2<(this.kind==='sam'?48:62)**2*(this.near?1.31:1)
    if(this.near!==near){
      this.near=near
      for(const [name,mesh] of this.models)mesh.geometry=this.pool.parts.get(name+(near?'':'Lo'))!
      if(this.kind==='sam')this.running.geometry=this.pool.parts.get(near?'tyre':'tyreLo')!
    }
    const ride=suspension(drive.island,p,this.kind)
    if(d2<112**2){
      const last=this.traces.at(-1)
      if(!last||Math.abs(last.s-s)>.436){
        if(this.traces.length===46)this.traces.shift()
        this.traces.push({x:p.x,z:p.z,heading:p.heading,time,s,reverse})
      }
    }else this.traces.length=0
    const truck=this.kind==='sam'
    wake?.patrol(p.x,p.z,p.heading,(truck?2.74:3.26)*this.scale,(truck?8.7:7.13)*this.scale,reverse)
    this.root.visible=true
    this.root.position.set(p.x,ride.y,p.z)
    this.root.rotation.set(ride.pitch,-p.heading,ride.roll,'YXZ')
    this.running.visible=near||this.kind==='sam'
    if(this.hubs)this.hubs.visible=d2<39**2
    if(this.kind==='sam')this.wheels(p.turn)
    else if(near)this.tread()
    this.aim(time,reset?0:dt,reset,targets,onFire)
  }
}

/** Cosmetic layer only. Activation, camera culling and turret effects never
 * touch the deterministic colliders, racing clock, opponents or player car. */
export class Defence {
  readonly group=new T.Group()
  readonly patrols:Patrol[]
  // Allocate on first sight, then preserve the exact rig for the patrol ID.
  // Detached rigs retain their cadence and articulation without participating
  // in scene traversal, bounds tests or matrix updates elsewhere on the island.
  private readonly units=new Map<number,Chassis>()
  private readonly resident=new Set<Chassis>()
  private frame=0
  private readonly dust:Dust
  private readonly pacing:{delay:number,rate:number}[]
  private previous=0
  private static ready?:Promise<MotorPool>
  static assets(){
    return this.ready??=this.loadPool().catch(error=>{this.ready=undefined;throw error})
  }
  private static async loadPool(){
    const [data,map]=await Promise.all([unpack(),new T.TextureLoader().loadAsync('./defence/felt.webp')])
    return new MotorPool(data,map)
  }
  static async create(drive:Drive){
    return new Defence(drive,await this.assets())
  }
  /** Reuse all decoded meshes and materials. Rewinding an event must not
   * change a live unit's position, firing cadence or selected target. */
  replayCopy(){return new Defence(this.drive,this.pool,this.patrols)}
  private constructor(private drive:Drive,private pool:MotorPool,patrols?:Patrol[]){
    this.group.name='Third Light • road patrols'
    this.patrols=patrols??createPatrols(drive)
    this.pacing=this.patrols.map(()=>({delay:0,rate:1}))
    this.dust=new Dust(this.group,drive.island)
  }
  update(time:number,camera:XYZ,targets:readonly XYZ[],onFire?:GroundFire,wake?:Wake,
    car:XYZ&{vx:number,vz:number}=this.drive.car){
    const dt=time-this.previous
    this.previous=time
    this.frame++
    this.pool.eye.value.set(camera.x,camera.z)
    this.dust.begin()
    for(let i=0;i<this.patrols.length;i++){
      const row=this.patrols[i]
      if(distSq(row,camera)>(warmRange+row.range)**2)continue
      // Brake the whole column if an off-road driver is on a crossing path.
      // Accumulate lost time so releasing the brake never teleports a unit.
      const pace=this.pacing[i]
      let yieldToCar=false
      if(dt<0){pace.delay=0;pace.rate=1}
      if(dt>0&&dt<.5&&this.drive.island.shoulder(car.x,car.z)>1.4){
        for(let j=0;j<row.units.length;j++){
          const p=poseOn(row.path,patrolDistance(row,j,time-pace.delay))
          const dx=car.x-p.x,dz=car.z-p.z
          if(dx*dx+dz*dz>28**2)continue
          const side=(dx+car.vx*.48)*Math.cos(p.heading)+(dz+car.vz*.48)*Math.sin(p.heading)
          if(Math.abs(side)<5.4&&dx*dx+dz*dz<(8.5+row.speed)**2)yieldToCar=true
        }
      }
      if(dt>0&&dt<.5){
        pace.rate=damp(pace.rate,yieldToCar?0:1,yieldToCar?3.9:1.04,dt)
        pace.delay+=dt*(1-pace.rate)
      }
      for(let j=0;j<row.units.length;j++){
        const kind=row.units[j],s=patrolDistance(row,j,time-pace.delay)
        const p=poseOn(row.path,s),d2=distSq(p,camera)
        if(d2>warmRange**2)continue
        const key=i*3+j
        let rig=this.units.get(key)
        if(!rig){rig=new Chassis(key,kind,this.pool);this.units.set(key,rig)}
        if(!rig.root.parent){this.group.add(rig.root);this.resident.add(rig)}
        rig.frame=this.frame
        const audible=d2<fadeStart**2||distSq(p,car)<fadeStart**2
        rig.update(this.drive,p,time,s,d2,targets,audible?onFire:undefined,wake)
        rig.root.visible=d2<drawRange**2
        if(d2<100**2)this.dust.draw(rig,camera,p,time)
      }
    }
    for(const rig of this.resident)if(rig.frame!==this.frame){
      rig.root.removeFromParent()
      this.resident.delete(rig)
    }
    this.dust.end()
  }
}
