import {ease,mod} from '../math'
import {playground as course} from '../world/playground'
import type {Event,Gate} from './events'
import {sample,type RouteSample} from './line'

const {west,east,main,high,mid,radius,reverse,pos,uv}=course
const straight=east-west,bend=Math.PI*radius
const lapLength=2*(straight+bend)
// Just beyond the east bank on the flat approach to the birch rollers.
// The starting arch and the lap arch both need room beside the trees.
const grid=293.25

/** Distance zero is the west end of the jump straight, heading inland. */
function point(s:number){
  s=mod(s,lapLength)
  if(s<straight)return pos(west+s,main)
  if(s<straight+bend){
    const t=(s-straight)/radius
    return pos(east+radius*Math.sin(t),mid-radius*Math.cos(t))
  }
  if(s<2*straight+bend)return pos(east-(s-straight-bend),reverse)
  const t=(s-2*straight-bend)/radius
  return pos(west-radius*Math.sin(t),mid+radius*Math.cos(t))
}

/** A continuous, unrolled circuit. Both jump lanes share the same timing
 * beams. The two narrower bank controls rule out crossing the infield. */
export function crossringEvent():Event{
  const laps=2,n=Math.ceil(lapLength/2.5),line:RouteSample[]=[],gates:Gate[]=[]
  for(let i=0;i<=laps*n;i++){
    const s=i*lapLength/n
    line.push({...point(grid+s),s,width:10.6,surface:'gravel'})
  }
  // Bank flags sit between the permanent direction signs. At the fork,
  // use a full-width beam between the ramps and one on the landing fan.
  const stations=[
    {s:2*straight+bend-21},
    {s:2*straight+1.5*bend+4.9},
    {s:lapLength,wide:true},
    {s:lapLength+84,wide:true},
    {s:lapLength+181,wide:true},
    {s:lapLength+straight+.5*bend+4.9},
    {s:lapLength+grid,arch:true}
  ]
  for(let lap=1;lap<=laps;lap++)for(const g of stations){
    const s=g.arch?lap*lapLength:(lap-1)*lapLength+g.s-grid
    const p=sample(line,s,g.wide?(high-main)*.5:0)
    gates.push({...p,lap,finish:!!g.arch&&lap===laps,
      width:g.arch?14.9:g.wide?30:p.width,radius:g.arch?8.15:g.wide?15.7:6.4})
  }
  return {id:'crossring',name:'Dirt Circuit',place:'Rønne Airfield',kind:'rally',
    special:{kind:'crossring'},field:6,prize:4700,laps,legs:[],start:0,
    description:'Overtake on the banks and pick a lane at the split. Both jumps count. Watch for the tight right after landing.',
    line,gates,length:laps*lapLength,lapLength,marker:sample(line,0)}
}

/** The pole sitter takes the outside ramp. Only the steering and braking
 * guide differs. All cars keep the same physics, progress and checkpoints. */
export function highLine(event:Event):RouteSample[]{
  return event.line.map(p=>{
    const s=mod(p.s+grid+50,lapLength)-50
    const t=ease((s+11)/43)*ease((224-s)/64)
    if(!t)return p
    const {u,v}=uv(p.x,p.z)
    return {...p,...pos(u,v+(high-main)*t),width:p.width+(7-p.width)*t}
  })
}
