import * as T from 'three/webgpu'
import {positionLocal} from 'three/tsl'
import {worldLocked} from './still'
import type {Strike,Breakaways} from '../world/breakaway'
import {random,sat,TAU} from '../math'

/** One shared draw for bark, pale fibres, chipped granite and the torn
 * collars left under the trees. The broken field persists between passes. */
const capacity=896
const wood=[0x674329,0x443222,0xb87e43,0xe5bd79,0xc79962,0x64371d,0xf2d295]
const stone=[0xa99d8b,0x908679,0x655956,0x854e42,0x534949,0xb6aaa3,0x5f625e]
const leaves=[0x54701a,0x8e9326,0x87963f,0x374618,0x909b32,0xc2aa4e]
const twig=new T.Vector3(),scale=new T.Vector3(),q=new T.Quaternion(),m=new T.Matrix4(),euler=new T.Euler()
const tint=new T.Color()

function chip(){
  const g=new T.OctahedronGeometry(1,0)
  const p=g.getAttribute('position')
  // An uneven splinter, with a wider heel and a pointed tip. Its aspect
  // ratio changes from a slate flake to a long exposed wood fibre.
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    p.setXYZ(i,x+.27*y,y-.34*Math.abs(z)+x*.19,z-.135*x)
  }
  g.computeVertexNormals()
  return g
}

// The torn leaves catch the light as they turn over. Bend two separate
// surfaces around a paler central vein, then cut a serrated outer edge.
function birchLeaf(){
  const p:number[]=[],c:number[]=[],idx:number[]=[]
  for(let i=0;i<=12;i++){
    const t=i/12,vein=.18*Math.sin(t*3)-.11*t,tip=1.15-t*.36
    const width=Math.pow(Math.sin(Math.PI*t),.78)*tip*(i%2?.87:1)
    for(const f of [-1,-.027,0,.027,1]){
      const mid=f===0
      const x=width*f+.06*t*t,y=t*2-1+Math.abs(f)*.088*Math.sin(Math.PI*t)
      p.push(x,y,vein+Math.abs(x)*(.18+x*.046)+(mid?.042:0))
      const tone=mid?1.38:.77+.17*t+.15*Math.abs(f)
      c.push(tone,tone,tone*.9)
    }
    if(i>0)for(let k=0;k<4;k++){
      const n=(i-1)*5+k
      idx.push(n,n+1,n+5,n+5,n+1,n+6)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(c,3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

export class BreakFX{
  readonly mesh=new T.InstancedMesh(chip(),new T.MeshLambertNodeMaterial(),capacity)
  readonly foliage=new T.InstancedMesh(birchLeaf(),new T.MeshLambertNodeMaterial({side:T.DoubleSide,vertexColors:true}),256)
  private n=0
  private leaves=0
  private warm=false
  constructor(private wild:Breakaways){
    this.mesh.name='Granite chips · fresh splinters'
    this.foliage.name='Scattered birch leaves'
    for(const b of [this.mesh,this.foliage]){
      // Slots compact as a spray settles. Never reproject a different
      // fragment from the same slot of the previous burst.
      b.material.positionNode=worldLocked(positionLocal)
      b.frustumCulled=false
      b.receiveShadow=true
      b.instanceMatrix.setUsage(T.StreamDrawUsage)
      b.setColorAt(0,tint)
      b.instanceColor!.setUsage(T.StreamDrawUsage)
      b.count=0
    }
  }
  private draw(x:number,y:number,z:number,a:number,b:number,c:number,sx:number,sy:number,sz:number,color:number,leaf=false){
    if(leaf?this.leaves>=this.foliage.instanceMatrix.count:this.n===capacity)return
    q.setFromEuler(euler.set(a,b,c))
    m.compose(twig.set(x,y,z),q,scale.set(sx,sy,sz))
    const node=leaf?this.foliage:this.mesh
    const i=leaf?this.leaves++:this.n++
    node.setMatrixAt(i,m)
    node.setColorAt(i,tint.setHex(color))
  }
  private throw(m:Strike,count:number,land:boolean,eye:T.Vector3){
    const t=m.age-(land?m.landed:0)
    if(t<0||t>3.32)return
    const rng=random(m.number*12653+(land?191:931)),tree=m.tree
    const power=.53+.47*sat(m.speed/24)
    const reach=land&&tree?m.radius*.82:0
    const x=land?m.x+m.dx*reach:m.hitX
    const z=land?m.z+m.dz*reach:m.hitZ
    const y=land?this.wild.height(x,z)+.28:m.hitY
    for(let i=0;i<count&&this.n<capacity;i++){
      const leaf=tree&&i%3===(land?1:0)
      const size=(.033+rng()*.068)*(tree?1:.93*sat(m.size+ .33))
      const A=TAU*rng(),speed=(1+rng()*(leaf?4:9))*power
      const lift=(.33+rng()*6.2)*power
      const carry=m.speed*(land?.02:rng()*(leaf?.5:.43))
      const drift=leaf?(1-Math.exp(-1.6*t))*.625:(1-Math.exp(-.86*t))/.86
      const px=x+(Math.cos(A)*speed+m.dx*carry)*drift+(rng()-.5)*(land?1.62:.125)
      const pz=z+(Math.sin(A)*speed+m.dz*carry)*drift+(rng()-.5)*(land?1.62:.125)
      const py=y+(leaf?.64+rng()*(land?1.81:2.22):.08*rng())+lift*(leaf?drift:t)-(leaf?1.64:4.905)*t*t
      const floor=this.wild.height(px,pz)
      const age=t/(leaf?1.9+rng()*1.34:.86+rng()*.88)
      const spin=(rng()-.5)*(leaf?24:40)
      const choices=leaf?leaves:tree?wood:stone
      const color=choices[rng()*choices.length|0]
      if(age>=1||py<floor-.16)continue
      const dist2=(px-eye.x)**2+(py-eye.y)**2+(pz-eye.z)**2
      if(dist2<.22)continue
      const r=size*sat((1-age)*4)*sat((dist2-.22)/1.4)
      this.draw(px,Math.max(py,floor+.015),pz,A+spin*t,.64*spin*t,A-spin*t*.9,
        r*(leaf?.68:tree?.35:.85),r*(leaf?1.05:tree?2.45:1.04),r*(leaf?.96:tree?.28:.65),color,leaf)
    }
  }
  update(eye:T.Vector3){
    this.leaves=this.n=0
    if(!this.warm){
      this.draw(0,-340,0,0,0,0,.001,.001,.001,0x564127)
      this.draw(0,-340,0,0,0,0,.001,.001,.001,0x697731,true)
      this.warm=true
    }
    for(const m of this.wild.active){
      if((m.hitX-eye.x)**2+(m.hitZ-eye.z)**2>105**2)continue
      const n=m.tree?56:Math.floor(10+sat(m.size)*25)
      this.throw(m,n,false,eye)
      if(m.landed)this.throw(m,Math.floor(n*.64),true,eye)
    }
    for(const p of this.wild.down){
      if(!('scale'in p)||(p.x-eye.x)**2+(p.z-eye.z)**2>72**2)continue
      const r=p.scale*.185,s=p.yaw
      this.draw(p.x,p.y+.051,p.z,0,s,0,r*1.35,r*1.42,r*1.35,0x39271a)
      for(let j=0;j<13;j++){
        const a=s+j*2.39,x=Math.sin(a),z=Math.cos(a),q=(j%3)*.355
        this.draw(p.x+r*q*x,p.y+r*.47,p.z+r*q*z,x*.16,a,z*.17,
          r*.46,r*(.95+.49*Math.sin(a*7)),r*.39,wood[j%7])
      }
    }
    this.commit(this.mesh,this.n)
    this.commit(this.foliage,this.leaves)
  }
  private commit(b:T.InstancedMesh,n:number){
    b.count=n
    b.visible=n>0
    if(n)for(const a of [b.instanceMatrix,b.instanceColor!]){
      a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true
    }
  }
}

