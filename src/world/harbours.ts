import {CatmullRomCurve3,Vector3} from 'three/webgpu'
import type {Network} from './network'
import {Island,STRIDE,PITCH} from './terrain'
import type {Obstacles} from './obstacles'
import type {Towns} from './towns'
import type {Flora} from './flora'
import type {Stratum} from './geology'
import {architectureSize as dimensions,type ArchitectureName,type ArchitecturePlacement,type Passage} from '../render/architecture'
import {clamp,ease,mix,type XZ} from '../math'

/** In these compressed harbours the moles follow the *character* of the
 * local Skråfoto and GeoDanmark plans. Building and vessel sizes stay in
 * vehicle metres so a car fits between the rails of the loading apron. */
export type BerthStyle='mole'|'wharf'|'jetty'|'berth'|'wall'
type Frame=XZ&{yaw:number}
export type Breakwater=Frame&{
  length:number; width:number
  y:number; style:BerthStyle; mark?:'red'|'green'
}
export type Port={
  tanks?:{x:number;y:number;z:number;r:number;h:number}[]
  passage?:Passage
  name:string
  works:Breakwater[]
  moored:ArchitecturePlacement[]
  boards:Board[]
  ashore:ArchitecturePlacement[]
}
export type Board=Frame&{width:number; y:number; label:'gate'|'nexo'|'gudhjem'|'svaneke'|'herring'|'fish'|'ferry'}
// The cutter comes in through the north-east entrance and turns in the
// long basin. Bake one-metre stations once. A common clock drives hull and
// wake, so entering from another road or seeking in replay needs no history.
function fishingRun():Passage{
  const path=new CatmullRomCurve3([
    [7700,6741],[7701,6721],[7709,6705],[7718,6709],[7720,6724],
    [7725,6740],[7741,6751],[7762,6750],[7797,6734],[7829,6723],
    [7850,6743],[7830,6760],[7799,6762],[7757,6762],[7721,6751]
  ].map(([x,z])=>new Vector3(x,0,z)),true)
  path.arcLengthDivisions=1536
  const n=Math.ceil(path.getLength()),points=path.getSpacedPoints(n)
  const speed=2.94,period=path.getLength()/speed
  const p={x:0,z:0,yaw:0}
  return {radius:104,period,speed,sample(t){
    const u=t/period,s=(u-Math.floor(u))*n
    const i=Math.min(n-1,Math.floor(s)),f=s-i
    const a=points[(i+n-1)%n],b=points[i],c=points[i+1],d=points[(i+2)%n]
    p.x=mix(b.x,c.x,f);p.z=mix(b.z,c.z,f)
    p.yaw=Math.atan2(mix(c.x-a.x,d.x-b.x,f),mix(c.z-a.z,d.z-b.z,f))
    return p
  }}
}
const PI=Math.PI
const along=(x:number,z:number,yaw:number,u:number,v:number)=>({
  x:x+Math.cos(yaw)*u+Math.sin(yaw)*v,z:z-Math.sin(yaw)*u+Math.cos(yaw)*v
})
export function dockPoint(span:Frame,u:number,v=0){
  return along(span.x,span.z,span.yaw,u,v)
}
function span(style:BerthStyle,x:number,z:number,bx:number,bz:number,y:number,width:number,mark?:'red'|'green'):Breakwater{
  return {x,z,length:Math.hypot(bx-x,bz-z),width,yaw:Math.atan2(z-bz,bx-x),y,style,mark}
}

/** Retain the original random stream for the rest of the island. Only
 * remove trees, masonry or stones whose footprints the new sites replace.
 * The matching colliders have to leave every spatial bin as well. */
function clearLand(towns:Towns,solid:Obstacles,flora?:Flora,geology?:Stratum[]){
  const west=(x:number,z:number)=>x>420&&x<721&&z>5510&&z<5900
  const north=(x:number,z:number)=>x>4972&&x<5140&&z>2540&&z<2754
  const east=(x:number,z:number)=>x>7750&&x<8045&&z>4600&&z<5100
  // Nexø's landward houses and the whole Torv remain. Only the dummy
  // block on the port side of Kystvejen gives way to the working quay.
  const quay=(x:number,z:number)=>z>=6636&&z<6873&&x>7657+(6771-z)*.126+.0007*Math.max(0,6771-z)**2
  const harbour=(x:number,z:number)=>x>=7650&&x<7820&&z>6609&&z<6905||quay(x,z)
  const churchyard=(x:number,z:number,pad:number)=>
    Math.abs(x-665)<25+pad&&Math.abs(z-5741)<22+pad||
    Math.abs(x-5003)<18+pad&&Math.abs(z-2724)<11+pad
  const strip=(p:XZ)=>{
    const {x,z}=p
    if(west(x,z))return churchyard(x,z,2)||x<605&&z<5798||x<655&&z<5686||x<685&&z>5806
    if(north(x,z))return churchyard(x,z,1)||z<2633+(x-5048)*.72&&z<2667||x>5020&&x<5064&&z<2670
    if(east(x,z))return (x>7910&&z>4878&&z<5000||x>7896&&z>=5000&&z<5063)
      ||x>7774&&x<7807&&z<4717
    return quay(x,z)||harbour(x,z)&&x>7695
  }
  const clipped=towns.plots.filter(p=>{
    if(!['house1','house2','house3','house4','house5','house6','inn','bakery','farm'].includes(p.name))return false
    return quay(p.x,p.z)||churchyard(p.x,p.z,Math.min(7,Math.max(p.width,p.depth)*.48))||
      p.x>5021&&p.x<5075&&p.z>=2620&&p.z<2667||
      p.x>7774&&p.x<7807&&p.z>=4653&&p.z<4719
  })
  const id=(p:XZ)=>p.x+','+p.z
  const replace=new Set(clipped.map(id)),ships=new Set(towns.boats)
  const inBasin=(p:XZ)=>west(p.x,p.z)||north(p.x,p.z)||east(p.x,p.z)||harbour(p.x,p.z)
  towns.placements=towns.placements.filter(p=>!replace.has(id(p))&&!ships.has(p))
  towns.plots=towns.plots.filter(p=>!replace.has(id(p)))
  towns.boats=towns.boats.filter(p=>!inBasin(p))
  towns.placements.push(...towns.boats)
  if(flora)for(const cl of flora.values()){
    const x=cl.x,z=cl.z
    if((x<400||x>755||z<5470||z>5940)&&(x<4935||x>5180||z<2500||z>2795)
      &&(x<7710||z<4560||z>5140)&&(x<7590||x>7875||z<6560||z>6955))continue
    cl.items=cl.items.filter(a=>!strip(a))
  }
  const removeRock=(p:XZ)=>strip(p)||inBasin(p)&&(
    p.x<585||p.x>4998&&p.x<5135&&p.z<2651||p.x>7932&&p.z>4890&&p.z<5022||
    p.x>7798&&p.z<4738)
  if(geology){
    let n=0
    for(const a of geology)if(!removeRock(a))geology[n++]=a
    geology.length=n
  }
  for(const [k,list] of solid.bins){
    const x=(k%1024)*32,z=(k>>10)*32
    if((x<355||x>776||z<5430||z>5950)&&(x<4900||x>5180||z<2470||z>2795)
      &&(x<7680||z<4520||z>5150)&&(x<7540||x>7875||z<6540||z>6960))continue
    const keep=list.filter(o=>o.kind==='building'?!replace.has(id(o)):o.kind==='rock'?
      !removeRock(o):o.kind!=='tree'||!strip(o))
    if(!keep.length)solid.bins.delete(k)
    else if(keep.length!==list.length)solid.bins.set(k,keep)
  }
}

/** The working harbours share the same dry-land grading and moorings.
 * u runs along the dock. On quay walls, +v points out to sea. */
export function makeHarbours(island:Island,net:Network,towns:Towns,solid:Obstacles,flora?:Flora,geology?:Stratum[]){
  clearLand(towns,solid,flora,geology)
  const shore:Port[]=[]
  const port=(name:string)=>{
    const p:Port={name,works:[],moored:[],boards:[],ashore:[]}
    shore.push(p)
    return p
  }
  const {cover,road,elevation,shade}=island
  function grade(x:number,z:number,yaw:number,w:number,d:number,op:(k:number,u:number,v:number)=>void){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const a=Math.abs(c)*w+Math.abs(s)*d,b=Math.abs(c)*d+Math.abs(s)*w
    for(let j=Math.ceil((z-b)/PITCH);j<=(z+b)/PITCH;j++)for(let i=Math.ceil((x-a)/PITCH);i<=(x+a)/PITCH;i++){
      const dx=i*PITCH-x,dz=j*PITCH-z,k=i+j*STRIDE
      const u=c*dx-s*dz,v=s*dx+c*dz
      // Pavement under existing roads and AI braking points never changes.
      if(Math.abs(u)<=w&&Math.abs(v)<=d&&road[k]>20&&island.dirt[k]>20)op(k,u,v)
    }
  }
  function pad(x:number,z:number,yaw:number,w:number,d:number,y:number,fade=4,grass=false){
    grade(x,z,yaw,w*.5+fade,d*.5+fade,(k,u,v)=>{
      const h=Math.max(Math.abs(u)-w*.5,Math.abs(v)-d*.5)
      const wgt=ease(1-h/fade)*ease((road[k]-20)/24)
      elevation[k]=Math.round(mix(elevation[k],200*y,wgt))
      if(h<=1.5){
        shade[k]=0
        cover[k]=y<0?0:grass?1:6
      }
    })
  }
  function block(name:ArchitectureName,x:number,z:number,yaw:number,scale=1,tint=0xffffff){
    const [w,d,h]=dimensions[name]
    const y=island.height(x,z)
    const width=w*scale,depth=d*scale
    const p={name,x,z,y,yaw,scale,tint}
    if(name==='nicolai'){
      // Cruciform plan. The four corners of the churchyard remain open.
      solid.add('building',x,y-.52,z,width,14*scale,yaw,h*scale+.55)
      solid.add('building',x,y-.52,z,13*scale,depth,yaw,h*scale+.55)
    }else if(name==='bagfyr')solid.add('building',x,y-.35,z,width,0,0,h*scale+.41)
    else solid.add('building',x,y-.35,z,width,depth,yaw,h*scale+.41)
    if(!['jolle','garn','davit','gods','havnekran','redning','sildekasser','landgang','varevogn','lastvogn'].includes(name)){
      towns.plots.push({...p,width,depth,street:true})
    }
    towns.placements.push(p)
    shore[shore.length-1].ashore.push(p)
    grade(x,z,yaw,width*.5+3,depth*.5+3,(k,u,v)=>{
      const r=Math.max(Math.abs(u)-width*.5,Math.abs(v)-depth*.5)
      shade[k]=Math.max(shade[k],Math.round(152*ease((3-r)/3)))
    })
    return p
  }
  function dock(p:Port,style:BerthStyle,x:number,z:number,bx:number,bz:number,y:number,width=1.38,mark?:'red'|'green'){
    const a=span(style,x,z,bx,bz,y,width,mark)
    p.works.push(a)
    const c=dockPoint(a,a.length*.5)
    const edge=(u:number,v:number,angle:number,l:number,w:number)=>{
      const b=dockPoint(a,u,v)
      solid.add('wall',b.x,-.4,b.z,l,w,angle,y+1.23)
    }
    if(style==='wharf'){
      // The top of the granite wall sits just above the last row of
      // setts. Carry the land under the coping and sink the seaward
      // vertices, avoiding a lip of beach through the masonry.
      // Pave up to the landward edge of the fish quay without flattening
      // the street or the steps up to the houses behind it.
      grade(c.x,c.z,a.yaw,a.length*.5+3,19,(k,u,v)=>{
        if(v<0&&elevation[k]>155)cover[k]=6
        if(Math.abs(v)>10)return
        const end=ease((a.length*.5+3-Math.abs(u))/3)
        const f=ease((10-Math.abs(v))/5)*end*ease((road[k]-20)/22)
        elevation[k]=Math.round(mix(elevation[k],v<.365?200*y:-433,f))
        if(f>.39){cover[k]=v<.365?6:0;shade[k]=0}
      })
      edge(a.length*.5,-1.03,a.yaw,a.length+.26,.33)
    }else if(style==='berth'){
      grade(c.x,c.z,a.yaw,a.length*.5+4,width*.5+6,(k,u,v)=>{
        const h=Math.max(Math.abs(v)-width*.5,Math.abs(u)-a.length*.5)
        const land=u>0&&elevation[k]>260
        const target=h<.61||land&&u>a.length*.5-10?y:-2.28
        const f=ease((5-h)/4)
        elevation[k]=Math.round(mix(elevation[k],200*target,f))
        if(h<.61){cover[k]=6;shade[k]=0}
      })
      for(const s of [-1,1])edge(a.length*.5,s*(width*.5-.76),a.yaw,a.length,.42)
      edge(.77,0,a.yaw+PI*.5,width,.42)
    }else if(style==='wall'){
      solid.add('wall',c.x,y-.65,c.z,a.length,width,a.yaw,1.52)
    }
    return a
  }
  function boat(p:Port,name:'sailboat'|'cutter'|'cutter2'|'klippebris',x:number,z:number,yaw:number,scale=1){
    const item={name,x,y:0,z,yaw,scale}
    towns.placements.push(item);towns.boats.push(item);p.moored.push(item)
  }
  function sign(p:Port,label:Board['label'],x:number,z:number,yaw:number,width:number){
    const y=island.height(x,z)
    const gate=label==='gate',market=label==='fish'||label==='herring'
    const item:Board={label,x,z,yaw,width,y}
    p.boards.push(item)
    if(market){
      pad(x,z,yaw,width+1,3.8,y,2)
      solid.add('wall',x,y-.45,z,width,2.52,yaw,3.66)
      island.occlude(x,z,width*.72,.87)
    }else{
      for(const s of [-1,1]){
        const q=dockPoint(item,s*(width*.5-(gate?.49:.37)))
        solid.add('wall',q.x,y-.61,q.z,gate?.81:.21,0,0,gate?7.04:label==='nexo'?5.72:3.74)
        island.occlude(q.x,q.z,gate?1.86:.9,.74)
      }
    }
  }
  const west=port('Rønne Færgehavn')
  // A generous turning apron connects the car ferry's loading lanes to
  // both branches of the town street. The centre is left clear for spins.
  pad(551,5708,0,105,99,2.50,7)
  pad(580,5654,0,83,56,2.50,8)
  pad(490,5740,.21,34,107,2.46,7)
  pad(500,5672,-.12,35,48,2.46,6)
  grade(543,5707,0,64,52,(k,u,v)=>{
    const apron=Math.max(Math.abs(u)-39,Math.abs(v)-34,Math.hypot(u,v)-46)
    const lane=Math.max(-u,Math.abs(v+u*.026)-6.3)
    const h=Math.min(apron,lane)
    if(h<5)road[k]=clamp(Math.round(h*16),-127,127)
  })
  // The Rønne rear range light and cross-shaped church rise inland from
  // the quays, framed by the narrow approach from Store Torv.
  pad(665,5741,.104,44,43,3.54,5,true)
  block('nicolai',665,5741,.104,.95)
  pad(629,5651,0,6,6,2.67,3)
  block('bagfyr',629,5651,-.48)
  const berth=dock(west,'berth',461,5581,569,5644,2.44,17.4)
  const ship=dockPoint(berth,49,-18.34)
  boat(west,'klippebris',ship.x,ship.z,PI*.5+berth.yaw)
  const crane=dockPoint(berth,96,-1.7)
  block('havnekran',crane.x,crane.z,berth.yaw-.74)
  for(const [u,v] of [[105,-3.3],[111,-3],[107,1.1],[78,3.2],[32,4.6]]){
    const q=dockPoint(berth,u,v)
    block('gods',q.x,q.z,berth.yaw+.03,.93)
  }
  const gang=dockPoint(berth,55.787,-18.34+11.348)
  block('landgang',gang.x,gang.z,PI*.5+berth.yaw)
  block('kornlager',490,5710,PI*.5+.02)
  block('pakhus',494,5664,PI*.5,.92)
  block('pakhus',575,5660,.04)
  block('pakhus',565,5749,.03,.91,0x93d9e8)
  block('gods',561,5660,.09)
  block('gods',556.5,5659,-.04,.83)
  block('gods',570,5668,-.02)
  block('gods',575.5,5668,-.012)
  block('gods',582,5741,-.01,.92)
  block('gods',493,5725,.21,.97)
  block('gods',488,5730,PI*.5,.96)
  block('gods',489,5736,PI*.5,.9)
  block('gods',502,5663,PI*.5,.8)
  block('gods',503,5656,PI*.5+.043)
  block('gods',494,5683,PI*.5)
  block('havnekran',586,5636,-.65,.91,0xffdbac)
  block('havnekontor',597,5674,1.26)
  block('lastvogn',581,5669,.022)
  block('varevogn',602,5677,1.49)
  block('lastvogn',498,5735,-.05)
  block('varevogn',550,5751,1.033,.97,0xacd4e4)
  block('redning',567,5632,-.77)
  block('redning',497,5755,-.11)
  sign(west,'gate',591,5705.73,1.544,16.4)
  sign(west,'ferry',599,5648,-.611,4.52)
  // Two parallel fishing slips on the southern basin.
  pad(621,5800,-.22,29,17,2.45)
  pad(614,5825,.05,30,23,-2.36)
  dock(west,'wharf',597,5802,655,5816,2.44)
  block('baadehavn',623,5801,-.234,.89)
  block('varevogn',633,5792,-.98,1,0xe0c387)
  block('sildekasser',639,5802,-.16)
  block('sildekasser',636,5801,-.28)
  block('garn',618,5793,-.24)
  block('redning',608,5800,-.22)
  dock(west,'jetty',604,5805,596,5839,1.05,2.75)
  dock(west,'jetty',628,5811,623,5831,.98,2.46)
  boat(west,'cutter',612,5813.6,1.335)
  boat(west,'cutter2',640,5819,1.34,.86)
  boat(west,'sailboat',619,5821,-.254,.96)
  boat(west,'sailboat',614,5825,2.85,1.04)
  boat(west,'sailboat',630,5828,2.84,.85)
  dock(west,'mole',467,5824,501,5864,1.86,8.6)
  dock(west,'mole',501,5864,563,5871,1.86,6.35,'green')
  dock(west,'mole',632,5898,607,5879,1.73,6.33,'red')
  // Frame the ferry with the opposite Nørrekås walls and a few sailboats.
  dock(west,'mole',612,5592,624,5549,1.51,5.86)
  dock(west,'mole',624,5549,580,5527,1.51,5.86,'green')
  dock(west,'jetty',664,5606,634,5582,1.07,2.91)
  boat(west,'sailboat',655,5588,-.64,1.05)
  boat(west,'cutter',640,5594,-2.36,.97)
  boat(west,'sailboat',639,5578,2.41,.84)

  const north=port('Gudhjem Havn')
  // The line up Brøddegade opens directly onto two nested granite basins,
  // with a square spur projecting across the harbour mouth.
  pad(5003,2724,-.038,30,14,6.38,4,true)
  block('gudhjem',5003,2724,-.038)
  pad(5036,2637,-.637,67,17,3.62,5)
  dock(north,'wharf',5088,2653,5003,2589,3.55)
  dock(north,'mole',4991,2585,5026,2552,1.54,6.2)
  dock(north,'mole',5026,2552,5069,2584,1.54,6.2,'red')
  dock(north,'mole',5061,2579,5048,2596,1.45,4.91)
  dock(north,'mole',5097,2658,5124,2623,1.44,6.05)
  dock(north,'mole',5124,2623,5094,2601,1.44,6.05,'green')
  dock(north,'jetty',5044,2619,5061,2596,.96,2.55)
  dock(north,'jetty',5063,2634,5076,2616,.92,2.17)
  boat(north,'cutter2',5024,2598,-2.23)
  boat(north,'cutter',5039,2608,.932)
  boat(north,'cutter2',5057,2610,-.64,.92)
  boat(north,'sailboat',5069,2606,-.72,.92)
  boat(north,'sailboat',5067,2622,-.59,.98)
  boat(north,'sailboat',5075,2606,2.47,.96)
  boat(north,'sailboat',5079,2627,2.52,1.05)
  boat(north,'cutter',5087,2644,.97,.95)
  block('davit',5036,2618,.89)
  block('davit',5071,2645,.97)
  block('sildehuset',5025,2620,-.68,1.12)
  block('havnekontor',5015,2612,-.68)
  block('ishus',5068,2653,-.65,1.07)
  block('jolle',5033,2626,-.43)
  block('garn',5029,2630,-.66,.97)
  block('gods',5060,2643,-.65,.72)
  block('gods',5058,2646,.123,.68)
  block('garn',5042,2641,-.63,.88)

  block('lastvogn',5036,2644,-.81)
  block('varevogn',5057,2640,-.63)
  block('redning',5046,2625,-.66)
  block('redning',5077,2650,-.65)
  block('sildekasser',5033,2643,-.66)
  block('sildekasser',5032,2641,-.68)
  block('sildekasser',5033.78,2640.36,-.4,.78)
  block('sildekasser',5060,2650,.38,.96)
  sign(north,'gudhjem',5032.6,2656.2,-.626,5.1)
  sign(north,'herring',5045,2650,-.72,5.3)

  const east=port('Svaneke')
  // Keep the square lighthouse on a rocky point. Fishing stages lie to
  // the south, along the driver's right leaving the First Light start.
  pad(7926,5026,.06,35,28,3.51,6)
  pad(7951,5002,-.08,32,14,-2.73)
  dock(east,'wharf',7926,5009,7952,4926,2.99)
  dock(east,'mole',7951,4916,8002,4928,1.68,6.3)
  dock(east,'mole',8002,4928,8002,4956,1.68,5.2,'red')
  dock(east,'mole',7950,5018,7988,5008,1.53,6.7)
  dock(east,'mole',7988,5008,7998,4983,1.53,5.4,'green')
  dock(east,'jetty',7933,4987,7966,4997,.98,2.64)
  dock(east,'jetty',7946,4946,7978,4956,.98,2.85)
  boat(east,'cutter2',7946,5000,-.27)
  boat(east,'cutter',7945,4972,-.31)
  boat(east,'cutter2',7955,4937,2.81,1.08)
  boat(east,'sailboat',7955,4989,1.25)
  boat(east,'sailboat',7969,4958,1.29,.94)
  boat(east,'sailboat',7959,4957,-1.87,.98)
  boat(east,'sailboat',7960,4945,-1.91,.96)
  block('davit',7935,4969,-.29)
  block('garn',7931,4981,1.28)
  block('jolle',7933,4999,.74)
  block('sildehuset',7938,5024,-1.41,1.04)
  block('ishus',7926,5029,-1.44,.95)
  block('garn',7932,5023,-1.44)
  block('lastvogn',7919,5022,-.37)
  block('garn',7919,5015,-1.34,.83)
  block('redning',7928,4991,1.29)
  block('redning',7939,4955,1.27)
  block('varevogn',7936,4950,-.26,.98)
  block('sildekasser',7931,4965,-.17)
  block('sildekasser',7931,4963,.248)
  block('sildekasser',7933,4964,.998)
  block('sildekasser',7920,5027,.19)
  sign(east,'svaneke',7913.4,5031,-.614,5.2)
  sign(east,'fish',7919.9,5035.6,-.81,5.42)
  // Svaneke's working harbour near the market square, on the second
  // approach from the west. Its smoke chimneys read against open water.
  pad(7787,4686,.08,25,48,3.54,4)
  grade(7825,4686,.05,23,29,(k,u,v)=>{
    const f=ease(Math.min(23-Math.abs(u),29-Math.abs(v))/4)
    elevation[k]=Math.round(mix(elevation[k],-510,f));if(f>.36)cover[k]=0
  })
  dock(east,'wharf',7802,4717,7798,4657,3.39)
  dock(east,'mole',7794,4630,7839,4638,1.62,6.64)
  dock(east,'mole',7839,4638,7848,4676,1.62,4.79,'red')
  dock(east,'mole',7802,4727,7842,4712,1.57,5.2,'green')
  dock(east,'jetty',7801,4695,7830,4693,1.12,2.5)
  block('smokehouse',7785,4680,1.595,.94)
  block('sildehuset',7788,4699,-1.48,.94)
  block('garn',7792,4681,1.51)
  boat(east,'cutter2',7807,4673,-.07,1.07)
  boat(east,'cutter',7808,4705,.01,.95)
  boat(east,'sailboat',7823,4689,-1.51)
  boat(east,'sailboat',7817,4698,1.64,.93)
  boat(east,'sailboat',7811,4689,1.65,.93)
  block('lastvogn',7793,4690,-.08)
  block('redning',7799,4705,1.49)
  const nexo=port('Nexø Havn')
  // Long cut through the sandstone to the north, fishing pier to the
  // south. Keep the end of Neksøvej open onto the two working basins.
  grade(7710,6760,0,85,146,(k,u,v)=>{
    const x=7710+u,z=6760+v
    const street=7651+(6771-z)*.126+.001*Math.max(0,6771-z)**2
    if(z<6623||z>6899||x<street+8)return
    const edge=z<6760?7673+(6760-z)*.164:z>6782?7671-(z-6782)*.075:7719
    const yard=x>7735&&x<7773&&z>=6643&&z<=6736
    const neck=z<6662&&z>=6643&&x<7773
    const land=x<=edge||yard||neck||z>6865&&x<7706
    const y=land?2.36:-3.67
    const f=ease(Math.min((z-6623)/14,(6899-z)/13,(x-street-8)/5))
    elevation[k]=Math.round(mix(elevation[k],200*y,f))
    if(f>.45){cover[k]=land?6:0;shade[k]=0}
  })
  // Moles and lights flank the opening, turned north-east to the Baltic.
  dock(nexo,'wharf',7673,6760,7689,6662,2.38)
  dock(nexo,'wharf',7689,6662,7735,6662,2.38)
  dock(nexo,'wharf',7735,6662,7735,6736,2.38)
  dock(nexo,'wharf',7735,6736,7773,6736,2.38)
  dock(nexo,'mole',7773,6736,7773,6643,2.23,4.7)
  dock(nexo,'mole',7773,6643,7705,6643,2.23,4.8)
  dock(nexo,'mole',7768,6735,7807,6700,1.87,5.3,'red')
  dock(nexo,'mole',7706,6865,7744,6865,1.89,5.1)
  dock(nexo,'mole',7744,6865,7744,6778,1.89,5.1,'green')
  dock(nexo,'wharf',7719,6760,7673,6760,2.38)
  dock(nexo,'wharf',7671,6782,7719,6782,2.38)
  dock(nexo,'wharf',7719,6782,7719,6760,2.38)
  dock(nexo,'wharf',7665,6865,7671,6782,2.38)
  dock(nexo,'wharf',7706,6865,7665,6865,2.38)
  dock(nexo,'mole',7715,6780,7723,6775,1.72,4.8,'green')
  dock(nexo,'jetty',7669,6810,7701,6811,1.28,3.8)
  dock(nexo,'jetty',7667,6844,7698,6845,1.28,3.7)
  dock(nexo,'jetty',7693,6662,7693,6708,1.34,3.9)
  boat(nexo,'sailboat',7683,6743,-.17,.99)
  boat(nexo,'cutter',7686,6722,2.98,1.16)
  boat(nexo,'cutter2',7687.6,6701,-.15,.88)
  boat(nexo,'cutter',7698,6679,.02,1.04)
  boat(nexo,'cutter2',7729,6682,3.14,1.06)
  boat(nexo,'cutter',7729,6705,3.12)
  boat(nexo,'cutter2',7677,6798,3.06,1.07)
  boat(nexo,'cutter',7687,6804,-1.55)
  boat(nexo,'cutter2',7686,6817,1.53)
  boat(nexo,'cutter',7686,6838,1.57,1.11)
  boat(nexo,'sailboat',7674,6831,3.08,.96)
  boat(nexo,'sailboat',7701,6828,-1.54)
  boat(nexo,'cutter2',7688,6853,-1.53,.96)
  boat(nexo,'cutter',7737,6821,.04,.96)
  nexo.passage=fishingRun()
  towns.placements.push({name:'cutter2',x:7774,z:6736,y:0,scale:1.04,passage:nexo.passage})
  block('havnekran',7706,6771,.4,1.04)
  block('havnekontor',7691,6768,.06,1.12)
  block('gods',7694,6776,-.15)
  block('garn',7701,6765,.14)
  block('redning',7684,6763,-.04)
  block('kornlager',7752,6673,-1.54,.94,0xeee7db)
  nexo.tanks=[[7749,6694,4.82,10.48],[7752,6705,4.37,9.21]].map(([x,z,r,h])=>{
    const y=island.height(x,z)
    solid.add('building',x,y-.35,z,r*2,0,0,h+1)
    island.occlude(x,z,r,.7)
    return {x,y,z,r,h}
  })
  block('pakhus',7752,6724,-1.57,.96)
  block('havnekran',7726,6654,-1.12,.84)
  block('lastvogn',7673,6720,-.17,.95)
  block('gods',7675,6712,-1.42,.84)
  block('davit',7672,6744,1.34)
  block('garn',7674,6737,1.41,.84)
  block('redning',7675.8,6728,1.41)
  block('sildekasser',7671,6748,.4)
  block('sildekasser',7671.5,6749.44,-.06,.92)
  block('baadehavn',7676,6875,.038,.99)
  block('ishus',7657,6847,1.5,.93)
  block('jolle',7698,6871,-.17)
  block('varevogn',7658,6837,-.31)
  block('davit',7664,6822,1.24)
  block('sildekasser',7663,6826,.63)
  block('sildekasser',7663,6828,.11,.91)
  block('garn',7662,6833,1.45)
  sign(nexo,'nexo',7669,6770,-1.54,7.9)
  sign(nexo,'fish',7665.6,6799,-1.2,5.08)
  return {island,towns,shore}
}
export type Harbours=ReturnType<typeof makeHarbours>

