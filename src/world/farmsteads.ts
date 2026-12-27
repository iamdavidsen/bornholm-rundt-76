import {clamp,distance,ease,mix,random,TAU,type XZ,type XYZ} from '../math'
import {fieldClearings} from './clearings'
import type {Network} from './network'
import {PITCH,STRIDE,type Island} from './terrain'
import type {Obstacle,Obstacles} from './obstacles'
import type {Towns} from './towns'
import type {Flora} from './flora'
import type {Stratum} from './geology'

type Plot=Towns['plots'][number]
type Local=[number,number]
type Piece='stall'|'sign'|'tractor'|'wagon'|'stack'|'silos'|'shed'|'dairy'|'churns'|'pillar'
export type FarmProp=XYZ & {piece:Piece,yaw:number}
export type FarmSite={name:string,props:FarmProp[],lanes:XZ[][],fences:XYZ[][]}
export type Farmsteads=FarmSite[]
// Full widths, depths and collision heights. Zero depth means a round footprint.
const size:Record<Piece,[number,number,number]>={
  stall:[4.95,2.38,3.31],sign:[1.53,.61,1.58],tractor:[1.92,3.54,1.93],
  wagon:[2.24,4.14,2.3],stack:[4.52,2.08,1.71],silos:[7.86,0,12.4],
  shed:[22.8,9.52,7.83],dairy:[21.3,8.35,6.94],churns:[3.20,1.46,1.96],pillar:[.54,.54,1.25]
}
function frame(p:XZ,yaw:number){
  const c=Math.cos(yaw),s=Math.sin(yaw)
  return (u:number,v:number)=>({x:p.x+c*u+s*v,z:p.z-s*u+c*v})
}
function remove(solid:Obstacles,x:number,z:number,r:number,match:(o:Obstacle)=>boolean){
  for(let i=(x-r)>>5;i<=(x+r)>>5;i++)for(let j=(z-r)>>5;j<=(z+r)>>5;j++){
    const list=solid.bins.get(i+1024*j)
    if(list)for(let k=list.length-1;k>=0;k--)if(match(list[k]))list.splice(k,1)
  }
}

/** The farm GLB is L-shaped. Trace the two wings, gate, fence, pump and
 * cart from production/locations/landmarks.py instead of sealing its yard. */
function openGate(p:Plot,solid:Obstacles){
  const a=p.scale,point=frame(p,p.yaw)
  remove(solid,p.x,p.z,32,o=>o.x===p.x&&o.z===p.z&&o.kind==='building')
  function part(u:number,v:number,w:number,d:number,h:number,angle=0){
    const q=point(u*a,v*a)
    solid.add(h>3?'building':'wall',q.x,p.y-.30,q.z,w*a,d*a,p.yaw+angle,h*a+.30)
  }
  part(-4.42,-6.96,24.08,7.7,6.88)
  part(13.097,1.28,8.04,18.64,7.88)
  part(-16.42,4.21,.16,13.09,1.26)
  part(-11.89,10.66,9,.16,1.26)
  part(3.0,10.66,11,.16,1.26)
  part(-6.77,9.66,2.45,.14,1.26,.954)
  part(-14.86,2.06,1.01,2.44,1.48)
  part(7.6,7.27,1.81,2.89,1.31,-.102)
  part(8.57,-.16,.65,3.95,1.47)
}

/** A separate cottage sometimes sits just across the gate, 23 metres
 * from the farm centre in towns.ts. Retain level foundations while sharing
 * any excess rise between the two terraces. The four detailed sites already
 * have dedicated tracks aligned to their props and fences. */
function openYard(island:Island,net:Network,towns:Towns,p:Plot,solid:Obstacles,flora:Flora,dressed:boolean){
  const {x,z,scale}=p,c=Math.cos(p.yaw),s=Math.sin(p.yaw),reserved=fieldClearings(net)
  const toWorld=frame(p,p.yaw),q=toWorld(0,23)
  const house=dressed?undefined:towns.plots.find(o=>o.name==='house1'&&distance(o,q)<.2)
  const rise=house?house.y-p.y:0
  const trim=(rise-clamp(rise,-1.45,1.45))*.5
  if(house&&trim){
    p.y+=trim
    house.y-=trim
    const base=solid.at(house.x,house.z)
    if(base?.kind==='building'&&base.x===house.x&&base.z===house.z){
      base.y-=trim
      base.top-=trim
    }
  }
  openGate(p,solid)
  const radius=dressed?22:41
  const entry=toWorld(-4.64*scale,22)
  const grade=clamp((island.height(entry.x,entry.z)-p.y)/13,-.15,.15)
  const threshold=9.6*scale,door=house?23-house.depth*.5:0
  function approach(a:number,b:number,y:number){
    if(trim&&house){
      const farmEdge=Math.max(Math.abs(a)-p.width*.5,Math.abs(b)-p.depth*.5)
      const houseEdge=Math.max(Math.abs(a)-house.width*.5,Math.abs(b-23)-house.depth*.5)
      if(farmEdge<=0)y=p.y
      else if(houseEdge<=0)y=house.y
      else{
        const flank=clamp(1-farmEdge/9.5,0,1)
        y=mix(y,p.y,mix(ease(flank),flank,.25))
        y=mix(y,house.y,ease(1-houseEdge/10))
      }
    }
    // A car needs a level sweep to turn beside the cottage. Feather the
    // ramp across the whole forecourt to avoid a ridge along either tyre.
    const ramp=house?mix(p.y,house.y,ease((b-threshold)/(door-threshold))):p.y+grade*Math.max(0,b-10.4*scale)
    const taper=house?ease((23+house.depth*.5-b)/7):ease((31-b)/10)
    const amount=ease((26-Math.abs(a))/11.5)*ease((b-2*scale)/8)*taper
    return mix(y,ramp,amount)
  }
  for(let j=Math.floor((z-radius)/PITCH);j<=(z+radius)/PITCH;j++)
    for(let i=Math.floor((x-radius)/PITCH);i<=(x+radius)/PITCH;i++){
      const dx=i*PITCH-x,dz=j*PITCH-z,k=i+j*STRIDE
      if(island.road[k]<=0||reserved(i*PITCH,j*PITCH))continue
      const a=c*dx-s*dz,b=s*dx+c*dz,u=a/scale,v=b/scale
      // Ease out to zero before the first three metres of the road verge.
      const verge=Math.min(island.road[k],island.dirt[k])
      if(!dressed&&verge>48){
        const y=island.elevation[k]*.005
        island.elevation[k]=Math.round(200*mix(y,approach(a,b,y),ease((verge-48)/79)))
      }

      // The ground shader, tyres and mown verges use the same distance field.
      const apron=dressed?Math.abs(v-11)-3.4:Math.abs(v-12.4)-4.5
      const court=Math.max(Math.abs(u+3.8)-12.3,Math.abs(v-3.45)-6.66)
      const edge=Math.min(court,Math.max(Math.abs(u+4.64)-2.34,apron))
      island.dirt[k]=Math.min(island.dirt[k],clamp(Math.round(edge*16),-127,127))
      if(court<0)island.shade[k]=Math.min(island.shade[k],Math.round(20+140*ease((court+5)/4.3)))
    }
  if(dressed)return

  // Remove trunks blocking the opening and resettle the others on the new
  // surface. This leaves the island vegetation generator's sequence intact.
  for(let i=(x-radius)>>6;i<=(x+radius)>>6;i++)for(let j=(z-radius)>>6;j<=(z+radius)>>6;j++){
    const items=flora.get(i+j*128)?.items
    if(!items)continue
    for(let n=items.length-1;n>=0;n--){
      const plant=items[n],dx=plant.x-x,dz=plant.z-z
      if(Math.abs(dx)>radius||Math.abs(dz)>radius)continue
      const u=(c*dx-s*dz)/scale,v=(s*dx+c*dz)/scale
      if(Math.abs(u+4.64)<2.85&&v>9&&v*scale<18.6){
        items.splice(n,1)
        if(plant.index<7)remove(solid,plant.x,plant.z,6,k=>k.kind==='tree'&&plant.x===k.x&&plant.z===k.z)
        continue
      }
      const y=island.height(plant.x,plant.z)-.06
      if(Math.abs(y-plant.y)<.001)continue
      const trunk=solid.at(plant.x,plant.z)
      if(trunk?.kind==='tree'&&plant.x===trunk.x&&plant.z===trunk.z){
        trunk.y+=y-plant.y
        trunk.top+=y-plant.y
      }
      plant.y=y
    }
  }
}

/** The access tracks use the island's distance field. The mesh, tyre
 * model, grass and roadside furniture therefore agree on the openings. */
function improve(island:Island,net:Network,p:Plot,solid:Obstacles,flora:Flora,geology:Stratum[],site:FarmSite){
  const snap=net.nearest(p.x,p.z)
  const yaw=-snap.heading+Math.sign(snap.offset)*Math.PI*.5
  const toWorld=frame(snap,yaw),reserved=fieldClearings(net)
  const rnd=random(Math.round(p.x)*31+Math.round(p.z))
  const ground=(q:XZ)=>({...q,y:island.height(q.x,q.z)})
  function patch(q:XZ,r:number,fn:(x:number,z:number,k:number)=>void,limit=0){
    for(let i=Math.floor((q.x-r)/PITCH);i<=(q.x+r)/PITCH;i++)
      for(let j=Math.floor((q.z-r)/PITCH);j<=(q.z+r)/PITCH;j++){
        const x=i*PITCH,z=j*PITCH,k=i+j*STRIDE
        if(island.road[k]>limit&&!reserved(x,z))fn(x,z,k)
      }
  }
  function track(width:number,...line:Local[]){
    const data=line.map(([x,z])=>toWorld(x,z))
    site.lanes.push(data)
    for(let i=1;i<data.length;i++){
      const a=data[i-1],b=data[i],dx=b.x-a.x,dz=b.z-a.z
      patch({x:(a.x+b.x)*.5,z:(a.z+b.z)*.5},distance(a,b)*.5+8+width*.5,(x,z,k)=>{
        const u=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1)
        const d=Math.hypot(x-a.x-dx*u,z-a.z-dz*u)-width*.5
        island.dirt[k]=Math.min(island.dirt[k],clamp(Math.round(d*16),-127,127))
      },-31)
    }
  }
  function prop(piece:Piece,u:number,v:number,angle=0,pad?:number){
    const q=ground(toWorld(u,v)),a=yaw+angle
    if(pad!==undefined)q.y=pad
    site.props.push({...q,piece,yaw:a})
    const parts=frame(q,a)
    function footing(x:number,z:number,w:number,d:number,h:number){
      const o=parts(x,z),c=Math.cos(a),s=Math.sin(a)
      const radius=Math.hypot(w,d)*.5
      solid.add(h>3?'building':'wall',o.x,q.y-.28,o.z,w,d,a,h+.28)
      patch(o,radius+6,(x,z,k)=>{
        const dx=x-o.x,dz=z-o.z
        const edge=d===0?Math.hypot(dx,dz)-radius:Math.max(Math.abs(c*dx-s*dz)-w*.5,Math.abs(s*dx+c*dz)-d*.5)
        if(edge>6)return
        // Ease the plinth into the original field. Preserve every road vertex.
        const weight=ease((5.5-edge)/4.3)*ease((island.road[k]-48)/38)
        if(piece!=='pillar')island.elevation[k]=Math.round(mix(island.elevation[k],q.y*200,weight))
        if(piece!=='stack'&&piece!=='pillar'){
          island.dirt[k]=Math.min(island.dirt[k],clamp(Math.round((edge-1.64)*16),-127,127))
        }else if(edge<1.6)island.cover[k]=1
        island.shade[k]=Math.max(island.shade[k],Math.round(155*ease((2.6-edge)/3.3)))
      })
    }
    if(piece==='silos'){
      for(const x of [-4.33,4.33])footing(x,0,...size.silos)
      footing(0,3.13,1.43,1.47,15.1)
    }else footing(0,0,...size[piece])
  }
  function fence(a:Local,b:Local){
    const q=toWorld(...a),r=toWorld(...b)
    const n=Math.ceil(distance(q,r)/3.03)
    const line=Array.from({length:n+1},(_,i)=>ground({x:mix(q.x,r.x,i/n),z:mix(q.z,r.z,i/n)}))
    site.fences.push(line)
    const rot=Math.atan2(q.z-r.z,r.x-q.x)
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y)
      solid.add('wall',(a.x+b.x)*.5,y0-.18,(a.z+b.z)*.5,distance(a,b),.16,rot,1.33+y1-y0)
    }
  }
  const belts:[Local,Local,number,number][]=[]
  function windbreak(a:Local,b:Local,count:number,scale:number){belts.push([a,b,count,scale])}

  switch(site.name){
    case 'Melsted':
      // The stall sits on a low terrace. The steeper fork climbs to the
      // farmhouse, with a second outlet heading back towards Gudhjem.
      track(6.6,[40,5],[33,13],[25,18],[15,23],[7,32],[4,39],[4,46])
      track(6.2,[7,32],[-2,35],[-13,33],[-23,26],[-30,17],[-34,5])
      track(5.8,[31,14],[18,10.8],[5,11],[-3,14],[-8,20],[-11,33])
      prop('stall',10.7,16.9,Math.PI-.24)
      prop('sign',21.8,14.4,2.18)
      fence([-5.7,26],[.4,28.7])
      windbreak([-29,33],[-32,63],6,.74)
      windbreak([23,33],[36,54],5,.68)
      windbreak([-15.9,18],[-18,23],2,.65)
      break
    case 'Rutsker': {
      track(6.5,[-46,4],[-37,15],[-29,19],[-20,22],[4,23],[16,21],[25,19],[32,14],[39,4])
      track(5.4,[4,22],[4,34])
      track(4.72,[-31,18],[-25,12],[-19.8,11.8])
      track(5.8,[-37,15],[-35,26],[-36,48],[-29,59],[-18,64],[6,65],[23,58],[27,46],[26,19])
      // Park the tractor and wagon on one level patch. Independent pads
      // blend into one another and can leave one end of the rig suspended.
      const drive=ground(toWorld(-12.61,13.74)).y,straw=ground(toWorld(-24.7,31.35)).y
      prop('tractor',-15,13,-1.87,drive)
      prop('wagon',-10.23,14.48,-1.87,drive)
      prop('stack',-22,31,.1,straw)
      prop('stack',-27.4,31.7,.16,straw)
      prop('stack',17,12.42,-.33)
      windbreak([-43,23],[-44,51],5,.81)
      windbreak([-11,55],[7,55],4,.63)
      break
    }
    case 'Øle':
      // A wide, sweeping grain lorry loop. The house, elevator and two
      // entrances form separate islands with room for a car to link them.
      track(7.7,[59,7],[49,18],[36,23],[28,27],[23.4,34],[22.2,54],[18,64],[9,70],
        [-13,70],[-23,64],[-27,54],[-28,37],[-20,23],[-10,16],[-6,5])
      track(6.5,[-23,28],[-12,31],[0,34],[10,34],[23.4,34])
      track(5.1,[6,34],[5.3,41])
      track(6.1,[49,18],[50,29],[54,49],[53,62],[42,68],[19,70],[10,70])
      prop('silos',35,41,.04)
      prop('shed',36.4,56,.04)
      prop('wagon',42.3,30,1.97)
      prop('pillar',43,15)
      prop('pillar',54,20)
      windbreak([-37,27],[-34,65],7,.92)
      windbreak([59,37],[59,66],5,.82)
      break
    case 'Bromme':
      track(6.2,[19,3],[15,12],[16,18],[20,28],[19,35],[14,40],[9,42],[6.45,49])
      track(5.8,[15,12],[11,17],[3,21],[-12,19],[-21,14],[-29,3])
      track(6,[-17,17],[-27,25],[-30,34],[-29,46],[-25,55],[-17,62])
      prop('dairy',33,37,-1.41)
      prop('churns',24.8,13.2,2.84)
      fence([27,15],[50,14])
      fence([50,14],[54,46])
      windbreak([45,53],[20,65],5,.76)
      windbreak([-15,27],[-21,33],2,.77)
      break
  }
  // Take harsh breaks out of the tracks on the coastal slope and where
  // an old plinth meets a yard. The road and the plinths stay anchored.
  const beds:number[]=[]
  patch(p,80,(x,z,k)=>{
    if(island.dirt[k]<42&&!solid.at(x,z,1.62,true))beds.push(k)
  },48)
  const h=island.elevation
  for(let i=0;i<8;i++)for(const k of beds){
    h[k]=Math.round((h[k-1]+h[k+1]+h[k-STRIDE]+h[k+STRIDE]+h[k]*2)/6)
  }
  // Clear only the edited footprints, after the island's normal population
  // pass. Work in a few broadphase cells and unlink each removed trunk.
  const inside=(x:number,z:number,r=1.2)=>{
    const d2=(x-p.x)**2+(z-p.z)**2
    return d2<87*87&&(island.value(island.dirt,x,z)<r*16||!!solid.at(x,z,r,true))
  }
  for(let i=(p.x-88)>>6;i<=(p.x+88)>>6;i++)for(let j=(p.z-88)>>6;j<=(p.z+88)>>6;j++){
    const cell=flora.get(i+j*128)
    if(!cell)continue
    cell.items=cell.items.filter(o=>{
      if(!inside(o.x,o.z,o.index<7?2.45:.73))return true
      if(o.index<7)remove(solid,o.x,o.z,6,k=>k.kind==='tree'&&o.x===k.x&&o.z===k.z)
      return false
    })
  }
  for(let i=geology.length-1;i>=0;i--){
    const o=geology[i]
    if(o.h<.69&&inside(o.x,o.z,.7))geology.splice(i,1)
  }
  for(const [a,b,n,scale] of belts)for(let i=0;i<n;i++){
    const q=toWorld(mix(a[0],b[0],i/(n-1))+rnd()*1.7-.85,mix(a[1],b[1],i/(n-1))+rnd()*1.7-.85)
    const {x,y,z}=ground(q)
    if(reserved(x,z)||island.shoulder(x,z)<2.4||solid.at(x,z,2.85))continue
    const s=scale*(.86+.25*rnd()),key=(x>>6)+(z>>6)*128
    let cell=flora.get(key)
    if(!cell){
      cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
      flora.set(key,cell)
    }
    cell.items.push({x,y:y-.06,z,index:rnd()*4|0,yaw:rnd()*TAU,scale:s,warmth:rnd()})
    solid.add('tree',x,y-.45,z,.5*s+.085,0,0,s*7.9)
    island.occlude(x,z,s*5.9,.76)
  }
}

/** Adapt four existing film farm plots. The court arrangements and linear
 * windbreaks reference Skråfoto 2025 at Østerlars and Søndre Landevej.
 * Anchors are in world metres, independent of plot generation order. */
export function makeFarmsteads(island:Island,net:Network,towns:Towns,solid:Obstacles,flora:Flora,geology:Stratum[]){
  const sites:Farmsteads=[]
  const dressed=new Set<Plot>()
  for(const [name,x,z] of [['Melsted',5192,3072],['Rutsker',1840,2619],['Øle',6222,6800],['Bromme',4286,3613]] as const){
    const p=towns.plots.find(o=>o.name==='farm'&&distance(o,{x,z})<1)
    if(!p)continue
    const site:FarmSite={name,props:[],lanes:[],fences:[]}
    dressed.add(p)
    openYard(island,net,towns,p,solid,flora,true)
    improve(island,net,p,solid,flora,geology,site)
    sites.push(site)
  }
  for(const p of towns.plots)if(p.name==='farm'&&!dressed.has(p))openYard(island,net,towns,p,solid,flora,false)
  return sites
}
