import * as T from 'three/webgpu'
import {attribute,cameraPosition,mix,positionWorld,smoothstep,texture,uniform,vec3} from 'three/tsl'
import type {VehicleVisual} from './vehicles'
import {architectureSize,type ArchitecturePlacement,type Passage} from './architecture'
import type {Flora} from '../world/flora'
import {followLight,lakeLight,twilight,wetness} from './lighting'
import {tiltedTree} from './grove'
import {TAU} from '../math'

type Entry={rig:VehicleVisual}
interface ViewSource {
  renderer:T.WebGPURenderer
  scene:T.Scene
  terrain:T.Group
  architecture:T.Group
  places:readonly ArchitecturePlacement[]
  flora:Flora
  trees:T.Group
  canopy:T.Texture
  weather:T.Texture
  shadows:T.Mesh
}

/** The rear feed uses the same road mesh, shoulder distances, painted-line
 * survey and field colours. Save the normal maps and reflections for the
 * windshield. At 128 pixels high a thin stripe needs a slightly wider edge. */
function groundMaterial(weather:T.Texture,lamps:T.Vector4[]){
  const m=new T.MeshLambertNodeMaterial()
  const cover=attribute('cover','vec4'),track=attribute('track','vec4')
  const road=smoothstep(-.25,.25,cover.x).oneMinus()
  const dirt=smoothstep(-.21,.41,cover.y).oneMinus()
  const streak=texture(weather,positionWorld.xz.mul(.068)).g.mul(.4).add(.84)
  const shoulder=smoothstep(-.51,-.39,cover.x).mul(smoothstep(-.29,-.15,cover.x).oneMinus())
  const dash=track.y.mul(.125).fract().lessThan(.51).or(track.z.greaterThan(.85)).toFloat()
  const centre=smoothstep(.011,.041,track.x.abs()).oneMinus().mul(dash)
  const paint=shoulder.max(centre).mul(track.z).mul(road)
  const field=mix(attribute('meadow','vec3'),vec3(.335,.234,.148),dirt)
  const dark=mix(field,vec3(.116,.115,.118),road)
  const wet=wetness.mul(road)
  const damp=wetness.mul(road.mul(.46).add(.11))
  m.colorNode=mix(dark,vec3(.751,.735,.657),paint).mul(streak).mul(damp.oneMinus())
  // At these lens sizes, a soft sky sheen and two tiny broken pools
  // under the nearest headlights read better than a second reflection
  // pass. Share the main view's weather tile and time-of-day uniforms.
  const grazing=smoothstep(.03,.38,cameraPosition.sub(positionWorld).normalize().y.abs()).oneMinus()
  const wash=vec3(.069,.092,.121).mul(lakeLight).mul(grazing).mul(streak)
  const light=lamps.map(source=>{
    const beam=uniform(source)
    const p=positionWorld.xz.sub(beam.xy)
    const length=p.dot(beam.zw)
    const lateral=p.x.mul(beam.w).sub(p.y.mul(beam.z)).abs()
    const stripe=lateral.sub(.63).add(streak.sub(1).mul(.87)).abs()
    const across=smoothstep(.018,.39,stripe).oneMinus()
    return across.mul(smoothstep(-.15,.42,length)).mul(smoothstep(.29,1.93,length).oneMinus())
  })
  const ripple=smoothstep(.865,1.12,streak).mul(.77).add(.23)
  const pools=vec3(.37,.253,.148).mul(light[0].add(light[1])).mul(twilight.mul(.81).add(.19)).mul(ripple)
  m.emissiveNode=wash.add(pools).mul(wet).mul(streak)
  return m
}

/** One draw of alpha-tested tree crowns. These are the game's existing
 * eight baked angles per tree, rebuilt for the rear frustum. The
 * instance lists facing the windscreen are never read or overwritten. */
export class Timber {
  private static readonly capacity=1400
  private data=new Float32Array(Timber.capacity*4*5)
  private buffer=new T.InterleavedBuffer(this.data,5).setUsage(T.StreamDrawUsage)
  private models:{w:number;bottom:number;top:number;v:number;u:number}[]=[]
  private tilted=new T.Matrix4()
  readonly mesh:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>
  constructor(trees:T.Group,canopy:T.Texture){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.InterleavedBufferAttribute(this.buffer,3,0))
    geometry.setAttribute('uv',new T.InterleavedBufferAttribute(this.buffer,2,3))
    const indices=new Uint16Array(Timber.capacity*6)
    for(let i=0;i<Timber.capacity;i++){
      const k=i*4
      indices.set([k,k+1,k+2,k,k+2,k+3],i*6)
    }
    geometry.setIndex(new T.BufferAttribute(indices,1))
    for(const tree of trees.children){
      if(!(tree instanceof T.InstancedMesh)||!tree.name.endsWith(' · crown'))continue
      const pos=tree.geometry.getAttribute('position'),uv=tree.geometry.getAttribute('uv')
      this.models.push({w:pos.getX(1),bottom:pos.getY(0),top:pos.getY(2),v:uv.getY(0),u:uv.getY(2)})
    }
    this.mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({map:canopy,alphaTest:.33,alphaToCoverage:true}))
    this.mesh.frustumCulled=false
    this.mesh.name='Mirror · tree line'
  }
  update(flora:Flora,frustum:T.Frustum,eye:T.Vector3,bounds:T.Sphere){
    const data=this.data
    let k=0
    const ix=eye.x>>6,iz=eye.z>>6
    for(let i=ix-4;i<=ix+4;i++)for(let j=iz-4;j<=iz+4;j++){
      const copse=flora.get(i+j*128)
      if(!copse)continue
      bounds.center.set(copse.x,copse.y,copse.z);bounds.radius=76
      if(!frustum.intersectsSphere(bounds))continue
      for(const p of copse.items){
        if(k>=data.length)break
        const m=p.motion
        if(m?.hidden)continue
        const dx=eye.x-(m??p).x,dz=eye.z-(m??p).z,sq=dx*dx+dz*dz
        if(sq<.01||sq>(p.index>=7?82**2:237**2))continue
        const shape=this.models[p.index]
        if(!shape)continue
        if(m){
          const view=(Math.round(tiltedTree(this.tilted,p,eye))&7)*.125
          const a=this.tilted.elements
          bounds.center.set(0,(shape.bottom+shape.top)*.5,0).applyMatrix4(this.tilted)
          bounds.radius=Math.hypot(shape.w,(shape.top-shape.bottom)*.5)*this.tilted.getMaxScaleOnAxis()
          if(!frustum.intersectsSphere(bounds))continue
          for(let n=0;n<4;n++){
            const right=n===1||n===2
            const x=right?shape.w:-shape.w,y=n<2?shape.bottom:shape.top
            data[k++]=m.x+x*a[0]+y*a[4]
            data[k++]=m.y+x*a[1]+y*a[5]
            data[k++]=m.z+x*a[2]+y*a[6]
            data[k++]=view+(right?.125:0)
            data[k++]=n<2?shape.v:shape.u
          }
          continue
        }
        const w=shape.w*p.scale*(.92+.19*p.warmth),h=p.scale*(1.09-.15*p.warmth)
        const bottom=p.y+shape.bottom*h,top=p.y+shape.top*h
        bounds.center.set(p.x,(bottom+top)*.5,p.z);bounds.radius=Math.max(w,(top-bottom)*.64)
        if(!frustum.intersectsSphere(bounds))continue
        const spread=w/Math.sqrt(sq),rx=dz*spread,rz=-dx*spread
        const view=(Math.round((Math.atan2(dx,dz)-p.yaw)*8/TAU)&7)*.125
        for(let n=0;n<4;n++){
          const right=n===1||n===2
          data[k++]=p.x+(right?rx:-rx)
          data[k++]=n<2?bottom:top
          data[k++]=p.z+(right?rz:-rz)
          data[k++]=view+(right?.125:0)
          data[k++]=n<2?shape.v:shape.u
        }
      }
    }
    this.mesh.visible=k>0
    this.mesh.geometry.setDrawRange(0,k/20*6)
    if(!k)return
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0,k)
    this.buffer.needsUpdate=true
  }
}

type Roof={model:T.InstancedMesh;matrix:T.Matrix4;bounds:T.Sphere;tint:T.Color}
type Rival=ReturnType<VehicleVisual['rearModel']>

/** A second, isolated scene with no full-detail geometry, shadow maps,
 * reflection passes, grass streaming, post-processing or temporal history.
 * Shared buffers belong to the master scene and remain read-only here. */
class RearScene{
  readonly scene=new T.Scene()
  readonly camera=new T.PerspectiveCamera(22.8,3.75,.14,242)
  readonly target=new T.RenderTarget(480,128,{type:T.HalfFloatType,samples:4})
  private readonly key=new T.DirectionalLight(0xffe6c6,3.83)
  private readonly hemi=new T.HemisphereLight(0xdceafb,0xe4c499,1.39)
  private readonly ground:T.MeshLambertNodeMaterial
  private readonly lamps=[new T.Vector4(),new T.Vector4()]
  private readonly masonry=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
  private readonly water=new T.Mesh(new T.PlaneGeometry(640,640),new T.MeshBasicMaterial({color:0x397288}))
  private readonly trees:Timber
  private readonly groundTiles=new T.Group()
  private readonly tiles=new Map<T.Mesh,T.Mesh>()
  // A rear view can stop rendering when the driver switches to chase.
  // Evict each proxy with its source even while the mirror is idle.
  private releaseTile=({target}: {target:T.Mesh})=>{
    const proxy=this.tiles.get(target)
    if(!proxy)return
    target.removeEventListener('dispose',this.releaseTile)
    proxy.removeFromParent()
    proxy.dispose()
    this.tiles.delete(target)
  }
  private readonly huts=new Map<string,T.InstancedMesh>()
  private readonly sites=new Map<number,Roof[]>()
  private readonly traffic:{roof:Roof;path:Passage;size:T.Vector3}[]=[]
  private readonly rivals=new Map<VehicleVisual,Rival>()
  private readonly frustum=new T.Frustum()
  private readonly view=new T.Matrix4()
  private readonly bounds=new T.Sphere()
  private readonly facing=new T.Quaternion().setFromEuler(new T.Euler(-.058,Math.PI,0,'YXZ'))
  cars=0
  constructor(private readonly source:ViewSource){
    this.target.texture.name='Bornholm · rear panorama'
    this.camera.coordinateSystem=source.renderer.coordinateSystem
    this.camera.updateProjectionMatrix()
    this.ground=groundMaterial(source.weather,this.lamps)
    this.trees=new Timber(source.trees,source.canopy)
    this.scene.backgroundNode=source.scene.backgroundNode
    this.scene.environment=source.scene.environment
    this.scene.environmentIntensity=source.scene.environmentIntensity
    this.scene.fog=new T.Fog(0xc3d3de,62,233)
    this.water.rotation.x=-Math.PI*.5
    const shadows=new T.Mesh(source.shadows.geometry,source.shadows.material)
    shadows.frustumCulled=false
    this.scene.add(this.key,this.hemi,
      this.water,this.groundTiles,this.trees.mesh,shadows)
    for(const src of source.architecture.children){
      if(!(src instanceof T.InstancedMesh)||!src.name.endsWith(' • far'))continue
      this.masonry.map=src.material.map
      const model=new T.InstancedMesh(src.geometry,this.masonry,Math.min(96,src.instanceMatrix.count))
      model.instanceMatrix.setUsage(T.StreamDrawUsage)
      model.frustumCulled=false
      model.name=src.name
      this.huts.set(src.name.split(' • ')[0],model)
      this.scene.add(model)
    }
    for(const p of source.places){
      const model=this.huts.get(p.frontage??p.name)
      if(!model)continue
      if(!model.geometry.boundingSphere)model.geometry.computeBoundingSphere()
      const lot=architectureSize[p.name],shape=architectureSize[p.frontage??p.name],scale=p.scale??1
      const size=new T.Vector3(scale*lot[0]/shape[0],scale,scale*lot[1]/shape[1])
      const matrix=new T.Matrix4().makeRotationY(p.yaw??0).scale(size)
        .setPosition(p.x,p.y,p.z)
      const bounds=model.geometry.boundingSphere!.clone().applyMatrix4(matrix)
      const roof={model,bounds,matrix,tint:new T.Color(p.tint??0xffffff)}
      if(p.passage){this.traffic.push({roof,path:p.passage,size});continue}
      const bin=(p.x>>6)+(p.z>>6)*128
      const rows=this.sites.get(bin)??[]
      rows.push(roof)
      this.sites.set(bin,rows)
    }
  }
  private place(h:Roof){
    const m=h.model
    if(m.count<m.instanceMatrix.count&&this.frustum.intersectsSphere(h.bounds)){
      m.setMatrixAt(m.count,h.matrix)
      m.setColorAt(m.count++,h.tint)
    }
  }
  private landscape(time:number){
    const eye=this.camera.position
    this.water.position.set(eye.x,0,eye.z)
    this.groundTiles.clear()
    for(const m of this.source.terrain.children){
      if(!m.visible||!(m instanceof T.Mesh)||!this.frustum.intersectsSphere(m.geometry.boundingSphere))continue
      let tile=this.tiles.get(m)
      if(!tile){
        tile=new T.Mesh(m.geometry,this.ground)
        tile.matrixAutoUpdate=false
        this.tiles.set(m,tile)
        m.addEventListener('dispose',this.releaseTile)
      }
      this.groundTiles.add(tile)
    }
    for(const m of this.huts.values())m.count=0
    const ix=eye.x>>6,iz=eye.z>>6
    for(let i=ix-4;i<=ix+4;i++)for(let j=iz-4;j<=iz+4;j++){
      const sites=this.sites.get(i+j*128)
      if(!sites)continue
      for(const h of sites)this.place(h)
    }
    // A fishing boat crosses several bins. Sample the shared route at
    // the same scene time as the windscreen, including during a rewind.
    for(const {roof,path,size} of this.traffic){
      const p=path.sample(time)
      roof.matrix.makeRotationY(p.yaw).scale(size).setPosition(p.x,0,p.z)
      roof.bounds.copy(roof.model.geometry.boundingSphere!).applyMatrix4(roof.matrix)
      this.place(roof)
    }
    for(const m of this.huts.values()){
      m.visible=!!m.count
      if(!m.count)continue
      m.instanceMatrix.needsUpdate=true
      m.instanceColor!.needsUpdate=true
    }
    this.trees.update(this.source.flora,this.frustum,eye,this.bounds)
  }
  private opponents(hero:VehicleVisual,vehicles:readonly Entry[]){
    this.cars=0
    let near=44**2,second=near
    for(const lamp of this.lamps)lamp.set(-400,-400,0,1)
    for(const [rig,m] of this.rivals){
      if(!rig.root.parent){
        m.removeFromParent()
        m.material.dispose()
        this.rivals.delete(rig)
      }else m.visible=false
    }
    for(const {rig} of vehicles){
      if(rig===hero||!rig.root.visible)continue
      const p=rig.root.position
      this.bounds.center.set(p.x,p.y+.74,p.z)
      this.bounds.radius=rig.spec.length*.6
      if(!this.frustum.intersectsSphere(this.bounds))continue
      let proxy=this.rivals.get(rig)
      if(!proxy){
        proxy=rig.rearModel()
        this.rivals.set(rig,proxy)
        this.scene.add(proxy)
      }
      proxy.visible=true
      rig.body.updateWorldMatrix(true,false)
      proxy.matrix.copy(rig.body.matrixWorld)
      proxy.matrixWorldNeedsUpdate=true
      if(rig.lampsOn&&wetness.value>.001){
        const distance=p.distanceToSquared(this.camera.position)
        if(distance<second){
          const first=distance<near
          if(first){
            this.lamps[1].copy(this.lamps[0])
            second=near
            near=distance
          }else second=distance
          const m=proxy.matrix.elements,front=rig.spec.lamps[0][2]
          this.lamps[first?0:1].set(m[12]+m[8]*front,m[14]+m[10]*front,-m[8],-m[10])
        }
      }
      this.cars++
    }
  }
  draw(hero:VehicleVisual,vehicles:readonly Entry[],tier:number,time=0){
    if(followLight(this.scene,this.key,this.hemi,'mirror',this.water.material.color)){
      const sky=lakeLight.value
      this.trees.mesh.material.color.setRGB(.026+.974*sky.x,.038+.962*sky.y,.056+.944*sky.z)
    }
    const renderer=this.source.renderer,cam=this.camera
    const width=tier>=4?480:360
    this.target.setSize(width,width/3.75)
    hero.body.updateWorldMatrix(true,false)
    cam.position.set(0,hero.spec.height*.86,hero.spec.length*.46).applyMatrix4(hero.body.matrixWorld)
    cam.quaternion.setFromRotationMatrix(hero.body.matrixWorld).multiply(this.facing)
    cam.updateMatrixWorld()
    this.view.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.view,cam.coordinateSystem,cam.reversedDepth)
    this.landscape(time)
    this.opponents(hero,vehicles)
    const previous=renderer.getRenderTarget(),mrt=renderer.getMRT()
    const face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
    try{
      if(mrt)renderer.setMRT(null)
      renderer.setRenderTarget(this.target)
      renderer.render(this.scene,cam)
    }finally{
      renderer.setRenderTarget(previous,face,mip)
      if(mrt)renderer.setMRT(mrt)
    }
  }
  releaseCars(){
    for(const m of this.rivals.values()){
      m.removeFromParent()
      m.material.dispose()
    }
    this.rivals.clear()
    this.cars=0
  }
  dispose(){
    this.releaseCars()
    for(const target of this.tiles.keys())this.releaseTile({target})
    for(const m of this.huts.values())m.dispose()
    this.target.dispose()
    this.ground.dispose()
    this.masonry.dispose()
    this.trees.mesh.geometry.dispose()
    this.trees.mesh.material.dispose()
    this.water.geometry.dispose()
    this.water.material.dispose()
    this.scene.clear()
  }
}

/** One rear-camera texture feeds all three physical lenses on the hero. */
export class RearMirror{
  private rear?:RearScene
  private opening=true
  private warming?:VehicleVisual
  private hero?:VehicleVisual
  private vehicles:readonly Entry[]=[]
  private tier=0
  private stamp=-1
  private time=0
  private next=0
  private pending=false
  frames=0
  get active(){return !!this.hero}
  get cars(){return this.rear?.cars??0}
  constructor(private source?:ViewSource){}
  watch(hero:VehicleVisual,cars:readonly Entry[],time:number,tier:number,playing:boolean,stamp:number){
    if(this.opening){
      this.opening=false
      // Compile the small road, building and crown shaders once behind
      // the opening loading screen. Nothing is bound to the driver yet.
      // The first loading frame already counts as playing so that a
      // saved cockpit view can draw. A chase view needs the warmup too.
      if(this.source&&!hero.cockpit&&tier>=3){
        this.warming=hero
        this.tier=tier
      }
    }
    if(!this.source||!hero.cockpit||tier<3){
      if(this.hero){
        this.hero.setMirror(null)
        this.hero=undefined
        this.rear?.releaseCars()
        this.vehicles=[]
        this.pending=false
      }
      return
    }
    if(!playing&&hero!==this.hero)return
    const change=hero!==this.hero||tier!==this.tier||stamp!==this.stamp
    if(!change&&(!playing||time+.0009<this.next))return
    if(this.hero!==hero)this.hero?.setMirror(null)
    this.hero=hero
    this.tier=tier
    this.stamp=stamp
    this.time=time
    this.vehicles=cars
    this.pending=true
    const period=1/(tier>=4?30:20)
    this.next=change?time+period:Math.max(this.next+period,time+.7*period)
  }
  render(){
    if(!this.source)return
    if(this.warming){
      this.rear=new RearScene(this.source)
      this.rear.draw(this.warming,[],this.tier)
      this.warming=undefined
    }
    if(!this.pending||!this.hero)return
    this.pending=false
    this.rear??=new RearScene(this.source)
    this.rear.draw(this.hero,this.vehicles,this.tier,this.time)
    this.hero.setMirror(this.rear.target.texture)
    this.frames++
  }
  dispose(){
    this.hero?.setMirror(null)
    this.rear?.dispose()
    this.rear=this.hero=this.warming=this.source=undefined
    this.vehicles=[]
  }
}
