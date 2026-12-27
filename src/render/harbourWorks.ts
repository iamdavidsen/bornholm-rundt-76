import * as T from 'three/webgpu'
import {random,TAU} from '../math'

type Point=[number,number,number]

/** A small static modeller for the waterfront. Each call sets the frame of a
 * section of quay. Individual blocks, stanchions and ropes still collapse
 * into one indexed, textured mesh for an entire harbour and detail level. */
export class DockGeometry{
  private readonly p:number[]=[]
  private readonly uv:number[]=[]
  private readonly rgb:number[]=[]
  private readonly index:number[]=[]
  private readonly tone=new T.Color()
  private readonly rnd=random(3234)
  private x=0
  private z=0
  private c=1
  private s=0
  at(x:number,z:number,yaw=0){
    this.x=x;this.z=z;this.c=Math.cos(yaw);this.s=Math.sin(yaw)
    return this
  }
  private vertex(p:Point,u:number,v:number,tint:number){
    const [x,y,z]=p
    this.p.push(this.x+this.c*x+this.s*z,y,this.z-this.s*x+this.c*z)
    this.uv.push(u,v)
    this.rgb.push(this.tone.r*tint,this.tone.g*tint,this.tone.b*tint)
  }
  quad(a:Point,b:Point,c:Point,d:Point,col:number,tint=1,multiply=1){
    const k=this.p.length/3, u=this.rnd(),v=this.rnd()
    const w=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])*.34
    const h=Math.hypot(a[0]-d[0],a[1]-d[1],a[2]-d[2])*.34
    this.tone.setHex(col)
    this.vertex(a,u,v,tint*multiply)
    this.vertex(b,u+w,v,tint*multiply)
    this.vertex(c,u+w,v+h,tint)
    this.vertex(d,u,v+h,tint)
    this.index.push(k,k+1,k+2,k,k+2,k+3)
  }
  sign(x:number,y:number,z:number,width:number,atlas:number[],reverse=false){
    const [u,v,w,h]=atlas,k=this.p.length/3,dx=width*(reverse?-.5:.5),dy=width*.5*h/w
    this.tone.setHex(0xffffff)
    this.vertex([x-dx,y-dy,z],u/2048,1-(v+h)/1024,1)
    this.vertex([x+dx,y-dy,z],(u+w)/2048,1-(v+h)/1024,1)
    this.vertex([x+dx,y+dy,z],(u+w)/2048,1-v/1024,1)
    this.vertex([x-dx,y+dy,z],u/2048,1-v/1024,1)
    this.index.push(k,k+1,k+2,k,k+2,k+3)
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,col:number,tint=1){
    const u=x-w*.5,v=x+w*.5,j=y-h*.5,k=y+h*.5,q=z-d*.5,r=z+d*.5
    this.quad([u,k,q],[u,k,r],[v,k,r],[v,k,q],col,tint)
    this.quad([u,j,q],[v,j,q],[v,j,r],[u,j,r],col,tint*.74)
    this.quad([v,j,q],[u,j,q],[u,k,q],[v,k,q],col,tint,.83)
    this.quad([v,j,r],[v,j,q],[v,k,q],[v,k,r],col,tint,.83)
    this.quad([u,j,r],[v,j,r],[v,k,r],[u,k,r],col,tint,.83)
    this.quad([u,j,q],[u,j,r],[u,k,r],[u,k,q],col,tint,.83)
  }
  cylinder(x:number,y:number,z:number,r:number,h:number,col:number,n=8,top=r){
    const a=y-h*.5,b=y+h*.5,k=this.p.length/3
    for(let i=0;i<n;i++){
      const c=Math.cos(TAU*i/n),s=Math.sin(TAU*i/n)
      const g=Math.cos(TAU*(i+1)/n),t=Math.sin(TAU*(i+1)/n)
      this.quad([x+r*g,a,z+r*t],[x+r*c,a,z+r*s],[x+top*c,b,z+top*s],[x+top*g,b,z+top*t],col,1,.75)
    }
    for(let i=1;i<n-1;i++){
      this.index.push(k+2,k+4*(i+1)+2,k+4*i+2)
      if(a>0)this.index.push(k+1,k+4*i+1,k+4*(i+1)+1)
    }
  }
  /** Low-sided cylinders retain the silhouette of turnbuckles and wire.
   * Open ends terminate inside adjacent fittings. */
  rod(a:Point,b:Point,r:number,col:number,n=5){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
    const len=Math.hypot(dx,dy,dz),span=Math.hypot(dx,dz)
    if(len<.002)return
    const ex=span<1e-6?1:-dz/span,ez=span<1e-6?0:dx/span
    const fx=-ez*dy/len,fy=(ez*dx-ex*dz)/len,fz=ex*dy/len
    const k=this.p.length/3
    this.tone.setHex(col)
    for(let i=0;i<n;i++){
      const c=r*Math.cos(TAU*i/n),s=r*Math.sin(TAU*i/n)
      const x=ex*c+fx*s,y=fy*s,z=ez*c+fz*s
      this.vertex([a[0]+x,a[1]+y,a[2]+z],i/n,0,1)
      this.vertex([b[0]+x,b[1]+y,b[2]+z],i/n,len*.59,1)
      const m=k+i*2,l=k+((i+1)%n)*2
      this.index.push(m,m+1,l+1,m,l+1,l)
    }
  }
  rope(a:Point,b:Point,dip:number,gauge=.018,color=0x594335,segments=8){
    let prev=a
    for(let i=1;i<=segments;i++){
      const f=i/segments
      const next:Point=[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f-4*f*(1-f)*dip,a[2]+(b[2]-a[2])*f]
      this.rod(prev,next,gauge,color,4);prev=next
    }
  }
  ring(x:number,y:number,z:number,major:number,minor:number,col:number,vertical=true,n=16){
    let prev:Point=[x+major,y,z]
    for(let i=1;i<=n;i++){
      const a=TAU*i/n
      const next:Point=vertical?[x+major*Math.cos(a),y+major*Math.sin(a),z]:[x+major*Math.cos(a),y,z+major*Math.sin(a)]
      this.rod(prev,next,minor,col,6);prev=next
    }
  }
  build(){
    const geo=new T.BufferGeometry()
    geo.setIndex(this.index)
    geo.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3))
    geo.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    return geo
  }
}
