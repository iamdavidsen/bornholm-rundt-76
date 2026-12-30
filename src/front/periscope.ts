import * as T from 'three/webgpu'
import {attribute,dot,mix,normalView,positionViewDirection,smoothstep,step,uniform,vec3} from 'three/tsl'
import {ease,sat} from '../math'
import {twilight} from '../render/lighting'
import type {Campaign} from './gameplay'
import type {VehicleKind} from './battleTypes'
import {armour,title} from './sides'
import {finishMaterial} from './workshop'
import {frame,needle,dialX,halfWidth} from './opticShell'

/** One shared surface for the three optical chambers. Non-negative finish.z
 * still means constant emission. Negative values address an instrument and
 * its graduation, so a change of state costs only one uniform write. */
function finish(atlas:T.Texture){
  const mat=finishMaterial(atlas,true)
  const gauges=uniform(new T.Vector4()),spill=uniform(new T.Vector3())
  const pigment=attribute('dye','vec3'),s=attribute('finish','vec4')
  const tag=s.z.negate().max(0),bus=tag.floor()
  const battery=mix(gauges.x,gauges.y,step(2,bus))
  const guidance=mix(gauges.z,gauges.w,step(4,bus))
  const power=mix(battery,guidance,step(3,bus))
  const on=smoothstep(-.012,.012,power.sub(tag.fract())).mul(step(.5,bus))
  const intensity=s.z.max(0).add(on.mul(1.86))
  const tint=on.oneMinus().mul(step(.5,bus)).mul(-.91).add(1)
  mat.colorNode=(mat.colorNode as T.Node<'vec3'>).mul(tint)
  // Light bounced off the housing keeps the silhouette legible at night.
  const bounced=pigment.mul(twilight.mul(.102).add(.07))
  const rim=dot(normalView,positionViewDirection).abs().oneMinus().max(0)
  const glint=vec3(.106,.152,.19).mul(rim.mul(rim)).mul(s.y)
  mat.emissiveNode=pigment.mul(intensity).mul(twilight.mul(.18).add(1))
    .add(bounced).add(glint).add(spill.mul(pigment.add(s.y.mul(.22)).add(.041))).mul(tint)
  mat.name='Optics • enamel, pearl and instrument lamps'
  mat.fog=false
  return {mat,gauges,spill}
}

/** Coordinates are measured in a 1000-unit high film gate. Each part is
 * cut to the same apparent size at its own depth, including the bevels.
 * Extend only the straight rails between modules on an aspect change. */
class Ocular {
  readonly root=new T.Group()
  readonly bezel:T.Mesh
  readonly pointer:T.Mesh
  private dx=0
  private dy=0
  constructor(kind:VehicleKind,material:T.Material){
    this.bezel=new T.Mesh(frame(kind),material)
    this.pointer=new T.Mesh(needle(kind),material)
    this.bezel.name=title[kind]+' • sight and fire controls'
    this.pointer.name=title[kind]+' • hull bearing'
    this.root.add(this.bezel,this.pointer)
    this.bezel.frustumCulled=this.pointer.frustumCulled=false
    this.root.visible=false
    const a=this.bezel.geometry.getAttribute('position')
    for(let i=0;i<a.count;i++){
      const k=1-a.getZ(i)/1000
      a.setXY(i,a.getX(i)*k,a.getY(i)*k)
    }
    this.pointer.scale.setScalar(.96)
    this.pointer.position.set(-dialX*.96,0,40)
  }
  fit(aspect:number){
    const scale=Math.min(1,500*aspect/halfWidth)
    const x=Math.max(0,500*aspect/scale-halfWidth),y=Math.max(0,500/scale-500)
    if(Math.abs(x-this.dx)+Math.abs(y-this.dy)>.02){
      const a=this.bezel.geometry.getAttribute('position')
      const dx=x-this.dx,dy=y-this.dy
      for(let j=0;j<a.count;j++){
        const k=1-a.getZ(j)/1000,u=a.getX(j),v=a.getY(j)
        if(Math.abs(u)>480)a.setX(j,u+Math.sign(u)*dx*k)
        if(Math.abs(v)>260)a.setY(j,v+Math.sign(v)*dy*k)
      }
      a.needsUpdate=true
      this.dx=x;this.dy=y
      this.pointer.position.x=-(dialX+x)*.96
    }
    return scale
  }
  dispose(){
    this.bezel.geometry.dispose()
    this.pointer.geometry.dispose()
  }
}

export class Periscopes{
  readonly group=new T.Group()
  private optics:Record<VehicleKind,Ocular>
  private surface:ReturnType<typeof finish>
  private current?:Ocular
  private seated=0
  constructor(finishMap:T.Texture){
    this.surface=finish(finishMap)
    const {mat}=this.surface
    this.optics={tank:new Ocular('tank',mat),aa:new Ocular('aa',mat),skimmer:new Ocular('skimmer',mat)}
    this.group.name='Gunner optics'
    this.group.matrixAutoUpdate=false
    for(const optic of Object.values(this.optics))this.group.add(optic.root)
    this.clear()
  }
  update(c:Campaign,camera:T.PerspectiveCamera,dt:number,_tier:number){
    const {p,turret:t}=c
    if(!c.alive||!armour(p.ride)){
      if(this.current)this.clear()
      return
    }
    const active=this.optics[p.ride]
    if(this.current&&this.current!==active)this.clear()
    // ADS drops below the threshold in a single frame on release.
    // Slide the lip beyond the film gate before switching the mesh off.
    const wanted=c.firstPerson?1:sat((p.ads-.86)/.118)
    this.seated=dt<=0||dt>.15?wanted:Math.max(wanted,this.seated-dt*16)
    if(!this.seated){if(this.current)this.clear();return}
    const size=active.fit(camera.aspect)
    const slide=1+.286*(1-ease(this.seated))**2
    const distance=.156,unit=distance/1000
    const span=2*unit*size*slide/camera.projectionMatrix.elements[5]
    camera.updateWorldMatrix(true,false)
    if(this.group.parent){
      this.group.parent.updateWorldMatrix(true,false)
      this.group.matrix.copy(this.group.parent.matrixWorld).invert().multiply(camera.matrixWorld)
    }else this.group.matrix.copy(camera.matrixWorld)
    this.group.matrixWorldNeedsUpdate=true
    active.root.position.z=-distance
    active.root.scale.set(span,span,unit)
    active.pointer.rotation.z=p.aimHeading-p.heading
    this.current=active
    this.group.visible=active.root.visible=true
    const ready=t.stock>0&&!t.loading&&t.next<=0
    const cycle=ready?1:Math.min(.967,t.loading?t.reload:t.stock?1-t.next/t.profile.span:0)
    const tracking=c.ball.tracker.locked?1:Math.min(.967,c.ball.tracker.progress)
    const salvo=t.salvo>0?0:t.missiles*.5
    this.surface.gauges.value.set(t.stock/t.profile.mag,cycle,tracking,salvo)
    const choir=p.ride==='skimmer'
    const hit=p.damagePulse*.34,flash=t.kick*.29
    this.surface.spill.value.set(hit+flash+(choir?.087:.008),
      (choir?.014:.048)+flash*.43,(choir?.061:.051)+flash*(choir?.81:.092))
  }
  clear(){
    if(this.current)this.current.root.visible=false
    this.current=undefined
    this.seated=0
    this.group.visible=false
  }
  dispose(){
    this.clear()
    for(const optic of Object.values(this.optics))optic.dispose()
    this.surface.mat.dispose()
    this.group.removeFromParent()
    this.group.clear()
  }
}
