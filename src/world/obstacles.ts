import type {Flora} from './flora'
import type {Stratum} from './geology'
import type {Island} from './terrain'
import {Breakaways,type Loose} from './breakaway'
import type {Car} from '../drive/physics'
import {Furniture} from './furniture'
import {penetration} from './footprint'

export type SolidKind='building'|'tree'|'rock'|'rail'|'wall'
export interface Obstacle {
  id:number
  x:number
  y:number
  z:number
  /** Half widths. hz=0 means round, with radius hx. */
  hx:number
  hz:number
  cos:number
  sin:number
  radius:number
  top:number
  kind:SolidKind
  asset?:Loose
  light?:boolean
}
function key(x:number,z:number){return (x>>5)+(z>>5)*1024}
/** World-space broad phase. All active cars use the same persistent colliders,
 * independent of visual quality, LOD and whether the object is on screen. */
export class Obstacles {
  readonly bins=new Map<number,Obstacle[]>()
  /** Shared plant cells retain the live pose of every fallen tree. */
  flora?:Flora
  readonly furniture=new Furniture((x,z,r)=>this.at(x,z,r))
  private readonly normal={x:0,z:0}
  readonly breakables=new Breakaways()
  tick(dt:number){this.furniture.tick(dt);this.breakables.tick(dt)}
  /** Run once after harbour cuts, airport clearance and landscape grading.
   * Connect collision volumes to the exact plant or scan used by every LOD.
   * Pebbles that had no collider get a non-blocking strike sensor. */
  linkWild(island:Pick<Island,'height'>,flora:Flora,rocks:Stratum[]){
    this.flora=flora
    this.breakables.height=(x,z)=>island.height(x,z)
    const match=(kind:SolidKind,p:Loose)=>{
      const list=this.bins.get(key(p.x,p.z))
      if(list)for(const o of list)if(o.kind===kind&&!o.hz&&o.x===p.x&&o.z===p.z){
        o.asset=p;return true
      }
      return false
    }
    for(const cell of flora.values())for(const p of cell.items)if(p.index<7)match('tree',p)
    const radius=[1.04,1.93,1.34,1.04]
    for(const p of rocks)if(p.index>=2&&p.index<=5&&!match('rock',p)){
      const size=p.w*radius[p.index-2]
      if(size<.18||p.h<.122)continue
      const o=this.add('rock',p.x,p.y-.1,p.z,Math.min(size,1.45)*1.28,0,0,p.h+.1)
      o.asset=p;o.light=true
    }
  }
  count=0
  /** Dimensions in metres, rotation about Three's Y axis. Omit depth for a circle. */
  add(kind:SolidKind,x:number,y:number,z:number,width:number,depth:number,yaw:number,height:number){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const hx=width*.5,hz=depth*.5
    const radius=Math.hypot(hx,hz)
    const obj:Obstacle={id:this.count++,x,y,z,hx,hz,cos:c,sin:s,radius,top:y+height,kind}
    const ex=(hz===0?hx:Math.abs(c)*hx+Math.abs(s)*hz)+4
    const ez=(hz===0?hx:Math.abs(s)*hx+Math.abs(c)*hz)+4
    for(let i=(x-ex)>>5;i<=(x+ex)>>5;i++)for(let j=(z-ez)>>5;j<=(z+ez)>>5;j++){
      const n=i+j*1024
      let list=this.bins.get(n)
      if(!list)this.bins.set(n,list=[])
      list.push(obj)
    }
    return obj
  }
  at(x:number,z:number,margin=0,ignoreTrees=false):Obstacle|undefined{
    const list=this.bins.get(key(x,z))
    if(!list)return
    for(const o of list){
      if(o.light||o.asset?.motion||ignoreTrees&&o.kind==='tree')continue
      const dx=x-o.x,dz=z-o.z
      if(dx*dx+dz*dz>(o.radius+margin)**2)continue
      if(!o.hz||Math.abs(dx*o.cos-dz*o.sin)<o.hx+margin&&Math.abs(dx*o.sin+dz*o.cos)<o.hz+margin)return o
    }
  }
  /** Four discs form a rounded car rectangle. Sliding along a rail gives
   * continuous side support and a corner impact imparts angular momentum. */
  solve(car:Car):number{
    let peak=this.furniture.solve(car)
    const list=this.bins.get(key(car.x,car.z))
    if(!list)return peak
    const right=Math.cos(car.heading),fwd=Math.sin(car.heading)
    const r=car.spec.width*.475, span=car.spec.length*.5-r
    for(const o of list){
      if(o.asset?.motion||car.y>o.top || car.y+1.6<o.y-.8)continue
      if((car.x-o.x)**2+(car.z-o.z)**2>(o.radius+car.spec.length*.5)**2)continue
      let depth=0,nx=0,nz=0,cx=0,cz=0,contacts=0
      for(let j=0;j<4;j++){
        const s=(j/1.5-1)*span
        const x=car.x+s*fwd,z=car.z-s*right
        const overlap=penetration(o,x,z,r,this.normal)
        if(!overlap)continue
        const {x:bx,z:bz}=this.normal
        if(overlap>depth+.02||!contacts){
          depth=overlap;nx=bx;nz=bz;cx=x-r*nx;cz=z-r*nz;contacts=1
        }else if(overlap>=depth-.02){
          cx+=x-r*bx;cz+=z-r*bz;contacts++
          if(overlap>depth){depth=overlap;nx=bx;nz=bz}
        }
      }
      if(!contacts)continue
      cx/=contacts;cz/=contacts
      if(o.asset){
        const loss=this.breakables.hit(o,car,nx,nz,cx,cz)
        if(loss>=0){peak=Math.max(peak,loss);continue}
      }
      peak=Math.max(peak,car.contact(nx,nz,depth,cx,cz,o.kind==='rail'?.08:.18))
    }
    return peak
  }
}
