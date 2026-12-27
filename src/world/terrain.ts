import type {Ground, Surface} from '../drive/spec'
import {clamp,sat} from '../math'
import type {SkyFrame} from './conditions'

export const WIDTH=8192, DEPTH=9216, PITCH=2, STRIDE=WIDTH/PITCH+1
const CELLS=STRIDE*(DEPTH/PITCH+1)
export const LAND=['water','grass','grain','forest','sand','rock','town','pasture','quarry','wheat'] as const
const traction:Surface[]=['sand','grass','grass','grass','sand','rock','asphalt','grass','gravel','grass']

/** One shared surface, without separate simplified collision geometry. */
export class Island {
  private readonly conditions={damp:0,rain:0,mist:0,night:0}
  wind=.22
  get wet(){return this.conditions.damp>0}
  set wet(wet:boolean){this.setConditions({damp:wet?1:0,rain:0,mist:0,night:0})}
  get damp(){return this.conditions.damp}
  get rain(){return this.conditions.rain}
  setConditions(frame:Pick<SkyFrame,'damp'|'rain'|'mist'|'night'>&{wind?:number}){
    const c=this.conditions
    this.wind=sat(frame.wind??.22)
    c.damp=sat(frame.damp)
    c.rain=sat(frame.rain)
    c.mist=sat(frame.mist)
    c.night=sat(frame.night)
  }
  readonly elevation:Int16Array
  /** Inland basins use the same heightfield and water recovery as the sea.
   * Bounds can overlap for two different levels. Check the actual shore. */
  readonly lakes:{x0:number,z0:number,x1:number,z1:number,water:number,contains:(x:number,z:number)=>boolean}[]=[]
  waterline(x:number,z:number){
    for(const lake of this.lakes)if(x>=lake.x0&&x<=lake.x1&&z>=lake.z0&&z<=lake.z1&&lake.contains(x,z))return lake.water
    return 0
  }
  /** Static diffuse occlusion, baked in object space separately from dynamic sun shadows. */
  readonly shade=new Uint8Array(CELLS)
  occlude(x:number,z:number,radius:number,amount:number){
    const n=Math.ceil(radius/PITCH)
    const i=Math.round(x/PITCH),j=Math.round(z/PITCH)
    for(let b=-n;b<=n;b++)for(let a=-n;a<=n;a++){
      const d2=(x-(i+a)*PITCH)**2+(z-(j+b)*PITCH)**2
      if(d2>radius*radius)continue
      const k=i+a+STRIDE*(j+b)
      const w=amount*(1-d2/(radius*radius))**1.65
      this.shade[k]=Math.max(this.shade[k],Math.round(w*255))
    }
  }
  readonly cover:Uint8Array
  readonly road:Int8Array
  readonly dirt:Int8Array
  constructor(data:ArrayBuffer) {
    if(data.byteLength!==CELLS*5)throw new Error('Incomplete island data. Reload the page to try again.')
    const h=this.elevation=new Int16Array(data,0,CELLS)
    for(let i=0;i<h.length;i+=STRIDE){
      let step=0
      for(let j=i+1;j<i+STRIDE;j++){
        step+=h[j]
        h[j]=h[j-1]+step
      }
    }
    this.cover=new Uint8Array(data,CELLS*2,CELLS)
    this.road=new Int8Array(data,CELLS*3,CELLS)
    this.dirt=new Int8Array(data,CELLS*4,CELLS)
  }
  static async load(){
    const res=await fetch('./world/terrain.bin.gz')
    if(!res.ok || !res.body)throw new Error('Cannot load the Bornholm terrain.')
    const raw=await res.arrayBuffer()
    const buffer=new Uint8Array(raw)[0]===31
      ?await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      :raw
    return new Island(buffer)
  }
  cell(x:number,z:number){
    return clamp(Math.round(x/PITCH),0,WIDTH/PITCH)+STRIDE*clamp(Math.round(z/PITCH),0,DEPTH/PITCH)
  }
  /** Interpolates on the same pair of triangles as a full-detail terrain tile. */
  value(grid:Int8Array|Int16Array,x:number,z:number){
    x=clamp(x/PITCH,0,WIDTH/PITCH-.001)
    z=clamp(z/PITCH,0,DEPTH/PITCH-.001)
    const ix=x|0, iz=z|0, i=iz*STRIDE+ix
    const u=x-ix, v=z-iz
    return u+v<=1?grid[i]*(1-u-v)+grid[i+1]*u+grid[i+STRIDE]*v:
      grid[i+STRIDE+1]*(u+v-1)+grid[i+1]*(1-v)+grid[i+STRIDE]*(1-u)
  }
  height(x:number,z:number){return this.value(this.elevation,x,z)*.005}
  land(x:number,z:number){return LAND[this.cover[this.cell(x,z)]]}
  shoulder(x:number,z:number){return Math.min(this.value(this.road,x,z),this.value(this.dirt,x,z))*.0625}
  surface(x:number,z:number):Surface {
    const distance=this.value(this.road,x,z)
    if(distance<=0)return 'asphalt'
    if(distance<18||this.value(this.dirt,x,z)<=10)return 'gravel'
    return traction[this.cover[this.cell(x,z)]]??'grass'
  }
  ground:Ground=Object.assign((x:number,z:number)=>{
    const height=this.height(x,z),surface=this.surface(x,z)
    const {damp,rain}=this.conditions
    return damp?{height,surface,wet:true,damp,rain}:{height,surface}
  },{conditions:this.conditions})
}
