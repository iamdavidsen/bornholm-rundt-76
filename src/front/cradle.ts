import * as T from 'three/webgpu'
import {distSq,ease,TAU} from '../math'
import type {PlumeBatch} from '../render/skyfire'
import type {Campaign} from './gameplay'
import {airfield} from '../world/airfield'
import {Forge,bone,gold,plum,seam} from './workshop'

const {sin,cos}=Math
const mint=[.121,2.1,1.36] as const,rose=[2.6,.211,.872] as const
const axis=new T.Vector3(),matrix=new T.Matrix4(),right=new T.Vector3(),up=new T.Vector3()

/** Recessed, telescoping sections of the Choir's magnetic cradle.
 * Nothing reaches past the aircraft footprint or covers a walking route. */
export function socket(){
  const b=new Forge(.913)
  b.rod([0,-.173,0],[0,.186,0],.683,seam,.613,10)
  b.rod([0,.146,0],[0,.246,0],.613,bone,.541,10)
  b.rod([0,.217,0],[0,.298,0],.523,gold,.454,10)
  b.rod([0,.29,0],[0,.85,0],.417,plum,.31,12)
  b.rod([0,.681,0],[0,.877,0],.352,bone,.397,12)
  b.rod([0,.824,0],[0,.914,0],.389,gold,.38,12)
  b.rod([0,.913,0],[0,.954,0],.33,seam,.311,12)
  for(let i=0;i<5;i++){
    const t=i*TAU/5,x=sin(t),z=cos(t)
    b.rod([x*.46,.244,z*.46],[x*.398,.723,z*.398],.109,bone,.061,6)
    b.rod([x*.398,.723,z*.398],[x*.46,1.184,z*.46],.064,gold,.019,6)
  }
  return b.geometry()
}

/** Guidance is powered by the real active airframe. Only the Talon
 * cradle moves. The Guard uses paint and recessed service lights. */
export class Cradle {
  readonly mesh:T.InstancedMesh
  private last=-1
  private previous?:Campaign['apron']
  private lift=0
  private lit=0
  constructor(material:T.Material){
    this.mesh=new T.InstancedMesh(socket(),material,4)
    this.mesh.receiveShadow=this.mesh.castShadow=true
    this.mesh.visible=this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.name='Svaneke • induction cradle'
  }
  clear(){
    this.previous=undefined
    this.mesh.visible=false
  }
  update(c:Campaign,camera:T.PerspectiveCamera,light:PlumeBatch){
    const t=c.time,[guard,,talon]=c.apron.stands
    const reset=t<this.last||this.previous!==c.apron,dt=t-this.last
    this.lift=reset?Number(talon.active):talon.active?Math.min(1,this.lift+dt):Math.max(0,this.lift-dt*1.78)
    this.lit=reset?Number(guard.active):guard.active?Math.min(1,this.lit+dt):Math.max(0,this.lit-dt*1.36)
    this.previous=c.apron
    this.last=t
    this.mesh.visible=false
    const eye=camera.position
    right.setFromMatrixColumn(camera.matrixWorld,0)
    up.setFromMatrixColumn(camera.matrixWorld,1)
    if(this.lift>0&&distSq(talon,eye)<216**2){
      const on=ease(this.lift),strength=on*ease((216-Math.sqrt(distSq(talon,eye)))/79)
      for(let i=0;i<4;i++){
        const side=i%2?1:-1,rear=i<2
        const x=talon.x+(rear?3:-3.5),z=talon.z+side*(rear?5.63:2.48)
        const y=c.island.height(x,z)
        const h=Math.min(talon.y-.875-y,1.46)*on
        matrix.makeScale(1,h,1).setPosition(x,y-(1-on)*.15,z)
        this.mesh.setMatrixAt(i,matrix)
        const Y=y+h*.961
        const end=talon.y-(rear?.53:.36)
        const u=right,v=up
        const k=strength*(.843+.152*sin(t*4.11+i*2.15))
        light.strip(18,x-u.x*1.49,Y-u.y*1.49,z-u.z*1.49,x+u.x*1.49,Y+u.y*1.49,z+u.z*1.49,
          v.x*.819,v.y*.819,v.z*.819,v.x*.819,v.y*.819,v.z*.819,rose,k*2.143,1)
        for(let j=0;j<3;j++){
          const a=t*1.38+TAU*j/3,X=x+.237*sin(a),Z=z+.237*cos(a)
          light.strip(17,X,Y,Z,x,end,z,u.x*.081,u.y*.081,u.z*.081,u.x*.067,u.y*.067,u.z*.067,rose,k,.98,.12)
        }
      }
      this.mesh.visible=true;this.mesh.instanceMatrix.needsUpdate=true
    }
    if(this.lit<=0||distSq(guard,eye)>224**2)return
    const k=ease(this.lit)*ease((224-Math.sqrt(distSq(guard,eye)))/68)
    axis.set(cos(airfield.angle),0,sin(airfield.angle))
    for(const side of [-1,1])for(let i=0;i<9;i++){
      const p=airfield.pos(airfield.lane+side*7.61,-75+i*5.81)
      const y=c.island.height(p.x,p.z)+.058
      const power=k*(.294+.706*ease(1-Math.abs((t*4.87+16-i)%13-3)*.65))
      const x=axis.x*.307,z=axis.z*.307,u=up
      light.strip(18,p.x-x,y,p.z-z,p.x+x,y,p.z+z,u.x*.154,u.y*.154,u.z*.154,u.x*.154,u.y*.154,u.z*.154,mint,power*2.481,1)
    }
  }
}
