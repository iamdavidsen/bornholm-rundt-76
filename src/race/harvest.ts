import {distance,mix} from '../math'
import {subline,type Network} from '../world/network'
import {sample,type RouteSample} from './line'

// Coordinates in the island grid, bearings clockwise from north. Independent
// handle lengths let the sweepers open onto the straights without a steering kink.
type Knot=[x:number,z:number,bearing:number,incoming:number,outgoing:number,width:number]
const pasture:Knot[]=[
  [2270,5354,233,18,16,23],
  [2250,5390,180,16,24,25],
  [2294,5431, 85,26,33,23],
  [2383,5404, 90,41,48,20],
  [2440,5496,148,42,43,21],
  [2550,5598,128,35,53,24],
  [2590,5692,167,43,38,27],
  [2670,5750, 96,43,61,26],
  [2782,5739, 92,43,56,24],
  [2871,5876,145,49,45,21],
  [2980,5914, 82,53,41,24],
  [3135,5928,105,62,43,27]
]

/** Leave Rønnevej westbound. Cut between the shelterbelts and rejoin
 * Snellemark heading south. This is a racing line only. The tyres still
 * sample the untouched island terrain, with gravel as an AI pace hint. */
export function harvest(net:Network):RouteSample[]{
  const line=subline(net.course([[2,'nykirke','skoven']]),434,344)
  const runOut=subline(net.course([[35,'krattet','laesaa']]),285,310)
  const a=sample(line,line.at(-1)!.s),b=sample(runOut,0)
  const knots:Knot[]=[
    [a.x,a.z,a.heading*180/Math.PI,0,26,a.width],
    ...pasture,
    [b.x,b.z,b.heading*180/Math.PI,62,0,b.width]
  ]
  for(let i=1;i<knots.length;i++){
    const [x0,z0,h0,,out,w0]=knots[i-1]
    const [x3,z3,h3,into,,w3]=knots[i]
    const x1=x0+out*Math.sin(h0*Math.PI/180),z1=z0-out*Math.cos(h0*Math.PI/180)
    const x2=x3-into*Math.sin(h3*Math.PI/180),z2=z3+into*Math.cos(h3*Math.PI/180)
    const steps=Math.ceil((out+Math.hypot(x2-x1,z2-z1)+into)/2.5)
    for(let j=1;j<=steps;j++){
      const t=j/steps,u=1-t
      const x=u**3*x0+3*u*u*t*x1+3*u*t*t*x2+t**3*x3
      const z=u**3*z0+3*u*u*t*z1+3*u*t*t*z2+t**3*z3
      const prev=line.at(-1)!
      line.push({x,z,s:prev.s+distance(prev,{x,z}),width:mix(w0,w3,t),surface:'gravel'})
    }
  }
  const at=line.at(-1)!.s
  for(const p of runOut.slice(1))line.push({...p,s:at+p.s})
  return line
}
