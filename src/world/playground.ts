import {clamp,ease,mix,random,TAU} from '../math'
import {airfield} from './airfield'
import {fieldClearings} from './clearings'
import type {Flora} from './flora'
import type {Network} from './network'
import type {Obstacles} from './obstacles'
import {PITCH, STRIDE, type Island} from './terrain'

/** Western training ground. All lengths are in the airfield's local metres.
 * The launch straight points inland. Its extension stays clear of the two
 * hangars, so a car that misses the return bend can brake on open turf. */
const {pos,uv}=airfield
const west=-449,east=-246,mid=-99,radius=25
const main=mid-radius,reverse=mid+radius,high=-142
export const playgroundSpawn={...pos(-467,main),heading:airfield.angle+Math.PI/2}
export const playground={pos,uv,west,east,mid,radius,main,high,reverse,
  first:-401,second:-313,launch:-467,runout:-128}

function offset(u:number,v:number,from:number,to:number,centre:number){
  return Math.hypot(u-clamp(u,from,to),v-centre)
}
/** A constant-radius banking round both ends, with the taller split
 * flattening into a wide receiving table before the barrel markers. */
function layout(u:number,v:number){
  const circle=Math.hypot(u-clamp(u,west,east),v-mid)
  const straight=offset(u,v,-479,playground.runout,main)
  const outer=offset(u,v,-475,-166,high)
  const lap=Math.abs(circle-radius)
  const line=Math.min(straight,outer,lap)
  return {circle,straight,outer,lap,line}
}

/** Clothoid-like rising grade with a rounded lip and a long backslope.
 * The 2 m terrain vertices are the ramp. No airborne impulse is applied. */
function ramp(distance:number,height:number,approach:number,landing:number){
  if(distance<=-approach||distance>=landing)return 0
  const crown=3.5
  const grade=height/(approach-crown)
  const slope=grade*2
  if(distance < -crown)return height*((distance+approach)/(approach-crown))**2
  if(distance < crown){
    const t=(distance+crown)/(2*crown)
    return height+slope*2*crown*t*(1-.5*t)
  }
  return (height+slope*crown)*(1-ease((distance-crown)/(landing-crown)))
}
function grade(u:number,v:number,circle:number){
  const {first,second}=playground
  const lift=ease((-v-129)/10)
  const rim=ease((v+157)/10)*ease((-v-108)/10)
  const a=ramp(u-first,1.02,18,29)
  const b=mix(ramp(u-second,1.18,23,41),ramp(u-second,2.38,25,48),lift)
  const bank=ease((circle-22)/13)*(1-ease((circle-35)/10))
      *ease((v+118)/13)*ease(Math.max(west-u,u-east)/16)
  const wave=Math.cos(.203*(u+333))
  const rollers=ease((u+415)/24)*ease((-u-285)/23)*ease((13-Math.abs(v-reverse))/6)
  return 8.67+.36*ease((u+258)/86)
    +(a+b)*rim+1.67*bank+.227*rollers*(1+wave)
}
const inPlot=(u:number,v:number)=>u>=-509&&u<=-114&&v>=-164&&v<=-57

export function preparePlayground(island:Island,net:Network,solid:Obstacles,flora:Flora){
  const reserved=fieldClearings(net)
  const {elevation,road,dirt,cover,shade}=island
  for(let j=6380/PITCH;j<=6760/PITCH;j++)for(let i=1180/PITCH;i<=1660/PITCH;i++){
    const x=i*PITCH,z=j*PITCH,{u,v}=uv(x,z)
    if(!inPlot(u,v))continue
    const k=j*STRIDE+i
    if(cover[k]===0||cover[k]===4||elevation[k]<360||road[k]<120||dirt[k]<120||reserved(x,z))continue
    const {circle,line,lap,straight,outer}=layout(u,v)
    // A few old settlement pixels inside this field would otherwise read
    // as disconnected scraps of tarmac in the middle of the return bend.
    if(cover[k]===6&&(circle<26||line<18))cover[k]=1
    if(line>22)continue
    // Leave a full terrain triangle beyond the runway and slip-road buffer.
    const blend=ease((22-line)/12)*ease((-v-57)/9)*ease((-u-114)/12)*ease((v+164)/10)
      *ease((elevation[k]-360)/460)*ease((Math.max(-143-u,v+139))/12)
    if(blend<=0)continue
    elevation[k]=Math.round(mix(elevation[k],grade(u,v,circle)*200,blend))
    if(blend>.45)cover[k]=1
    if(line<12)shade[k]=0
    // Scraped earth on the take-offs and the berms. Mown grass between
    // them stays grass in the tyre model. No asphalt or race graph edits.
    const wiggle=.34*Math.sin(u*.32+v*.45)+.29*Math.sin(u*.17-v*.27)
    const widening=Math.max(ease((32-Math.abs(u+400))/18),ease((40-Math.abs(u+309))/23))
    const corner=ease((Math.max(east-u,u-west)+18)/32)
    const lane=lap-2.27-2.78*corner
    const through=offset(u,v,-471,-248,main)-2.34
    const worn=Math.min(lane,through)-4.18*widening*ease((-v-108)/10)
    const alternate=offset(u,v,-422,-262,high)-2.42-3.8*widening
    // A diverging left-hand line and a long receiving fan. The overlap
    // at the merge gives even the longest pickup room to brake.
    const fork=offset(u,v,-459,-409,mix(main,high,ease((u+459)/43)))-2.38
    const merge=offset(u,v,-279,-232,mix(high,main,ease((u+280)/48)))-2.54
    const edge=Math.min(worn,alternate,fork,merge)
        +.28*Math.sin(.53*u-.32*v)+.126*Math.cos(.83*v+.71*u)
    const shoulder=Math.max(.74,line-3.85)
    const distance=Math.min(edge+wiggle,shoulder)
    if(distance<7.8)dirt[k]=Math.min(dirt[k],clamp(Math.round(distance*16),-127,127))
  }

  // Re-root surviving trees and update their collision columns in place.
  // Multi-cell references to a single collider all share the same top.
  function clear(x:number,z:number){
    const {u,v}=uv(x,z)
    return inPlot(u,v)&&layout(u,v).line<13.7
  }
  for(const copse of flora.values()){
    if(copse.x<1140||copse.x>1700||copse.z<6340||copse.z>6800)continue
    copse.items=copse.items.filter(p=>{
      if(clear(p.x,p.z))return false
      if(inPlotUV(p.x,p.z))p.y=island.height(p.x,p.z)-.06
      return true
    })
  }
  function inPlotUV(x:number,z:number){
    const {u,v}=uv(x,z)
    return inPlot(u,v)
  }
  for(const [key,items] of solid.bins){
    const x=(key%1024)*32,z=(key>>10)*32
    if(x<1120||x>1690||z<6320||z>6790)continue
    const keep=items.filter(o=>{
      if(o.kind!=='tree'||!inPlotUV(o.x,o.z))return true
      if(clear(o.x,o.z))return false
      const y=island.height(o.x,o.z)-.45
      o.top+=y-o.y
      o.y=y
      return true
    })
    if(keep.length)solid.bins.set(key,keep)
    else solid.bins.delete(key)
  }

  // Young birch along the return lane. The ordinary grove, shadow and
  // breakaway systems own these, including low-detail poses after impact.
  const rnd=random(76237)
  for(const side of [-1,1])for(let u=-415;u<-277;u+=10+rnd()*8){
    const v=reverse+side*(6.55+rnd()*2.9)
    const {x,z}=pos(u,v)
    if(solid.at(x,z,1.6)||reserved(x,z))continue
    const y=island.height(x,z),scale=.435+rnd()*.203,index=rnd()*4|0
    const key=(x>>6)+(z>>6)*128
    let cell=flora.get(key)
    if(!cell){
      cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
      flora.set(key,cell)
    }
    cell.items.push({x,y:y-.06,z,scale,index,yaw:rnd()*TAU,warmth:rnd()})
    solid.add('tree',x,y-.45,z,.5*scale+.085,0,0,7.9*scale)
    island.occlude(x,z,scale*5.2,.64)
  }
}
