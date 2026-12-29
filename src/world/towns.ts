import {fieldClearings} from './clearings'
import {frontages,setback} from './frontages'
import type {Network} from './network'
import {Island,STRIDE,PITCH} from './terrain'
import type {Obstacle,Obstacles} from './obstacles'
import {sample} from '../race/line'
import {ease,random,TAU,clamp} from '../math'
import {architectureSize, type ArchitectureName as Name,type ArchitecturePlacement as Placement} from '../render/architecture'

/** Town centers are ellipses across the actual hills and waterfront.
 * The last entry is the rotation of the back-street blocks. */
export const districts:[number,number,number,number,number][]=[
  [7734,4756,243,210,-.3],[7865,4927,101,255,-.12],[7195,4526,119,102,-.54],
  [5012,2769,175,206,.46],[4883,2856,124,141,.51],[4820,3767,68,124,0],
  [2852,1616,184,158,-.67],[2299,854,156,215,-.37],[1987,601,149,137,.05],
  [864,3372,169,278,.23],[828,5772,329,369,-.36],[978,5582,277,244,-.23],
  [1738,4648,105,126,-.08],[2383,3677,155,134,.22],[5565,4512,121,119,.15],
  [4141,6478,208,258,-.22],[4161,7512,106,63,.03],[5639,7468,87,104,.14],
  [7190,7805,122,163,-.32],[7492,6770,244,311,.11],[7782,5617,94,125,.36],
  [2281,6369,79,63,-.44],[3793,2665,66,79,.04]
]
export function urban(x:number,z:number){
  let best=0
  for(const [u,v,w,h] of districts){
    const d=((x-u)/w)**2+((z-v)/h)**2
    best=Math.max(best,1-d)
  }
  return best
}
export interface BuildingPlot extends Placement {
  yaw:number
  scale:number
  width:number
  depth:number
  street:boolean
  /** Additional paved apron in front of this plot, metres. */
  setback?:number
}
export function makeTowns(island:Island,net:Network,solid:Obstacles){
  const rng=random(53762)
  const reserved=fieldClearings(net)
  const plots:BuildingPlot[]=[]
  const boats:Placement[]=[]
  const colors=[0xfff9ea,0xf5ebd7,0xf8fdff,0xfffffd,0xf8e4da,0xf2e5cf,0xfffcf6,0xf2f1e2]
  const houses:Name[]=['house1','house2','house3','house4','house5','house6']
  // Carve the old pavement forecourts and corner aprons continuously around town bends.
  for(const [x,z,r,h] of districts){
    for(let i=Math.floor((x-r)/2);i<=(x+r)/2;i++)for(let j=Math.floor((z-h)/2);j<=(z+h)/2;j++){
      const k=i+j*STRIDE
      if(island.elevation[k]>155 && island.road[k]<90 && ((x-i*2)/r)**2+((z-j*2)/h)**2<.94)island.cover[k]=6
    }
  }
  const prev=new Map<number,Name>()
  const buildings=new Map<BuildingPlot,Obstacle>()
  function fit(x:number,z:number,yaw:number,width:number,depth:number,coast=false){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    let low=Infinity,high=-Infinity
    for(let i=0;i<5;i++)for(let j=0;j<3;j++){
      const u=(i-2)*.25*width,v=(j-1)*.5*depth
      const px=x+c*u+s*v,pz=z-s*u+c*v
      const y=island.height(px,pz)
      if(y<(coast?1:1.75)||island.shoulder(px,pz)<1.92||solid.at(px,pz,1.08)||reserved(px,pz))return false
      low=Math.min(y,low);high=Math.max(y,high)
    }
    return high-low<Math.sqrt(width*depth)*.24
  }
  function prepare(x:number,z:number,yaw:number,y:number,width:number,depth:number,town:boolean){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const n=Math.ceil((Math.hypot(width,depth)*.5+5)/PITCH)
    const u=Math.round(x/PITCH),v=Math.round(z/PITCH)
    for(let j=v-n;j<=v+n;j++)for(let i=u-n;i<=u+n;i++){
      const dx=i*PITCH-x,dz=j*PITCH-z,k=j*STRIDE+i
      const d=Math.max(Math.abs(c*dx-s*dz)-width*.5,Math.abs(s*dx+c*dz)-depth*.5)
      const off=Math.min(island.road[k],island.dirt[k])*.0625
      if(d>4||off<.85)continue
      const w=ease((4-d)/4)*ease((off-.85)/1.5)
      island.elevation[k]=Math.round(island.elevation[k]*(1-w)+200*y*w)
      if(town && d<=1.85)island.cover[k]=6
      island.shade[k]=Math.max(island.shade[k],Math.round(160*ease((3.5-d)/4)))
    }
  }
  function place(name:Name,x:number,z:number,yaw:number,scale:number,street:boolean,force=false){
    const size=architectureSize[name],width=size[0]*scale,depth=size[1]*scale
    if(!force&&!fit(x,z,yaw,width,depth))return false
    const y=island.height(x,z)
    const tint=force||name==='farm'?0xffffff:colors[Math.floor(rng()*colors.length)]
    const plot:BuildingPlot={name,x,y,z,yaw,scale,tint,width,depth,street}
    plots.push(plot)
    if(name!=='churchyard'&&name!=='hammershus')prepare(x,z,yaw,y,width,depth,street)
    // Only the masonry is solid. Gardens, sails and the ruin's outer walks stay open.
    if(name!=='churchyard'){
      const h=size[2]*scale
      if(name==='hammershus'){
        solid.add('building',x,y-3,z,60,46,yaw,h+3)
        solid.add('building',x+21,y-2,z,88,20,yaw+.18,h)
      }else if(['church','mill','aarsdale','dueodde'].includes(name)){
        solid.add('building',x,y-.45,z,name==='church'?19:name==='dueodde'?6:11,0,0,h)
      }else if(name==='lighthouse'){
        solid.add('building',x,y-.2,z,6,6,yaw,h)
        solid.add('building',x+Math.cos(yaw)*8.5,y-.2,z-Math.sin(yaw)*8.5,10,7,yaw,9)
      }else buildings.set(plot,solid.add('building',x,y-.35,z,width-.15,depth-.04,yaw,h))
    }
    return true
  }
  place('lighthouse',7936,4888,-1.34,1,false,true)
  place('dueodde',6689,8778,-.4,1,false,true)
  place('hammershus',1617,1013,.82,1,false,true)
  place('aarsdale',7763,5675,1.88,1,false,true)
  place('mill',4939,2959,-.6,.93,false,true)
  prepare(4890,3781,.53,island.height(4890,3781),54,42,false)
  place('church',4890,3781,.53,1,false,true)
  place('churchyard',4890,3781,.53,1,false,true)
  for(const [x,z,r] of [[7892,4935,1.54],[7750,4698,1.73],[5054,2659,.43],[7595,6910,.48],[942,3376,.23],[2320,809,.13],[7215,4528,.69],[724,5901,-.4]]){
    place('smokehouse',x,z,r,1,true)
  }
  // Following the survey, align street fronts to each bend, including branches.
  // Leave the seaward side of the Rønne quays and approach to the lighthouse open.
  for(const road of net.roads){
    if(road.kind==='gravel')continue
    for(const side of [-1,1]){
      const seed=road.way*3+side
      for(let s=9+rng()*7;s<road.length-5;){
        const p=sample(road.line,s)
        const dist=urban(p.x,p.z)
        const open=(road.way===0&&(
          (p.x>7795&&p.z>=4793&&p.z<5420)
          ||(p.x<754 && p.z>5455&&p.z<5946)
          ||(p.x>4966&&p.x<5055 && p.z<2725)
          ||(p.x>7170&&p.x<7315 && p.z>4450&&p.z<4550)))
        if((open&&side===1)||dist<=0||rng()>Math.min(.988,.57+1.25*dist)){s+=7.5+rng()*6;continue}
        let name:Name=houses[Math.floor(rng()*houses.length)]
        if(prev.get(seed)===name)name=houses[(houses.indexOf(name)+1)%houses.length]
        if(rng()<.135)name=rng()>.54?'inn':'bakery'
        const scale=.86+rng()*.16
        const w=architectureSize[name][0]*scale
        const dep=architectureSize[name][1]*scale
        const pos=sample(road.line,s,side*(p.width*.5+dep*.5+2.8+rng()*(dist<.36?4.7:1.75)))
        const yaw=-p.heading-side*Math.PI*.5+(rng()-.5)*.064
        if(place(name,pos.x,pos.z,yaw,scale,true)){
          s+=w+1.27+rng()*(dist<.31?6.6:2.4)
          prev.set(seed,name)
        }else s+=4.5
      }
    }
  }
  // Back lanes, courtyards, irregular blocks and pitched rooflines carry the towns uphill.
  for(const [cx,cz,w,h,ang] of districts){
    const c=Math.cos(ang),s=Math.sin(ang)
    for(let j=-Math.floor(h/22);j<=h/22;j++){
      const shift=(j%3)*3.1
      for(let i=-Math.floor(w/16);i<=w/16;i++){
        const u=i*16+shift+(rng()-.5)*4,v=j*22+(rng()-.5)*6
        if((u/w)**2+(v/h)**2>1||rng()<.35)continue
        const x=cx+c*u+s*v,z=cz-s*u+c*v
        if(island.height(x,z)<2.06||island.shoulder(x,z)<6||solid.at(x,z,3.8))continue
        if(x>7900&&z>4790||x<660&&z>5520&&z<5945)continue
        const yaw=ang+(j%2?Math.PI:0)+(rng()<.23?Math.PI*.5:0)+(rng()-.5)*.13
        const name=houses[Math.floor(rng()*houses.length)]
        place(name,x,z,yaw,.84+rng()*.22,false)
      }
    }
  }
  for(const road of net.roads){
    if(road.kind==='street'||road.kind==='gravel')continue
    for(let s=99+rng()*254;s<road.length-65;s+=247+rng()*417){
      const side=rng()>.5?1:-1
      const p=sample(road.line,s,side*(38+rng()*53))
      if(urban(p.x,p.z)>.02||['forest','rock','town','sand'].includes(island.land(p.x,p.z)))continue
      const yaw=-p.heading-Math.PI*.5*side+(rng()-.5)*.72
      if(place('farm',p.x,p.z,yaw,.86+rng()*.2,false)){
        if(rng()<.85)place('house1',p.x+Math.sin(yaw)*23,p.z+Math.cos(yaw)*23,yaw,1,false)
      }
    }
  }
  for(const [x,z,yaw] of [[7964,4919,.2],[7986,4863,-.74],[7981,4981,.34],[7827,4746,1.81],[7779,4694,.33],
    [7278,4441,.35],[5049,2617,.61],[5071,2659,2.4],[5106,2678,.12],[5126,2660,.85],[4967,2582,1.96],
    [2887,1607,1.23],[2396,816,1.88],[816,3347,.31],[733,3390,.47],[624,5598,.77],[655,5544,.33],
    [473,5747,.78],[601,5805,.47],[583,5823,.03],[639,5859,.83],[671,5904,.34],[7703,6743,.12],
    [7728,6824,1.42],[7838,5502,.56],[7857,5580,-1.23],[7085,8509,1.42],[7312,7765,.93]]){
    const name:Name=rng()<.45?'sailboat':rng()>.44?'cutter':'cutter2'
    if(island.height(x,z)<-1.6)boats.push({name,x,y:0,z,yaw,scale:.9+rng()*.3})
  }
  for(let n=0;n<600;n++){
    const p=net.coast[Math.floor(rng()*net.coast.length)]
    const x=p.x+(rng()-.5)*815,z=p.z+(rng()-.5)*815
    if(island.height(x,z)>-3||boats.some(b=>(b.x-x)**2+(b.z-z)**2<135**2))continue
    boats.push({name:'sailboat_open',x,y:0,z,yaw:rng()*TAU,scale:.72+rng()*.86})
  }
  // Resolve only the requested squares after the entire survey is placed.
  // A wider pavement cannot consume a random draw and reshuffle a distant
  // street, farm or harbour, or force demolition of an occupied back plot.
  const dress=frontages()
  for(const [p,original] of buildings){
    if(!p.street||p.name==='smokehouse')continue
    const {x,z,yaw,width,depth}=p
    const requested=setback(x,z,yaw)
    if(requested<2.4)continue
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const bins:Obstacle[][]=[]
    for(const list of solid.bins.values()){
      const index=list.indexOf(original)
      if(index!==-1){list.splice(index,1);bins.push(list)}
    }
    for(let d=requested;d>=2.4;d-=1){
      const px=x-s*d,pz=z-c*d
      if(!fit(px,pz,yaw,width,depth))continue
      p.x=px;p.z=pz;p.y=island.height(px,pz);p.setback=d
      const n=Math.ceil((width+depth+d)/PITCH)
      for(let j=(z>>1)-n;j<=(z>>1)+n;j++)for(let i=(x>>1)-n;i<=(x>>1)+n;i++){
        const dx=i*PITCH-x,dz=j*PITCH-z,k=j*STRIDE+i
        const u=Math.abs(dx*c-dz*s),v=dx*s+dz*c
        if(u>width*.5+1.6||v< -d||v>depth*.5+2.9||Math.min(island.road[k],island.dirt[k])<16)continue
        island.cover[k]=6
        island.shade[k]=0
      }
      prepare(px,pz,yaw,p.y,width,depth,true)
      buildings.set(p,solid.add('building',px,p.y-.35,pz,width-.15,depth-.04,yaw,original.top-original.y))
      dress(p)
      break
    }
    if(!p.setback)for(const list of bins)list.push(original)
  }
  for(const [p,o] of buildings){
    if(!p.setback)dress(p)
    if(p.frontage)o.top=o.y+architectureSize[p.frontage][2]*p.scale
  }
  return {plots,boats,placements:[...plots,...boats] as Placement[]}
}
export type Towns=ReturnType<typeof makeTowns>
