import * as T from 'three/webgpu'
import {clamp,random,type XZ} from '../math'
import type {Island} from '../world/terrain'
import type {Scatter} from './scatter'
import {Parts} from './scatter'

/** Two lines of pale cast flags against the old granite setts. Bake a
 * shared albedo and normal tile once, including chipped aggregate and
 * recessed joints. The animated sun and lamps provide the directional light. */
function flags(){
  const width=320,height=160,size=width*height,rng=random(5108)
  const stone=new Uint8Array(size*4),relief=new Float32Array(size)
  const normal=new Uint8Array(size*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,u=x%80,v=y%80
    const rim=Math.min(u,v,79-u,79-v)+rng()*.64
    const chip=rng()>.949?rng():0
    const speckle=(rng()-.5)*27+chip*55
    const joint=clamp(rim*.76,0,1)
    const field=4*Math.sin(x*.117-y*.063)+3*Math.sin(x*.34+y*.15)
    const light=136+field+speckle+37*joint-12*Number((x<80)!==(y<80))
    stone.set([light+4,light,light-12,255],i*4)
    relief[i]=joint*.61+speckle*.003
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x
    const dx=relief[y*width+(x+1)%width]-relief[y*width+(x+width-1)%width]
    const dy=relief[(i+width)%size]-relief[(i+size-width)%size]
    const k=127.5/Math.sqrt(1+dx*dx+dy*dy)
    normal.set([127.5-k*dx,127.5-k*dy,127.5+k,255],i*4)
  }
  const map=new T.DataTexture(stone,width,height),normalMap=new T.DataTexture(normal,width,height)
  for(const tex of [map,normalMap]){
    tex.generateMipmaps=true
    tex.magFilter=T.LinearFilter
    tex.minFilter=T.LinearMipmapLinearFilter
    tex.anisotropy=4
    tex.needsUpdate=true
  }
  map.colorSpace=T.SRGBColorSpace
  const material=new T.MeshStandardMaterial({map,normalMap,roughness:.89})
  material.addEventListener('dispose',()=>{map.dispose();normalMap.dispose()})
  return material
}

function grille(){
  const grate=new Parts().box(0,0,0,.49,.032,.257,0x282925)
  for(const z of [-.117,.117])grate.box(0,.021,z,.495,.026,.031,0x71665d)
  for(let i=0;i<11;i++)grate.box((i-5)*.045,.019,0,.019,.027,.221,0x554f47)
  return grate.build()
}

/** Follow the local grade in both directions. Omit a panel when its far
 * edge would bridge an uneven verge, a junction or an open loading lane. */
export function footway(scene:Scatter,island:Island){
  const slabs=scene.model('Stone pavement',[{
    geometry:new T.BoxGeometry(.998,.116,.991),material:flags(),shadow:false,
  }],131,2,1700)
  const drains=scene.model('Rain inlet',[{geometry:grille(),
    material:new T.MeshStandardMaterial({vertexColors:true,roughness:.77,metalness:.24}),shadow:false}],81,1,80)
  const rng=random(9613)
  return (a:XZ,b:XZ,c:XZ,d:XZ,side:number,s:number)=>{
    if(island.shoulder(d.x,d.z)<1.17||island.shoulder(b.x,b.z)<.06)return
    const ay=island.height(a.x,a.z),by=island.height(b.x,b.z)
    const cy=island.height(c.x,c.z),dy=island.height(d.x,d.z)
    if(Math.max(Math.abs(cy-ay),Math.abs(dy-by))>.192||Math.abs(cy-ay+by-dy)>.082)return
    const length=new T.Vector3((b.x-a.x+d.x-c.x)*.5*side,(by-ay+dy-cy)*.5*side,(b.z-a.z+d.z-c.z)*.5*side)
    if(length.lengthSq()<1)return
    const width=new T.Vector3((c.x-a.x+d.x-b.x)*.45,(cy-ay+dy-by)*.45,(c.z-a.z+d.z-b.z)*.45)
    const matrix=new T.Matrix4().makeBasis(length,new T.Vector3(0,1,0),width)
    matrix.setPosition((a.x+b.x)*.5+width.x*.615,(ay+by)*.5+width.y*.615+.009,(a.z+b.z)*.5+width.z*.615)
    scene.add(slabs,matrix,new T.Color().setScalar(.74+.22*rng()))
    if((s|0)%26===0){
      length.normalize()
      width.normalize()
      const m=new T.Matrix4().makeBasis(length,new T.Vector3(0,1,0),width)
      m.setPosition((a.x+b.x)*.5,(ay+by)*.5+.081,(a.z+b.z)*.5)
      scene.add(drains,m)
    }
  }
}
