import * as T from 'three/webgpu'
import type {Island} from '../world/terrain'

/** Pooled, interleaved contact strips or RGBA sprite geometry. */
export class Quads {
  readonly mesh:T.Mesh<T.BufferGeometry,T.MeshBasicNodeMaterial>
  private readonly data:Float32Array
  private readonly buffer:T.InterleavedBuffer
  constructor(scene:T.Object3D,readonly capacity:number,name:string,order:number,
    readonly map:T.Texture,mat:T.MeshBasicNodeMaterial){
    const geo=new T.BufferGeometry()
    const stride=mat.vertexColors?10:9
    this.data=new Float32Array(capacity*4*stride)
    const b=this.buffer=new T.InterleavedBuffer(this.data,stride).setUsage(T.StreamDrawUsage)
    geo.setAttribute('position',new T.InterleavedBufferAttribute(b,3,0))
    geo.setAttribute('uv',new T.InterleavedBufferAttribute(b,2,3))
    geo.setAttribute(mat.vertexColors?'color':'ink',new T.InterleavedBufferAttribute(b,4,5))
    if(mat.vertexColors)geo.setAttribute('clearance',new T.InterleavedBufferAttribute(b,1,9))
    const indices=new Uint16Array(capacity*6)
    for(let i=0;i<capacity;i++){
      const j=i*4
      indices.set([j,j+1,j+2,j+2,j+1,j+3],i*6)
    }
    geo.setIndex(new T.BufferAttribute(indices,1))
    geo.setDrawRange(0,0)
    mat.side=T.DoubleSide
    mat.forceSinglePass=true
    mat.transparent=true
    mat.depthWrite=false
    mat.alphaTest=.003
    const mesh=this.mesh=new T.Mesh(geo,mat)
    mesh.name=name
    mesh.matrixAutoUpdate=false
    mesh.frustumCulled=mesh.visible=false
    mesh.renderOrder=order
    scene.add(mesh)
  }
  vertex(i:number,x:number,y:number,z:number,u:number,v:number,r:number,g:number,b:number,a:number,
    ground?:Island){
    const d=this.data
    d[i++]=x;d[i++]=y;d[i++]=z;d[i++]=u;d[i++]=v
    d[i++]=r;d[i++]=g;d[i++]=b;d[i++]=a
    if(this.buffer.stride===10)d[i]=ground?y-ground.height(x,z):1
  }
  commit(count:number,start=0,written=count){
    this.mesh.visible=count>0&&!!(this.mesh.material.map??this.map).image
    this.mesh.geometry.setDrawRange(0,count*6)
    if(!count)this.buffer.clearUpdateRanges()
    if(!written)return
    // Several simulation frames can precede one upload (e.g. photo scrubbing).
    if(this.buffer.updateRanges.length){start=0;written=count}
    const size=Math.min(written,this.capacity),n=Math.min(size,this.capacity-start)
    this.buffer.clearUpdateRanges()
    const width=this.buffer.stride*4
    this.buffer.addUpdateRange(start*width,n*width)
    if(size>n)this.buffer.addUpdateRange(0,(size-n)*width)
    this.buffer.needsUpdate=true
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.map.dispose()
  }
}
