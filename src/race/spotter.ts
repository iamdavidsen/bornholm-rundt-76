import {chassisHeightGap} from '../drive/collision'
import type {Competitor} from './session'
import {damp,ease} from '../math'

/** Side clearance is measured from the player, in the horizontal plane of
 * the road. Only report a closing car or one overlapping a rear quarter.
 * The physics field excludes the player's ghost and ghosted recoveries. */
export class Spotter {
  left=0
  right=0
  slipstream=false
  update(dt:number,player:Competitor,entries:readonly Competitor[],view:number){
    const c=player.car
    const active=!player.finish&&!player.hiddenFor&&c.grounded&&c.forwardSpeed>3&&
      Math.cos(view-c.heading)>.65
    this.slipstream=active&&c.brake<.08&&c.handbrake<.08&&c.tow>=(this.slipstream?.16:.28)
    let left=0,right=0
    if(active){
      const sn=Math.sin(c.heading),cs=Math.cos(c.heading)
      for(const row of entries){
        if(row===player||row.finish||row.hiddenFor)continue
        const b=row.car,x=b.x-c.x,z=b.z-c.z
        if(x*x+z*z>225||chassisHeightGap(c,b)>1.65)continue
        const along=sn*x-cs*z,across=cs*x+sn*z
        if(Math.abs(across)<.76||Math.abs(across)>5.8||along>3.2)continue
        const h=b.heading-c.heading,cos=Math.cos(h),sin=Math.abs(Math.sin(h))
        if(cos<.4)continue
        const halfLength=(c.spec.length+cos*b.spec.length+sin*b.spec.width)*.5
        const gap=Math.abs(across)-(c.spec.width+cos*b.spec.width+sin*b.spec.length)*.5
        const closing=(b.vx-c.vx)*sn-(b.vz-c.vz)*cs
        const warning=Math.min(8,Math.max(0,closing*.57))
        // Let a rapidly approaching car light the arrow before overlap,
        // and reserve full colour for a car occupying the adjacent lane.
        const overlap=ease((along+halfLength+1.35)/2.6)
        const approach=ease((along+halfLength+warning+1)/2.1)*.52
        const side=(1-ease((gap-1.08)/2.12))*(1-ease((along-.66)/2.38))
        const alert=side*Math.max(approach,overlap*(1-.35*ease((gap-.62)/1.44)))
        if(across<0)left=Math.max(left,alert)
        else right=Math.max(right,alert)
      }
    }
    const step=(v:number,target:number)=>active?damp(v,target,target>v?30:11,dt):0
    this.left=step(this.left,left)
    this.right=step(this.right,right)
  }
  clear(){this.left=this.right=0;this.slipstream=false}
}
