import * as T from 'three/webgpu'
import {binary} from '../assets'
import {carrier,deckHeight} from '../world/flotilla'
import {deckTeam} from '../world/launchCrew'
import {fieldMaterial,readFootModels} from '../front/infantry'
import {POSE_WIDTH,type Anatomy} from '../front/footRig'
import {clamp,ease} from '../math'

/** Share the carrier vertex streams. Only the near index list changes.
 * Each far figure fits inside its own station. Ignore a tractor beacon
 * beside the port watch, and leave the intact model in every other LOD. */
export function workingDeck(source:T.BufferGeometry){
  const {position,shipFinish}=source.attributes
  const mark=new Uint8Array(position.count)
  for(let i=0;i<position.count;i++){
    const y=position.getY(i)-deckHeight
    if(y<-.01||y>1.85||shipFinish.getZ(i)>.05)continue
    for(let j=0;j<deckTeam.length;j++){
      const a=deckTeam[j],x=position.getX(i)-a.x,z=position.getZ(i)+a.along
      if(x*x+z*z<.61**2){mark[i]=j+1;break}
    }
  }
  const orig=source.index!.array,indices=new Uint32Array(orig.length)
  let n=0
  for(let i=0;i<orig.length;i+=3){
    const a=orig[i],b=orig[i+1],c=orig[i+2]
    if(mark[a]&&mark[a]===mark[b]&&mark[a]===mark[c])continue
    indices[n++]=a;indices[n++]=b;indices[n++]=c
  }
  const geo=new T.BufferGeometry()
  geo.name='87 • close flight deck'
  for(const [name,value] of Object.entries(source.attributes))geo.setAttribute(name,value)
  geo.boundingSphere=source.boundingSphere
  geo.setIndex(new T.BufferAttribute(indices.subarray(0,n),1))
  return geo
}

const {sin,cos,sqrt}=Math
const sides=[-1,1]
const jobs=deckTeam.map((actor,i)=>({
  ...actor,index:i,
  tint:new T.Color(actor.colour),seed:i*5.193+1.23,
  base:new T.Matrix4().makeRotationY(-carrier.heading-actor.bearing)
    .scale(new T.Vector3().setScalar(actor.scale)).setPosition(actor.at.x,deckHeight,actor.at.z)
}))
type Job=typeof jobs[number]
const ramp=(t:number,a:number,b:number)=>ease((t-a)/(b-a))

/** Rigid objects use one affine transform. The wool on the arms and legs
 * blends across each joint in the same bind frames as Guard infantry. */
export class SignalRig {
  private root!:T.Matrix4
  private row=0
  private angles=new T.Euler(0,0,0,'YXZ')
  private local=new T.Matrix4()
  private world=new T.Matrix4()
  private chest=new T.Quaternion()
  private hip=new T.Vector3()
  private head=new T.Vector3()
  private start=new T.Vector3()
  private end=new T.Vector3()
  private grip=new T.Vector3()
  private hinge=new T.Vector3()
  private dir=new T.Vector3()
  private pole=new T.Vector3()
  private right=new T.Vector3()
  private y=new T.Vector3()
  private z=new T.Vector3()
  constructor(private rows:Float32Array,private shape:Anatomy){}
  private write(id:number,p:T.Vector3,span=0){
    this.local.setPosition(p)
    const b=this.world.multiplyMatrices(this.root,this.local).elements,a=this.rows
    let j=this.row+12*id
    for(let i=0;i<3;i++){
      a[j++]=b[i];a[j++]=b[4+i];a[j++]=b[8+i];a[j++]=b[12+i]+span*b[4+i]
    }
  }
  private bone(id:number,p:T.Vector3,pitch:number,yaw:number,roll=0){
    this.local.makeRotationFromEuler(this.angles.set(pitch,-yaw,roll))
    this.write(id,p)
  }
  private limb(id:number,a:T.Vector3,b:T.Vector3,span=0){
    this.y.subVectors(a,b).normalize()
    this.local.makeBasis(this.right,this.y,this.z.crossVectors(this.right,this.y))
    this.write(id,a,span)
  }
  private reach(id:number,upper:number,lower:number){
    const {dir,pole,right,start,end,hinge}=this
    dir.subVectors(end,start)
    const l=clamp(dir.length(),Math.abs(upper-lower)+.005,upper+lower-.002)
    dir.normalize()
    end.copy(start).addScaledVector(dir,l)
    pole.addScaledVector(dir,-pole.dot(dir)).normalize()
    const offset=(l*l+upper*upper-lower*lower)/(2*l)
    hinge.copy(start).addScaledVector(dir,offset).addScaledVector(pole,sqrt(Math.max(0,upper*upper-offset*offset)))
    right.crossVectors(dir,pole).multiplyScalar(id<9?-1:1)
    this.limb(id,start,hinge)
    this.limb(id+1,hinge,end,upper)
  }
  private legs(a:Job){
    const s=this.shape
    for(const d of sides){
      const rear=a.low&&d===(a.index%2?-1:1)
      const id=d<0?9:12
      this.start.copy(this.hip);this.start.x+=d*.095
      const step=a.low?rear?.402:-.334:d*(.087+.044*sin(a.seed))
      this.end.set(d*(a.low?.178:.159+.022*cos(a.seed)),rear?.212:s.ankle,step)
      this.pole.set(d*(rear?.11:.28),0,-1)
      this.reach(id,s.thigh,s.shin)
      // Kneepads follow the bend, without rolling into the calf.
      this.local.makeBasis(this.right,this.y.copy(this.dir).negate(),this.z.copy(this.pole).negate())
      this.write(d<0?16:17,this.hinge)
      this.bone(id+2,this.end,rear?-.944:0,d*(rear?.088:.194))
    }
  }
  private arms(a:Job,t:number,swing:number,call:number,look:number){
    const s=this.shape
    for(const d of sides){
      const id=d<0?3:6
      const anchor=this.start.set(d*s.width,s.shoulder-s.hip,0).applyQuaternion(this.chest).add(this.hip)
      const offset=this.end.set(.074*d,-.535,-.125-.044*swing)
      this.pole.set(d*.43,-.29,1)
      // Work in the actor's chest frame, with stationary targets at
      // the ear cups and shoulder radio during their respective calls.
      switch(a.duty){
        case 'launch':
          if(d>0){
            offset.set(.079,.356-call*.422,-.34-call*.234)
            this.pole.set(.98,-.53,.61)
          }else offset.set(-.087,-.337,-.252-.038*swing)
          break
        case 'spot':
          if(d<0){offset.set(-.111,.198+.143*swing,-.405);this.pole.set(-1,-.38,.73)}
          else offset.set(-.037,-.316,-.292)
          break
        case 'signal':
          offset.set(d*(.16+.105*look),.111+.16*sin(t*2.7+a.seed+d*.47),-.364)
          this.pole.set(d*1.14,-.4,.42)
          break
        case 'listen':
          offset.set(d*.012,.029+.004*swing,-.099)
          this.pole.set(d*.89,-.97,.16)
          break
        case 'check':
          offset.set(d<0?.198:-.091,d<0?-.119:.012+.014*swing,d<0?-.45:-.297)
          this.pole.set(d*.22,-.92,.17)
          break
        case 'radio':
          if(d<0){offset.set(.072,-.11+.018*swing,-.255);this.pole.set(-.63,-.85,.13)}
          else offset.set(.032,-.421,-.161)
          break
        case 'marshal':
          if(d>0){offset.set(.203,.26+sin(t*2.14)*.124,-.328);this.pole.set(.77,-.27,.21)}
          else offset.set(-.099,-.22+.051*look,-.41)
          break
        case 'stand':
          if(d>0){offset.set(.013,-.349,-.125);this.pole.set(1,-.08,.72)}
      }
      offset.applyQuaternion(this.chest).add(anchor)
      this.reach(id,s.upper,s.lower)
      // Pronation at the left wrist turns the dial up towards the
      // visor. Roll the glove with the sleeve, leaving the elbow fixed.
      if(a.duty==='check'&&d<0){
        this.right.applyAxisAngle(this.y,-1.84)
        this.limb(id+1,this.hinge,this.end,s.upper)
      }
      const baton=a.duty==='signal'||(a.duty==='marshal'&&d>0)
      if(baton)this.bone(id+2,this.end,1.43,d*.146)
      else if(a.duty==='listen')this.bone(id+2,this.end,3.54,0,-d*.117)
      else if(a.duty==='check'&&d>0)this.bone(id+2,this.end,1.298+.039*swing,-.858)
      else this.write(id+2,this.end)
      if(baton){
        this.grip.set(-d*.034,-.112,0).applyMatrix4(this.local)
        this.bone(d<0?18:19,this.grip,.12*swing,0,-d*(.35+.42*look))
      }else{
        this.local.makeScale(.001,.001,.001)
        this.write(d<0?18:19,this.hip)
      }
    }
  }
  pose(index:number,time:number,release=0){
    const a=jobs[index],s=this.shape
    this.root=a.base;this.row=index*POSE_WIDTH*4
    const t=time*(.917+.0134*index),phase=t*1.97+a.seed
    const breath=sin(phase),swing=sin(t*1.47+a.seed),shift=sin(t*.72+a.seed*.63)
    const look=sin(t*.89+a.seed)*.66+.34*cos(t*1.318+a.seed*.857)
    const cycle=(time+.36)%6.73
    const call=a.duty==='launch'?Math.max(.35*ramp(cycle,.41,.81)*(1-ramp(cycle,2.77,3.98)),release):0
    const check=a.duty==='check'
    const turn=(check?.061:.126)*shift+.031*breath
    const bend=(a.low?-.12:-.028)+.013*breath-(check?.125:call*.134)
    this.hip.set((a.low?.012:.025)*shift,(a.low?.562:.961)+.004*breath,a.low?.012:.019*look)
    this.bone(0,this.hip,0,turn*.34,.025*swing)
    this.chest.setFromEuler(this.angles.set(bend,-turn,.026*shift))
    this.local.makeRotationFromQuaternion(this.chest)
    this.write(1,this.hip)
    this.head.set(0,s.height-s.hip-.177,-.022).applyQuaternion(this.chest).add(this.hip)
    const scan=a.duty==='listen'?.08:check?.12:.343
    const pitch=check?-.594+.092*swing:(a.low?.103:-.056)+.076*swing-.159*call
    this.bone(2,this.head,pitch,turn+scan*look,.043*swing)
    this.legs(a)
    this.arms(a,t,swing,call,look)
  }
}

/** One shared bone texture and up to three instanced draws for all eleven
 * jobs. Only switched in close to the ship. The distant figure stays in
 * its original hull draw until both the rig and cloth map have arrived. */
export class DeckWatch{
  readonly group=new T.Group()
  readonly hull:T.BufferGeometry
  private readonly rows=new Float32Array(jobs.length*POSE_WIDTH*4)
  private readonly bones=new T.DataTexture(this.rows,POSE_WIDTH,jobs.length,T.RGBAFormat,T.FloatType)
  private readonly paint:T.MeshStandardNodeMaterial
  private readonly rig:SignalRig
  private readonly batches
  private readonly view=new T.Frustum()
  private readonly matrix=new T.Matrix4()
  private readonly sphere=new T.Sphere()
  private shield=1
  private launch=-10
  static async load(source:T.BufferGeometry){
    const base=import.meta.env?.BASE_URL??'/'
    const [data,atlas]=await Promise.all([
      binary(base+'flotilla/watch.bin.gz').then(readFootModels),
      new T.TextureLoader().loadAsync(base+'front/gear.webp')
    ])
    return new DeckWatch(source,data[0],atlas)
  }
  constructor(source:T.BufferGeometry,model:ReturnType<typeof readFootModels>[number],private atlas:T.Texture){
    this.hull=workingDeck(source)
    this.group.name='87 • launch team'
    this.group.visible=false
    atlas.flipY=false
    atlas.anisotropy=4
    atlas.colorSpace=T.SRGBColorSpace
    this.rig=new SignalRig(this.rows,model.shape)
    this.bones.name='Launch crew joint transforms'
    this.paint=fieldMaterial(atlas,this.bones,true)
    this.paint.name='Flotation coats, bronze shield and canvas'
    this.batches=model.parts.map((geometry,i)=>{
      const actor=new T.InstancedBufferAttribute(new Float32Array(jobs.length*4),4).setUsage(T.DynamicDrawUsage)
      geometry.setAttribute('actor',actor)
      geometry.instanceCount=0
      const mesh=new T.Mesh(geometry,this.paint)
      mesh.name='Launch team • '+i
      mesh.receiveShadow=true
      mesh.castShadow=i<2
      mesh.frustumCulled=false
      this.group.add(mesh)
      return {actor,geometry,mesh}
    })
  }
  update(camera:T.Camera,t:number,close:boolean,raised:number){
    this.group.visible=close
    if(!close)return
    // The director sweeps forward with a real departure when the blast
    // shield rises. Idle gestures stop short of that full release.
    if(this.shield<.5&&raised>=.5)this.launch=t
    this.shield=raised
    const elapsed=t-this.launch
    const release=ramp(elapsed,.04,.39)*(1-ramp(elapsed,1.56,2.61))
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
    for(const batch of this.batches)batch.geometry.instanceCount=0
    const lens=clamp(camera.projectionMatrix.elements[5]/1.58,.9,2.1)
    let visible=false
    for(const a of jobs){
      this.sphere.center.set(a.at.x,deckHeight+(a.low?.64:.91),a.at.z)
      this.sphere.radius=1.51
      const d2=camera.position.distanceToSquared(this.sphere.center)/(lens*lens)
      if(d2>14**2&&!this.view.intersectsSphere(this.sphere))continue
      const batch=this.batches[d2<11**2?0:d2<34**2?1:2]
      const i=batch.geometry.instanceCount++
      const tone=.967+.077*cos(a.seed)
      batch.actor.setXYZW(i,a.index,a.tint.r*tone,a.tint.g*tone,a.tint.b*tone)
      this.rig.pose(a.index,t,release)
      visible=true
    }
    if(visible)this.bones.needsUpdate=true
    for(const batch of this.batches){
      batch.mesh.visible=!!batch.geometry.instanceCount
      if(batch.mesh.visible)batch.actor.needsUpdate=true
    }
  }
  dispose(){
    this.group.removeFromParent()
    this.hull.dispose()
    for(const batch of this.batches)batch.geometry.dispose()
    this.group.clear()
    this.paint.dispose()
    this.atlas.dispose()
    this.bones.dispose()
  }
}
