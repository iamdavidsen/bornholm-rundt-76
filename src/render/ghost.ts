import * as T from 'three/webgpu'
import {abs,attribute,float,mix,normalView,positionViewDirection,texture,uniform,vec3} from 'three/tsl'
import {distance,ease} from '../math'
import type {Car} from '../drive/physics'
import {loadVehicle,type VehicleVisual,type WheelPose} from './vehicles'
import {poseAt,stride,type GhostRun} from '../race/ghost'

/** A single translucent rival rig. It never joins fleet.visible, so it
 * cannot cast a shadow, kick gravel, light the road, sound a horn, move
 * foliage or confuse passing AI. Fade it before it obscures the player. */
export class GhostCar{
  private rig?:VehicleVisual
  private skin?:T.MeshBasicNodeMaterial
  private wheel:WheelPose[]=Array.from({length:4},()=>({offset:0,spin:0,steer:0}))
  private values=new Float32Array(stride)
  private alpha=uniform(0)
  private tape?:GhostRun
  private ticket=0
  constructor(private scene:T.Scene){}
  clear(){
    this.ticket++
    this.skin?.dispose()
    this.rig?.dispose()
    this.rig=this.skin=this.tape=undefined
  }
  async prepare(run?:GhostRun|null){
    this.clear()
    if(!run)return
    const ticket=this.ticket
    const rig=await loadVehicle(run.driver,'rival')
    if(ticket!==this.ticket){rig.dispose();return}
    const skin=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:true,side:T.FrontSide})
    skin.name='Time trial · light trace'
    const edge=float(1).sub(abs(normalView.dot(positionViewDirection))).pow(2.2)
    // The paint shader owns a TSL node graph. Its legacy material.map
    // slot is empty even when the actual racing livery is fully loaded.
    const paint=texture(rig.livery).rgb.mul(attribute('color','vec3'))
    skin.colorNode=mix(paint.mul(.69).add(vec3(.016,.16,.22)),vec3(.26,1.58,2.1),edge.mul(.82).add(.11))
    skin.opacityNode=this.alpha.mul(edge.mul(.35).add(.5))
    rig.root.traverse(node=>{
      if(node instanceof T.Mesh){
        node.material=skin
        node.castShadow=node.receiveShadow=false
        node.renderOrder=3
      }
    })
    rig.root.visible=false
    this.scene.add(rig.root)
    this.skin=skin
    this.tape=run
    this.rig=rig
  }
  show(t:number,player:Car){
    const rig=this.rig,run=this.tape
    if(!rig||!run)return
    rig.root.visible=false
    if(t<0||t>=run.time)return
    const a=poseAt(run,t,this.values)
    rig.root.position.set(a[1],a[2],a[3])
    const d=distance(rig.root.position,player)
    const fade=ease((d-1.6)/3.45)*ease((240-d)/80)*ease((run.time-t)/.32)
    if(fade<.005)return
    rig.root.visible=true
    this.alpha.value=fade
    rig.root.rotation.y=-a[4]
    for(let i=0;i<4;i++){
      const wheel=this.wheel[i]
      wheel.offset=a[14+2*i]
      wheel.spin=a[15+2*i]
      wheel.steer=i<2?a[7]:0
    }
    // Stay on the shared Grid geometry. No mesh/LOD changes inside the
    // translucent material and no texture allocations while racing.
    rig.update({wheels:this.wheel,pitch:a[5],roll:a[6],steer:a[7],cameraDistance:6})
  }
}
