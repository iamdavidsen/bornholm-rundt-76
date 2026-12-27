import {clamp,mix,random} from '../math'
import {fieldClearings} from './clearings'
import type {Flora} from './flora'
import type {Stratum} from './geology'
import type {Network} from './network'
import type {Obstacles} from './obstacles'
import {DEPTH,PITCH,STRIDE,WIDTH,type Island} from './terrain'

/** Rønne's commercial basins, Gudhjem, Svaneke's two anchorages,
 * Hammeren's lake district, the runway and the southern sand coast
 * each have their own shoreline or protected apron. */
function protectedSite(x:number,z:number){
  return z>=7090||x<2500&&z>6270||
    x<755&&z>=5440&&z<5940||
    x>4930&&x<5150&&z>2485&&z<2775||
    x>7700&&x<7873&&z>4565&&z<4750||
    x>7860&&z>4911&&z<5090||
    x>1520&&x<1915&&z>451&&z<791
}

const step=[1,-1,STRIDE,-STRIDE]
const taps=[1,4,6,4,1]
type Lip={k:number,water:number,x:number,z:number}

/** The measured coast is only a spatial index. Pick the actual granite
 * edge from the island's 2 m heightfield, including projecting ledges. */
function rim(island:Island,net:Network){
  const blocks=new Set<number>()
  const size=16,span=size*PITCH
  const {cover,elevation:h}=island
  for(let i=1;i<net.coast.length;i++){
    const a=net.coast[i-1],b=net.coast[i]
    const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/23))
    for(let j=0;j<n;j++){
      const tx=Math.floor(mix(a.x,b.x,j/n)/span),tz=Math.floor(mix(a.z,b.z,j/n)/span)
      for(let x=tx-1;x<=tx+1;x++)for(let z=tz-1;z<=tz+1;z++){
        if(x>0&&z>0&&x<WIDTH/span-1&&z<DEPTH/span-1)blocks.add((x+z*STRIDE)*size)
      }
    }
  }
  const lips:Lip[]=[]
  for(const block of blocks)for(let j=0;j<size;j++){
    const start=block+j*STRIDE
    for(let k=start;k<start+size;k++){
      if(cover[k]!==5||h[k]<137)continue
      let water=k
      for(const d of step)if(!cover[k+d]&&h[k+d]<Math.min(-53,h[water]))water=k+d
      if(water===k)continue
      const x=k%STRIDE*PITCH,z=Math.floor(k/STRIDE)*PITCH
      if(protectedSite(x,z))continue
      lips.push({k,water,x,z})
    }
  }
  return lips
}

/** Remove the clipped DEM step without changing the dry/wet classification.
 * A two-cell weighted filter runs only at exposed dry/water interfaces.
 * Locked samples keep existing stems and loose rocks exactly seated. */
export function shapeShore(island:Island,net:Network,solid:Obstacles,flora:Flora,geology:Stratum[]){
  const lips=rim(island,net)
  const {elevation:h,cover,road,dirt}=island
  const fringe=new Set<number>()
  const reserved=fieldClearings(net)
  const roots=new Set<number>()
  const protect=(x:number,z:number)=>{
    const k=Math.floor(x/PITCH)+STRIDE*Math.floor(z/PITCH)
    roots.add(k);roots.add(k+1);roots.add(k+STRIDE);roots.add(k+STRIDE+1)
  }
  const near=new Set<number>()
  for(const {k,x,z} of lips){
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++)fringe.add(k+i+j*STRIDE)
    for(let j=-1;j<2;j++)for(let i=-1;i<2;i++)near.add((x>>6)+i+((z>>6)+j)*128)
  }
  for(const k of near){
    const cl=flora.get(k)
    if(cl)for(const p of cl.items)protect(p.x,p.z)
  }
  for(const p of geology)if(p.index>=2&&p.index<=5)protect(p.x,p.z)
  const edits:number[]=[]
  for(const k of fringe){
    if(roots.has(k)||road[k]<113||dirt[k]<113)continue
    const dry=cover[k]===5
    if(!dry&&cover[k]!==0)continue
    const x=k%STRIDE*PITCH,z=Math.floor(k/STRIDE)*PITCH
    if(protectedSite(x,z)||reserved(x,z)||solid.at(x,z,2.4,true)?.kind==='building')continue
    // Do not mix a dune, town pavement or the quarry wall into the lip.
    let mean=0,other=false,valid=true
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
      const g=k+i+j*STRIDE
      if(cover[g]===4||cover[g]===6||cover[g]===8)valid=false
      if((h[g]>0)!==dry)other=true
      mean+=Math.max(-302,h[g])*taps[i+2]*taps[j+2]
    }
    if(!valid||!other)continue
    const low=h[k],target=mix(low,mean/256,.92)
    const y=dry?Math.min(low,Math.max(31,low-188,target)):Math.max(low,Math.min(-19,low+364,target))
    if(Math.round(y)!==low)edits.push(k,Math.round(y))
  }
  for(let j=0;j<edits.length;j+=2)h[edits[j]]=edits[j+1]

  // Lay low, interlocking sea-polished scans along the new slope. The
  // meshes have open skirts. Their highest open vertex is kept below
  // mean water, and they stay off the upper driveable rock terrace.
  const occupied=new Map<number,{x:number,z:number}[]>()
  function place(x:number,z:number,spacing:number){
    const base=(x>>3)+(z>>3)*2048
    for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){
      const list=occupied.get(base+i+j*2048)
      if(list)for(const p of list)if((p.x-x)**2+(p.z-z)**2<spacing*spacing)return false
    }
    const list=occupied.get(base)
    if(list)list.push({x,z})
    else occupied.set(base,[{x,z}])
    return true
  }
  for(const {k,x,z,water} of lips){
    if(h[k]<91||h[water]>=0||reserved(x,z)||Math.min(road[k],dirt[k])<119)continue
    const rnd=random(k^761291)
    const f=h[k]/(h[k]-h[water])
    const axis=water-k
    const u=x+(axis===1?1:axis===-1?-1:0)*PITCH*f
    const v=z+(axis===STRIDE?1:axis===-STRIDE?-1:0)*PITCH*f
    let dx=0,dz=0
    for(let j=-2;j<=2;j++){
      dx+=taps[j+2]*(h[k+j*STRIDE-2]-h[k+j*STRIDE+2])
      dz+=taps[j+2]*(h[k+j-2*STRIDE]-h[k+j+2*STRIDE])
    }
    const len=Math.hypot(dx,dz)
    if(len<18)continue
    dx/=len;dz/=len
    const lead=.24+.57*rnd(),px=u+lead*dx,pz=v+lead*dz
    if(island.height(px,pz)>-.05||protectedSite(px,pz)||island.shoulder(px,pz)<7.46)continue
    const k0=island.cell(px,pz)
    let bare=true
    for(let j=-3;j<=3&&bare;j++)for(let i=-3;i<=3;i++){
      const c=cover[k0+i+j*STRIDE]
      if(c===4||c===6||c===8)bare=false
    }
    if(!bare||!place(px,pz,3.48+rnd()*1.96))continue
    const heading=Math.atan2(dx,dz)+.41*(rnd()-.5)
    const crest=clamp(.345+h[k]*.0046,.67,2.51)
    const high=crest*(.83+.34*rnd())
    geology.push({index:1,x:px,y:-.574*high-.065,z:pz,yaw:heading+(rnd()>.5?Math.PI:0),
      w:1.04+.43*rnd(),h:high,d:.88+.37*rnd(),tint:0xe6dfd6})
    island.occlude(px,pz,2.78+.58*high,.53)
    if(rnd()<.7){
      const offset=1.07+1.88*rnd(),along=5.28*(rnd()-.5)
      const ax=px+dx*offset+dz*along,az=pz+dz*offset-dx*along
      if(island.height(ax,az)>-.21||protectedSite(ax,az))continue
      const s=.76+.90*rnd(),rise=s*(.38+.26*rnd())
      geology.push({index:0,x:ax,y:-.211*rise-.072,z:az,yaw:heading+.83*(rnd()-.5),
        w:s,h:rise,d:s*(.58+.33*rnd()),tint:0xcac8c7})
    }
  }
}
