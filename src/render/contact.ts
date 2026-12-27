import * as T from 'three/webgpu'
import type {Island} from '../world/terrain'
import type {Car} from '../drive/physics'
import {clamp} from '../math'

/** Screen-independent ambient occlusion follows uneven ground and opens out in flight. */
export class ContactShadows {
  readonly mesh:T.Mesh
  private positions:Float32Array
  private colors:Float32Array
  private readonly nx=13
  private readonly nz=21
  constructor(private readonly island:Island,capacity=24){
    const verts=this.nx*this.nz*capacity
    const geometry=new T.BufferGeometry()
    this.positions=new Float32Array(verts*3)
    this.colors=new Float32Array(verts*4)
    for(let i=0;i<verts;i++){
      this.colors[i*4]=.004
      this.colors[i*4+1]=.004
      this.colors[i*4+2]=.007
    }
    const indices:number[]=[]
    for(let k=0;k<capacity;k++)for(let j=0;j<this.nz-1;j++)for(let i=0;i<this.nx-1;i++){
      const n=k*this.nx*this.nz+j*this.nx+i
      indices.push(n,n+this.nx,n+1,n+1,n+this.nx,n+this.nx+1)
    }
    geometry.setAttribute('position',new T.BufferAttribute(this.positions,3).setUsage(T.DynamicDrawUsage))
    geometry.setAttribute('color',new T.BufferAttribute(this.colors,4).setUsage(T.DynamicDrawUsage))
    geometry.setIndex(indices)
    const material=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
    this.mesh=new T.Mesh(geometry,material)
    this.mesh.name='Underbody occlusion'
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=-4
  }
  update(cars:readonly Car[],camera:T.Camera){
    let n=0
    for(const car of cars){
      const dx=car.x-camera.position.x,dz=car.z-camera.position.z
      if(dx*dx+dz*dz>165**2)continue
      const separation=Math.max(0,car.y-this.island.height(car.x,car.z))
      const weight=.98/(1+separation*.91)
      const c=Math.cos(car.heading),s=Math.sin(car.heading)
      const {width,length,wheelbase,track}=car.spec
      for(let j=0;j<this.nz;j++)for(let i=0;i<this.nx;i++){
        const u=(i/(this.nx-1)*2-1), v=(j/(this.nz-1)*2-1)
        const x=u*(width*.5+.71+separation*.45), z=v*(length*.5+.71+separation*.43)
        const k=n*this.nx*this.nz+j*this.nx+i
        const worldX=car.x+c*x-s*z, worldZ=car.z+s*x+c*z
        const tire=Math.exp(-((Math.abs(x)-track*.5)**2*19+(Math.abs(z)-wheelbase*.5)**2*12))
        const ao=1/(1+(Math.abs(x)/(.51*width))**5+(Math.abs(z)/(.49*length))**8)
        const edge=clamp(7*(1-Math.max(Math.abs(u),Math.abs(v))),0,1)
        this.positions[k*3]=worldX;this.positions[k*3+1]=this.island.height(worldX,worldZ)+.018;this.positions[k*3+2]=worldZ
        this.colors[k*4+3]=weight*edge*Math.min(.998,.94*ao+.48*tire)
      }
      n++
    }
    const g=this.mesh.geometry
    g.setDrawRange(0,n*(this.nx-1)*(this.nz-1)*6)
    for(const key of ['position','color']){
      const a=g.getAttribute(key) as T.BufferAttribute
      a.clearUpdateRanges()
      a.addUpdateRange(0,n*this.nx*this.nz*a.itemSize)
      a.needsUpdate=true
    }
    this.mesh.visible=n>0
  }
}
