import {subline,type Network} from '../world/network'
import {sample,type RouteSample} from './line'

/** Beach sprint from Kystvejen around Dueodde Fyr. The grid and approach
 * follow the coastal road. The rest is an event line over the live terrain. */
export function tide(net:Network):RouteSample[]{
  const coast=net.course([[0,'sommer','raghammer']])
  const line=subline(coast,682,763)
  const start=sample(coast,763)
  const turn=line.at(-1)!.s
  // Each anchor has a mirrored Bézier handle in metres. Leave through the
  // clearing, stay above the dune scarp and cross Klitten below the light.
  const anchors:[x:number,z:number,dx:number,dz:number,width:number][]=[
    [start.x,start.z,43*Math.sin(start.heading),-43*Math.cos(start.heading),start.width],
    [5625,8534,43,25,21],
    [5730,8567,35,9,21],
    [5870,8607,52,1,24],
    [6057,8570,56,4,24],
    [6235,8628,57,13,24],
    [6400,8690,50,21,24],
    [6540,8766,47,36,24],
    [6666,8826,52,6,22],
    [6795,8784,37,-31,22]
  ]
  for(let k=1;k<anchors.length;k++){
    const [ax,az,adx,adz,aw]=anchors[k-1], [bx,bz,bdx,bdz,bw]=anchors[k]
    const steps=Math.ceil(Math.hypot(bx-ax,bz-az)/3)
    for(let i=1;i<=steps;i++){
      const t=i/steps,u=1-t
      const a=u*u*u,b=3*u*u*t,c=3*u*t*t,d=t*t*t
      const x=a*ax+b*(ax+adx)+c*(bx-bdx)+d*bx
      const z=a*az+b*(az+adz)+c*(bz-bdz)+d*bz
      const prev=line.at(-1)!,s=prev.s+Math.hypot(x-prev.x,z-prev.z)
      const width=aw+(bw-aw)*t*(2-t)
      // The line clears the asphalt 24 m into the turn. This hint only
      // sets AI braking distances. Each tyre samples its own ground.
      line.push({x,z,s,width,surface:s<turn+24?'asphalt':'gravel'})
    }
  }
  return line
}
