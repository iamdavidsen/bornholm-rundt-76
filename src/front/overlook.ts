import * as T from 'three/webgpu'
import {attribute,cameraPosition,mix,positionLocal,positionWorld,smoothstep,texture,uniform,vec2,vec3} from 'three/tsl'
import {ease,sat} from '../math'
import {WIDTH,DEPTH,STRIDE,type Island} from '../world/terrain'
import type {Stage} from '../render/stage'
import {makeGroundMaterial} from '../render/roadSurface'
import {twilight,wetness} from '../render/lighting'

const step=16,tile=2048
/** A last ring of terrain for flight. Road level still uses the fully
 * shaded two metre survey and individual buildings and trees. Beyond it,
 * four metre albedo, roof lights and canopy elevations share one sheet. */
function relief(island:Island,x0:number,z0:number){
  const nx=Math.min(tile,WIDTH-x0)/step,nz=Math.min(tile,DEPTH-z0)/step
  const rows=(nx+1)*(nz+1),count=nx*nz*6
  const points=new Float32Array(rows*3),uv=new Float32Array(rows*2)
  const indices=new Uint16Array(count),crown=new Float32Array(rows)
  let n=0
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
    const id=i+j*(nx+1),x=x0+i*step,z=z0+j*step,k=(x+z*STRIDE)>>1
    const y=island.elevation[k]*.005,land=island.cover[k]
    points[id*3]=x;points[id*3+1]=Math.max(-29,y);points[id*3+2]=z
    uv[id*2]=x/WIDTH;uv[id*2+1]=z/DEPTH
    // Give distant woods a broken silhouette without expanding either
    // the near tree batch or the shadow pass over the whole island.
    const tree=land===3?8.2+((k*131>>7)&7):land===6?3.5:0
    crown[id]=tree*sat((y-1)*.29)*sat((island.road[k]+17)*.011)
    if(i===0||j===0)continue
    const a=id-nx-2,b=a+1,c=id-1,d=id
    if(Math.max(points[a*3+1],points[b*3+1],points[c*3+1],y)<-1.6)continue
    indices[n++]=a;indices[n++]=c;indices[n++]=b;indices[n++]=b;indices[n++]=c;indices[n++]=d
  }
  if(!n)return
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(points,3))
  geometry.setAttribute('uv',new T.BufferAttribute(uv,2))
  geometry.setAttribute('canopy',new T.BufferAttribute(crown,1))
  geometry.setIndex(new T.BufferAttribute(indices.subarray(0,n),1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  geometry.boundingSphere!.radius+=19
  return geometry
}
export class Overlook {
  readonly group=new T.Group()
  private edge=uniform(1220)
  private outer?:T.Material
  private altitude=uniform(0)
  private depth:number
  static async load(stage:Stage,island:Island){
    const map=await new T.TextureLoader().loadAsync('./front/overlook.webp')
    const out=new Overlook(stage,island,map)
    out.outer=await out.bridge(map)
    return out
  }
  private constructor(private stage:Stage,private island:Island,map:T.Texture){
    this.depth=stage.camera.far
    this.group.name='Bornholm • distant relief'
    this.group.visible=false
    map.colorSpace=T.SRGBColorSpace
    map.flipY=false
    map.anisotropy=4
    const dye=texture(map)
    const material=new T.MeshStandardNodeMaterial({roughness:.95,metalness:0})
    const d=positionLocal.xz.sub(cameraPosition.xz).length().div(this.edge)
    const canopy=attribute('canopy','float')
    const lift=mix(-18,canopy.add(1.6),smoothstep(.72,1.012,d))
    material.positionNode=positionLocal.add(vec3(0,lift,0))
    material.colorNode=dye.rgb.mul(wetness.mul(-.17).add(1))
    material.emissiveNode=vec3(3.2,1.27,.39).mul(dye.a.oneMinus()).mul(twilight)
    for(let z=0;z<DEPTH;z+=tile)for(let x=0;x<WIDTH;x+=tile){
      const shape=relief(island,x,z)
      if(!shape)continue
      const mesh=new T.Mesh(shape,material)
      mesh.matrixAutoUpdate=false
      this.group.add(mesh)
    }
  }
  private bridge(map:T.Texture){
    const air=texture(map,positionWorld.xz.div(vec2(WIDTH,DEPTH)))
    const span=cameraPosition.xz.sub(positionWorld.xz).length().div(this.edge)
    const blend=smoothstep(.322,.863,span).mul(smoothstep(0,.35,this.altitude))
    const lights=vec3(3.2,1.27,.39).mul(air.a.oneMinus()).mul(twilight)
    return makeGroundMaterial({air,lights,blend})
  }
  private range(value:number){
    const {camera,sky}=this.stage
    const active=value>0
    const far=active?8090:this.depth
    this.group.visible=active
    this.altitude.value=value
    this.stage.landscape.flight(active?this.outer:undefined)
    sky.setFlightHeight(value)
    if(camera.far!==far){
      camera.far=far
      camera.updateProjectionMatrix()
    }
  }
  clear(){this.range(0)}
  update(){
    const {camera,film}=this.stage
    const eye=camera.position
    const above=eye.y-Math.max(this.island.height(eye.x,eye.z),0)
    this.edge.value=1220*film.distance
    this.range(.49*ease((above-20)/95)+.51*ease((above-64)/297))
  }
}
