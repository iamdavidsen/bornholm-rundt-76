import {architectureSize,type ArchitectureName} from '../render/architecture'
import {clamp,ease,mix,random,type XZ,type XYZ} from '../math'
import type {FurnitureKind} from './furniture'
import type {Network} from './network'
import type {Obstacles} from './obstacles'
import type {Flora} from './flora'
import type {Stratum} from './geology'
import type {Towns} from './towns'
import {fieldClearings} from './clearings'
import {enclose} from './enclosures'
import {PITCH,STRIDE,type Island} from './terrain'
import plans from './heritagePlans.json'

type Local=[u:number,v:number]
type Rect=[number,number,number,number]
type Drive=[width:number,...Local[]]
export interface HeritageSite extends XYZ {
  name:keyof typeof plans
  yaw:number
  pad:Rect
  clear:Rect
  lanes:Drive[]
}
export interface StreetPiece extends XZ {kind:FurnitureKind;yaw:number}
export interface Hearth extends XYZ {rate:number}
export interface Heritage {
  furniture:StreetPiece[]
  chimneys:Hearth[]
  lanes:XZ[][]
}

/** One real metre per building metre on the compressed island. Origins are
 * within a few car lengths of the projected landmarks. +u runs along the
 * long axis of a shed or the nave. +v points out across its south front. */
export const heritageSites:HeritageSite[]=[
  {name:'vandtaarn',x:7615,z:4676,y:13.97,yaw:.074,
    pad:[-17,-17,20,12],clear:[-39,-47,43,21],
    lanes:[
      [5.4,[-16,-50],[-14,-35],[-13,-22],[-7,-15],[-5,-7],[-5,1],[-3,9],[7,15],[19,12],[23,4],[20,-8],[15,-21],[17,-42]],
      [4.1,[15,-21],[13,-16],[9,-11],[5,-4],[4,2],[7,15]]
    ]},
  {name:'hasle',x:796,z:3534,y:5.94,yaw:.179,
    pad:[-26,-34,20,31],clear:[-38,-43,40,43],
    lanes:[
      [5.4,[38,-36],[25,-35],[15,-34],[-10,-35],[-15,-33],[-18,-29],[-19.6,-22],[-19.9,-12],[-22.3,1],[-23,27],[-17,34],[-8,36],[16,36],[27,33],[41,32]],
      [7.6,[23,-35],[25,-23],[25,15],[24,27],[20,35]],
      [5.8,[-19.9,-11],[-9,-12],[4,-12],[21,-11],[26,-10],[37,-10]],
      [5.6,[-23,10],[-13,9.332],[0,11],[16,11],[25,12],[38,13]]
    ]},
  {name:'nyker',x:1818,z:4653,y:34.79,yaw:-.178,
    pad:[-21,-24,25,20],clear:[-32,-27,34,32],
    lanes:[
      [7.4,[-30,32],[-27,28],[-20,25],[-10,24],[14,24],[25,25],[30,29],[33,34]]
    ]},
  {name:'aakirke',x:4213,z:6595,y:55.08,yaw:-.091,
    pad:[-48,-19,70,43],clear:[-49,-42,72,44],
    lanes:[
      [6.1,[-35,-45],[-34,-19],[-34,11],[-32,22],[-27,27],[-15,28],[10,28],[21,28],[27,26.8],[29.49,22.94],[29.11,12],[31,2],[39,-6],[43,-17],[42,-35]],
      [7.6,[-34,-21],[-25,-24],[8,-24],[27,-24],[43,-21]]
    ]}
]

export function heritagePoint(p:HeritageSite,u:number,v:number){
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
  return {x:p.x+c*u+s*v,z:p.z-s*u+c*v}
}
function edge([l,b,r,t]:Rect,u:number,v:number){
  return Math.max(l-u,u-r,b-v,v-t)
}
function pathDistance(line:Drive,u:number,v:number){
  let best=Infinity
  const w=line[0]
  for(let i=2;i<line.length;i++){
    const [a,b]=line[i-1] as Local,[x,z]=line[i] as Local
    const dx=x-a,dz=z-b,t=clamp(((u-a)*dx+(v-b)*dz)/(dx*dx+dz*dz),0,1)
    best=Math.min(best,(u-a-dx*t)**2+(v-b-dz*t)**2)
  }
  return Math.sqrt(best)-w*.5
}

/** Clear only the stock houses and plants on these plots, preserving the
 * seeded island elsewhere. Prune their colliders from every spatial bin. */
function clear(p:HeritageSite,towns:Towns,solid:Obstacles,flora:Flora,rocks:Stratum[]){
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
  function local(q:XZ,pad=0){
    const dx=q.x-p.x,dz=q.z-p.z
    if(Math.abs(dx)>91+pad||Math.abs(dz)>66+pad)return false
    return edge(p.clear,c*dx-s*dz,s*dx+c*dz)<pad
  }
  const key=(a:XZ)=>a.x+','+a.z
  const gone=new Set(towns.plots.filter(a=>local(a,Math.hypot(a.width,a.depth)*.48)).map(key))
  const keep=(q:XZ)=>Math.abs(q.x-p.x)>103||Math.abs(q.z-p.z)>76||!gone.has(key(q))
  towns.plots=towns.plots.filter(keep)
  towns.placements=towns.placements.filter(keep)
  for(const a of flora.values()){
    if(Math.abs(a.x-p.x)>126||Math.abs(a.z-p.z)>98)continue
    a.items=a.items.filter(q=>!local(q,4.75))
  }
  let n=0
  for(const r of rocks)if(!local(r,3))rocks[n++]=r
  rocks.length=n
  for(let i=(p.x-135)>>5;i<=(p.x+135)>>5;i++)for(let j=(p.z-105)>>5;j<=(p.z+105)>>5;j++){
    const k=i+j*1024,list=solid.bins.get(k)
    if(!list)continue
    const retained=list.filter(o=>o.kind==='building'?keep(o):o.kind==='tree'?!local(o,4.75):o.kind!=='rock'||!local(o,3))
    if(!retained.length)solid.bins.delete(k)
    else if(list.length!==retained.length)solid.bins.set(k,retained)
  }
}

function grade(p:HeritageSite,island:Island,reserved:(x:number,z:number)=>boolean){
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
  const {road,dirt,elevation,cover,shade}=island
  const transition:number[]=[]
  for(let i=Math.floor((p.x-94)/PITCH);i<=(p.x+94)/PITCH;i++){
    for(let j=Math.floor((p.z-69)/PITCH);j<=(p.z+69)/PITCH;j++){
      const k=i+j*STRIDE,x=i*PITCH,z=j*PITCH
      const u=c*(x-p.x)-s*(z-p.z),v=s*(x-p.x)+c*(z-p.z)
      const boundary=edge(p.clear,u,v)
      if(boundary>4.5||reserved(x,z)||elevation[k]<196)continue
      const fromRoad=Math.min(road[k],dirt[k])*.0625
      let dist=edge(p.pad,u,v)
      if(p.name==='aakirke')dist=Math.min(dist,edge([-48,-31,-40,-10],u,v))
      if(p.name==='hasle')dist=Math.max(dist,772.22-x)
      // Grade a small contiguous plinth and feather its edge. The whole
      // paved route and its first verge keep the survey height and camber.
      if(fromRoad>1.5){
        const weight=ease((14.5-dist)/13.2)*ease((fromRoad-1.5)/4.3)*ease((4.5-boundary)/4)
        const level=p.name==='aakirke'?p.y-1.024*ease((-u-29)/11)*ease((32-v)/11):p.y
        elevation[k]=Math.round(mix(elevation[k],level*200,weight))
        if(dist>.45&&boundary<3)transition.push(k)
        if(boundary<1){
          shade[k]=0
          let lawn=1
          if(p.name==='aakirke')lawn=u<25.5&&u>-26.3&&v>-16.4&&v<20.8||u<25&&v>41||v>32&&u>30?1:6
          if(p.name==='hasle'&&x<770+Math.sin(z*.613))lawn=5
          if(p.name==='nyker'&&Math.abs(v-24)<4.4&&u>-22&&u<23)lawn=6
          if(p.name==='vandtaarn'&&(dist>6.8||u>18)&&cover[k]===2)lawn=2
          cover[k]=lawn
        }
      }
      if(road[k]<=0)continue
      let nearest=Infinity
      for(const lane of p.lanes)nearest=Math.min(nearest,pathDistance(lane,u,v))
      // Pale churchyard paths and the apron of the curing sheds. Torvet
      // keeps stone paving where the approach spills onto the square.
      if(p.name==='aakirke'){
        nearest=Infinity
        if(cover[k]===1){
          nearest=Math.min(nearest,Math.max(Math.abs(v)-1.4,Math.abs(u)-25),
            Math.max(Math.abs(u+4.1)-1.32,-v,v-20))
        }
      }else if(p.name==='nyker'){
        nearest=Math.min(nearest,Math.abs(Math.hypot(u,v)-9.41)-1.148,
          Math.max(Math.abs(u+3.4)-1.48,1-v,v-23))
      }else if(p.name==='hasle'){
        for(const z of [-22.67,0,21.88])nearest=Math.min(nearest,
          Math.max(Math.abs(v-z)-5.381,Math.abs(u-4.9)-13.8))
      }
      if(nearest<7.9)dirt[k]=Math.min(dirt[k],clamp(Math.round(nearest*16),-127,127))
    }
  }
  // Old house foundations can form a stair at the edge of a new yard.
  // Relax only the collar between the plinth and the protected verge.
  for(let n=0;n<40;n++)for(const k of transition){
    elevation[k]=Math.round((elevation[k-1]+elevation[k+1]+elevation[k-STRIDE]+elevation[k+STRIDE])*.25)
  }
}

export function makeHeritage(island:Island,net:Network,towns:Towns,solid:Obstacles,flora:Flora,geology:Stratum[]):Heritage{
  const area:Heritage={furniture:[],chimneys:[],lanes:[]}
  const reserved=fieldClearings(net)
  for(const p of heritageSites){
    clear(p,towns,solid,flora,geology)
    grade(p,island,reserved)
    // Inside faces of the perimeter walls in the local plan. Both
    // church gates are fixed, including their narrow ironwork collider.
    if(p.name==='nyker')enclose(solid,p,[-19.81,-22.54,23.41,17.4])
    if(p.name==='aakirke')enclose(solid,p,[-26.48,-16.24,25.54,20.79])
    const world=(u:number,v:number)=>heritagePoint(p,u,v)
    const plan=plans[p.name]
    const rng=random(p.x*5087+p.z)
    for(const lane of p.lanes)area.lanes.push((lane.slice(1) as Local[]).map(([u,v])=>world(u,v)))
    towns.placements.push({name:p.name,x:p.x,y:p.y,z:p.z,yaw:p.yaw})
    function wall(name:ArchitectureName,u:number,v:number,a:number,y:number,w:number,d:number,h:number){
      const o=world(u,v),yaw=a+p.yaw
      solid.add(h<3?'wall':'building',o.x,y-.32,o.z,w,d,yaw,h+.32)
      // Reflect the individual masses of each ensemble. A single enclosing
      // plot in the car's reflection would turn the market into a white box.
      if(h>=3&&w>2)towns.plots.push({...o,y,yaw,name,scale:h/architectureSize[name][2],
        width:w,depth:d||w,street:false})
      const c=Math.cos(yaw),s=Math.sin(yaw)
      const dx=(Math.abs(w*c)+Math.abs((d||w)*s))*.5+3,dz=(Math.abs(w*s)+Math.abs((d||w)*c))*.5+3
      for(let i=Math.ceil((o.x-dx)/PITCH);i<=(o.x+dx)/PITCH;i++)for(let j=Math.ceil((o.z-dz)/PITCH);j<=(o.z+dz)/PITCH;j++){
        const x=i*PITCH-o.x,z=j*PITCH-o.z,k=i+j*STRIDE
        const r=d?Math.max(Math.abs(x*c-z*s)-w*.5,Math.abs(x*s+z*c)-d*.5):Math.hypot(x,z)-w*.5
        island.shade[k]=Math.max(island.shade[k],Math.round((h>2?158:103)*ease((2.44-r)/3.17)))
      }
    }
    for(const [u,v,a,y,w,d,h] of plan.walls)wall(p.name,u,v,a,p.y+y,w,d,h)
    for(const [name,u,v,a,y,scale] of plan.props as [ArchitectureName,number,number,number,number,number][]){
      const o=world(u,v),[w,d,h]=architectureSize[name],base=island.height(o.x,o.z)+y
      towns.placements.push({...o,y:base,yaw:p.yaw+a,name,scale})
      wall(name,u,v,a,base,w*scale,d*scale,h*scale)
    }
    for(const [u,v,,y,rate] of plan.smoke)area.chimneys.push({...world(u,v),y:p.y+y,rate})
    for(const [kind,u,v,a] of plan.furniture as [FurnitureKind,number,number,number][]){
      area.furniture.push({...world(u,v),kind,yaw:a+p.yaw})
    }
    for(const [index,u,v,scale] of plan.trees){
      const {x,z}=world(u,v),y=island.height(x,z)
      if(reserved(x,z)||y<1||index<7&&solid.at(x,z,1.05))continue
      const key=(x>>6)+(z>>6)*128
      let patch=flora.get(key)
      if(!patch){
        patch={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
        flora.set(key,patch)
      }
      patch.items.push({x,z,y:y-.06,index,scale,warmth:rng(),yaw:rng()*6.283})
      if(index<7)solid.add('tree',x,y-.39,z,.51*scale+.07,0,0,scale*7.9)
      island.occlude(x,z,scale*(index<7?5.7:2.07),index<7?.76:.56)
    }
  }
  return area
}
