import * as T from 'three/webgpu'
import {attribute,float,positionGeometry,positionLocal,positionWorld,smoothstep,texture,uniform,vec3} from 'three/tsl'
import type {Car} from '../drive/physics'
import {clamp,sat} from '../math'

const size=256, density=5, width=size/density, line=size*4
interface Trace { x:number; z:number; time:number }

/** A camera-independent patch of flattened grass around the lead vehicle.
 * Red is compression. Green and blue carry the direction in which the tips
 * were bent. Alpha records the lasting load under the initial compression.
 * Store in world metres so a skid or reversing turn leaves the right trail. */
export class Wake {
  private pixels=new Uint8Array(size*line)
  private map=new T.DataTexture(this.pixels,size,size,T.RGBAFormat,T.UnsignedByteType)
  private centre=uniform(new T.Vector2())
  private marks=new WeakMap<object,Trace>()
  private age=0
  private nextFade=0
  private stamp=-1
  private swapped=false
  private focusX=Infinity
  private focusZ=Infinity
  constructor(){
    const m=this.map
    m.name='Tyre paths through pasture'
    m.minFilter=m.magFilter=T.LinearFilter
    m.generateMipmaps=false
    m.needsUpdate=true
  }
  /** This must be an instance attribute because an individual stalk is
   * shorter than the crop in the neighbouring meadow. Keep its roots fixed. */
  attach(mesh:T.InstancedMesh){
    const height=new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count),1)
    mesh.geometry.setAttribute('standHeight',height.setUsage(T.StreamDrawUsage))
  }
  commit(mesh:T.InstancedMesh){
    if(!mesh.count)return
    const a=mesh.geometry.getAttribute('standHeight') as T.InstancedBufferAttribute
    const m=mesh.instanceMatrix.array
    for(let i=0;i<mesh.count;i++)a.array[i]=m[16*i+5]
    a.clearUpdateRanges()
    a.addUpdateRange(0,mesh.count)
    a.needsUpdate=true
  }
  displacement(){
    const at=positionLocal.xz.sub(this.centre).mul(1/width).add(.5)
    const trail=texture(this.map,at).level(float(0))
    const h=attribute('standHeight','float').mul(positionGeometry.y)
    return vec3(trail.g.sub(.5).mul(.87),float(-.966),trail.b.sub(.5).mul(.87)).mul(h).mul(trail.r)
  }
  /** Crossed textures span over a metre. Inside a wheel impression the
   * individual bent stems take over so no flat sheet bridges the ruts. */
  cards(){
    const at=positionWorld.xz.sub(this.centre).mul(1/width).add(.5)
    return smoothstep(.13,.5,texture(this.map,at).r).oneMinus()
  }
  private shift(x:number,z:number){
    const p=this.centre.value,a=this.pixels
    if(Math.max(Math.abs(x-p.x),Math.abs(z-p.y))<4)return
    const u=Math.round(x-p.x),v=Math.round(z-p.y)
    const dx=u*density,dy=v*density
    p.set(p.x+u,p.y+v)
    if(Math.max(Math.abs(dx),Math.abs(dy))>=size){
      a.fill(0)
      this.marks=new WeakMap()
      this.age=0
    }else{
      const k=4*dx+dy*line
      a.copyWithin(Math.max(0,-k),Math.max(0,k),a.length+Math.min(0,k))
      if(dy>0)a.fill(0,a.length-dy*line)
      if(dy<0)a.fill(0,0,-dy*line)
      // Clamp sampling outside the moving patch must always read zero.
      a.fill(0,0,line);a.fill(0,a.length-line)
      for(let i=0;i<size;i++){
        const end=(i+1)*line
        if(dx>0)a.fill(0,end-4*dx,end)
        else a.fill(0,i*line,i*line-4*dx)
        a[i*line]=a[i*line+3]=a[end-4]=a[end-1]=0
      }
    }
    this.swapped=true
  }
  private press(x:number,z:number,radius:number,force:number,u:number,v:number){
    const p=this.centre.value,a=this.pixels
    const i=(x-p.x)*density+(size-1)*.5,j=(z-p.y)*density+(size-1)*.5
    const r=radius*density
    const x0=Math.max(1,Math.ceil(i-r)),x1=Math.min(size-2,Math.floor(i+r))
    const y0=Math.max(1,Math.ceil(j-r)),y1=Math.min(size-2,Math.floor(j+r))
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const d=((x-i)**2+(y-j)**2)/(r*r)
      if(d>=1)continue
      const w=4*(y*size+x)
      const val=Math.round(force*sat((1-d)*1.78))
      // The floor presses stalks briefly. Tyres leave a deeper, lasting rut.
      a[w+3]=Math.max(a[w+3],force>=196?val:Math.round(val*.43))
      if(a[w]>val)continue
      a[w]=val;a[w+1]=u;a[w+2]=v
    }
    this.swapped=true
  }
  private trace(id:object,x:number,z:number,radius:number,force:number,u:number,v:number,t:number){
    const old=this.marks.get(id)
    if(old){
      const dx=x-old.x,dz=z-old.z
      const n=Math.ceil(Math.sqrt(dx*dx+dz*dz)/(radius*.66))
      // No stroke through a jump, reset, change of car or stint on the road.
      if(t-old.time<.14&&n<42){
        for(let i=1;i<n;i++)this.press(old.x+dx*i/n,old.z+dz*i/n,radius,force,u,v)
      }
      old.x=x;old.z=z;old.time=t
    }else this.marks.set(id,{x,z,time:t})
    this.press(x,z,radius,force,u,v)
  }
  /** Optional, after update(). Use the same small moving field for tracks
   * in the camera neighbourhood, never recenter it on a distant patrol. */
  patrol(x:number,z:number,heading:number,width:number,length:number,reverse:boolean){
    if(Math.max(Math.abs(x-this.focusX),Math.abs(z-this.focusZ))>18)return
    if(!this.age)this.shift(this.focusX,this.focusZ)
    const s=Math.sin(heading),c=Math.cos(heading),sign=reverse?-1:1
    const u=Math.round(127+126*s*sign),v=Math.round(127-126*c*sign)
    for(let i=-6;i<=6;i++){
      const a=i*length*.066
      const px=x+s*a,pz=z-c*a
      if(i%2===0)this.press(px,pz,width*.51,161,u,v)
      for(const b of [-.395,.395]){
        this.press(px+b*width*c,pz+b*width*s,width*.168,255,u,v)
      }
    }
    this.age=255
    this.map.needsUpdate=true
  }
  update(cars:readonly Car[],t:number,stamp:number){
    const focus=cars[0]
    if(!focus)return
    this.focusX=focus.x;this.focusZ=focus.z
    this.swapped=false
    if(this.stamp!==stamp){
      this.marks=new WeakMap()
      this.pixels.fill(0)
      this.centre.value.set(Math.round(focus.x),Math.round(focus.z))
      this.age=0;this.stamp=stamp;this.swapped=true;this.nextFade=t
    }
    if(this.age>0){
      this.shift(focus.x,focus.z)
      if(t>=this.nextFade){
        const a=this.pixels
        let peak=0
        for(let n=0;n<a.length;n+=4){
          a[n+3]=Math.max(0,a[n+3]-1)
          a[n]=Math.max(a[n+3],a[n]-36)
          if(a[n]>peak)peak=a[n]
        }
        this.nextFade=t+.055
        this.age=peak;this.swapped=true
      }
    }
    for(const c of cars){
      if(!c.grounded||Math.abs(c.x-focus.x)>21||Math.abs(c.z-focus.z)>21)continue
      if(c.surface!=='grass'&&!c.wheels.some(w=>w.surface==='grass'))continue
      if(!this.age)this.shift(focus.x,focus.z)
      this.age=255
      const s=Math.sin(c.heading),d=Math.cos(c.heading)
      const u=Math.round(127+126*(c.speed>.65?c.vx/c.speed:s))
      const v=Math.round(127+126*(c.speed>.65?c.vz/c.speed:-d))
      this.trace(c,c.x,c.z,c.spec.width*.57,158,u,v,t)
      // Bend the stalks under both overhangs as well as the axles.
      // Press them lightly under the floor and hardest in the two ruts.
      for(let j=-2;j<=2;j++){
        const along=j*c.spec.length*.229
        for(const side of [-.24,.24]){
          const across=side*c.spec.width
          this.press(c.x+s*along+d*across,c.z-d*along+s*across,c.spec.width*.45,191,u,v)
        }
      }
      for(const w of c.wheels)if(w.grounded&&w.surface==='grass'){
        this.trace(w,w.x,w.z,.34,clamp(196+52*w.load/w.rest,196,255),u,v,t)
      }
    }
    if(this.swapped)this.map.needsUpdate=true
  }
}
