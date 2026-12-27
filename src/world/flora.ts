import {fieldClearings} from './clearings'
import type {Island} from './terrain'
import type {Network} from './network'
import type {Obstacles} from './obstacles'
import {random,TAU} from '../math'
import {sample} from '../race/line'

export interface Plant {
  motion?:import('./breakaway').BreakMotion
  index:number;x:number;y:number;z:number;yaw:number;scale:number;warmth:number
}
export interface Copse {x:number;y:number;z:number;items:Plant[]}
export type Flora=Map<number,Copse>
export function makeFlora(island:Island,net:Network,solid:Obstacles){
  const cells:Flora=new Map()
  const rnd=random(1812)
  const reserved=fieldClearings(net)
  function plant(index:number,x:number,z:number,scale:number){
    const y=island.height(x,z)
    if(y<1.01)return
    const bush=index>=7
    if(island.land(x,z)==='town'&&island.shoulder(x,z)<5.35)return
    if(island.shoulder(x,z)<(bush?1.86:3.26)||solid.at(x,z,bush?.93:2.55))return
    // Consume both draws even for a rejected plant to keep nearby groups stable.
    const yaw=rnd()*TAU,warmth=rnd()
    // Consume the same two variation draws above even for the shoreline
    // to preserve woodland and collision layout in the rest of the world.
    if(reserved(x,z)||island.cover[island.cell(x,z)]===4)return
    const key=(x>>6)+(z>>6)*128
    let cell=cells.get(key)
    if(!cell){
      cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
      cells.set(key,cell)
    }
    const p={index,x,y:y-.06,z,yaw,scale,warmth}
    cell.items.push(p)
    if(bush)island.occlude(x,z,scale*2.35,.55)
    else {
      solid.add('tree',x,y-.45,z,.5*scale+.085,0,0,scale*7.9)
      island.occlude(x,z,scale*(index<4?5.9:4.7),.76)
    }
  }
  function tree(x:number,z:number,scale=1){
    const pine=(z>8080 || (x<1850&&z>3450&&z<5200) || (x>2860&&x<5880&&z>4650&&z<6260))
    const conifer=pine? .81:.24+.23*Math.sin(x*.013+z*.007)
    plant(rnd()<conifer?4+(rnd()*3|0):rnd()*4|0,x,z,scale)
  }
  function bush(x:number,z:number,scale=1){plant(7+(rnd()*3|0),x,z,scale)}
  // Forest cover is taken from the satellite land mask. Stagger the cells under
  // the canopy so every tree has a physical trunk with gaps for cross-country lines.
  for(let j=0;j<144;j++)for(let i=0;i<128;i++){
    const x0=i*64,z0=j*64
    if(island.height(x0+32,z0+32)<-4.95&&island.height(x0,z0)<-4.95)continue
    for(let b=0;b<8;b++)for(let a=0;a<8;a++){
      const x=x0+(a+.11+rnd()*.78)*8,z=z0+(b+.11+rnd()*.78)*8
      const type=island.cover[island.cell(x,z)]
      const q=rnd()
      if(type===3){
        if(q<.94)tree(x,z,.77+rnd()*.48)
        else bush(x,z,.82+rnd()*.48)
        if(rnd()<.42)bush(x+2+rnd()*3,z-3+rnd()*.9,.57+rnd()*.65)
      }
      else if(type===6&&q<.16)tree(x,z,.59+rnd()*.4)
      else if(type===1&&q<.11){
        if(q<.066)bush(x,z,.6+rnd()*1.08)
        else tree(x,z,.7+rnd()*.42)
      }
      else if(type===4&&q<.05)bush(x,z,.23+rnd()*.46)
      else if(type===5&&q<.094)bush(x,z,.32+rnd()*.51)
      else if([2,7,9].includes(type)&&q<.0085)tree(x,z,.75+rnd()*.37)
    }
  }
  // Fragmentary hedges, shelter belts and avenue trees, with frequent off-road openings.
  for(const road of net.roads)for(const side of [-1,1]){
    for(let s=25+rnd()*91;s<road.length-28;s+=47+rnd()*136){
      const offset=side*(road.width*.5+3.55+rnd()*5.2)
      const p=sample(road.line,s,offset)
      const type=island.land(p.x,p.z)
      const hedge=rnd()<.65
      const gap=hedge?2.36:10+rnd()*12
      if(['town','sand','rock'].includes(type)||solid.at(p.x,p.z,1.6))continue
      const len=Math.min(road.length-12-s,17+rnd()*74)
      for(let d=0;d<len;d+=gap){
        const q=sample(road.line,s+d,offset+rnd()*1.2-.6)
        if(hedge&&rnd()<.92)bush(q.x,q.z,.38+rnd()*.5)
        else tree(q.x,q.z,.63+rnd()*.47)
      }
    }
  }
  // Selected groups frame the lighthouse, the round church and the mill approach.
  for(const [x,z,r] of [[7895,4863,1],[7918,4860,1.04],[7915,4927,.73],[7865,5031,.85],
    [7906,4979,.75],[7895,5035,.7],[4880,3752,1.1],[4872,3749,1.25],[4893,3742,1.09],
    [4917,3788,1.14],[4917,3796,1],[7745,5679,.97],[7746,5667,1.18],[7783,5734,.92]]){
    tree(x,z,r)
  }
  return cells
}
