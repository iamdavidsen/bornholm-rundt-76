import * as T from 'three/webgpu'
import {clamp,sat} from '../math'
import {Fn,If,attribute,cameraPosition,dot,float,ivec2,mix,normalGeometry,normalLocal,normalWorld,positionGeometry,positionPrevious,positionWorld,
  smoothstep,texture,textureLoad,uv,vec2,vec3,vec4} from 'three/tsl'
import {binary} from '../assets'
import type {Island} from '../world/terrain'
import type {BattleUnit,BattleView,FootKind} from './battleTypes'
import {sunDirection,twilight,wetness} from '../render/lighting'
import {FootRig,POSE_WIDTH,type Anatomy} from './footRig'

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

export function fieldMaterial(atlas:T.Texture,palette:T.DataTexture,flightDeck=false){
  const mat=new T.MeshStandardNodeMaterial()
  mat.name='Service dress, blue steel and nacre'
  const actor=attribute('actor','vec4')
  mat.positionNode=Fn(()=>{
    const pair=attribute('joint','vec2')
    const row=ivec2(vec2(pair.x.mul(3),actor.x))
    const a=textureLoad(palette,row).toVar()
    const b=textureLoad(palette,row.add(ivec2(1,0))).toVar()
    const c=textureLoad(palette,row.add(ivec2(2,0))).toVar()
    // Shell, pack and gun metal need only the rigid transform. The
    // elbow/knee folds cross-fade into the next bone in the bind pose.
    If(pair.y.greaterThan(0),()=>{
      a.assign(mix(a,textureLoad(palette,row.add(ivec2(3,0))),pair.y))
      b.assign(mix(b,textureLoad(palette,row.add(ivec2(4,0))),pair.y))
      c.assign(mix(c,textureLoad(palette,row.add(ivec2(5,0))),pair.y))
    })
    const p=vec4(positionGeometry,1)
    const v=vec3(dot(a,p),dot(b,p),dot(c,p)).toVar()
    const n=normalGeometry
    normalLocal.assign(vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n)).normalize())
    positionPrevious.assign(v)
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
  const dye=flightDeck?mix(cloth.mul(mix(vec3(1),actor.yzw,panel)),
    vec3(.064,.228,.337),actor.x.mul(.573).fract().mul(optical)):cloth
  const coat=card.mul(dye).mul(flightDeck?1:actor.y)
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

type Batch={geo:T.InstancedBufferGeometry,mesh:T.Mesh,actors:T.InstancedBufferAttribute}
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
  add(x:number,z:number,radius:number,stretch=1){
    const g=this.floor,y=g.height(x,z)
    const dx=g.height(x+.23,z)-g.height(x-.23,z)
    const dz=g.height(x,z+.23)-g.height(x,z-.23)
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

export class Infantry{
  readonly group=new T.Group()
  private rigs=new Map<FootKind,Squadron>()
  private contacts:Contact
  private solver:FootRig
  private rows=new Float32Array(POSE_WIDTH*4*capacity)
  private bones=new T.DataTexture(this.rows,POSE_WIDTH,capacity,T.RGBAFormat,T.FloatType)
  private material:T.MeshStandardNodeMaterial
  private view=new T.Frustum()
  private lens=new T.Matrix4()
  private sphere=new T.Sphere()
  private serial=new Map<number,number>()
  private tips=Array.from({length:capacity},()=>new T.Vector3())
  static async load(island:Island){
    const [parts,fabric]=await Promise.all([
      binary('./front/infantry.bin.gz').then(readFootModels),new T.TextureLoader().loadAsync('./front/gear.webp')
    ])
    return new Infantry(island,parts,fabric)
  }
  constructor(private island:Floor,parts:Model[],private atlas:T.Texture){
    atlas.flipY=false
    atlas.anisotropy=4
    atlas.colorSpace=T.SRGBColorSpace
    this.bones.name='Infantry joint transforms'
    this.bones.needsUpdate=true
    this.material=fieldMaterial(atlas,this.bones)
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
        const mesh=new T.Mesh(geo,this.material)
        mesh.name=shape.name+' • '+level
        mesh.frustumCulled=false
        mesh.visible=false
        mesh.receiveShadow=true
        mesh.castShadow=level<2
        this.group.add(mesh)
        return {geo,mesh,actors}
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
  update(battle:Pick<BattleView,'time'|'units'>,camera:T.PerspectiveCamera,tier:number){
    const t=battle.time,p=camera.position
    this.clear()
    camera.updateMatrixWorld()
    this.view.setFromProjectionMatrix(this.lens.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
      camera.coordinateSystem,camera.reversedDepth)
    const reach=clamp(camera.projectionMatrix.elements[5]*.614,.73,3)
    const ultra=tier>=4,near=(ultra?13:tier>=3?10:7)*reach
    const mid=(ultra?40:tier>=3?31:21)*reach
    const far=(ultra?245:tier>=3?202:157)*Math.min(reach,1.52)
    let row=0
    for(const u of battle.units){
      if(u.vehicle||u.state==='aboard'||u.state==='mounted'||row>=capacity)continue
      const dead=u.state==='dead'||u.hp<=0
      if(dead&&(u.died<0||t-u.died>2.9))continue
      const model=this.rigs.get(u.kind as FootKind)
      if(!model)continue
      const dx=u.x-p.x,dy=u.y-p.y,dz=u.z-p.z,ds=dx*dx+dy*dy+dz*dz
      if(ds>far*far)continue
      const {shape,batches}=model
      this.sphere.center.set(u.x,u.y+shape.height*.52,u.z)
      this.sphere.radius=shape.height*.94
      if(ds>16&&!this.view.intersectsSphere(this.sphere))continue
      const level=ds<near*near?0:ds<mid*mid?1:2
      const {geo,actors}=batches[level]
      this.solver.pose(this.rows,row,u,shape,t,this.tips[row],level===0)
      const pulse=u.hitAt<0?0:1-sat((t-u.hitAt)/.136)
      actors.setXYZW(geo.instanceCount++,row,.937+.143*((u.id*17+u.squad*5)%23)/22,pulse*.36,
        dead?.08:u.side==='human'?1.39:2.61+.28*Math.sin(t*3.94+u.id))
      if(!dead)this.serial.set(u.id,row)
      if(ds<52**2){
        this.contacts.add(u.x,u.z,u.kind==='drone'?1.63:shape.height*.62)
        if(level===0&&u.kind!=='drone'&&!dead)for(const leg of [11,14]){
          const j=row*POSE_WIDTH*4+leg*12
          const x=this.rows[j+3],y=this.rows[j+7],z=this.rows[j+11]
          if(y-this.island.height(x,z)<shape.ankle+.063)this.contacts.add(x,z,.351,1.35)
        }
      }
      row++
    }
    if(row)this.bones.needsUpdate=true
    for(const {batches} of this.rigs.values())for(const {geo,mesh,actors}of batches){
      if(!geo.instanceCount)continue
      mesh.visible=true
      actors.clearUpdateRanges()
      actors.addUpdateRange(0,geo.instanceCount*4)
      actors.needsUpdate=true
    }
    this.contacts.flush()
  }
  clear(){
    this.serial.clear()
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
