import {fieldClearings} from './clearings'
import type {Network} from './network'
import {Island,STRIDE} from './terrain'
import type {Obstacles} from './obstacles'
import {sample} from '../race/line'
import {ease,random,TAU} from '../math'
import {cuttings,section} from './cliffs'

export interface Stratum {
  sync?:()=>void
  motion?:import('./breakaway').BreakMotion
  index:number;x:number;y:number;z:number;yaw:number;w:number;h:number;d:number;tint:number
}
function bedrock(island:Island,x:number,z:number,y:number,r:number){
  const n=Math.ceil(r*.5)
  const u=Math.round(x*.5),v=Math.round(z*.5)
  for(let j=v-n;j<=v+n;j++)for(let i=u-n;i<=u+n;i++){
    const dx=i*2-x,dz=j*2-z,k=i+j*STRIDE
    const dist=Math.sqrt(dx*dx+dz*dz)
    if(dist>r)continue
    const off=Math.min(island.road[k],island.dirt[k])*.0625
    if(off<3.86||island.elevation[k]<-280)continue
    const w=ease((r-dist)/(r*.6))*ease((off-3.86)/4)
    if(island.elevation[k]<y*200)island.elevation[k]=Math.round(island.elevation[k]*(1-w)+200*y*w)
    if(w>.12)island.cover[k]=5
  }
}

/** The terrain envelope remains the same for all quality levels. The
 * continuous cut is rendered separately, never used as a road surface. */
export function makeGeology(island:Island,net:Network,solid:Obstacles){
  const rnd=random(73135)
  const reserved=fieldClearings(net)
  const strata:Stratum[]=[]
  const grays=[0xfff0da,0xe3e4ed,0xe0d4c6,0xf5ebd7,0xcac8c7,0xe1dfd7]
  function rock(index:number,x:number,y:number,z:number,yaw:number,w:number,h:number,d:number){
    strata.push({index,x,y,z,yaw,w,h,d,tint:grays[Math.floor(rnd()*grays.length)]})
  }
  // These four closed scans can be firmly embedded even on broken ground.
  // Widths refer to the real scan extents, not a nominal unit cube.
  const radius=[1.04,1.93,1.34,1.04]
  function fragment(x:number,z:number,size:number,chip=false){
    if(island.shoulder(x,z)<(chip?1.31:1.9)+size||solid.at(x,z,size*.5)||reserved(x,z))return
    const ground=island.height(x,z)
    if(ground<-.27)return
    const i=Math.floor(rnd()*4)
    const w=size/radius[i],h=size*(chip ? .42+rnd()*.43 : .69+rnd()*.59)
    const y=ground-(i===0||i===3 ? .24 : .12)*h
    rock(i+2,x,y,z,rnd()*TAU,w,h,w*(.69+rnd()*.31))
    island.occlude(x,z,size*1.93+.37,.64)
    if(size>.79&&h>.69)solid.add('rock',x,ground-.39,z,size*1.28,0,0,h*.78+.39)
  }
  const cuts=cuttings(net)
  for(const {line,start,end,side,rise} of cuts){
    for(let s=start-12;s<end+17;s+=6){
      const road=sample(line,s),top=sample(line,s,side*(road.width*.5+22))
      const weight=.78+.23*Math.sin(s*.088)+.19*Math.sin(s*.023)
      const h=island.height(road.x,road.z)+rise*(.84+.3*weight)
      bedrock(island,top.x,top.z,h,17.4)
    }
  }
  for(const cut of cuts){
    // Short tangential contacts follow the same toe as the film shell.
    // The full road shoulder remains clear even on a concave bend.
    for(let s=cut.start-12;s<cut.end+17;s+=3.8){
      const p=section(cut,s)
      const x=p.x+p.dx*(p.foot+1.35),z=p.z+p.dz*(p.foot+1.35)
      if(island.shoulder(x,z)<6.13)continue
      const y=island.height(p.x,p.z)
      const crown=island.height(p.x+p.dx*13,p.z+p.dz*13)
      if(crown-y<2.8)continue
      solid.add('rock',x,y-1.6,z,4.35,3.54,Math.PI*.5-p.angle,crown-y+2.6)
      island.occlude(x-p.dx*1.79,z-p.dz*1.79,4.31,.66)
    }
    // Chipped stone accumulates in narrow fans at the foot of the cut.
    for(let s=cut.start-7;s<cut.end+10;s+=5.8+rnd()*14.1){
      const spread=1.1+2.7*rnd(),count=6+Math.floor(rnd()*17)
      for(let j=0;j<count;j++){
        const p=section(cut,s+(rnd()+rnd()-1)*spread)
        const size=.083+.84*rnd()**2.5
        const reach=p.foot-1.05-rnd()**2*2.15
        fragment(p.x+p.dx*reach,p.z+p.dz*reach,size,true)
      }
    }
  }
  // Low water-polished shelves form irregular runs. Open scan boundaries
  // are always under the Baltic, never presented as freestanding solids.
  for(let k=1;k<net.coast.length;k++){
    const a=net.coast[k-1],b=net.coast[k]
    const len=Math.hypot(b.x-a.x,b.z-a.z)
    if(a.z>7380||a.x<1000&&a.z>3080&&a.z<6200)continue
    const yaw=Math.atan2(a.z-b.z,b.x-a.x)
    for(let m=rnd()*7;m<len;m+=4.5+rnd()*10.8){
      const t=m/len
      const x=a.x+(b.x-a.x)*t+(rnd()-.5)*17,z=a.z+(b.z-a.z)*t+(rnd()-.5)*17
      const y=island.height(x,z)
      if(y>0){
        if(y<3.1)fragment(x,z,.51+rnd()*1.68)
        continue
      }
      const roll=rnd()
      const index=roll<.43?0:roll<.92?1:6
      const radius=index===6?17.9:index===1?5.03:2.55
      const w=index===6 ? .47+.46*rnd() : .72+rnd()*1.33
      const h=index===6?1.72+rnd()*1.63:w*(.79+.41*rnd())
      const bound=w*radius
      if(solid.at(x,z,bound*.52))continue
      if(bound+1.7>7.93){
        const snap=net.nearest(x,z)
        if(snap.distance<bound+snap.road.width*.5+1.7)continue
      }else if(island.shoulder(x,z)<bound+1.7)continue
      rock(index,x,-h*(index===6 ? 1.27 : index===1 ? .59 : .22),z,
        yaw+(index===6?Math.PI*.5:0)+(rnd()-.5)*1.43,w,h,w*(.58+rnd()*.37))
      island.occlude(x,z,Math.min(7,bound*.74),.48)
    }
  }
  for(const road of net.roads){
    if(road.kind==='street')continue
    for(let s=10+rnd()*28;s<road.length-9;s+=21+rnd()*58){
      const sign=rnd()<.5?1:-1
      const p=sample(road.line,s,sign*(road.width*.5+2+rnd()*14))
      const ground=island.land(p.x,p.z)
      if(ground==='town'||ground==='water'||ground==='sand')continue
      const strong=ground==='rock'||ground==='quarry'
      if(!strong&&rnd()>.53)continue
      const size=strong ? .92+rnd()*1.19 : .41+rnd()*.77
      for(let i=0;i<4;i++){
        const x=p.x+(rnd()-.5)*6,z=p.z+(rnd()-.5)*6
        fragment(x,z,size*(i===0?1:.21+rnd()*.57))
      }
    }
  }
  return strata
}
