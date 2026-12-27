import {clamp,ease,mix} from '../math'
import type {Flora} from './flora'
import type {Obstacles} from './obstacles'
import {PITCH, STRIDE, type Island} from './terrain'

/** Rønne's 11/29 runway axis. Thresholds projected to EPSG:25833,
 * on the same 1:4 grid as tools/atlas.py. The disused strip and large
 * eastern skidpad are fictional. All distances below are game metres.
 * https://www.bornholms-lufthavn.dk/Media/638798666489583676/AIP%20apr%2025.pdf#page=3
 */
const X=1660.9, Z=6785.485
const angle=Math.atan2(202.89,457.38)
const c=Math.cos(angle),s=Math.sin(angle)
const pos=(u:number,v:number)=>({x:X+u*c-v*s,z:Z+u*s+v*c})
const uv=(x:number,z:number)=>({u:(x-X)*c+(z-Z)*s,v:(z-Z)*c-(x-X)*s})
const move=(u:number,v:number,heading:number)=>({...pos(u,v),heading})
const left=-278,right=444,center=-22
const apron=245,lane=-90
const sprint={u:-262,length:400,halfWidth:18.5}
const equipment=[
  {kind:'hangar',u:-151,v:-91,w:51,d:27,h:11.2},
  {kind:'hangar',u:-44,v:-91,w:47,d:27,h:10.4},
  {kind:'hall',u:33,v:-85,w:48,d:16,h:5.7},
  {kind:'tower',u:66,v:-86,w:9.6,d:9.6,h:19}
] as const
const socks=[[-223,5],[42,6],[393,15],[235,-123]] as const
const edgeLights:[number,number][]=[]
for(let u=left+5;u<right;u+=26){
  if(u>91&&u<396)continue
  for(const dir of [-1,1]){
    if(dir===-1&&u>-195&&u<140)continue
    edgeLights.push([u,center+21.74*dir])
  }
}
const club={u:274,v:-121,w:9.1,d:2.86,h:4.32}
const barrier={from:118,to:250,v:78.5}
const flags=[[261,-121],[287,-121],[303,-121],[153,80],[211,80]] as const

/** Signed distance to a rounded rectangle. Negative inside. */
function box(x:number,y:number,w:number,h:number,r:number){
  const a=Math.abs(x)-w+r,b=Math.abs(y)-h+r
  return (a<0||b<0?Math.max(a,b):Math.sqrt(a*a+b*b))-r
}
function pavement(u:number,v:number){
  const strip=box(u-(right+left)*.5,v-center,(right-left)*.5,20,6)
  const pad=box(u-apron,v-center,138,96,33)
  const yard=box(u+32,v+57,160,24,12)
  const access=box(u-lane,v+112,8+4*ease((-v-142)/20),53,3)
  return Math.min(strip,pad,yard,access)
}
function hangars(u:number,v:number){
  return Math.min(box(u+151,v+91,27,15,2),box(u+44,v+91,25,15,2),box(u-41,v+85,35,10,2))
}
// A mown strip beyond the eastern threshold leaves room to run long.
const runout=(u:number,v:number)=>box(u-right-41,v-center,51,21,6)

export const airfield={
  name:'Rønne Airfield',
  /** Starting grid faces the terminal. The skid circle opens to the left. */
  spawn:move(350,-80,angle-Math.PI/2),
  strip:move(sprint.u,center,angle+Math.PI/2),sprint,
  entrance:pos(lane,-164),
  pad:pos(apron,center),
  radius:82,
  contains(x:number,z:number){
    if(x<1320||x>2170||z<6500||z>7080)return false
    const {u,v}=uv(x,z)
    return v>-151&&(pavement(u,v)<11||runout(u,v)<0)
  },
  angle,pos,uv,left,right,center,apron,lane,equipment,socks,club,barrier,flags,edgeLights
}

/** A shallow plane falls towards the sea. The slip road rolls up to the
 * coast route over a 76 m vertical transition, matching its cross slope. */
function height(u:number,v:number){
  const plane=8.94+.0038*u-.004*v
  if(v>=-81||Math.abs(u-lane)>35)return plane
  const road=13-.031*(u-lane)-.014*(v+164)
  return mix(plane,road,ease((-v-81)/76)*ease((35-Math.abs(u-lane))/19))
}
function clearing(u:number,v:number){
  if(v< -157)return false
  return pavement(u,v)<10||hangars(u,v)<4||runout(u,v)<1
}

/**
 * Apply AFTER the original world generators. Editing the terrain before
 * generating the groves would change their random stream all over Bornholm.
 * The renderer, wheel contacts and radar all sample the same modified grid.
 */
export function prepareAirfield(island:Island,solid:Obstacles,flora:Flora){
  const {road,dirt,cover,elevation,shade}=island
  for(let j=6420/PITCH;j<=7100/PITCH;j++){
    const z=j*PITCH
    for(let i=1290/PITCH;i<=2190/PITCH;i++){
      const x=i*PITCH
      const u=(x-X)*c+(z-Z)*s,v=(z-Z)*c-(x-X)*s
      if(u<left-43||u>right+109||v< -164||v>108)continue
      const d=Math.min(pavement(u,v),hangars(u,v)),grass=runout(u,v)
      if(d>41&&grass>14)continue
      const k=j*STRIDE+i
      const y=elevation[k]*.005
      if(y<.65||cover[k]===0)continue
      // Keep Kystvejen and farm buildings intact. Feather the cut into
      // the original embankment, stopping short of the exposed shore.
      const gate=ease((v+159)/9)
      const off=ease((Math.min(road[k],dirt[k])-9)/109)
      const bank=ease((v+144)/23)
      const farm=ease((Math.max(Math.abs(u-4)-21,Math.abs(v+119)-20))/8)
      const blend=ease((40-d)/36)*ease((y-.65)/3.2)*farm*off*
        (Math.abs(u-lane)<32?gate:bank)
      let level=mix(y,height(u,v),blend)
      if(grass<14&&u>right){
        const slope=.025*(u-right)*ease((u-right)/12)
        level=mix(level,height(right,v)-slope,ease((14-grass)/14))
        if(grass<0)cover[k]=1
      }
      if(level!==y)elevation[k]=Math.round(200*level)
      // Overlap the shoulder by at least one full terrain triangle.
      // Otherwise the interpolated distance can leave a gravel seam.
      if(d<8&&v>-161){
        road[k]=Math.min(road[k],clamp(Math.round(16*d),-127,127))
        cover[k]=1
      }
      if(clearing(u,v))shade[k]=0
    }
  }

  // Remove only plants on the airfield. Shift surviving roots and their
  // collision columns by the same amount as the regraded verge.
  for(const copse of flora.values()){
    if(copse.x<1240||copse.x>2230||copse.z<6380||copse.z>7140)continue
    copse.items=copse.items.filter(p=>{
      const {u,v}=uv(p.x,p.z)
      if(clearing(u,v))return false
      p.y=island.height(p.x,p.z)-.06
      return true
    })
  }
  for(const [key,items] of solid.bins){
    const x=(key%1024)*32,z=(key>>10)*32
    if(x<1230||x>2220||z<6360||z>7130)continue
    const remaining=items.filter(o=>{
      if(o.kind!=='tree')return true
      const {u,v}=uv(o.x,o.z)
      if(clearing(u,v))return false
      const y=island.height(o.x,o.z)-.45
      o.top+=y-o.y
      o.y=y
      return true
    })
    if(remaining.length)solid.bins.set(key,remaining)
    else solid.bins.delete(key)
  }
  for(const b of equipment){
    const {x,z}=pos(b.u,b.v)
    solid.add('building',x,island.height(x,z)-.35,z,b.w,b.d,-angle,b.h+.35)
    for(let i=-b.w*.5;i<=b.w*.5;i+=4){
      const p=pos(b.u+i,b.v+b.d*.46)
      island.occlude(p.x,p.z,5.5,.57)
    }
  }
  for(const [u,v] of [...socks,...flags]){
    const {x,z}=pos(u,v)
    solid.add('wall',x,island.height(x,z)-.13,z,.36,0,0,8.3)
    island.occlude(x,z,1.15,.42)
  }
  const trailer=pos(club.u,club.v)
  solid.add('building',trailer.x,island.height(trailer.x,trailer.z),trailer.z,club.w,club.d,-angle,club.h)
  for(let j=-3;j<=3;j+=2){
    const p=pos(club.u+j,club.v)
    island.occlude(p.x,p.z,2.8,.82)
  }
  // Keep the seaward drop behind a single smooth, snag-free guardrail.
  const rail=pos((barrier.from+barrier.to)/2,barrier.v)
  solid.add('rail',rail.x,island.height(rail.x,rail.z)-.65,rail.z,barrier.to-barrier.from,.34,-angle,1.9)
}
