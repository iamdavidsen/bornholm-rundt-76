import * as T from 'three/webgpu'
import {DEPTH,WIDTH,STRIDE,type Island} from '../world/terrain'
import type {BuildingPlot} from '../world/towns'
import {ease} from '../math'

/** CPU horizon buffer. Each cardinal view covers slopes -1.25 .. 1.25,
 * with overlap at the diagonals. Rows are distances along that axis. A
 * cell stores the lowest guaranteed blocker across its entire angular
 * width, so even a high ridge with a narrow cut cannot hide the road in it.
 * A query uses the nearest side for depth and the highest possible slope
 * of the entire object. A bad fit always falls back to drawing. */
const COLUMNS=160, HALF=COLUMNS/2, UNIT=64, ROWS=60
const MIN=-10000
const depth=(i:number)=>i<16?(i+1)*4:i<36?64+(i-15)*8:224+(i-35)*16
function rowAt(d:number){
  return Math.min(ROWS-1,(d<64?d>>2:d<224?16+((d-64)>>3):36+((d-224)>>4))-1)
}
type Relief=Pick<Island,'height'|'elevation'>
type Cell={x:number;z:number;top:Int16Array}

/** Eight and sixteen metre cells include the boundary vertices of every
 * triangle. The coarser one covers even the farthest decimated mesh. */
function minima(elevation:Int16Array){
  const eight=new Int16Array((WIDTH/8)*(DEPTH/8))
  const wide=new Int16Array((WIDTH/16)*(DEPTH/16))
  const span=WIDTH/8
  let k=0
  for(let j=0;j<DEPTH/8;j++)for(let i=0;i<span;i++){
    const start=j*4*STRIDE+i*4
    let low=32767
    for(let b=start;b<=start+4*STRIDE;b+=STRIDE)
      low=Math.min(low,elevation[b],elevation[b+1],elevation[b+2],elevation[b+3],elevation[b+4])
    eight[k++]=low
    if((i&1)&&(j&1))wide[(i>>1)+(j>>1)*(span/2)]=Math.min(low,eight[k-2],eight[k-1-span],eight[k-2-span])
  }
  return {eight,wide}
}

export class Horizon{
  private readonly ground
  private readonly shoreline:Uint8Array
  private readonly blocks=new Map<number,Cell>()
  private readonly lines=new Float32Array(4*COLUMNS*ROWS)
  private readonly built=new Uint32Array(4*COLUMNS)
  private readonly walls=new Int16Array(128*128)
  private readonly eye=new T.Vector3(Infinity,0,0)
  private tileX=-999
  private tileZ=-999
  private occupied=false
  private frame=0
  private extent=0
  private close=0
  private fine=0
  columns=0
  constructor(private island:Relief,plots:readonly BuildingPlot[]=[]){
    this.ground=minima(island.elevation)
    // Chebyshev distance to any low cell, deliberately underestimating
    // the true distance to open water in every direction.
    const n=WIDTH/16,m=DEPTH/16
    const a=this.shoreline=new Uint8Array(n*m)
    for(let j=1;j<m-1;j++)for(let i=1;i<n-1;i++){
      const k=i+n*j
      if(this.ground.wide[k]>320)a[k]=Math.min(31,a[k-1],a[k-n-1],a[k-n],a[k-n+1])+1
    }
    for(let j=m-2;j>0;j--)for(let i=n-2;i>0;i--){
      const k=i+n*j
      a[k]=Math.min(a[k],1+Math.min(a[k+1],a[k+n-1],a[k+n],a[k+n+1]))
    }
    // Only the inset solid ground floor of closed residential shells.
    // Towers on legs, arches, sailboats, transparent sheds, churches,
    // scenery and moving objects are never used as occluders.
    for(const plot of plots){
      if(!/^house[1-6]$/.test(plot.name))continue
      const {x,z,width,depth,yaw,scale,y}=plot
      const c=Math.cos(yaw),s=Math.sin(yaw)
      const reach=Math.ceil((width+depth)*.25)
      const pad=Math.abs(c)+Math.abs(s)
      for(let j=(z>>1)-reach;j<=(z>>1)+reach;j++)for(let i=(x>>1)-reach;i<=(x>>1)+reach;i++){
        const dx=i*2+1-x,dz=j*2+1-z
        if(Math.abs(c*dx-s*dz)+pad>width*.407||Math.abs(s*dx+c*dz)+pad>depth*.384)continue
        const base=i+j*STRIDE,h=island.elevation
        if(Math.min(h[base],h[base+1],h[base+STRIDE],h[base+STRIDE+1])<200*(y-.13))continue
        const ix=i>>5,iz=j>>5,key=ix+iz*128
        let cell=this.blocks.get(key)
        if(!cell){
          cell={x:ix,z:iz,top:new Int16Array(32*32)}
          this.blocks.set(key,cell)
        }
        cell.top[(i&31)+(j&31)*32]=Math.floor((y+2.42*scale)*200)
      }
    }
  }
  dryRadius(p:T.Vector3){
    if(p.x<0||p.z<0||p.x>=WIDTH||p.z>=DEPTH||p.y<this.island.height(p.x,p.z)+.05)return 0
    return Math.max(0,16*(this.shoreline[(p.x>>4)+(p.z>>4)*(WIDTH/16)]-1))
  }
  private loadWalls(ix:number,iz:number){
    this.tileX=ix;this.tileZ=iz
    this.walls.fill(0)
    this.occupied=false
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const bin=this.blocks.get(ix+i+(iz+j)*128)
      if(!bin||bin.x!==ix+i||bin.z!==iz+j)continue
      this.occupied=true
      for(let k=0;k<32;k++)this.walls.set(bin.top.subarray(k*32,k*32+32),(j*32+k)*128+i*32)
    }
  }
  begin(pos:T.Vector3,scale:number){
    // Any occluder must have real resident terrain beneath it. The tile
    // streamer uses 128 m patches and can trail the camera by 20 m.
    const extent=Math.min(608,(1290*scale-36)*.62)
    const close=Math.min(48,(125+130*scale-112)*.62)
    const fine=Math.min(224,(100+690*scale-112)*.62)
    if(pos.equals(this.eye)&&this.extent===extent&&close===this.close&&fine===this.fine)return
    this.extent=extent;this.close=close;this.fine=fine
    this.eye.copy(pos)
    this.columns=0
    this.frame++
    const ix=(pos.x>>6)-1,iz=(pos.z>>6)-1
    if(ix!==this.tileX||iz!==this.tileZ)this.loadWalls(ix,iz)
  }
  private build(col:number){
    const base=col*ROWS
    const face=Math.floor(col/COLUMNS),flip=face>=2,sign=(face&1)?-1:1
    const p0=(col-face*COLUMNS-HALF)/UNIT
    const main=flip?this.eye.z:this.eye.x,other=flip?this.eye.x:this.eye.z
    const end=flip?DEPTH:WIDTH,cross=flip?WIDTH:DEPTH
    const eye=this.eye.y+.42
    let horizon=MIN
    const h=this.island.elevation
    for(let row=0;row<ROWS;row++){
      const d=depth(row)
      const u=main+sign*d,v=other+p0*d,w=v+d/UNIT
      if(d>this.extent||u<0||u>=end||v<0||w>=cross){
        this.lines.fill(horizon,base+row,base+ROWS)
        break
      }
      let low=32767
      if(d<=this.close){
        const m=u>>1
        for(let l=v>>1;l<=w>>1;l++){
          const x=flip?l:m,z=flip?m:l,k=x+z*STRIDE
          const terrain=Math.min(h[k],h[k+1],h[k+STRIDE],h[k+STRIDE+1])
          const wall=this.occupied?this.walls[x-32*this.tileX+(z-32*this.tileZ)*128]:0
          low=Math.min(low,Math.max(terrain,wall))
        }
      }else{
        const bits=d<=this.fine?3:4
        const a=bits===3?this.ground.eight:this.ground.wide
        const along=u>>bits,size=WIDTH>>bits
        for(let l=v>>bits;l<=w>>bits;l++)low=Math.min(low,a[flip?l+along*size:along+l*size])
      }
      // Never use open water or the submerged seabed as a wall.
      if(low>110)horizon=Math.max(horizon,(low*.005-eye)/d)
      this.lines[base+row]=horizon
    }
    this.columns++
    this.built[col]=this.frame
  }
  /** Classify distant groups before testing their members. Positive means
   * fully hidden, negative means every member's top is above the horizon,
   * and zero means examine them separately. Only classify when all members
   * would use this same face. A zero also preserves diagonal seam handling. */
  enclosure(x:number,z:number,bottom:number,top:number,r:number){
    const dx=x-this.eye.x,dz=z-this.eye.z
    const flip=Math.abs(dx)<Math.abs(dz)
    const u=flip?dz:dx,v=flip?dx:dz
    const d=Math.abs(u),near=d-r,far=d+r
    if(near<18||Math.abs(v)+r>=near)return 0
    const row=rowAt(near-2),back=rowAt(far)
    const lo=((v-r)/(v-r<0?near:far))*UNIT
    const hi=((v+r)/(v+r>0?near:far))*UNIT
    const mid=HALF+COLUMNS*((flip?2:0)+(u<0?1:0))
    const y=top+.28-this.eye.y,above=y/(y>0?near:far)
    const base=bottom+.28-this.eye.y,below=base/(base<0?near:far)
    const right=mid+Math.floor(hi)
    let clear=true,blocked=true
    for(let k=mid+Math.floor(lo);k<=right;k++){
      if(this.built[k]!==this.frame)this.build(k)
      if(this.lines[k*ROWS+row]<=above)blocked=false
      if(this.lines[k*ROWS+back]>below)clear=false
      if(!clear&&!blocked)return 0
    }
    return blocked?1:-1
  }
  hidden(x:number,top:number,z:number,r:number){
    const dx=x-this.eye.x,dz=z-this.eye.z
    const flip=Math.abs(dx)<Math.abs(dz)
    const u=flip?dz:dx,v=flip?dx:dz
    const d=Math.abs(u),near=d-r,far=d+r
    if(near<18)return false
    const row=rowAt(near-2)
    if(row<0)return false
    const lo=((v-r)/(v-r<0?near:far))*UNIT
    const hi=((v+r)/(v+r>0?near:far))*UNIT
    if(lo<=-HALF||hi>=HALF)return false
    const mid=HALF+COLUMNS*((flip?2:0)+(u<0?1:0))
    const y=top+.28-this.eye.y,above=y/(y>0?near:far)
    const right=mid+Math.floor(hi)
    for(let k=mid+Math.floor(lo);k<=right;k++){
      if(this.built[k]!==this.frame)this.build(k)
      if(this.lines[k*ROWS+row]<=above)return false
    }
    return true
  }
}

const cameras=new WeakMap<T.Camera,Visibility>()
export const activeView=(camera:T.Camera)=>cameras.get(camera)
export class Visibility{
  readonly horizon:Horizon
  private readonly frustum=new T.Frustum()
  private readonly view=new T.Matrix4()
  private readonly forward=new T.Vector3()
  private readonly right=new T.Vector3()
  private readonly up=new T.Vector3()
  private readonly light=new T.Vector3()
  private readonly worldUp=new T.Vector3(0,1,0)
  private readonly center=new T.Vector3()
  private span=0
  private extra=0
  enabled=true
  focus=true
  occlusion=true
  tests=0
  blocked=0
  outside=0
  shadows=0
  constructor(island:Relief,plots:readonly BuildingPlot[]){
    this.horizon=new Horizon(island,plots)
  }
  begin(camera:T.Camera,sun:T.DirectionalLight,scale:number){
    if(!this.enabled){cameras.delete(camera);return}
    cameras.set(camera,this)
    camera.updateMatrixWorld()
    this.view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.view,camera.coordinateSystem,camera.reversedDepth)
    camera.getWorldDirection(this.forward)
    this.center.copy(sun.target.position)
    this.light.copy(sun.position).sub(this.center).normalize()
    this.right.crossVectors(this.worldUp,this.light).normalize()
    this.up.crossVectors(this.light,this.right)
    this.span=Math.abs(sun.shadow.camera.right)+1
    this.extra=this.focus?ease((scale-.8)/.45):0
    if(this.occlusion)this.horizon.begin(camera.position,scale)
    this.tests=this.blocked=this.outside=this.shadows=0
  }
  /** Conservative prefetch test. Actual draws also test the horizon. */
  intersects(b:T.Box3){return this.frustum.intersectsBox(b)}
  seesBox(b:T.Box3){
    if(!this.frustum.intersectsBox(b))return false
    const dx=b.max.x-b.min.x,dz=b.max.z-b.min.z
    return !this.hidden(b.min.x+dx*.5,b.max.y,b.min.z+dz*.5,Math.max(dx,dz)*.5)
  }
  /** Smoothly spend saved work on the part of the road straight ahead.
   * Input is the horizontal vector from the camera to the object. */
  aim(dx:number,dz:number,d:number){
    if(this.extra===0||d<1)return 0
    return this.extra*ease(((dx*this.forward.x+dz*this.forward.z)/d-.71)/.22)
  }
  hidden(x:number,top:number,z:number,r:number){
    if(!this.occlusion)return false
    this.tests++
    if(!this.horizon.hidden(x,top,z,r))return false
    this.blocked++
    return true
  }
  /** A sun caster must both intersect the directional shadow map and
   * project into the camera frustum. Clip the swept sphere against each
   * plane, rather than enlarging a ball in all directions at sunset. */
  withinMap(center:T.Vector3,radius:number){
    const a=this.center,x=center.x-a.x,y=center.y-a.y,z=center.z-a.z
    const u=this.right,v=this.up
    const limit=this.span+radius
    return Math.abs(x*u.x+z*u.z)<=limit&&Math.abs(x*v.x+y*v.y+z*v.z)<=limit
  }
  casts(center:T.Vector3,radius:number){
    this.outside++
    if(!this.withinMap(center,radius))return false
    const l=this.light
    let t0=0,t1=302
    for(const plane of this.frustum.planes){
      const k=plane.normal.dot(l),p=plane.distanceToPoint(center)+radius+1
      if(k>1e-6)t1=Math.min(t1,p/k)
      else if(k< -1e-6)t0=Math.max(t0,p/k)
      else if(p<0)return false
      if(t0>t1)return false
    }
    this.shadows++
    return true
  }
}
