import type {XYZ,XZ} from '../math'
import type {Obstacles} from '../world/obstacles'
import {penetration} from '../world/footprint'

const normal={x:0,z:0}

/** Separate the body from buildings, rails, boulders and vegetation.
 * Resolve the next circle at a corner against the already corrected
 * position so a glancing blow can carry on along the obstruction. */
export function separate(body:XYZ&{vx:number,vz:number},obstacles:Obstacles,radius:number,height:number,step:number,
    lead:XZ={x:0,z:0}){
  let force=0
  for(let pass=0;pass<2;pass++){
    let contact=false
    const list=obstacles.bins.get(((body.x+lead.x)>>5)+1024*((body.z+lead.z)>>5))
    if(!list)break
    for(const o of list){
      if(o.light||o.asset?.motion||body.y+step>o.top||body.y+height<o.y-.55)continue
      const x=body.x+lead.x,z=body.z+lead.z
      if((x-o.x)**2+(z-o.z)**2>(o.radius+radius)**2)continue
      const depth=penetration(o,x,z,radius,normal)
      if(!depth)continue
      const speed=body.vx*normal.x+body.vz*normal.z
      if(speed<0){
        force=Math.max(force,-speed)
        body.vx-=speed*normal.x
        body.vz-=speed*normal.z
      }
      body.x+=normal.x*(depth+.001)
      body.z+=normal.z*(depth+.001)
      contact=true
    }
    if(!contact)break
  }
  return force
}
