import * as T from 'three/webgpu'
import {Fn,abs,attribute,mix,mrt,normalWorldGeometry,positionLocal,positionWorld,smoothstep,uniform,uv,vec4} from 'three/tsl'
import type {Car} from '../drive/physics'
import type {Island} from '../world/terrain'
import type {VehicleVisual} from './vehicles'
import type {SkyFrame} from '../world/conditions'
import {clamp,ease,sat} from '../math'
import {worldLocked} from './still'
import {StreetSpill,mercury,sodium,navigationLights,type Lantern,type Signal} from './signals'
import type {Harbours} from '../world/harbours'
import {wetness} from './lighting'

type Lit={car:Car,rig:VehicleVisual}
const gold=new T.Color('#ffcb6b'),ivory=new T.Color('#ffe7c0')
const stop=new T.Color(1,.018,.002),filament=new T.Color(1,.267,.154)
// Centres of the actual stop-lamp caps in each body.
// Listed once per side, in the same axle-local space as spec.lamps.
const rearLights={
  gt:[[.640,.548,2.171]],rs:[[.520,.577,2.148]],
  rally:[[.547,.579,1.971]],wedge:[[.518,.544,2.351],[.660,.544,2.327]],
  dune:[[.654,.733,1.613]],pickup:[[.837,.948,2.565]],
  sprint:[[.595,.528,1.67]],muscle:[[.458,.609,2.477],[.672,.609,2.457]],
  arrow:[[.787,.554,2.218]],estate:[[.792,.671,2.314]]
} as const
const forward=new T.Vector3(),position=new T.Vector3(),eye=new T.Vector3()
const right=new T.Vector3(),up=new T.Vector3(),toEye=new T.Vector3()
const spreadAxis=new T.Vector3()

/** The player’s lamps cast a warm, shallow dipped beam onto the actual
 * lit materials, from the sprung body. A single projected source stands
 * in for the pair. The narrow hot spot fades to a wider pool close in. */
function projector(){
  const source=new T.SpotLight(0xffe6c6,0,108,.639,.6,1.66)
  source.name='Dipped headlights'
  source.shadow.camera.near=.12
  const bulb=uniform(source.position)
  const filter=(coord:T.Node<'vec3'>)=>{
    // The cutoff on the driving side reaches a little farther across
    // the verge. The reflector's longer lobe stays near the centre line.
    const u=abs(coord.x.sub(.515)),v=abs(coord.y.sub(.5))
    const wash=smoothstep(.014,.179,v).oneMinus().mul(smoothstep(.13,.41,u).oneMinus())
    const hot=smoothstep(.012,.067,v).oneMinus().mul(smoothstep(.047,.197,u).oneMinus())
    // Limit the whiteout on a nearby vertical tail panel while preserving
    // the pool at grazing incidence on gravel or the crown of the road.
    const delta=positionWorld.sub(bulb)
    const range2=delta.dot(delta)
    // Raked tarmac needs extra throw at speed. Keep specular from the
    // tail and windows of a car in the beam below the central cutoff.
    const flat=smoothstep(.72,.975,abs(normalWorldGeometry.y))
    // Measure the height above the local tangent plane. A banking road
    // or a crown at lamp height should not interrupt the beam. A steep
    // bank cutting across the beam must not get the full grazing boost.
    const height=abs(normalWorldGeometry.dot(delta))
    const plane=flat.mul(height.mul(-.65).add(1.34).clamp(.19,1))
    const distanceBoost=smoothstep(88,1000,range2).mul(5.25).add(.85)
      .add(smoothstep(680,3900,range2).mul(19))
    const ground=distanceBoost.mul(range2.mul(.039).min(1))
    const vertical=range2.div(range2.add(555)).mul(.089)
    const face=mix(vertical,ground,plane)
    return hot.mul(.71).add(wash.mul(.287)).add(.003).mul(face)
  }
  // SpotLightNode supports a procedural slide with no sampler. The r188
  // SpotLight type still only declares its image-based equivalent.
  Object.assign(source,{colorNode:Fn(([coord]:[T.Node<'vec3'>])=>filter(coord))})
  return source
}

/** Lens halation and nearby road spill for the rest of the grid share one
 * mesh. The road follows the same terrain triangles as the wheels, including
 * crests, ditches, banking and jumps. Never add a scene light per opponent. */
export class Headlights{
  private readonly source=projector()
  private readonly geom=new T.BufferGeometry()
  private readonly vertices=new Float32Array(15800*3)
  private readonly emissions=new Float32Array(15800*3)
  private readonly coords=new Float32Array(15800*2)
  private readonly index=new Uint16Array(87000)
  private readonly flare:T.Mesh
  private count=0
  private end=0
  private primed=false
  private readonly spill:StreetSpill
  private readonly signals:Signal[]
  constructor(scene:T.Scene,private island:Island,private lanterns:Lantern[],private cinematic:boolean,ports:Harbours){
    this.spill=new StreetSpill(scene,cinematic)
    this.signals=navigationLights(ports)
    const material=new T.MeshBasicNodeMaterial({
      depthWrite:false,transparent:true,blending:T.AdditiveBlending,vertexColors:false,fog:false,
      side:T.DoubleSide,forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2
    })
    // Add energy without writing each billboard’s entire rectangle into
    // the underlying G-buffer. Its surface normals and motion are unchanged.
    if(cinematic)material.mrtNode=mrt({normal:vec4(0),velocity:vec4(0)})
    material.positionNode=worldLocked(positionLocal)
    const xy=uv()
    const radial=xy.dot(xy)
    const light=radial.mul(12).add(1).reciprocal().mul(smoothstep(.08,1,radial).oneMinus())
    material.colorNode=attribute('beam','vec3').mul(light)
    this.geom.setAttribute('position',new T.BufferAttribute(this.vertices,3).setUsage(T.StreamDrawUsage))
    this.geom.setAttribute('beam',new T.BufferAttribute(this.emissions,3).setUsage(T.StreamDrawUsage))
    this.geom.setAttribute('uv',new T.BufferAttribute(this.coords,2).setUsage(T.StreamDrawUsage))
    this.geom.setIndex(new T.BufferAttribute(this.index,1).setUsage(T.StreamDrawUsage))
    this.flare=new T.Mesh(this.geom,material)
    this.flare.frustumCulled=false;this.flare.visible=false
    this.flare.renderOrder=3;this.flare.name='Headlamp lenses and brake light spill'
    if(!new URLSearchParams(location.search).has('nobeams'))scene.add(this.flare,this.source,this.source.target)
  }
  get unusedStreetLight(){return this.spill.unused}
  private point(x:number,y:number,z:number,col:T.Color,w:number,a=0,b=0){
    const i=this.count*3,j=this.count*2
    this.vertices[i]=x;this.vertices[i+1]=y;this.vertices[i+2]=z
    this.emissions[i]=col.r*w;this.emissions[i+1]=col.g*w;this.emissions[i+2]=col.b*w
    this.coords[j]=a;this.coords[j+1]=b;this.count++
  }
  private quad(a:number,b:number,c:number,d:number){
    const n=this.end
    this.index[n]=a;this.index[n+1]=b;this.index[n+2]=c
    this.index[n+3]=b;this.index[n+4]=d;this.index[n+5]=c
    this.end+=6
  }
  private lens(w:number,h:number,col:T.Color,gain:number){
    const first=this.count
    for(let b=-1;b<=1;b+=2)for(let a=-1;a<=1;a+=2){
      this.point(position.x+right.x*a*w+up.x*b*h,
        position.y+right.y*a*w+up.y*b*h,position.z+right.z*a*w+up.z*b*h,col,gain,a,b)
    }
    this.quad(first,first+1,first+2,first+3)
  }
  /** Cross section of the cone seen through suspended water. A soft
   * ribbon faces the eye around the lamp's axis. It uses the same radial
   * falloff and depth test as the lenses, with no scene fog pass. */
  private shaft(camera:T.PerspectiveCamera,col:T.Color,power:number,toward:number){
    toEye.copy(camera.position).sub(position)
    const reach=Math.min(13.6,toEye.length()*(1.9-1.23*Math.max(0,toward)))
    if(reach<.34)return
    spreadAxis.crossVectors(forward,toEye).normalize()
    for(let i=0;i<=6;i++){
      const t=(i/6)**1.35,d=t*reach,width=.171+d*.178
      const k=this.count
      for(let j=-1;j<=1;j+=2){
        this.point(position.x+forward.x*d+spreadAxis.x*width*j,
          position.y+(forward.y-.019)*d+spreadAxis.y*width*j,
          position.z+forward.z*d+spreadAxis.z*width*j,col,power*(1-t),j,.71*t)
      }
      if(i)this.quad(k-2,k-1,k,k+1)
    }
  }
  private pool(c:Car,rig:VehicleVisual,front:boolean,col:T.Color,amount:number){
    const cs=Math.cos(c.heading),sn=Math.sin(c.heading),sign=front?1:-1
    const n=front?16:6,cols=front?10:8
    const offset=.5*rig.spec.length-.21
    const drop=Math.sin(c.pitch)*sign
    for(let j=0;j<=n;j++){
      const t=j/n
      const d=front?23*t:2.08*t
      const spread=front?1.56+d*.401:1.49+.58*t
      const height=c.y+(front?.55:.58)+drop*(offset+d)
      const fall=front?sat(t*5.13)*(1-t)**1.37:Math.sin(Math.PI*t)**.91*(1-t)
      for(let i=0;i<=cols;i++){
        const s=(2*i/cols-1)*spread,reach=sign*(offset+d)
        const x=c.x+cs*s+sn*reach,z=c.z+sn*s-cs*reach
        const y=this.island.height(x,z)
        const beam=sat(1-((Math.abs(s)-.67)/(spread-.67))**2)**3
        const exposed=sat(2.2-1.6*Math.abs(height-y))*sat(1.18+height-y)
        const gain=(i===0||i===cols)?0:amount*fall*beam*exposed
        const k=this.count
        this.point(x,y+.017,z,col,gain)
        if(i>0&&j>0)this.quad(k-cols-2,k-cols-1,k-1,k)
      }
    }
  }
  /** Intersect the eye ray to each virtual lamp below the road with the
   * local ground. A narrow, broken streak supplements screen reflections
   * and keeps moving lights visible on WebGL, using the existing mesh. */
  private streak(camera:T.PerspectiveCamera,rig:VehicleVisual,front:boolean,col:T.Color,amount:number){
    if(amount<.002)return
    const view=camera.position,spec=rig.spec
    const altitude=clamp(view.y-this.island.height(view.x,view.z),.49,9)
    const n=10
    for(let side=-1;side<=1;side+=2){
      position.set(side*spec.width*(front?.302:.337),front?spec.lamps[0][1]:.566,
        spec.length*(front?-.481:.472))
        .applyQuaternion(rig.body.quaternion).applyQuaternion(rig.root.quaternion).add(rig.root.position)
      const dx=view.x-position.x,dz=view.z-position.z,d=Math.hypot(dx,dz)
      if(d<1.6)continue
      const h=clamp(position.y-this.island.height(position.x,position.z),.19,.87)
      const centre=d*h/(altitude+h)
      const width=.31+.009*d,reach=clamp(centre*1.38,.84,5.2)
      const gain=amount*sat(d*.44-.69)*sat(2-altitude*.17)
      for(let j=0;j<=n;j++){
        const t=2*j/n-1,r=centre+reach*t
        const x=position.x+dx*r/d,z=position.z+dz*r/d
        const power=r>.05&&this.island.surface(x,z)==='asphalt'?gain:0
        const w=width*(.9+.16*Math.sin(13*x-6*z))/d
        const k=this.count
        for(let a=-1;a<=1;a+=2){
          const u=x+a*w*dz,v=z-a*w*dx
          this.point(u,this.island.height(u,v)+.013,v,col,power,a,t)
        }
        if(j)this.quad(k-2,k-1,k,k+1)
      }
    }
  }
  private street(camera:T.PerspectiveCamera,strength:number,range:number){
    const limit=range*range
    for(const {matrix:frame,cool} of this.lanterns){
      if(this.count>15540)break
      const m=frame.elements
      // The glass extinguishes on impact. The pool must leave with the post.
      if(m[5]<.98)continue
      position.set(m[12]+m[4]*4.424,m[13]+m[5]*4.424,m[14]+m[6]*4.424)
      const d2=position.distanceToSquared(camera.position)
      if(d2>limit)continue
      const d=Math.sqrt(d2)
      const glow=strength*sat((range-d)*.032)
      const color=cool?mercury:sodium
      const span=1.19+.011*d
      this.lens(span,span,color,glow*.338)
      this.lens(.24+.002*d,.26+.002*d,color,glow*1.52)
      if(d>57)continue
      const reach=9.15,n=12
      const amplitude=glow*(cool?.232:.146)*sat((57-d)*.05)
      for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
        const s=i*2/n-1,r=j*2/n-1
        const x=m[12]+s*reach,z=m[14]+r*reach
        const y=this.island.height(x,z)
        const power=amplitude*sat(1.38-Math.abs(y-m[13])*.38)
        const k=this.count
        this.point(x,y+.019,z,color,power,s,r)
        if(i>0&&j>0)this.quad(k-n-2,k-n-1,k-1,k)
      }
    }
  }
  private navigation(camera:T.PerspectiveCamera,night:number,mist:number,time:number,scale:number){
    for(const {at,tint,period,phase,type,reach,radius} of this.signals){
      if(this.count>15740)break
      const range=reach*(1-.66*mist)*Math.min(scale,1)
      const d2=at.distanceToSquared(camera.position)
      if(d2>range*range||d2<.15)continue
      const d=Math.sqrt(d2)
      const tower=type==='tower',marker=type==='runway'
      const angle=period?time*6.283185/period+phase:0
      // Slightly offset towards the eye to clear the opaque glass cap.
      // Depth testing still allows the roofline, trees and terrain to mask it.
      eye.copy(camera.position).sub(at).multiplyScalar(1/d)
      position.copy(at).addScaledVector(eye,radius*1.065)
      const flash=tower?Math.cos(angle-Math.atan2(eye.z,eye.x)):Math.sin(angle)
      const level=tower&&period?.16+1.79*sat(flash)**42:
        period?.16+.84*ease((flash+.13)*2):1
      const gain=level*night*ease((range-d)/(.41*range))
      const size=radius+(tower?.004:.0021)*d
      const spill=(marker?4.7:3.64)*size*(1+.38*mist)
      this.lens(size,size*(tower?.69:1),tint,gain*(tower?5.7:4.7))
      this.lens(spill,spill,tint,gain*(marker?.27:.324))
      if(tower)this.lens(size*5.7,size*.161,tint,gain*.78)
    }
  }
  update(camera:T.PerspectiveCamera,entries:readonly Lit[],enabled:boolean,light:number,range=1,frame?:SkyFrame){
    const source=this.source
    this.count=0;this.end=0;source.intensity=0
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    const night=frame?.night??(light===2?1:light===1?.19:0)
    const dark=frame?(frame.hour<12?1-ease((frame.hour-2.7)/1.7):ease((frame.hour-20.75)/1.75)):0
    const needed=frame?Math.max(night,.19*frame.cloud+.32*frame.rain+.35*frame.mist):night
    const twilight=.068+.932*needed
    const glow=1+(frame?.mist??0)*.35
    const moisture=(frame?.mist??0)+.41*(frame?.rain??0)
    for(let i=0;i<entries.length&&this.count<15200;i++){
      const {car,rig}=entries[i],player=i===0
      if(!rig.root.visible)continue
      const d=eye.copy(camera.position).sub(rig.root.position).length()
      if(!player&&d>145)continue
      eye.multiplyScalar(1/Math.max(.06,d))
      const spec=rig.spec
      const tint=spec.body==='rally'||spec.body==='rs'?gold:ivory
      const lit=!player||enabled
      forward.set(0,0,-1).applyQuaternion(rig.body.quaternion).applyQuaternion(rig.root.quaternion)
      if(player&&lit){
        position.set(0,spec.lamps[0][1],-spec.length*.5-.05)
          .applyQuaternion(rig.body.quaternion).applyQuaternion(rig.root.quaternion).add(rig.root.position)
        source.position.copy(position)
        source.target.position.copy(position).addScaledVector(forward,25)
        source.target.position.y-=.57
        source.intensity=35+needed*(3365+1260*dark)
        source.color.copy(tint)
      }
      const toward=eye.dot(forward)
      const strength=sat((toward-.34)/.65)**3*sat((145-d)/46)
      const shaft=rig.cockpit?0:moisture*twilight*sat((toward+.95)*3)*sat((1-toward)*40)*sat((81-d)*.035)
      if(lit&&(strength>.006||shaft>.012)){
        for(const lamp of spec.lamps){
          position.fromArray(lamp).applyQuaternion(rig.body.quaternion)
            .applyQuaternion(rig.root.quaternion).add(rig.root.position).addScaledVector(forward,.084)
          if(shaft>.012)this.shaft(camera,tint,shaft*(.103+.14*strength),toward)
          if(strength>.006){
            const r=.34+clamp(d*.009,0,.72)
            this.lens(r*glow,r*glow,tint,(.12+twilight*.86)*strength)
            if(needed>.015&&strength>.12)this.lens(2.36*r,.108*r,tint,strength*twilight*.52)
          }
        }
      }
      // Keep the bright centre on the sprung lens when braking, even
      // while the chassis slides across the direction of travel.
      const rear=sat((-toward-.045)*1.24)*sat((112-d)/37)
      const brake=rig.stopLight??sat(car.brake)
      if(rear>.005&&(lit||brake>.02)){
        const close=1-ease((d-7)/15)
        const gain=(.039+.375*needed)*((lit?.43:0)+brake*(1.18-.26*close))*rear
        const radius=(.337+.007*d+.152*brake)*glow*(1-.12*close*brake)
        const daylight=brake*rear*4.1*(1-close)*(1-ease(needed/.6))
        for(const [x,y,z] of rearLights[spec.body])for(let s=-1;s<=1;s+=2){
          position.set(x*s,y,z).applyQuaternion(rig.body.quaternion)
            .applyQuaternion(rig.root.quaternion).add(rig.root.position)
          // Bias along the line of sight so the hotspot stays on the
          // physical filament in near and oblique views.
          position.addScaledVector(toEye.copy(camera.position).sub(position).normalize(),.054)
          this.lens(radius,radius*.92,stop,gain)
          if(needed>.09){
            this.lens(radius*.232,radius*.232,stop,gain*1.49)
            const dot=.043+.014*brake+Math.min(.052,.0017*d)
            this.lens(dot,dot,filament,rear*needed*((lit?2.36:0)+brake*3.86)*(1-.47*close*brake))
          }
          if(daylight>.01){
            // In sun, keep the visible red core inside the cap. A few
            // pixels of angular coverage let distant stops still read.
            const dot=.061+.0034*d
            this.lens(dot,dot,stop,daylight)
          }
        }
      }
      if(d<62){
        const distance=sat((62-d)*.066)
        if(wetness.value){
          const front=toward>0
          const face=sat((Math.abs(toward)-.36)*1.6)**2
          const intensity=front?(lit?.57:0):brake*.436+(lit?.116:0)
          const gain=this.cinematic&&range>.93?.43:1
          this.streak(camera,rig,front,front?tint:stop,intensity*(.138+.862*twilight)*gain*face*distance*wetness.value)
        }
        if(lit&&needed>.015)this.pool(car,rig,true,tint,(player?.108:.196)*needed*distance)
        if(brake>.03||lit&&needed>.015){
          const power=(brake*.282+(lit?.042:0))*twilight*distance
          this.pool(car,rig,false,stop,power)
        }
      }
    }
    const streetPower=Math.max(night,(frame?.mist??0)*.62,(frame?.rain??0)*.39)
    this.spill.update(camera.position,this.lanterns,streetPower)
    if(streetPower>.001){
      this.street(camera,streetPower,Math.min(126,125*range+3))
      this.navigation(camera,streetPower,frame?.mist??0,frame?.time??0,range)
    }
    // First display frame only, so the first brake tap or evening switch
    // doesn't have to compile a transparent pipeline mid-corner.
    if(!this.primed){
      if(!this.end){
        position.copy(camera.position)
        this.lens(0,0,stop,0)
      }
      this.primed=true
    }
    this.flare.visible=this.end>0
    if(!this.end)return
    for(const attr of Object.values(this.geom.attributes)){
      if(!(attr instanceof T.BufferAttribute))continue
      attr.clearUpdateRanges();attr.addUpdateRange(0,this.count*attr.itemSize);attr.needsUpdate=true
    }
    this.geom.index!.clearUpdateRanges();this.geom.index!.addUpdateRange(0,this.end)
    this.geom.index!.needsUpdate=true;this.geom.setDrawRange(0,this.end)
  }
}
