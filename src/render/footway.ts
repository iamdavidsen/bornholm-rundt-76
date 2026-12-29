import * as T from 'three/webgpu'
import {clamp,random,type XZ} from '../math'
import type {Island} from '../world/terrain'
import type {Scatter} from './scatter'
import {Parts} from './scatter'
import {texture} from 'three/tsl'
import {wetness} from './lighting'

/** Two lines of concrete flags and the cut granite edging them. The mirrored
 * half of each tile lets two independent triangles meet without a UV seam. */
function stone(kerb=false){
  const width=320,height=kerb?40:160,size=width*height,rng=random(kerb?6474:5108)
  const colour=new Uint8Array(size*4),relief=new Float32Array(size)
  const normal=new Uint8Array(size*4)
  for(let i=0;i<size/2;i++){
    const x=i%width,y=(i/width)|0
    const u=x%80,v=y%80
    const rim=kerb?Math.min(x,width-1-x):Math.min(u,v,79-u,79-v)
    const chip=rng()>.949?rng():0
    const speckle=(rng()-.5)*(kerb?48:30)+chip*42
    const joint=clamp((rim+rng()*.49-chip)*.66,0,1)
    const field=4*Math.sin(x*.117-y*.063)+3*Math.sin(x*.34+y*.15)
    const light=field+speckle+(kerb?119+55*joint:124+41*joint-10*Number((x<80)!==(y<80)))
    const rough=clamp(210+field*1.7+speckle*.44+(1-joint)*34,180,254)
    const j=size-i-1
    colour[4*j]=colour[4*i]=light+(kerb?5:3)
    colour[4*j+1]=colour[4*i+1]=light
    colour[4*j+2]=colour[4*i+2]=light-(kerb?9:10)
    colour[4*j+3]=colour[4*i+3]=rough
    relief[i]=relief[j]=joint*.85+speckle*(kerb?.006:.004)
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x
    const dx=relief[y*width+(x+1)%width]-relief[y*width+(x+width-1)%width]
    const dy=relief[(i+width)%size]-relief[(i+size-width)%size]
    const k=127.5/Math.sqrt(1+dx*dx+dy*dy)
    normal.set([127.5-k*dx,127.5-k*dy,127.5+k,255],i*4)
  }
  const map=new T.DataTexture(colour,width,height),normalMap=new T.DataTexture(normal,width,height)
  for(const tex of [map,normalMap]){
    tex.generateMipmaps=true
    tex.magFilter=T.LinearFilter
    tex.minFilter=T.LinearMipmapLinearFilter
    tex.anisotropy=4
    tex.needsUpdate=true
  }
  map.colorSpace=T.SRGBColorSpace
  const material=new T.MeshStandardNodeMaterial({map,normalMap,vertexColors:true})
  const grain=texture(map)
  material.colorNode=grain.rgb.mul(wetness.mul(.39).oneMinus())
  material.roughnessNode=grain.a.sub(wetness.mul(.36))
  material.addEventListener('dispose',()=>{map.dispose();normalMap.dispose()})
  return material
}

function mesh(vertices:number[][],indices:number[]){
  const g=new T.BufferGeometry()
  const pick=(at:number,n:number)=>new T.Float32BufferAttribute(vertices.flatMap(v=>v.slice(at,at+n)),n)
  g.setAttribute('position',pick(0,3))
  g.setAttribute('uv',pick(3,2))
  g.setAttribute('color',new T.Float32BufferAttribute(vertices.flatMap(v=>[v[5],v[5],v[5]]),3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

/** Two rounded arrises pick up highlights along the street. Keep the end
 * faces separate for hard normals where the two-metre stones meet. */
export function kerbstone(){
  const profile=[
    [-.5,-.5,.42],[-.5,.422,.83],[-.435,.5,1],
    [.435,.5,1],[.5,.422,.83],[.5,-.5,.42]
  ]
  const v:number[][]=[],index:number[]=[]
  for(let i=1;i<profile.length;i++){
    const n=v.length
    for(const [z,y,light] of profile.slice(i-1,i+1)){
      const t=i===1||i===5?y+.5:z+.5
      for(const x of [-.5,.5])v.push([x,y,z,x+.5,t,light])
    }
    index.push(n,n+2,n+1,n+1,n+2,n+3)
  }
  for(const x of [-.5,.5]){
    const n=v.length
    for(const [z,y,light] of profile)v.push([x,y,z,.5+z*.12,y+.5,light*.77])
    for(let i=1;i<5;i++){
      if(x<0)index.push(n,n+i+1,n+i)
      else index.push(n,n+i,n+i+1)
    }
  }
  return {geometry:mesh(v,index),material:stone(true),shadow:false}
}

function halfFlag(){
  // No bottom or internal diagonal, only the upper surface and exposed edges.
  return mesh([
    [0,0,0,0,0,1],[0,0,1,0,1,1],[1,0,0,1,0,1],
    [0,0,0,0,.03,.77],[1,0,0,1,.03,.77],[0,-.158,0,0,.18,.38],[1,-.158,0,1,.18,.38],
    [0,0,0,.02,0,.77],[0,0,1,.02,1,.77],[0,-.158,0,.1,0,.38],[0,-.158,1,.1,1,.38]
  ],[0,1,2,3,4,5,4,6,5,7,9,8,8,9,10])
}

function grille(){
  const grate=new Parts().box(0,0,0,.49,.032,.257,0x282925)
  for(const z of [-.117,.117])grate.box(0,.021,z,.495,.026,.031,0x71665d)
  for(let i=0;i<11;i++)grate.box((i-5)*.045,.019,0,.019,.027,.221,0x554f47)
  return grate.build()
}

/** Fit the two triangles independently to the four surveyed corners. A
 * single affine box can only meet three. Hold both sides to the same edge
 * samples so consecutive sections meet on steep, twisting streets too. */
export function footway(scene:Scatter,island:Island){
  const slabs=scene.model('Stone pavement',[{
    geometry:halfFlag(),material:stone(),shadow:false,
  }],131,3,3600)
  const drains=scene.model('Rain inlet',[{geometry:grille(),
    material:new T.MeshStandardMaterial({vertexColors:true,roughness:.77,metalness:.24}),shadow:false}],81,1,80)
  const rng=random(9613)
  const u=new T.Vector3(),v=new T.Vector3(),normal=new T.Vector3()
  const tint=new T.Color()
  function triangle(o:T.Vector3,x:T.Vector3,z:T.Vector3){
    u.subVectors(x,o)
    v.subVectors(z,o)
    normal.crossVectors(v,u).normalize()
    scene.add(slabs,new T.Matrix4().makeBasis(u,normal,v).setPosition(o),tint)
  }
  function corner(p:XZ,q:XZ,f:number){
    const x=p.x+(q.x-p.x)*f,z=p.z+(q.z-p.z)*f
    return new T.Vector3(x,island.height(x,z)+.069,z)
  }
  function run(a:T.Vector3,b:T.Vector3,c:T.Vector3,d:T.Vector3){
    // Avoid inverted segments at the inside of a very tight switchback.
    u.subVectors(b,a);v.subVectors(c,a)
    if(v.x*u.z-v.z*u.x>-.02)return
    u.subVectors(c,d);v.subVectors(b,d)
    if(v.x*u.z-v.z*u.x>-.02)return
    triangle(a,b,c)
    triangle(d,c,b)
  }
  function crest(a:T.Vector3,b:T.Vector3){
    const y=island.height((a.x+b.x)*.5,(a.z+b.z)*.5)
    return Math.abs(y+.069-(a.y+b.y)*.5)>.039
  }
  function section(a:T.Vector3,b:T.Vector3,c:T.Vector3,d:T.Vector3){
    if(crest(a,b)||crest(c,d)||crest(b,c)){
      // The edge may cross the ridge of a terrain triangle. Use two
      // courses of narrow pavers here to avoid bridging a crown or drain.
      const m=corner(a,b,.5),n=corner(c,d,.5)
      run(a,m,c,n)
      run(m,b,n,d)
    }else run(a,b,c,d)
  }
  return (a:XZ,b:XZ,c:XZ,d:XZ,side:number,s:number)=>{
    if(island.shoulder(d.x,d.z)<1.17||island.shoulder(b.x,b.z)<.06)return
    const p=corner(a,c,.091),q=corner(b,d,.091),r=corner(a,c,1),t=corner(b,d,1)
    if(p.distanceToSquared(q)<.16||Math.max(Math.abs(r.y-p.y),Math.abs(t.y-q.y))>.52)return
    tint.setScalar(.78+.18*rng())
    if(side>0)section(p,q,r,t)
    else section(q,p,t,r)
    if((s|0)%26===0){
      u.subVectors(q,p).normalize().multiplyScalar(side)
      v.subVectors(r,p).normalize()
      normal.crossVectors(v,u).normalize()
      const m=new T.Matrix4().makeBasis(u,normal,v)
      m.setPosition((a.x+b.x)*.5,(island.height(a.x,a.z)+island.height(b.x,b.z))*.5+.081,(a.z+b.z)*.5)
      scene.add(drains,m)
    }
  }
}
