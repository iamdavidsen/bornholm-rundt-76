import type {Network} from './network'
import type {Island} from './terrain'
import type {Towns} from './towns'
import type {Flora} from './flora'
import type {Stratum} from './geology'
import type {Obstacles} from './obstacles'
import {clamp,ease,mix,random,TAU,type XZ} from '../math'

/** Road-scale adaptation of GeoDanmark polygons 1, 5 and 6 in the
 * Hammeren survey. The south shore bends in a few metres for Sænevej.
 * The tower site keeps the real bearing of the keeper's house. */
export const beacon={x:1679.4,z:564.15,y:44.45,yaw:.66}
export const apron={x:1665,z:578}
export type ShorePoint=[number,number]
export type Basin={name:string,water:number,shore:ShorePoint[],quarry:boolean}
export const basins:Basin[]=[
  {name:'Hammersø',water:7.45,quarry:false,shore:[
    [1821,609],[1832,611],[1842,613],[1846,619],[1844,626],[1835,641],
    [1819,657],[1815,664],[1787,687],[1762,715],[1747,726],[1739,729],
    [1730,724],[1717,710],[1718,702],[1728,686],[1764,655],[1784,640],[1814,613]
  ]},
  {name:'Opalsøen',water:7.45,quarry:true,shore:[
    [1709,698],[1705,702],[1699,700],[1686,677],[1686,663],[1694,655],
    [1703,651],[1712,651],[1724,672],[1719,679],[1714,687]
  ]},
  {name:'Krystalsøen',water:30.15,quarry:true,shore:[
    [1715,622],[1718,617],[1724,615],[1729,619],[1727,626],[1721,632],[1715,631]
  ]}
]
const near=(x:number,z:number)=>x>1560&&x<1900&&z>485&&z<765
function segment(x:number,z:number,ax:number,az:number,bx:number,bz:number){
  const u=bx-ax,v=bz-az
  const t=clamp(((x-ax)*u+(z-az)*v)/(u*u+v*v),0,1)
  return (x-ax-t*u)**2+(z-az-t*v)**2
}
export function bankDistance(x:number,z:number,bank:ShorePoint[]){
  let d=1e9,inside=false
  for(let i=0,j=bank.length-1;i<bank.length;j=i++){
    const [a,b]=bank[j],[u,v]=bank[i]
    if((b>z)!==(v>z)&&x<a+(u-a)*(z-b)/(v-b))inside=!inside
    d=Math.min(d,segment(x,z,a,b,u,v))
  }
  return (inside?-1:1)*Math.sqrt(d)
}
function yard(x:number,z:number){
  const apron=Math.hypot((x-1664)*.97,(z-576)*.85)-13.5
  return Math.min(apron,Math.sqrt(segment(x,z,1640,603,1659,580))-3.98,
    Math.sqrt(segment(x,z,1667,578,1709,598))-4.25)
}
function site(x:number,z:number){
  const dx=x-beacon.x,dz=z-beacon.z
  const u=dx*Math.cos(beacon.yaw)-dz*Math.sin(beacon.yaw)
  const v=dx*Math.sin(beacon.yaw)+dz*Math.cos(beacon.yaw)
  return Math.min(Math.sqrt(dx*dx+dz*dz)-5.8,Math.max(Math.abs(u-5.3)-11.1,Math.abs(v-11.2)-8.6))
}
function shore(x:number,z:number){
  let d=Infinity
  for(const lake of basins)d=Math.min(d,bankDistance(x,z,lake.shore))
  return d
}
function clearing(x:number,z:number){
  return site(x,z)<4||yard(x,z)<3.86||shore(x,z)<4.5||
    x<1710&&z<605&&Math.hypot(x-1670,z-568)<39||
    // Restore the open heath visible below Hammeren Fyr. Keep a window down
    // the opposite slope so racers on Fyrvej see the lakes between the pines.
    segment(x,z,1794,522,1696,561)<13**2||
    segment(x,z,1764,556,1741,635)<19**2||segment(x,z,1727,589,1712,618)<16**2
}
function fillet(a:number,b:number,r:number){
  return Math.min(a,b)-.25*r*Math.max(0,1-Math.abs(a-b)/r)**2
}
function shape(island:Island){
  const {cover,shade,elevation,road,dirt}=island
  for(const {water,shore} of basins){
    const xs=shore.map(p=>p[0]),zs=shore.map(p=>p[1])
    island.lakes.push({x0:Math.min(...xs)-2,z0:Math.min(...zs)-2,x1:Math.max(...xs)+2,z1:Math.max(...zs)+2,water,
      contains:(x,z)=>bankDistance(x,z,shore)<=0})
  }
  for(let z=510;z<752;z+=2)for(let x=1610;x<1868;x+=2){
    const k=island.cell(x,z),off=Math.min(road[k],dirt[k])*.0625
    if(off<1.6)continue
    let y=elevation[k]*.005
    const platform=site(x,z),lot=yard(x,z)
    const blend=ease((off-1.6)/5.8)
    if(platform<17||lot<13){
      // A sloping gravel turnout returns to the asphalt on both sides.
      // Cut into the brow so the tower is visible through the last bend.
      const west=39.34+.099*(x-1640)+.017*(604-z)+1.86*ease((598.7-.237*(x-1640)-z)/14.23)
      const east=42.04-.043*(x-1709)+.009*(598-z)
      const grade=fillet(fillet(43.86-.069*(z-575)+.009*(x-1665),west,1.15),east,.9)
      const path=Math.sqrt(segment(x,z,1667,578,1709,598))
      const weightPlatform=ease((3.58-platform)/3.35)*ease((path-3.52)/1.4)
      const level=mix(grade,beacon.y,weightPlatform)
      const weight=ease(Math.max((17-platform)/15.7,(13-lot)/11.3))*blend
      y=mix(y,level,weight)
      if(weight>.56)cover[k]=platform<.3?5:1
      if(road[k]>22&&lot<6.65)dirt[k]=Math.min(dirt[k],clamp(Math.round(16*lot),-127,127))
      if(cover[k]!==0&&platform<.5)dirt[k]=Math.min(dirt[k],-12)
    }
    for(const lake of basins){
      const d=bankDistance(x,z,lake.shore)
      const edge=lake.quarry?5.5:9.1
      if(d>edge)continue
      const bed=lake.water+.22+Math.max(-5.1,d*(lake.quarry?.97:.47))
      y=mix(y,bed,ease((edge-d)/(edge-1.6))*blend)
      if(d<1.7)cover[k]=d<0?0:lake.quarry?5:1
    }
    if(clearing(x,z))shade[k]=0
    elevation[k]=Math.round(200*y)
  }
}
function tooSteep(island:Island,x:number,z:number){
  return Math.hypot(island.height(x-1,z)-island.height(x+1,z),
    island.height(x,z-1)-island.height(x,z+1))>1.65
}
function clear(island:Island,solid:Obstacles,towns:Towns,flora:Flora,geology:Stratum[]){
  const removed=new Set(towns.plots.filter(p=>near(p.x,p.z)&&(
    site(p.x,p.z)<17||yard(p.x,p.z)<18||shore(p.x,p.z)<15)))
  const sites=new Set([...removed].map(p=>p.x+','+p.z))
  towns.plots=towns.plots.filter(p=>!removed.has(p))
  towns.placements=towns.placements.filter(p=>!sites.has(p.x+','+p.z))
  for(const cell of flora.values()){
    if(cell.x<1490||cell.x>1980||cell.z<400||cell.z>840)continue
    cell.items=cell.items.filter(p=>{
      if(!near(p.x,p.z))return true
      if(clearing(p.x,p.z)||tooSteep(island,p.x,p.z))return false
      p.y=island.height(p.x,p.z)-.06
      return true
    })
  }
  for(let i=geology.length-1;i>=0;i--){
    const p=geology[i]
    if(near(p.x,p.z)&&(clearing(p.x,p.z)||shore(p.x,p.z)<12||site(p.x,p.z)<19||yard(p.x,p.z)<15))geology.splice(i,1)
  }
  const done=new Set<number>()
  for(const [key,items] of solid.bins){
    const x=(key%1024)*32,z=(key>>10)*32
    if(x<1460||x>1980||z<380||z>855)continue
    const left=items.filter(o=>{
      if(!near(o.x,o.z))return true
      if(o.kind==='building')return !sites.has(o.x+','+o.z)
      if(o.kind==='rock'&&(shore(o.x,o.z)<12||site(o.x,o.z)<19||yard(o.x,o.z)<15))return false
      if(o.kind!=='tree')return true
      if(clearing(o.x,o.z)||tooSteep(island,o.x,o.z))return false
      if(!done.has(o.id)){
        const bottom=island.height(o.x,o.z)-.45
        o.top+=bottom-o.y;o.y=bottom
        done.add(o.id)
      }
      return true
    })
    if(left.length)solid.bins.set(key,left)
    else solid.bins.delete(key)
  }
}
export function yardPosition(u:number,v:number){
  const c=Math.cos(beacon.yaw),s=Math.sin(beacon.yaw)
  return {x:beacon.x+c*u+s*v,z:beacon.z+c*v-s*u}
}
export const cottages=[
  {u:0,v:11.2,w:9.6,d:13.6,h:4.7},
  {u:11.68,v:12.15,w:8.4,d:12.2,h:3.26}
]
export function makeNorth(island:Island,net:Network,towns:Towns,solid:Obstacles,flora:Flora,geology:Stratum[]){
  shape(island)
  clear(island,solid,towns,flora,geology)
  const {x,y,z,yaw}=beacon
  solid.add('building',x,y-.55,z,8.52,0,0,22.64)
  for(const {u,v,w,d,h} of cottages){
    const p=yardPosition(u,v)
    solid.add('building',p.x,y-.65,p.z,w,d,yaw,h+3.1)
    for(const dir of [-1,1])for(let f=-.45;f<.5;f+=.225){
      const edge=yardPosition(u+dir*w*.5,v+d*f)
      island.occlude(edge.x,edge.z,4.76,.64)
    }
  }
  island.occlude(x,z,9.3,.76)
  // Low weathered granite and juniper leave a clear skyline on the brow.
  const rng=random(187226)
  for(let i=0;i<800;i++){
    const x=1614+rng()*247,z=520+rng()*209
    const y=island.height(x,z)
    if(island.shoulder(x,z)<2.65||site(x,z)<2||yard(x,z)<.94||solid.at(x,z,1.8))continue
    const shoreDist=shore(x,z)
    if(shoreDist<.5||y<4.2||tooSteep(island,x,z)||['town','sand'].includes(island.land(x,z)))continue
    const plate=rng()>.67,scale=.35+rng()**2*(plate?1.86:1.04)
    if(plate){
      const h=scale*(.24+.52*rng())
      geology.push({index:2+Math.floor(rng()*4),x,y:y-.22*h,z,
        w:scale,h,d:scale*(.63+rng()*.52),tint:rng()<.44?0xece2c9:0xe9e9ee,yaw:TAU*rng()})
      if(h>.77)solid.add('rock',x,y-.55,z,scale*1.03,0,0,h*.88+.55)
    }else{
      const k=(x>>6)+(z>>6)*128
      let cell=flora.get(k)
      if(!cell){
        cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
        flora.set(k,cell)
      }
      cell.items.push({index:7+(rng()*3|0),x,y:y-.03,z,yaw:rng()*TAU,scale,warmth:rng()})
    }
    island.occlude(x,z,scale*2.7,.58)
  }
  // A belt of birch, juniper and pines wraps the lake, broken by the
  // exposed quarry cuts and a few sight lines from the upper and lower roads.
  for(let n=0;n<3640;n++){
    const x=1592+290*rng(),z=533+227*rng()
    if(island.shoulder(x,z)<4.39||site(x,z)<22||yard(x,z)<17)continue
    const bank=bankDistance(x,z,basins[0].shore)
    const quarry=bankDistance(x,z,basins[1].shore)
    const y=island.height(x,z)
    if(bank<1.6||quarry<2.1||y<8.23||island.waterline(x,z)>0||island.land(x,z)==='town')continue
    const grove=Math.sin(x*.076+z*.149)+Math.sin(z*.276-x*.102)+Math.cos(x*.251-z*.227)
    if(bank>35+grove*6&&quarry>13+grove*4)continue
    if(bank>9&&quarry<12&&z<679)continue
    const shoulder=segment(x,z,1793,745,1759,676)<18**2||segment(x,z,1839,671,1781,648)<19**2||segment(x,z,1738,597,1767,652)<15**2
    const dx=island.height(x+1,z)-island.height(x-1,z),dz=island.height(x,z+1)-island.height(x,z-1)
    const slope=dx*dx+dz*dz
    if(slope>8.6)continue
    const tree=!shoulder&&slope<4.4&&(grove>-.12||rng()<.085)&&rng()<.47
    if(solid.at(x,z,tree?2.45:.73))continue
    const k=(x>>6)+(z>>6)*128
    let cell=flora.get(k)
    if(!cell){
      cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
      flora.set(k,cell)
    }
    const scale=tree?.45+rng()*.52:(.55+rng()**2*1.52)*(shoulder?.67:1.04)
    const index=tree?(rng()<.24?4:0)+Math.floor(rng()*3):7+Math.floor(rng()*3)
    cell.items.push({index,x,y:y-.09,z,yaw:rng()*TAU,scale,warmth:rng()})
    if(tree)solid.add('tree',x,y-.45,z,scale*.47+.097,0,0,scale*7.9)
    island.occlude(x,z,scale*(tree?4.7:2.5),tree?.69:.51)
  }
  return {island,flora,net}
}
export type North=ReturnType<typeof makeNorth>
