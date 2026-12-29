import {ease,sat,type XYZ} from '../math'
import {penetration} from '../world/footprint'
import type {Obstacle} from '../world/obstacles'

/** Reuse the collision grid. Neither visibility nor scenery LOD changes it. */
export interface Reflectors {
  readonly bins: ReadonlyMap<number,readonly Obstacle[]>
}

/** Approximate the enclosure around the listener. Keep the strongest
 * reflection in each of four world directions, so a long frontage in
 * several cells and a hidden row of houses cannot pile up extra energy. */
export class Street {
  private readonly normal={x:0,z:0}
  side=0
  windbreak=0
  airLeft=0
  airRight=0

  constructor(private readonly field:Reflectors){}

  /** A trackside mic only needs the room. When driving, measure air along
   * the sides of the car so turning the camera cannot create another pass. */
  read(ear:XYZ,heading:number,carHeading?:number) {
    const {x,y,z}=ear,n=this.normal,reach=20
    const cx=carHeading===undefined?0:Math.cos(carHeading)
    const cz=carHeading===undefined?0:Math.sin(carHeading)
    let west=0,east=0,north=0,south=0,left=0,right=0
    for(let i=(x-reach)>>5;i<=(x+reach)>>5;i++)for(let j=(z-reach)>>5;j<=(z+reach)>>5;j++){
      const bin=this.field.bins.get(i+j*1024)
      if(!bin)continue
      for(const o of bin){
        if(o.kind==='tree'||o.light||o.asset?.motion||
          !o.hz&&o.hx<.65||o.top<=y||o.y>=y+4||
          (o.x-x)**2+(o.z-z)**2>(reach+o.radius)**2)continue
        const depth=penetration(o,x,z,reach,n)
        if(!depth)continue
        const d=Math.max(0,reach-depth)
        // A low rail returns the rush of air without enclosing the engine.
        // Use the strongest face per side even on a segmented guardrail.
        const rail=o.kind==='rail'
        if(carHeading!==undefined&&d<12.1){
          const across=-(n.x*cx+n.z*cz)
          const surface=rail ? (1-ease((d-.85)/10.15))*sat((o.top-y)/.45)
            : (1-ease((d-1.85)/10.25))*sat((o.top-y)*.77)
          const pressure=surface*across*across
          if(across>0)right=Math.max(right,pressure)
          else left=Math.max(left,pressure)
        }
        if(rail)continue
        // Project the footprint across the ray to its closest point. A
        // narrow gable returns less than a broad wall at the same distance.
        const span=o.hz ? Math.abs(o.sin*n.x+o.cos*n.z)*o.hx+Math.abs(o.cos*n.x-o.sin*n.z)*o.hz : o.hx
        const width=span/(span+.54+.23*d)
        const height=sat((o.top-y)/(.81+.24*d))*sat((y+4-o.y)/2.5)
        const strength=(1-ease((d-2)/(reach-2)))*width*Math.sqrt(height)*(o.kind==='rock'?.71:1)
        // The outward normal points back at the listener. Its squared
        // components share the energy continuously around a corner.
        const a=strength*n.x*n.x,b=strength*n.z*n.z
        if(n.x<0)east=Math.max(east,a)
        else west=Math.max(west,a)
        if(n.z<0)south=Math.max(south,b)
        else north=Math.max(north,b)
      }
    }
    this.airLeft=left
    this.airRight=right
    // The prevailing air moves east and slightly north, as in Rain.
    // A tall frontage can shelter the listener. A rail gives only rush.
    this.windbreak=sat(.92*west+.4*south)
    const total=east+west+south+north
    this.side=((east-west)*Math.cos(heading)+(south-north)*Math.sin(heading))/(.22+total)
    return .05+Math.min(1.36,1.08*total)
  }
}
