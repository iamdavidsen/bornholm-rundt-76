import * as T from 'three/webgpu'
import {clamp,ease,sat} from '../math'
import {Fn,If,attribute,cameraPosition,dot,float,ivec2,mix,normalGeometry,normalLocal,normalWorld,positionGeometry,positionPrevious,positionWorld,
  smoothstep,texture,textureLoad,uv,vec2,vec3,vec4} from 'three/tsl'
import {binary} from '../assets'
import type {Island} from '../world/terrain'
import type {BattleUnit,BattleView,FootKind} from './battleTypes'
import {sunDirection,twilight,wetness} from '../render/lighting'
import {FootRig,POSE_WIDTH,continuousPose,type Anatomy} from './footRig'
import type {Campaign} from './gameplay'
import {member} from './combat'
import {fallRoot,fallTurn} from './fall'
import {footHeight} from './deck'

const capacity=128
const linear=Float32Array.from({length:256},(_,i)=>new T.Color().setRGB(i/255,0,0,T.SRGBColorSpace).r)
type Size=[vertices:number,indices:number]
type Model={shape:Anatomy,parts:T.InstancedBufferGeometry[]}

/** The offline export is a compact stream of unposed lofts. No dependency
 * on a separate model loader, a motion clip or a live physics simulation. */
export function readFootModels(data:ArrayBuffer){
  const u=new Uint8Array(data),d=new DataView(data)
  if(d.getUint32(0)!==0x42373646)throw Error('Missing infantry')
  const header=d.getUint32(4,true)
  const info:[Anatomy,Size[]][]=JSON.parse(new TextDecoder().decode(u.subarray(8,8+header)))
  let cursor=8+header
  const models:Model[]=[]
  for(const [shape,sizes]of info){
    const parts:T.InstancedBufferGeometry[]=[]
    for(const [n,indices]of sizes){
      if(n>65535||n<3||indices<3||indices%3!==0||cursor+21*n+2*indices>data.byteLength)throw Error('Bad infantry mesh')
      const pos=new Float32Array(3*n),norm=new Float32Array(3*n),map=new Float32Array(2*n)
      const pigment=new Float32Array(3*n),finish=new Float32Array(3*n),skin=new Float32Array(2*n)
      const triangles=new Uint16Array(indices)
      for(let i=0;i<pos.length;i++,cursor+=2)pos[i]=d.getInt16(cursor,true)/8192
      for(let i=0;i<norm.length;i++)norm[i]=d.getInt8(cursor++)/127
      for(let i=0;i<map.length;i++,cursor+=2)map[i]=d.getUint16(cursor,true)/65535
      for(let i=0;i<pigment.length;i++)pigment[i]=linear[u[cursor++]]
      for(let i=0;i<finish.length;i++)finish[i]=u[cursor++]/255
      for(let i=0;i<n;i++)skin[2*i]=u[cursor++]
      for(let i=0;i<n;i++)skin[2*i+1]=u[cursor++]/255
      for(let i=0;i<indices;i++,cursor+=2)triangles[i]=d.getUint16(cursor,true)
      const g=new T.InstancedBufferGeometry()
      g.setIndex(new T.BufferAttribute(triangles,1))
      g.setAttribute('position',new T.BufferAttribute(pos,3))
      g.setAttribute('normal',new T.BufferAttribute(norm,3))
      g.setAttribute('uv',new T.BufferAttribute(map,2))
      g.setAttribute('cloth',new T.BufferAttribute(pigment,3))
      g.setAttribute('finish',new T.BufferAttribute(finish,3))
      g.setAttribute('joint',new T.BufferAttribute(skin,2))
      parts.push(g)
    }
    models.push({shape,parts})
  }
  if(cursor!==data.byteLength)throw Error('Unexpected infantry data')
  return models
}

export function fieldMaterial(atlas:T.Texture,palette:T.DataTexture,flightDeck=false,trackMotion=false){
  const mat=new T.MeshStandardNodeMaterial()
  mat.name='Service dress, blue steel and nacre'
  const actor=attribute('actor','vec4')
  mat.positionNode=Fn(()=>{
    const pair=attribute('joint','vec2')
    const row=ivec2(vec2(pair.x.mul(3),actor.x))
    const p=vec4(positionGeometry,1)
    const skin=(j:typeof row,normal:boolean)=>{
      const a=textureLoad(palette,j).toVar()
      const b=textureLoad(palette,j.add(ivec2(1,0))).toVar()
      const c=textureLoad(palette,j.add(ivec2(2,0))).toVar()
      // Shell, pack and gun metal need only the rigid transform. The
      // elbow/knee folds cross-fade into the next bone in the bind pose.
      If(pair.y.greaterThan(0),()=>{
        a.assign(mix(a,textureLoad(palette,j.add(ivec2(3,0))),pair.y))
        b.assign(mix(b,textureLoad(palette,j.add(ivec2(4,0))),pair.y))
        c.assign(mix(c,textureLoad(palette,j.add(ivec2(5,0))),pair.y))
      })
      if(normal){
        const n=normalGeometry
        normalLocal.assign(vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n)).normalize())
      }
      return vec3(dot(a,p),dot(b,p),dot(c,p)).toVar()
    }
    const v=skin(row,true)
    positionPrevious.assign(trackMotion?
      skin(ivec2(vec2(pair.x.mul(3),attribute('priorPose','float'))),false):v)
    return v
  })()
  const card=texture(atlas,uv()).rgb
  const finish=attribute('finish','vec3')
  const cloth=attribute('cloth','vec3')
  // The deck party reuses spare instance channels for jacket dye. A
  // reserved finish tag marks the fabric, leaving reflective tape and
  // actual emission intact within the same seven vertex buffers.
  const optical=smoothstep(.077,.097,finish.x).oneMinus()
  const panel=smoothstep(.99,.999,finish.z)
  // Keep the team lights, skin and weapon finishes intact. A patrol
  // shares one field dye or nacre tint, with slight wear per member.
  const fabric=smoothstep(.75,.85,finish.x)
  const nacre=smoothstep(.18,.38,cloth.g).mul(smoothstep(.20,.24,finish.x))
    .mul(smoothstep(.36,.41,finish.x).oneMinus()).mul(smoothstep(.63,.7,finish.y).oneMinus())
    .mul(smoothstep(.01,.08,finish.z).oneMinus())
  const tint=mix(vec3(.71,.91,1.35),vec3(1.38,1.07,.75),actor.y)
  const shell=mix(vec3(.81,.89,1.14),vec3(1.14,1.04,.93),actor.y)
  const dye=flightDeck?mix(cloth.mul(mix(vec3(1),actor.yzw,panel)),
    vec3(.064,.228,.337),actor.x.mul(.573).fract().mul(optical)):
    cloth.mul(mix(mix(vec3(1),tint,fabric),shell,nacre))
  const coat=card.mul(dye).mul(flightDeck?1:actor.y.mul(.142).add(.937))
  mat.colorNode=coat.mul(1.15).mul(float(1).sub(wetness.mul(finish.x).mul(.29)))
  mat.roughnessNode=finish.x.add(card.r.sub(.73).mul(.115)).sub(wetness.mul(.14)).max(.115)
  mat.metalnessNode=finish.y
  // Backlit wool glances silver along the contour. The curved lens uses
  // a narrow silvering band relative to the real reflected horizon.
  const eye=cameraPosition.sub(positionWorld).normalize()
  const front=dot(eye,normalWorld).abs().min(1)
  const edge=front.oneMinus()
  const horizon=front.mul(normalWorld.y).mul(2).sub(eye.y)
  const dome=smoothstep(-.037,.04,horizon).mul(smoothstep(.02,.59,horizon).oneMinus())
  const sheen=vec3(.091,.118,.165).mul(dome).mul(optical)
  const rim=edge.mul(edge).mul(edge).mul(finish.x)
    .mul(dot(normalWorld,sunDirection).add(.41).max(0))
  const scatter=sheen.add(vec3(.092,.087,.078).mul(rim)).mul(twilight.mul(-.91).add(1))
  const selfLit=dye.mul(finish.z).mul(flightDeck?panel.oneMinus().mul(1.43):actor.w)
  mat.emissiveNode=(flightDeck?selfLit:selfLit.add(coat.mul(actor.z))).add(scatter)
  return mat
}

type Batch={geo:T.InstancedBufferGeometry,mesh:T.Mesh,actors:T.InstancedBufferAttribute,prior?:T.InstancedBufferAttribute}
type Squadron={shape:Anatomy,batches:Batch[]}
type Floor=Pick<Island,'height'>
const up=new T.Vector3(0,1,0)
const right=new T.Vector3(),front=new T.Vector3(),matrix=new T.Matrix4()

/** Broad shadows under the body, tight contact at a planted heel. The
 * latter lifts and softens over the swing. All share one small batch. */
class Contact{
  private sheet=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2)
  private shade=new T.MeshBasicNodeMaterial({color:0x100f16,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
  readonly mesh=new T.InstancedMesh(this.sheet,this.shade,capacity*3)
  constructor(private floor:Floor){
    const distance=uv().sub(.5).length()
    this.shade.opacityNode=smoothstep(.04,.5,distance).oneMinus().mul(.48)
    this.mesh.name='Landing shadows'
    this.mesh.count=0
    this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.renderOrder=-2
  }
  add(x:number,z:number,radius:number,stretch=1,plane?:number){
    const g=this.floor,y=plane??g.height(x,z)
    const dx=plane==null?g.height(x+.23,z)-g.height(x-.23,z):0
    const dz=plane==null?g.height(x,z+.23)-g.height(x,z-.23):0
    right.set(1,dx/.46,0).multiplyScalar(radius)
    front.set(0,dz/.46,1).multiplyScalar(radius*stretch)
    matrix.makeBasis(right,up,front).setPosition(x,y+.024,z)
    this.mesh.setMatrixAt(this.mesh.count++,matrix)
  }
  flush(){
    this.mesh.visible=this.mesh.count>0
    if(!this.mesh.visible)return
    this.mesh.instanceMatrix.clearUpdateRanges()
    this.mesh.instanceMatrix.addUpdateRange(0,16*this.mesh.count)
    this.mesh.instanceMatrix.needsUpdate=true
  }
  dispose(){
    this.mesh.dispose()
    this.shade.dispose()
    this.sheet.dispose()
  }
}

type History={x:number;y:number;z:number;frame:number;epoch:number;level:number;row:number;kind:BattleUnit['kind']}
const stride=POSE_WIDTH*4
export class Infantry{
  readonly group=new T.Group()
  private rigs=new Map<FootKind,Squadron>()
  private contacts:Contact
  private solver:FootRig
  private rows:Float32Array
  private bones:T.DataTexture
  private seen=new WeakMap<BattleUnit,History>()
  private frame=0
  private lastTime=-1
  private lastRows=0
  private material:T.MeshStandardNodeMaterial
  private view=new T.Frustum()
  private lens=new T.Matrix4()
  private sphere=new T.Sphere()
  private serial=new Map<number,number>()
  private visible:BattleUnit[]=[]
  private distance:number[]=[]
  private nearer=(a:BattleUnit,b:BattleUnit)=>this.distance[a.id]-this.distance[b.id]||a.id-b.id
  private tips=Array.from({length:capacity},()=>new T.Vector3())
  // Keep the operator out of the battle's targeting table and muzzle map.
  // A death view borrows the first pose row until the next deployment.
  private fallen=member(-1,'rifle','human',0)
  private turn=0
  private bank=new T.Quaternion()
  private tumble=new T.Euler()
  private joint=new T.Vector3()
  static async load(island:Island,trackMotion=true){
    const [parts,fabric]=await Promise.all([
      binary('./front/infantry.bin.gz').then(readFootModels),new T.TextureLoader().loadAsync('./front/gear.webp')
    ])
    return new Infantry(island,parts,fabric,trackMotion)
  }
  constructor(private island:Floor,parts:Model[],private atlas:T.Texture,private trackMotion=true){
    const height=trackMotion?capacity*2:capacity
    this.rows=new Float32Array(stride*height)
    this.bones=new T.DataTexture(this.rows,POSE_WIDTH,height,T.RGBAFormat,T.FloatType)
    atlas.flipY=false
    atlas.anisotropy=4
    atlas.colorSpace=T.SRGBColorSpace
    this.bones.name='Infantry joint transforms'
    this.bones.needsUpdate=true
    this.material=fieldMaterial(atlas,this.bones,false,trackMotion)
    this.contacts=new Contact(island)
    this.solver=new FootRig(island)
    this.group.name='Island watch and walkers'
    this.group.add(this.contacts.mesh)
    for(const {shape,parts:models} of parts){
      const batches=models.map((geo,level)=>{
        geo.instanceCount=0
        const actors=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
          .setUsage(T.DynamicDrawUsage)
        geo.setAttribute('actor',actors)
        const prior=trackMotion?new T.InstancedBufferAttribute(new Float32Array(capacity),1)
          .setUsage(T.DynamicDrawUsage):undefined
        if(prior)geo.setAttribute('priorPose',prior)
        const mesh=new T.Mesh(geo,this.material)
        mesh.name=shape.name+' • '+level
        mesh.frustumCulled=false
        mesh.visible=false
        mesh.receiveShadow=true
        mesh.castShadow=level<2
        this.group.add(mesh)
        return {geo,mesh,actors,prior}
      })
      this.rigs.set(shape.name,{shape,batches})
    }
  }
  /** Use only for a tracer's visible origin. Ballistics belong to Battle. */
  muzzle(id:number,out:T.Vector3){
    const row=this.serial.get(id)
    if(row===undefined)return false
    out.copy(this.tips[row])
    return true
  }
  /** Current step and the solved sole position. Read this after posing so
   * spray follows the same planted ankle on an incline or a side step. */
  plant(u:BattleUnit,out:T.Vector3){
    const row=this.serial.get(u.id)
    if(row===undefined||u.kind==='drone')return -1
    const shape=this.rigs.get(u.kind as FootKind)?.shape
    if(!shape)return -1
    const step=Math.floor(u.gait/shape.step)
    const j=row*POSE_WIDTH*4+(step&1?14:11)*12
    out.set(this.rows[j+3],this.rows[j+7]-shape.ankle,this.rows[j+11])
    return step
  }
  private operator(c:Campaign){
    const {p}=c,u=fallRoot(c,this.fallen)
    const equipped=p.kit==='breach'||c.weapons.weapon==='launcher'
    if(u.epoch!==c.cut||u.died!==c.died)this.turn=fallTurn(c)
    u.kind=p.side==='human'?equipped?'heavy':'rifle':equipped?'brute':'hunter'
    u.side=p.side
    u.epoch=c.cut
    u.died=u.hitAt=c.died
    const balance=1-ease((c.time-c.died)/.52)
    const turn=this.turn*(1-balance)
    u.heading=p.heading+turn;u.aimHeading=p.aimHeading+turn
    u.aimPitch=p.aimPitch*balance
    u.gait=p.gait;u.crouch=p.crouch*balance
    u.vx=p.vx*balance;u.vz=p.vz*balance
    return u
  }
  // Rotate the complete pose about its root. Position and normal follow
  // the bank together, preserving the length of every limb.
  private rotatePose(row:number){
    const u=this.fallen,v=this.joint,r=this.rows
    for(let j=row*POSE_WIDTH*4,end=j+18*12;j<end;j+=12){
      for(let i=j;i<j+4;i++){
        v.set(r[i],r[i+4],r[i+8])
        if(i===j+3)v.sub(u)
        v.applyQuaternion(this.bank)
        if(i===j+3)v.add(u)
        r[i]=v.x;r[i+4]=v.y;r[i+8]=v.z
      }
    }
  }
  private settle(c:Campaign,row:number){
    const u=this.fallen,g=c.island
    let h=footHeight(g,u)
    const water=g.waterline(u.x,u.z)
    if(u.y>h+.12&&(c.p.airborne||c.p.glide)){
      // The trajectory can finish on a roof well above the terrain.
      // Use its plane for the resting pose and boot shadows, as on deck.
      const roof=c.walls.at(u.x,u.z,.29,true)
      if(roof&&u.y===roof.top)h=roof.top
    }
    const t=c.time-c.died,age=ease(t/.65)
    const height=u.y-Math.max(water-.18,h)
    if(height>.12){
      // The released harness carries residual spin until touchdown.
      const k=ease((height-.15)/3)*ease(t/.61)
      this.bank.setFromEuler(this.tumble.set(-k*(.47+.63*t),k*t*.43,k*.79,'YXZ'))
      this.rotatePose(row)
      return
    }
    if(h<water-.93)return
    const plane=Math.abs(h-g.height(u.x,u.z))>.1?h:undefined
    if(plane==null&&age>0){
      const dx=g.height(u.x+.5,u.z)-g.height(u.x-.5,u.z)
      const dz=g.height(u.x,u.z+.5)-g.height(u.x,u.z-.5)
      this.bank.setFromUnitVectors(up,this.joint.set(-dx*age,1,-dz*age).normalize())
      this.rotatePose(row)
    }
    this.contacts.add(u.x,u.z,1.14,1,plane)
    if(age<.04)return
    // A broad shadow follows the shoulders as they settle, and a
    // tighter contact catches the side of the boots.
    const j=row*POSE_WIDTH*4+2*12
    this.contacts.add(this.rows[j+3],this.rows[j+11],.89*age,1,plane)
    this.contacts.add(u.x+Math.sin(u.heading)*.68,u.z-Math.cos(u.heading)*.68,.78*age,1,plane)
  }
  /** Motion belongs to a life and a pose, never an instance index. One
   * contiguous copy preserves the last visible joints in the lower half
   * of the same texture. Newcomers use the current pose for both samples. */
  private previous(u:BattleUnit,row:number,level:number,dt:number){
    let p=this.seen.get(u)
    if(!p){
      p={x:0,y:0,z:0,frame:-1,epoch:-1,kind:u.kind,level:-1,row:0}
      this.seen.set(u,p)
    }
    const follow=p.frame===this.frame-1&&p.level===level&&p.kind===u.kind&&continuousPose(p,u,dt)
    const prior=follow?capacity+p.row:row
    p.x=u.x;p.y=u.y;p.z=u.z;p.frame=this.frame;p.epoch=u.epoch;p.kind=u.kind;p.level=level;p.row=row
    return prior
  }
  update(battle:Pick<BattleView,'time'|'units'>,camera:T.PerspectiveCamera,tier:number,deadPlayer?:Campaign){
    const t=battle.time,p=camera.position
    const dt=t-this.lastTime
    if(this.trackMotion&&dt>0&&dt<.157)this.rows.copyWithin(capacity*stride,0,this.lastRows*stride)
    this.frame++
    this.lastTime=t
    this.reset()
    camera.updateMatrixWorld()
    this.view.setFromProjectionMatrix(this.lens.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
      camera.coordinateSystem,camera.reversedDepth)
    const reach=clamp(camera.projectionMatrix.elements[5]*.614,.73,3)
    const ultra=tier>=4,near=(ultra?18:tier>=3?12:7)*reach
    const mid=(ultra?55:tier>=3?36:21)*reach
    const far=(ultra?374:tier>=3?287:192)*Math.min(reach,1.96)
    // Under magnification or from a cockpit the view may cross several
    // fronts. Reserve the pose budget for the closest visible actors,
    // independent of faction, spawn order or the age of their squad.
    for(const u of battle.units){
      if(u.vehicle||u.state==='aboard'||u.state==='mounted')continue
      const dead=u.state==='dead'||u.hp<=0
      if(dead&&(u.died<0||t-u.died>2.9))continue
      const model=this.rigs.get(u.kind as FootKind)
      if(!model)continue
      const dx=u.x-p.x,dy=u.y-p.y,dz=u.z-p.z,ds=dx*dx+dy*dy+dz*dz
      if(ds>far*far)continue
      const {shape}=model
      this.sphere.center.set(u.x,u.y+shape.height*.52,u.z)
      this.sphere.radius=shape.height*.94
      if(ds>16&&!this.view.intersectsSphere(this.sphere))continue
      this.visible.push(u)
      this.distance[u.id]=ds
    }
    const player=deadPlayer&&deadPlayer.died>=0&&!deadPlayer.p.living&&deadPlayer.onFoot?
      this.operator(deadPlayer):undefined
    if(this.visible.length>capacity-(player?1:0))this.visible.sort(this.nearer)
    if(player)this.visible.unshift(player)
    let row=0
    for(const u of this.visible){
      if(row===capacity)break
      const {shape,batches}=this.rigs.get(u.kind as FootKind)!
      const ds=u===player?0:this.distance[u.id],dead=u.state==='dead'||u.hp<=0
      const level=ds<near*near?0:ds<mid*mid?1:2
      const {geo,actors,prior}=batches[level]
      if(prior)prior.setX(geo.instanceCount,this.previous(u,row,level,dt))
      const poseTime=u===player?Math.min(u.died+.9,t):t
      this.solver.pose(this.rows,row,u,shape,poseTime,this.tips[row],level===0&&u!==player)
      const pulse=u.hitAt<0?0:1-sat((t-u.hitAt)/.136)
      const dye=u===player?.51:((u.squad*17+9)%29)*.030+(u.id*7%11)*.016
      actors.setXYZW(geo.instanceCount++,row,dye,pulse*.36,
        dead?.08:u.side==='human'?1.39:2.61+.28*Math.sin(t*3.94+u.id))
      if(!dead)this.serial.set(u.id,row)
      if(u===player)this.settle(deadPlayer!,row)
      else if(ds<52**2){
        this.contacts.add(u.x,u.z,u.kind==='drone'?1.63:shape.height*.62)
        if(level===0&&u.kind!=='drone'&&!dead)for(const leg of [11,14]){
          const j=row*POSE_WIDTH*4+leg*12
          const x=this.rows[j+3],y=this.rows[j+7],z=this.rows[j+11]
          if(y-this.island.height(x,z)<shape.ankle+.063)this.contacts.add(x,z,.351,1.35)
        }
      }
      row++
    }
    this.lastRows=row
    if(row)this.bones.needsUpdate=true
    for(const {batches} of this.rigs.values())for(const {geo,mesh,actors,prior}of batches){
      if(!geo.instanceCount)continue
      mesh.visible=true
      actors.clearUpdateRanges()
      actors.addUpdateRange(0,geo.instanceCount*4)
      actors.needsUpdate=true
      if(prior){
        prior.clearUpdateRanges()
        prior.addUpdateRange(0,geo.instanceCount)
        prior.needsUpdate=true
      }
    }
    this.contacts.flush()
  }
  clear(){
    this.lastTime=-1
    this.lastRows=0
    this.reset()
  }
  private reset(){
    this.serial.clear()
    this.visible.length=0
    for(const {batches}of this.rigs.values())for(const {geo,mesh}of batches){
      mesh.visible=false
      geo.instanceCount=0
    }
    this.contacts.mesh.count=0
    this.contacts.mesh.visible=false
  }
  dispose(){
    this.clear()
    for(const {batches}of this.rigs.values())for(const {geo}of batches)geo.dispose()
    this.group.removeFromParent()
    this.group.clear()
    this.rigs.clear()
    this.material.dispose()
    this.bones.dispose()
    this.atlas.dispose()
    this.contacts.dispose()
  }
}
