import * as T from 'three/webgpu'
import {attribute,bumpMap,clamp as limit,float,mix,smoothstep,texture,uv,vec3} from 'three/tsl'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {random,sat,TAU} from '../math'
import {twilight,wetness} from '../render/lighting'

export type P=[number,number,number]
/** sRGB base, roughness, metallic, radiance and finish code.
 * The last selects metal, textile, wood, nacre or glass in the atlas. */
export type Finish=readonly [number,number,number,number?,number?]
export const steel=[0x364554,.34,.82] as const
export const gunmetal=[0x202631,.32,.71] as const
export const dark=[0x0b121a,.51,.55] as const
export const rubber=[0x191c1f,.77,.1,0,1] as const
export const gold=[0xc79552,.27,.87] as const
export const silver=[0x8e9ba8,.271,.89] as const
export const bone=[0xebd6b7,.27,.49,0,3] as const
export const plum=[0x483144,.29,.74,0,3] as const
export const seam=[0x1b1123,.4,.37] as const
export const pink=[0xff4b99,.36,.15,3.55] as const
export const cyan=[0x4fe9ce,.32,.17,2.4] as const
export const warm=[0xffb452,.21,.23,3.7] as const
export const varnish=[0xb35824,.34,.05,0,2] as const
export const cell=[0x425955,.49,.43] as const
export const blaze=[0xec6b36,.365,.36] as const
const point=(p:P)=>new T.Vector3(...p)
const axis=new T.Vector3(0,1,0)
const basis=new T.Matrix3()
const q=new T.Quaternion(),m=new T.Matrix4(),v=new T.Vector3(),n=new T.Vector3(),colour=new T.Color()
const one=new T.Vector3(1,1,1)
const zero:P=[0,0,0]
const power=(a:number,k:number)=>Math.sign(a)*Math.abs(a)**k
const pack=(a:number)=>Math.round(sat(a)*255)

/** A seamless component atlas. R has abrasion, polishing marks and
 * small chips. G is jersey-knit ribbing, B is varnished wood grain.
 * A is a brushed pearlescent layer on the alien ceramic. */
export function finishField(size=512){
  const rng=random(0x7446),data=new Uint8Array(size*size*4)
  const grids=[4,8,16,32,64,128].map(k=>({k,data:Float32Array.from({length:k*k},()=>rng())}))
  function value(i:number,x:number,y:number){
    const g=grids[i],s=x*g.k,t=y*g.k
    const a=Math.floor(s),b=Math.floor(t),u=s-a,w=t-b
    const at=(x:number,y:number)=>g.data[(x&(g.k-1))+g.k*(y&(g.k-1))]
    const h=u*u*(3-2*u),v=w*w*(3-2*w)
    return (at(a,b)*(1-h)+at(a+1,b)*h)*(1-v)+(at(a,b+1)*(1-h)+at(a+1,b+1)*h)*v
  }
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size,t=j/size,idx=4*(i+size*j)
    const slow=value(0,u,t),stain=value(2,u,t),edge=value(4,u,t),salt=rng()
    const weave=Math.cos(TAU*88*(u-t))*.09+Math.sin(TAU*98*(u+t))*.125
    const vein=u*35+(slow*.81+stain*.37+edge*.074)*2.5
    const grain=.23*Math.sin(TAU*vein)+.146*Math.sin(TAU*vein*2+Math.sin(TAU*t)*.87)
    const fleck=Math.sin(TAU*(u*16-t*27)+slow*8+edge*.74)
    data[idx]=pack(.5+(slow-.5)*.24+(stain-.5)*.33+(salt-.5)*.39+(edge-.5)*.246)
    data[idx+1]=pack(.5+weave+(salt-.5)*.28+(stain-.5)*.21)
    data[idx+2]=pack(.52+grain+(edge-.5)*.13+(salt-.5)*.23)
    data[idx+3]=pack(.51+fleck*.12+(stain-.5)*.43+(edge-.5)*.19+(salt-.5)*.23)
  }
  for(let k=0;k<size*.73;k++){
    const x=rng()*size,y=rng()*size,l=3+rng()**4*size*.133,a=(rng()-.5)*.97+(rng()<.22?Math.PI*.5:0)
    for(let i=0;i<l;i++){
      const ix=Math.floor(x+Math.cos(a)*i)%size,iy=Math.floor(y+Math.sin(a)*i+size)%size
      const slot=(ix+size*iy)*4
      data[slot]=pack(.74+Math.sin(Math.PI*i/l)*(.21+rng()*.09))
    }
  }
  const map=new T.DataTexture(data,size,size,T.RGBAFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.anisotropy=4;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  map.name='Island Guard • surface workshop'
  return map
}
export function finishMaterial(map:T.Texture,hero=false){
  const mat=new T.MeshStandardNodeMaterial({side:T.DoubleSide})
  const st=uv(),surface=texture(map,st)
  const base=attribute('dye','vec3'),props=attribute('finish','vec4')
  const film=props.w
  const fabric=float(1).sub(film.sub(1).abs()).max(0),grain=float(1).sub(film.sub(2).abs()).max(0)
  const shell=smoothstep(2.5,2.99,film)
  const field=mix(mix(mix(surface.r,surface.g,fabric),surface.b,grain),surface.a,shell)
  const edge=smoothstep(.86,.994,surface.r).mul(float(1).sub(film.clamp(0,1))).mul(props.y)
  const tone=field.sub(.5)
  const shaded=base.mul(tone.mul(fabric.mul(.54).add(grain.mul(.91)).add(.37)).add(1))
  const worn=mix(shaded,vec3(.47,.512,.54),edge.mul(.39))
  mat.colorNode=worn
  mat.metalnessNode=props.y
  mat.roughnessNode=limit(props.x.add(tone.mul(.175)).sub(edge.mul(.15))
    .mul(wetness.mul(hero?-.11:-.29).add(1)),.085,.94)
  mat.emissiveNode=base.mul(props.z).mul(twilight.mul(.49).add(1))
  if(hero)mat.normalNode=bumpMap(field,float(.000094))
  mat.name=hero?'76 • first person patina':'76 • motor pool finish'
  return mat
}

/** Batch a rigid layer once. Arbitrary lofts, shared paint and rolled
 * edges cost a single draw per articulated part regardless of detail. */
export class Forge {
  private p:number[]=[]
  private normal:number[]=[]
  private paint:number[]=[]
  private prop:number[]=[]
  private uv:number[]=[]
  private idx:number[]=[]
  constructor(readonly scale=1){}
  put(geo:T.BufferGeometry,paint:Finish,at:P=zero,rotation:P|T.Quaternion=zero,size:P=[1,1,1]){
    const pos=geo.getAttribute('position')
    if(!geo.getAttribute('normal'))geo.computeVertexNormals()
    const norm=geo.getAttribute('normal')
    const offset=this.p.length/3,finish=paint[4]??0
    if(rotation instanceof T.Quaternion)q.copy(rotation)
    else q.setFromEuler(new T.Euler(...rotation,'YXZ'))
    m.compose(point(at),q,one.set(...size))
    basis.getNormalMatrix(m)
    colour.setHex(paint[0])
    for(let j=0;j<pos.count;j++){
      v.fromBufferAttribute(pos,j).applyMatrix4(m)
      n.fromBufferAttribute(norm,j).applyNormalMatrix(basis)
      const {x,y,z}=v
      this.p.push(x,y,z);this.normal.push(n.x,n.y,n.z)
      const k=(.925+n.y*.075)
      this.paint.push(colour.r*k,colour.g*k,colour.b*k)
      this.prop.push(paint[1],paint[2],paint[3]??0,finish)
      this.uv.push((x*.737+y*.93+z*.237)*this.scale,(z+y*.263-x*.67)*this.scale)
    }
    const ids=geo.index
    if(ids)for(let i=0;i<ids.count;i++)this.idx.push(offset+ids.getX(i))
    else for(let i=0;i<pos.count;i++)this.idx.push(offset+i)
    geo.dispose()
    return this
  }
  box(pos:P,size:P,paint:Finish,r=0,rot:P=zero){
    return this.put(r>0?new RoundedBoxGeometry(...size,1,r):new T.BoxGeometry(...size),paint,pos,rot)
  }
  oval(pos:P,size:P,paint:Finish,rot:P=zero,segments=16){
    return this.put(new T.SphereGeometry(1,segments,Math.max(6,segments*.625|0)),paint,pos,rot,size)
  }
  rod(a:P,b:P,r:number,paint:Finish,end=r,sides=12){
    const go=point(b).sub(point(a)),len=go.length()
    const turn=new T.Quaternion().setFromUnitVectors(axis,go.normalize())
    return this.put(new T.CylinderGeometry(end,r,len,sides),paint,
      [(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5],turn)
  }
  barrel(pos:P,r:number,len:number,paint:Finish,sides=24){
    return this.put(new T.CylinderGeometry(r,r,len,sides),paint,pos,[Math.PI/2,0,0])
  }
  ring(pos:P,r:number,t:number,paint:Finish,rot:P=zero,count=28){
    return this.put(new T.TorusGeometry(r,t,7,count),paint,pos,rot)
  }
  pipe(points:P[],r:number,paint:Finish,n=points.length*3,sides=7){
    const path=new T.CatmullRomCurve3(points.map(point))
    return this.put(new T.TubeGeometry(path,n,r,sides,false),paint)
  }
  /** Cross sections run nose to tail: z, x, y, half width, half height,
   * optional longitudinal twist. Surface closes at both ends. */
  loft(rows:readonly (readonly [number,number,number,number,number,number?])[],paint:Finish,count=16,k=.8){
    const positions:number[]=[],ix:number[]=[]
    for(let i=0;i<rows.length;i++){
      const [z,x,y,w,h,tilt=0]=rows[i]
      for(let j=0;j<count;j++){
        const a=TAU*j/count
        const dx=power(Math.cos(a),k)*w,dy=power(Math.sin(a),k)*h
        positions.push(x+dx*Math.cos(tilt)-dy*Math.sin(tilt),y+dy*Math.cos(tilt)+dx*Math.sin(tilt),z)
        const u=i*count+j,v=i*count+(j+1)%count
        if(i>0)ix.push(u-count,v-count,u,u,v-count,v)
      }
    }
    const last=(rows.length-1)*count
    for(let i=1;i<count-1;i++)ix.push(0,i+1,i,last,last+i,last+i+1)
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(ix)
    return this.put(g,paint)
  }
  geometry(){
    const geo=new T.BufferGeometry()
    for(const [name,v,w]of [['position',this.p,3],['normal',this.normal,3],['dye',this.paint,3],
      ['finish',this.prop,4],['uv',this.uv,2]] as const)geo.setAttribute(name,new T.Float32BufferAttribute(v,w))
    geo.setIndex(this.idx)
    geo.computeBoundingSphere()
    return geo
  }
  mesh(name:string,material:T.Material){
    const m=new T.Mesh(this.geometry(),material)
    m.name=name
    m.castShadow=m.receiveShadow=true
    return m
  }
}
