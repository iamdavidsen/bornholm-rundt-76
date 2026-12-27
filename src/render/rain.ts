import * as T from 'three/webgpu'
import type {Car} from '../drive/physics'
import type {Island} from '../world/terrain'
import type {SkyFrame} from '../world/conditions'
import type {VehicleVisual} from './vehicles'
import {clamp,ease,random} from '../math'
import {Quads} from './effectQuads'
import {lakeLight,SUN} from './lighting'
import {Blades,ScreenShape,WiperClock} from './wipers'
import {WetScreen} from './wetScreen'

const path=(import.meta.env?.BASE_URL??'/')+'fx/'
const particles=8200,pools=1220
const wrap=(offset:number,width:number)=>offset-width*Math.floor(.5+offset/width)
type Entrant={rig:VehicleVisual,car:Car}

/** One camera-local volume of world-space rain. Every streak travels in
 * metres per second. A moving car changes its apparent shutter length
 * without dragging the shower through the world. */
export class Rain {
  private readonly spray:Quads
  private readonly glass=new T.TextureLoader().load(path+'windshield.webp')
  private readonly seed=new Float32Array(particles*6)
  private readonly side=new T.Vector3()
  private readonly up=new T.Vector3()
  private readonly view=new T.Vector3()
  private readonly water=new T.Color()
  private readonly wipers=new WiperClock()
  private windshield?:WetScreen
  private arms?:Blades
  private owner?:VehicleVisual
  private count=0
  private windX=0
  private windZ=0
  constructor(scene:T.Scene,private island:Island){
    const map=new T.TextureLoader().load(path+'squall.webp')
    map.flipY=false
    const mat=new T.MeshBasicNodeMaterial({map,vertexColors:true})
    this.spray=new Quads(scene,3200,'Rain and road splashes',3,map,mat)
    const rng=random(842121)
    for(let i=0;i<this.seed.length;i++)this.seed[i]=rng()
  }
  private quad(tile:number,x:number,y:number,z:number,ux:number,uy:number,uz:number,
    vx:number,vy:number,vz:number,light:number,alpha:number){
    if(alpha<.005||this.count>=this.spray.capacity)return
    const i=40*this.count++,u=(tile&3)*.25+.009,v=(tile>>2)*.25+.009
    const r=light*this.water.r,g=light*this.water.g,b=light*this.water.b
    this.spray.vertex(i,   x-ux-vx,y-uy-vy,z-uz-vz,u,     v+.232,r,g,b,alpha)
    this.spray.vertex(i+10,x+ux-vx,y+uy-vy,z+uz-vz,u+.232,v+.232,r,g,b,alpha)
    this.spray.vertex(i+20,x-ux+vx,y-uy+vy,z-uz+vz,u,     v,     r,g,b,alpha)
    this.spray.vertex(i+30,x+ux+vx,y+uy+vy,z+uz+vz,u+.232,v,     r,g,b,alpha)
  }
  private fall(dt:number,frame:SkyFrame,camera:T.PerspectiveCamera,car:Car,quality:number,cabin:boolean,lamps:boolean){
    const eye=camera.position,v=this.view,r=this.side,u=this.up,seed=this.seed
    const tan=Math.tan(camera.fov*Math.PI/360)*1.045,wide=tan*camera.aspect
    const gust=frame.wind*(.87+.13*Math.cos(frame.time*1.72))
    const windX=gust*6.28,windZ=gust*(-2.73+1.01*Math.sin(.82*frame.time))
    this.windX+=windX*dt
    this.windZ+=windZ*dt
    const rain=frame.rain,t=frame.time
    const end=Math.floor(particles*(.19+.81*rain)*clamp(quality,.42,1))
    const rushing=ease(car.speed/29)
    const alpha=(.18+.209*rain)*ease(rain/.18)*(cabin?.74:1)*(1+.44*rushing)
    const forwardX=Math.sin(car.heading),forwardZ=-Math.cos(car.heading)
    for(let i=0;i<end;i++){
      const k=i*6,fall=6.4+seed[k+3]*3.7,drift=.74+.48*seed[k+4]
      const x=wrap(seed[k]*38+this.windX*drift-eye.x,38)
      const y=wrap(seed[k+1]*17-t*fall-eye.y,17)
      const z=wrap(seed[k+2]*38+this.windZ*drift-eye.z,38)
      const depth=x*v.x+y*v.y+z*v.z
      if(depth<1.12||depth>21||Math.abs(x*r.x+y*r.y+z*r.z)>wide*depth+.18||
         Math.abs(x*u.x+y*u.y+z*u.z)>tan*depth+.22)continue
      const range=x*x+y*y+z*z
      if(range>335)continue
      const dark=frame.night
      let incident=.57+.74*seed[k+5]
      if(lamps&&dark>.03){
        const dx=x+eye.x-car.x,dz=z+eye.z-car.z,dy=y+eye.y-car.y
        const reach=forwardX*dx+forwardZ*dz
        const spread=Math.abs(dx*forwardZ-dz*forwardX)
        if(reach>1&&spread<.45*reach+1&&dy<1.12+reach*.056){
          incident+=dark*3.14*ease((.49*reach+1-spread)/1.8)
        }
      }
      const strength=alpha*ease((depth-1.12)/2.23)*(1-ease((range-120)/215))
      if(strength<.006)continue
      const vx=windX*drift-car.vx,vz=windZ*drift-car.vz
      // Slight variation in shutter and thickness avoids parallel dashes,
      // while the camera-facing width keeps single drops sub-pixel in the far field.
      const shutter=.0058+.0047*seed[k+3]
      const width=(.0039+depth*.00164)*(.73+.52*seed[k+5])*(1+.19*rushing)
      const nx=v.y*vz+v.z*fall,ny=v.z*vx-v.x*vz,nz=-v.x*fall-v.y*vx
      const normal=width/Math.sqrt(.0001+nx*nx+ny*ny+nz*nz)
      this.quad(i&3,x+eye.x,y+eye.y,z+eye.z,nx*normal,ny*normal,nz*normal,
        vx*shutter,-fall*shutter,vz*shutter,incident,strength)
    }
  }
  private splash(frame:SkyFrame,camera:T.PerspectiveCamera,quality:number){
    const p=camera.position,v=this.view,r=this.side,seed=this.seed
    const tan=Math.tan(camera.fov*Math.PI/360)*camera.aspect*1.05
    const wet=frame.rain,alpha=ease(wet/.24)*(.49+.33*wet)
    const n=Math.floor(pools*(.18+.82*wet)*clamp(quality,.45,1))
    for(let i=0;i<n;i++){
      const k=i*6,t=frame.time*(3.28+seed[k+2]*2.1)+seed[k+3]
      const j=Math.floor(t),age=t-j
      const dx=wrap(seed[k]*32+18.417*j-p.x,32)
      const dz=wrap(seed[k+1]*32+13.973*j-p.z,32)
      const depth=dx*v.x+dz*v.z
      if(depth<1.5||depth>16||Math.abs(dx*r.x+dz*r.z)>depth*tan+1)continue
      const x=dx+p.x,z=dz+p.z
      const ground=this.island.height(x,z)
      const y=ground+.011
      const strength=alpha*(1-ease((depth-9)/7))*ease((depth-1.5)/1.51)
      if(strength<.025||ground<=0)continue
      const light=.61+seed[k+5]*1.17
      const radius=(.028+.139*age)*(.66+.51*seed[k+4])
      if(this.island.surface(x,z)==='asphalt'){
        const sx=this.island.height(x+radius,z)-ground
        const sz=this.island.height(x,z+radius)-ground
        this.quad(4+(i&3),x,y,z,radius,sx,0,0,sz,radius,light,strength*.39*(1-age))
      }
      if(age>.72)continue
      const h=(.012+.036*seed[k+4])*Math.sin(age*4.29),w=.031+.089*age
      this.quad(8+(i&7),x,y+h,z,w*r.x,0,w*r.z,0,h,0,light*1.08,strength*.78*(1-age))
    }
  }
  private release(){
    this.arms?.dispose()
    this.windshield?.dispose()
    this.arms=this.windshield=this.owner=undefined
  }
  get wiperPhase(){return this.arms ? this.wipers.phase : 0}
  get active(){return !!this.owner||this.count>0}
  update(dt:number,frame:SkyFrame,camera:T.PerspectiveCamera,hero:Entrant|undefined,
    quality:number,cockpit:boolean){
    this.count=0
    const rain=frame.rain
    if(this.owner&&hero?.rig!==this.owner)this.release()
    if(!hero){this.clear();return}
    const {rig,car}=hero
    if(rain>.01){
      camera.getWorldDirection(this.view)
      this.side.setFromMatrixColumn(camera.matrixWorld,0)
      this.up.setFromMatrixColumn(camera.matrixWorld,1)
      const sky=lakeLight.value
      const glare=.88+.35*ease((SUN.dot(this.view)-.55)/.43)
      this.water.setRGB(.108+sky.x*.714*glare,.124+sky.y*.826*glare,.146+sky.z*.965*glare)
      this.fall(dt,frame,camera,car,quality,cockpit,rig.lampsOn)
      this.splash(frame,camera,quality)
      const trim=rig.windshieldTrim
      if(!this.arms&&trim){
        const shape=new ScreenShape(rig.spec.body)
        this.arms=new Blades(trim,shape)
        this.windshield=new WetScreen(shape,this.glass)
        this.owner=rig
        rig.body.add(this.windshield.mesh)
      }
    }
    this.spray.commit(this.count)
    if(this.arms){
      this.wipers.update(dt,rain,car.speed)
      this.arms.pose(this.wipers.angle)
      this.windshield!.update(this.wipers,dt,frame,car.speed,cockpit&&rig.cockpit)
      if(rain<=.01&&(!dt||this.wipers.phase===0))this.release()
    }
  }
  clear(){
    this.spray.commit(0)
    this.count=0
    this.wipers.reset()
    this.arms?.pose(0)
    if(this.windshield)this.windshield.mesh.visible=false
  }
  dispose(){
    this.release()
    this.spray.dispose()
    this.glass.dispose()
  }
}
