import * as T from 'three/webgpu'
import {Fn,If,dot,float,ivec2,mix,positionWorld,sign,smoothstep,step,texture,textureLoad,uniform,vec2,vec3} from 'three/tsl'
import type {ArchitectureName,ArchitecturePlacement,architectureSize} from './architecture'

const width=192,reach=width/2
const stride=8,columns=32
type Site={x:number;z:number;c:number;s:number;w:number;d:number;id:number}
type Atlas={u:number;v:number;right:number;top:number}
type Face={sides:Atlas[];eaves:number;ridge:number}

/** The low-detail mesh already describes the actual elevation printed on
 * each face. Read the four rectangles from its UVs at load time, including
 * each gable. No second atlas or hardcoded address per shop. */
function elevations(geometry:T.BufferGeometry){
  const {normal,position,uv}=geometry.attributes
  const sides:Atlas[]=Array.from({length:4},()=>({u:1,v:0,right:0,top:1}))
  let eaves=0,ridge=0
  for(let i=0;i<uv.count;i++){
    const u=uv.getX(i),v=uv.getY(i)
    if(u<.5)continue
    const x=normal.getX(i),z=normal.getZ(i)
    const index=z>.9?0:z<-.9?1:x<-.9?2:x>.9?3:-1
    if(index<0)continue
    const side=sides[index]
    side.u=Math.min(u,side.u);side.right=Math.max(u,side.right)
    side.top=Math.min(v,side.top);side.v=Math.max(v,side.v)
    if(index<2)eaves=Math.max(eaves,position.getY(i))
    else ridge=Math.max(ridge,position.getY(i))
  }
  if(eaves>0&&ridge>=eaves&&sides.every(b=>b.right>b.u))return {sides,eaves,ridge}
}

/** A local occupancy tile finds the facing building. The reflected ray
 * then meets its real wall, including the correct frontage, orientation
 * and paint. This is independent of render slots and off-camera culling.
 * The tile is world aligned. A recenter has 77 m of overlap around the
 * eye, covering the whole 37 m window range plus the 39 m search. */
export class StreetGlass {
  private pixels=new Float32Array(width*width)
  private tile=new T.DataTexture(this.pixels,width,width,T.RedFormat,T.FloatType)
  private offset=uniform(new T.Vector2(1e6,1e6))
  private blocks=new Map<number,Site[]>()
  private sites:T.DataTexture
  private count=0
  constructor(placements:readonly ArchitecturePlacement[],sizes:typeof architectureSize,
    assets:Map<ArchitectureName,T.BufferGeometry>){
    const layouts=new Map<ArchitectureName,Face>()
    for(const [name,geo] of assets){
      const shape=elevations(geo)
      if(shape)layouts.set(name,shape)
    }
    const rows=Math.ceil((placements.length+1)/columns)
    const data=new Float32Array(rows*columns*stride*4)
    this.sites=new T.DataTexture(data,stride*columns,rows,T.RGBAFormat,T.FloatType)
    this.sites.name='Town elevations • shutters and roofs'
    this.tile.name='Town elevations • opposite windows'
    const tint=new T.Color()
    for(const {name,frontage=name,x,y,z,yaw=0,scale=1,wash=0xffffff} of placements){
      const item=layouts.get(frontage)
      if(!item)continue
      const w=sizes[name][0]*scale*.5,d=sizes[name][1]*scale*.5
      const c=Math.cos(yaw),s=Math.sin(yaw)
      const id=++this.count,index=id*stride*4
      tint.set(wash)
      data.set([x,y,z,item.eaves*scale,c,s,w,d,tint.r,tint.g,tint.b,item.ridge*scale],index)
      for(let j=0;j<4;j++){
        const a=item.sides[j]
        data.set([a.u,a.v,a.right-a.u,a.top-a.v],index+12+j*4)
      }
      const key=(x>>5)+(z>>5)*1024,block=this.blocks.get(key)
      const site={x,z,c,s,w,d,id}
      if(block)block.push(site)
      else this.blocks.set(key,[site])
    }
    this.sites.needsUpdate=true
  }
  update(eye:T.Vector3){
    if(Math.abs(eye.x-this.offset.value.x-reach)<19&&Math.abs(eye.z-this.offset.value.y-reach)<19)return
    const x=eye.x>>5,z=eye.z>>5
    const ox=x*32+16-reach,oz=z*32+16-reach
    this.offset.value.set(ox,oz)
    this.pixels.fill(0)
    for(let b=z-4;b<=z+4;b++)for(let a=x-4;a<=x+4;a++){
      const block=this.blocks.get(a+b*1024)
      if(!block)continue
      for(const site of block){
        const {c,s,w,d,id}=site
        const u=site.x-ox-.5,v=site.z-oz-.5
        const r=w+d
        const right=Math.min(width-1,u+r),end=Math.min(width-1,v+r)
        for(let j=Math.max(0,Math.ceil(v-r));j<=end;j++){
          const dz=j-v
          for(let i=Math.max(0,Math.ceil(u-r));i<=right;i++){
            const dx=i-u
            if(Math.abs(dx*c-dz*s)<w&&Math.abs(dx*s+dz*c)<d)this.pixels[i+j*width]=id
          }
        }
      }
    }
    this.tile.needsUpdate=true
  }
  reflection(ray:T.Node<'vec3'>,sky:T.Node<'vec3'>,open:T.Node<'float'>,atlas:T.Texture,orm:T.Texture){
    return Fn(()=>{
      const background=mix(vec3(.016,.022,.018),sky,smoothstep(.011,.231,ray.y)).toVar()
      If(open.greaterThan(.005).and(ray.y.abs().lessThan(.84)),()=>{
        const from=positionWorld.xz.sub(this.offset).toVar()
        const id=float(0).toVar()
        for(let i=0;i<12;i++){
          const q=from.add(ray.xz.mul(2.2+i*3.31))
          const cell=textureLoad(this.tile,ivec2(q)).r
          id.assign(mix(cell,id,step(.5,id)))
        }
        If(id.greaterThan(0),()=>{
          const row=id.div(columns).floor()
          const col=id.sub(row.mul(columns)).mul(stride)
          const index=ivec2(vec2(col,row))
          const base=textureLoad(this.sites,index).toVar()
          const pose=textureLoad(this.sites,index.add(ivec2(1,0))).toVar()
          const ink=textureLoad(this.sites,index.add(ivec2(2,0))).toVar()
          const delta=positionWorld.xz.sub(base.xz)
          const forward=pose.yx,right=vec2(pose.x,pose.y.negate())
          const p=vec2(dot(delta,right),dot(delta,forward)).toVar()
          const dir=vec2(dot(ray.xz,right),dot(ray.xz,forward)).toVar()
          // The final hit uses the plane, never the stepping grid.
          const span=dir.abs().max(.0001)
          const edge=p.mul(sign(dir)).add(pose.zw).negate().div(span)
          const t=edge.x.max(edge.y).toVar()
          const end=step(edge.y,edge.x)
          const face=mix(step(0,dir.y),step(dir.x,0).add(2),end)
          const rect=textureLoad(this.sites,ivec2(vec2(col.add(3).add(face),row))).toVar()
          const contact=p.add(dir.mul(t)).div(pose.zw)
          const u=mix(contact.x,contact.y.negate(),end)
          const h=positionWorld.y.sub(base.y).add(ray.y.mul(t))
          const y=h.div(mix(base.w,ink.w,end))
          const coord=vec2(u.mul(.5).add(.5),y).clamp(.004,.996)
          const projected=rect.xy.add(coord.mul(rect.zw))
          const albedo=texture(atlas,projected).level(float(1.23)).rgb
          const tint=mix(ink.rgb,vec3(1),texture(orm,projected).level(float(.15)).r)
          const top=mix(ink.w,ink.w.sub(ink.w.sub(base.w).mul(u.abs())),end)
          const surface=albedo.mul(tint).mul(.113).add(vec3(.004,.009,.014))
          const tiles=vec3(.058,.024,.016)
          const facade=mix(surface,tiles,smoothstep(.973,1.016,y))
          const visible=smoothstep(.973,1.037,u.abs()).oneMinus().mul(smoothstep(.38,1.4,t))
            .mul(smoothstep(30,39,t).oneMinus()).mul(smoothstep(-.19,.15,h))
            .mul(smoothstep(-.16,.19,top.sub(h)))
          background.assign(mix(background,facade,visible))
        })
      })
      return background
    })()
  }
  dispose(){
    this.tile.dispose();this.sites.dispose()
    this.blocks.clear()
  }
}
