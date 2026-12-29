import {fieldClearings} from '../world/clearings'
import * as T from 'three/webgpu'
import {retire} from './retire'
import {angle,clamp,distance,distSq,ease,mix,random,type XZ,type XYZ} from '../math'
import {sample} from '../race/line'
import {makeEvents} from '../race/events'
import type {Network,Road} from '../world/network'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {districts,urban} from '../world/towns'

/** Road headings increase clockwise from grid north. Positive lateral distance
 * goes to the right on a forward traversal, even on a reverse approach. */
type Site=XYZ & {road:number,s:number,h:number,side:number}
type Joint=Site & {dip:number}
type Board=Site & {kind:'town'|'turn'|'bend',name:string,arrow:number,w:number,height:number,local:boolean}
type Strip={kind:'rail'|'fence'|'wire',nodes:Joint[],style:number}
export type Survey={boards:Board[],posts:Site[],strips:Strip[]}
type Link={edge:Road,to:string,forward:boolean}

function heading(road:Road,s:number,d=3.5){
  const a=sample(road.line,s-d),b=sample(road.line,s+d)
  return Math.atan2(b.x-a.x,a.z-b.z)
}
const aspect=(text:string)=>clamp(1.368+.26*text.length,2.42,4.4)

// Find a real destination beyond this turning. Do not follow a loop back
// through the same intersection or use an unrelated town across the bay.
function destinations(net:Network){
  const cost=(e:Road,d=e.length)=>d*(e.kind==='gravel'?1.26:e.kind==='street'?1.14:1)
  // Use the GPS terrain weights. Start at the exact snap of each town on
  // the network, including destinations away from any junction or endpoint.
  const routes=net.towns.map(town=>{
    const target=net.nearest(town.x,town.z),r=target.road
    const dist=new Map<string,number>()
    const queue=[{key:r.a,d:cost(r,target.s)},{key:r.b,d:cost(r,r.length-target.s)}]
    while(queue.length){
      queue.sort((a,b)=>b.d-a.d)
      const {key,d}=queue.pop()!
      if(dist.has(key)||d>4080)continue
      dist.set(key,d)
      for(const path of net.graph.get(key)!){
        if(!dist.has(path.to))queue.push({key:path.to,d:d+cost(path.edge)})
      }
    }
    const depart=(path:Link)=>path.edge===r?cost(r,path.forward?target.s:r.length-target.s):
      cost(path.edge)+(dist.get(path.to)??Infinity)
    return {name:town.name,dist,depart}
  })
  return (node:string,branch:Link,arrival:Link)=>{
    let best=3900,name=''
    for(const t of routes){
      const d=t.depart(branch)
      if(d<80||d>=best||d>(t.dist.get(node)??0)+.01)continue
      // The driver is still approaching the junction. Exclude destinations
      // that would be quicker to reach by turning round before it.
      if(t.depart(arrival)<d+121)continue
      best=d;name=t.name
    }
    return name
  }
}

/** Resolve every solid once, before the first tile or physics step. The light
 * furniture remains passable. The returned survey also drives the audit tool. */
export function surveyRoadside(island:Island,net:Network,obstacles:Obstacles):Survey{
  const boards:Board[]=[],posts:Site[]=[],strips:Strip[]=[]
  const events=makeEvents(net).map(e=>e.marker)
  const reserved=fieldClearings(net)
  const junctions:XZ[]=[]
  for(const [key,links] of net.graph)if(links.length>=3){
    const [x,z]=net.data.nodes[key]
    junctions.push({x,z})
  }
  const clear=(p:XZ,r=24)=>{
    if(reserved(p.x,p.z))return false
    for(const a of events)if(distSq(a,p)<17*17)return false
    for(const a of junctions)if(distSq(a,p)<r*r)return false
    return true
  }
  function site(road:Road,s:number,side:number,offset:number):Site{
    const h=heading(road,s),q=sample(road.line,s)
    const d=side*(road.width/2+offset)
    const x=q.x+Math.cos(h)*d,z=q.z+Math.sin(h)*d
    return {road:road.id,s,h,side,x,z,y:island.height(x,z)}
  }
  const touch=(p:XZ,r=1.7,f=.22)=>island.occlude(p.x,p.z,r,f)

  // A continuous run needs a sustained rocky drop or exposed water, a clear
  // verge for the uprights and a comfortable return into the earth at each end.
  for(const road of net.roads){
    if(road.kind==='street'||road.length<60)continue
    for(const side of [1,-1]){
      const reserve=road.kind==='gravel'?1.66:1.47
      const mask:number[]=[],at:Site[]=[]
      for(let s=12;s<=road.length-12;s+=4){
        const p=site(road,s,side,reserve)
        const i=at.push(p)-1
        mask.push(0)
        if(p.y<.8)continue
        const dx=side*Math.cos(p.h),dz=side*Math.sin(p.h)
        const x=p.x+dx*16,z=p.z+dz*16
        const steep=p.y-island.height(x,z),fall=p.y-island.height(x+dx*10,z+dz*10)
        mask[i]=1
        if(steep<=1.3&&fall<=5.45)continue
        const a=island.land(x,z),b=island.land(x+dx*10,z+dz*10)
        const rock=(a==='rock'||b==='rock'||a==='quarry'||b==='quarry')
        const water=(a==='water'||b==='water'||island.land(x+dx*17,z+dz*17)==='water')
        const hazard=rock&&(steep>3.1||fall>5.45)||water&&(steep>1.3||a==='water'&&p.y>1.75)
        if(hazard)mask[i]=2
      }
      // Only a narrow neighbourhood of each exposure can become a barrier.
      // Avoid testing every ordinary verge against all nearby solids.
      for(let i=0;i<at.length;i++){
        if(!mask[i])continue
        if(mask[i]!==2&&mask[i-1]!==2&&mask[i-2]!==2&&mask[i+1]!==2&&mask[i+2]!==2){mask[i]=0;continue}
        const p=at[i],dx=side*Math.cos(p.h),dz=side*Math.sin(p.h)
        const crop=island.land(p.x+dx*7,p.z+dz*7)
        // Do not close a field just because there is a steep bank beyond it.
        if(crop==='grain'||crop==='pasture'||crop==='wheat'||urban(p.x,p.z)||
            island.shoulder(p.x,p.z)<1.17||obstacles.at(p.x,p.z,.74)||!clear(p,28)){mask[i]=0;continue}
        if(i&&mask[i-1]){
          const q=at[i-1],mx=(p.x+q.x)/2,mz=(p.z+q.z)/2
          if(island.shoulder(mx,mz)<1.15||obstacles.at(mx,mz,.54)||
              Math.abs(p.y-q.y)>1.05||distance(p,q)>5.5)mask[i]=0
        }
      }
      for(let i=0;i<at.length;i++){
        if(mask[i]!==2)continue
        let last=i,count=1
        for(let j=i+1;j<at.length&&mask[j]&&j<=last+4;j++)if(mask[j]===2){last=j;count++}
        const start=i
        i=last
        if(count<6)continue
        let lo=start,hi=last
        for(let t=0;t<2;t++){if(mask[lo-1]===1)lo--;if(mask[hi+1]===1)hi++}
        if(hi-lo<7)continue
        const nodes:Joint[]=[]
        for(let k=lo;k<=hi;k++){
          const dip=1-ease(Math.min(k-lo,hi-k)/2.35)
          const p=dip?site(road,at[k].s,side,reserve+dip*.36):at[k]
          nodes.push({...p,dip})
          touch(p,2.22,.25)
        }
        for(let k=1;k<nodes.length;k++){
          const u=nodes[k-1],v=nodes[k]
          const y=Math.min(u.y,v.y)
          const top=Math.max(u.y+.77-.81*u.dip,v.y+.77-.81*v.dip)
          obstacles.add('rail',(u.x+v.x)/2,y,(u.z+v.z)/2,distance(u,v)+.042,.305,
            Math.atan2(u.z-v.z,v.x-u.x),top-y)
        }
        strips.push({kind:'rail',nodes,style:0})
      }
    }
  }

  function board(road:Road,s:number,side:number,kind:Board['kind'],name:string,arrow=0,local=false){
    if(s<6||s>road.length-6)return false
    const height=kind==='town'?.79:kind==='turn'?.56:.69
    const w=height*(kind==='bend'?(name==='bend3'?3.515625:2.34375):aspect(name))
    for(const gap of [1.13,1.96,2.59]){
      const p=site(road,s,side,w*.5+gap)
      if(gap<1.9&&urban(p.x,p.z)>.03)continue
      if(!clear(p,kind==='turn'?21:25)||p.y<.72||island.shoulder(p.x,p.z)<w*.5+.99)continue
      if(boards.some(b=>distSq(b,p)<(kind==='bend'&&b.kind==='bend'?9:b.name===name?110:33)**2))continue
      if(obstacles.at(p.x,p.z,w*.5+.22))continue
      const d=(w*.5+.2)*side
      const dx=d*Math.cos(p.h),dz=d*Math.sin(p.h)
      if(Math.abs(island.height(p.x+dx,p.z+dz)-island.height(p.x-dx,p.z-dz))>.86)continue
      boards.push({...p,kind,name,arrow,w,height,local})
      touch(p,2.23,.27)
      return true
    }
    return false
  }
  // Mark an approach at the edge of the built-up area. The reverse side of
  // this very same plate shows the Danish red town-exit slash.
  for(const road of net.roads){
    if(road.kind==='street'||road.kind==='gravel'||road.length<72)continue
    let inside=urban(road.line[0].x,road.line[0].z)>0
    for(let s=4;s<road.length;s+=6){
      const p=sample(road.line,s),next=urban(p.x,p.z)>0
      if(inside===next)continue
      inside=next
      const side=inside?1:-1
      const q=sample(road.line,s+side*10)
      const block=districts.find(([x,z,w,h])=>((q.x-x)/w)**2+((q.z-z)/h)**2<1.06)
      if(!block)continue
      const center={x:block[0],z:block[1]},town=net.town(center)
      if(distance(center,town)>385)continue
      for(const d of [16,25,36,49,6,63,79,-5,-26,-39]){
        if(board(road,s-side*d,side,'town',town.name))break
      }
    }
  }
  // Standalone locality boards at the castle, the forest, the granite
  // quarry and the southern cape. These have no built-up-area exit mark.
  for(const [key,name] of [['slot','Hammershus'],['alm','Almindingen'],['vang','Vang'],['due','Dueodde']]){
    for(const l of net.graph.get(key)??[]){
      if(l.edge.kind==='gravel'&&key!=='vang')continue
      for(const d of [111,92,128,73,145,54]){
        if(board(l.edge,l.forward?d:l.edge.length-d,l.forward?-1:1,'town',name,0,true))break
      }
    }
  }
  const destination=destinations(net)
  function leave(link:Link){
    const r=link.edge
    return link.forward?heading(r,11):heading(r,r.length-11)+Math.PI
  }
  for(const [key,links] of net.graph){
    if(links.length<3)continue
    const [x,z]=net.data.nodes[key]
    if(urban(x,z)>.33)continue
    const approaches=links.filter(l=>l.edge.kind!=='street'&&l.edge.kind!=='gravel'&&l.edge.length>105)
      .sort((a,b)=>b.edge.width-a.edge.width||b.edge.length-a.edge.length)
    let made=0
    for(const arrival of approaches){
      const r=arrival.edge,side=arrival.forward?-1:1
      const options=links.filter(l=>l!==arrival&&l.edge.kind!=='street')
        .map(l=>({l,turn:angle(leave(l)-leave(arrival)-Math.PI)}))
        .filter(({turn})=>Math.abs(turn)>.54&&Math.abs(turn)<2.57)
        .sort((a,b)=>b.l.edge.width-a.l.edge.width||Math.abs(a.turn)-Math.abs(b.turn))
      for(const {l,turn} of options){
        const name=destination(key,l,arrival)
        if(!name||boards.some(b=>b.name===name&&distSq(b,{x,z})<145*145))continue
        if([36,47,59,28].some(d=>board(r,arrival.forward?d:r.length-d,side,'turn',name,Math.sign(turn)))){
          made++; break
        }
      }
      if(made>=(links.length>3?2:1))break
    }
  }
  // Place double-faced chevrons on the OUTSIDE of isolated tight bends.
  // Local maxima suppress duplicate signs through a long constant-radius arc.
  for(const r of net.roads){
    if(r.kind==='street'||r.length<77)continue
    const bends:{s:number,turn:number}[]=[]
    for(let s=27;s<r.length-26;s+=7){
      const turn=angle(heading(r,s+26)-heading(r,s-26))
      if(Math.abs(turn)<(r.kind==='gravel'?.50:.335))continue
      const p=sample(r.line,s)
      if(urban(p.x,p.z)||!clear(p,39))continue
      bends.push({s,turn})
    }
    const used:number[]=[]
    for(const {s,turn} of bends.sort((a,b)=>Math.abs(b.turn)-Math.abs(a.turn))){
      if(used.some(v=>Math.abs(v-s)<124))continue
      const side=-Math.sign(turn)
      let count=0
      for(const ds of (Math.abs(turn)>.56?[-16,0,16]:[-8,8])){
        // A left-hand verge in forward travel sees a right turn. The
        // opposite face points left for the reverse driver.
        if(board(r,s+ds,side,'bend',Math.abs(turn)>.46?'bend3':'bend2',Math.sign(turn)))count++
      }
      if(count)used.push(s)
    }
  }

  // Keep the agricultural survey independent of any extra delineators.
  // Both long farm frontages and shorter paddocks stop at side roads, field
  // lanes and clearings. Test the spans too, not just individual stakes.
  function frontage(r:Road,s:number,side:number,pitch:number,n:number,d:number,power:boolean){
    const nodes:Joint[]=[]
    for(let i=0;i<n&&s+i*pitch<r.length-20;i++){
      const p=site(r,s+i*pitch,side,d)
      if(urban(p.x,p.z)||!clear(p,28)||p.y<1.6||obstacles.at(p.x,p.z,power?1.88:.84)||
          island.shoulder(p.x,p.z)<(power?4:2.7))break
      const x=p.x+side*Math.cos(p.h)*4,z=p.z+side*Math.sin(p.h)*4
      const land=island.land(x,z)
      if(!['grass','grain','wheat','pasture'].includes(land)||Math.abs(island.height(x,z)-p.y)>1.18)break
      const last=nodes.at(-1)
      if(last){
        if(Math.abs(angle(last.h-p.h))>(power?.315:.15))break
        let free=true
        for(let j=1;j<(power?9:2);j++){
          const t=j/(power?9:2),u=mix(last.x,p.x,t),v=mix(last.z,p.z,t)
          if(reserved(u,v)||island.shoulder(u,v)<(power?3.7:2.5)||obstacles.at(u,v,power?1.96:.48)){free=false;break}
        }
        if(!free)break
      }
      nodes.push({...p,dip:0})
    }
    return nodes
  }

  function postSite(r:Road,s:number,side:number,offset:number){
    const p=site(r,s,side,offset)
    if(urban(p.x,p.z)||island.shoulder(p.x,p.z)<1.02||p.y<.6||obstacles.at(p.x,p.z,1.43)||
        !clear(p)||boards.some(b=>distSq(b,p)<6*6))return
    return p
  }

  const rng=random(886723)
  for(const r of net.roads){
    if(r.kind==='street'||r.length<100)continue
    // Keep the primary posts on the original chainage. Use their actual
    // gaps as a mask for the intermediate pairs on long, open straights.
    const spacing=r.kind==='coast'?41:r.kind==='main'?52:r.kind==='country'?63:79
    const runs:{s:number,mask:number}[]=[]
    for(let s=23+rng()*spacing*.76;s<r.length-18;s+=spacing){
      let mask=0
      for(const side of [-1,1]){
        const p=postSite(r,s,side,1.25)
        if(!p)continue
        posts.push(p)
        mask|=side===1?1:2
        touch(p,1.53,.14)
      }
      runs.push({s,mask})
    }
    const openStations:number[]=[]
    if(r.kind!=='gravel'){
      for(let i=1;i<runs.length;i++){
        const a=runs[i-1],b=runs[i]
        if(!(a.mask&b.mask))continue
        const s=(a.s+b.s)*.5
        const h=heading(r,s,6)
        const bend=Math.abs(angle(h-heading(r,a.s,6)))+Math.abs(angle(heading(r,b.s,6)-h))
        if(bend>.225)continue
        const left=postSite(r,s,-1,1.15),right=postSite(r,s,1,1.15)
        if(!left||!right)continue
        // At least one clear sightline across pasture, grain, or open sea.
        // Leave the tighter tunnels of trees to the rhythm of their trunks.
        const open=(p:Site)=>{
          const dx=Math.cos(h)*p.side,dz=Math.sin(h)*p.side
          const land=island.land(p.x+dx*7,p.z+dz*7)
          return land!=='forest'&&land!=='town'&&!obstacles.at(p.x+dx*3,p.z+dz*3,1.6)
        }
        if(!open(left)&&!open(right))continue
        posts.push(left,right)
        touch(left,1.53,.14);touch(right,1.53,.14)
        openStations.push(s)
      }
    }

    // Only the open arable valleys receive farm frontage, with natural gaps
    // for entrances. Reject pole spans which would cross a bend or a building.
    for(let s=38+rng()*235;s<r.length-60;){
      const side=rng()>.5?1:-1
      const power=r.kind!=='gravel'&&rng()<(r.kind==='main'?.58:.32)
      const pitch=power?32+rng()*5:3.34+rng()*.51
      const n=power?7+Math.floor(rng()*9):15+Math.floor(rng()*29)
      const d=power?6+rng()*4:3.3+rng()*2.5
      const nodes=frontage(r,s,side,pitch,n,d,power)
      if(nodes.length>=(power?4:10)){
        strips.push({kind:power?'wire':'fence',nodes,style:rng()})
        for(const p of nodes)touch(p,power?2.45:1.68,power?.27:.22)
        s+=pitch*nodes.length
      }
      s+=106+rng()*179
    }

    // A few shorter paddocks on exposed ground. An empty approach at each
    // end gives a clear line out into the field. Use the same streamable
    // geometry as the island's other stock fences and avoid the power lines.
    const farm=random(182553+r.id*9271)
    let last=-185
    for(const s of openStations){
      if(s-last<174||farm()>.38)continue
      const side=farm()>.5?1:-1
      const n=7+Math.floor(farm()*7),pitch=3.12+farm()*.58
      const half=(n-1)*pitch*.5
      if(strips.some(({nodes})=>nodes[0].road===r.id&&nodes[0].side===side&&
          nodes[0].s<s+half+26&&nodes[nodes.length-1].s>s-half-26))continue
      const nodes=frontage(r,s-half,side,pitch,n,2.93+farm()*1.14,false)
      if(nodes.length<n)continue
      strips.push({kind:'fence',nodes,style:.42+farm()*.58})
      for(const p of nodes)touch(p,1.63,.19)
      last=s
    }
  }
  return {boards,posts,strips}
}


type Atlas=Record<string,[number,number,number,number]>
type V=T.Vector3
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const up=v(0,1,0),east=v(1,0,0)
const shifted=(p:V,d:V,n:number)=>p.clone().addScaledVector(d,n)
const tintCache=new Map<number,T.Color>()
function tint(rgb:number){
  let c=tintCache.get(rgb)
  if(!c){c=new T.Color(rgb);tintCache.set(rgb,c)}
  return c
}
const white=0xffffff,ivory=0xf7f1de,red=0xc02523,orange=0xff9a22,dark=0x262524

/** Local axes of an upright object viewed from an approaching vehicle. */
function frame(p:Site,h=p.h){
  const c=Math.cos(h),s=Math.sin(h)
  return (right:number,y:number,front=0)=>v(p.x+c*right-s*front,p.y+y,p.z+s*right+c*front)
}

/** A single shared finish per cell. All hard-edge normals are formed as we
 * stamp the profiles, so no geometry merges, tangents or shader variants
 * are needed at render time. The same texture coordinates address both maps. */
class Batch {
  private data:number[]=[]
  private index:number[]=[]
  private a=v(0,0,0)
  private b=v(0,0,0)
  constructor(readonly sheet:Atlas,readonly near:boolean){}
  quad(a:V,b:V,c:V,d:V,key:string,color=white,rev=false,v0=0,v1=1){
    const [x,y,w,h]=this.sheet[key]
    const l=(rev?x+w:x)/2048,r=(rev?x:x+w)/2048
    const bot=1-(y+h*(1-v0))/1024,top=1-(y+h*(1-v1))/1024
    const n=this.a.subVectors(b,a).cross(this.b.subVectors(c,a)).normalize()
    const {x:nx,y:ny,z:nz}=n, {r:cr,g:cg,b:cb}=tint(color)
    const i=this.data.length/11
    this.data.push(
      a.x,a.y,a.z,nx,ny,nz,l,bot,cr,cg,cb,
      b.x,b.y,b.z,nx,ny,nz,r,bot,cr,cg,cb,
      c.x,c.y,c.z,nx,ny,nz,r,top,cr,cg,cb)
    this.index.push(i,i+1,i+2)
    if(d!==c){
      this.data.push(d.x,d.y,d.z,nx,ny,nz,l,top,cr,cg,cb)
      this.index.push(i,i+2,i+3)
    }
  }
  tri(a:V,b:V,c:V,color:number){this.quad(a,b,c,c,'solid',color)}
  /** A lengthwise extrusion, so the grain follows the timber even on braces. */
  beam(a:V,b:V,width:number,height:number,key:string,color=white,axis=up){
    const d=b.clone().sub(a).normalize()
    const z=d.clone().cross(Math.abs(d.dot(axis))>.99?east:axis).normalize()
    const y=z.clone().cross(d).multiplyScalar(height*.5)
    z.multiplyScalar(width*.5)
    const a0=a.clone().sub(y).add(z),a1=a.clone().add(y).add(z)
    const b0=b.clone().sub(y).add(z),b1=b.clone().add(y).add(z)
    z.multiplyScalar(2)
    const a2=a1.clone().sub(z),a3=a0.clone().sub(z)
    const b2=b1.clone().sub(z),b3=b0.clone().sub(z)
    this.quad(a0,b0,b1,a1,key,color)
    this.quad(a2,b2,b3,a3,key,color)
    this.quad(a1,b1,b2,a2,key,color)
    this.quad(a3,b3,b0,a0,key,color)
    const end=key==='wood'||key==='tar'?'end':key
    this.quad(a3,a0,a1,a2,end,color)
    this.quad(b0,b3,b2,b1,end,color)
  }
  /** Turned poles, insulators, spindles and hex bolts. */
  rod(a:V,b:V,r:number,tip:number,key:string,color=white,n=6){
    const d=b.clone().sub(a).normalize()
    const z=d.clone().cross(Math.abs(d.y)>.99?east:up).normalize()
    const y=z.clone().cross(d)
    let e=shifted(a,y,r),f=shifted(b,y,tip)
    const first=f
    for(let i=1;i<=n;i++){
      const t=2*Math.PI*i/n
      const axis=y.clone().multiplyScalar(Math.cos(t)).addScaledVector(z,Math.sin(t))
      const g=shifted(a,axis,r),h=shifted(b,axis,tip)
      this.quad(e,f,h,g,key,color,false,(i-1)/n,i/n)
      if(i>1&&i<n)this.quad(first,f,h,h,key==='tar'?'end':key,color)
      e=g;f=h
    }
  }
  /** An unclipped pair of crossed strips, for wires well below pixel size. */
  cord(a:V,b:V,w:number,color:number){
    this.quad(a,b,shifted(b,up,w),shifted(a,up,w),'solid',color)
    if(this.near){
      const offset=b.clone().sub(a).cross(up).normalize().multiplyScalar(w*.6)
      this.quad(a.clone().sub(offset),b.clone().sub(offset),b.clone().add(offset),a.clone().add(offset),'solid',color)
    }
  }
  bake(){
    const geo=new T.BufferGeometry()
    const data=new T.InterleavedBuffer(new Float32Array(this.data),11)
    const attr=(name:string,size:number,start:number)=>geo.setAttribute(name,new T.InterleavedBufferAttribute(data,size,start))
    attr('position',3,0);attr('normal',3,3);attr('uv',2,6);attr('color',3,8)
    geo.setIndex(this.index)
    geo.computeBoundingSphere()
    return geo
  }
}

function plate(b:Batch,p:Board,island:Island){
  const facing=p.kind==='bend'?p.h:p.h+(p.side<0?Math.PI:0)
  const at=frame(p,facing)
  const l=-p.w/2,r=-l,lo=p.kind==='bend'?.87:p.kind==='turn'?1.47:1.28,hi=lo+p.height
  const depth=.052
  const text=p.kind==='town'?'in:'+p.name:p.kind==='turn'?'to:'+p.name:p.name
  const reverse=p.kind==='bend'&&p.arrow<0
  b.quad(at(l,lo,depth),at(r,lo,depth),at(r,hi,depth),at(l,hi,depth),text,white,reverse)
  b.quad(at(r,lo,-depth),at(l,lo,-depth),at(l,hi,-depth),at(r,hi,-depth),
    p.kind==='turn'||p.local?'back':text,white,p.kind==='bend'&&!reverse)
  if(p.kind==='town'&&!p.local){
    const d=-depth-.004
    b.quad(at(r*.836,lo,d),at(r*.622,lo,d),at(l*.836,hi,d),at(l*.622,hi,d),'solid',red)
  }
  if(b.near){
    b.quad(at(l,hi,depth),at(r,hi,depth),at(r,hi,-depth),at(l,hi,-depth),'steel')
    b.quad(at(l,lo,-depth),at(r,lo,-depth),at(r,lo,depth),at(l,lo,depth),'back')
    for(const edge of [l,r])b.quad(at(edge,lo,depth),at(edge,lo,-depth),at(edge,hi,-depth),at(edge,hi,depth),'steel')
  }
  if(p.kind==='turn'){
    const q=p.arrow*r,tip=q+p.arrow*p.height*.6,cy=(lo+hi)*.5
    b.tri(at(q,lo,depth),at(q,hi,depth),at(tip,cy,depth),ivory)
    b.tri(at(q,lo,-depth),at(q,hi,-depth),at(tip,cy,-depth),0x868986)
    // Border follows the actual pressed point of the fingerpost.
    const tipBorder=tip-p.arrow*.026,d=depth+.005
    for(const a of [-1,1]){
      const t=cy+a*p.height*.477
      b.quad(at(q,t,d),at(q,t-a*.029,d),at(tipBorder-p.arrow*.043,cy,d),at(tipBorder,cy,d),'solid',red)
      if(b.near){
        const y=a===1?hi:lo
        b.quad(at(q,y,depth),at(tip,cy,depth),at(tip,cy,-depth),at(q,y,-depth),'steel')
      }
    }
    const tail=-q+p.arrow*.016
    b.quad(at(tail,lo+.014,d),at(tail+p.arrow*.026,lo+.014,d),at(tail+p.arrow*.026,hi-.014,d),at(tail,hi-.014,d),'solid',red)
    if(b.near)for(const y of [lo+.11,hi-.11])b.beam(at(l+.07,y,-.066),at(r-.07,y,-.066),.024,.034,'steel')
  }
  if(p.local&&b.near)for(const y of [lo+.139,hi-.139])b.beam(at(l+.081,y,-.066),at(r-.081,y,-.066),.024,.034,'steel')
  const twin=p.kind!=='turn'
  for(const x of (twin?[l*.78,r*.78]:[0])){
    const z=twin&&!p.local?0:-.118
    const base=at(x,0,z),ground=island.height(base.x,base.z)-p.y
    const end=twin&&!p.local?lo+.022:hi-.035,radius=twin?.042:.059
    if(b.near){
      b.rod(at(x,ground-.29,z),at(x,end,z),radius,radius,'steel',white,8)
      for(const y of (twin?[lo-.057]:[lo+.11,hi-.11])){
        b.rod(at(x,y-.027,z),at(x,y+.027,z),radius+.011,radius+.011,'back')
      }
      b.rod(at(x,ground-.08,z),at(x,ground+.165,z),radius+.014,radius+.008,'back',0x999389)
      if(!twin)b.rod(at(x,hi-.039,z),at(x,hi-.001,z),radius+.002,radius-.006,'back')
    }else b.beam(at(x,ground-.52,z),at(x,end,z),radius*2.35,radius*2.35,'back')
  }
}

function post(b:Batch,p:Site){
  const at=frame(p,p.h+(p.side<0?Math.PI:0))
  const d=.053
  const age=Math.floor((p.s+113*p.road)/31)%7
  const enamel=age===2?0xeee7d7:age===6?0xf9f3ea:white
  function section(y0:number,y1:number,r0:number,r1:number,key:string,col:number){
    for(const s of [-1,1]){
      const z=d*s
      b.quad(at(-r0,y0,z),at(r0,y0,z),at(r1,y1,z),at(-r1,y1,z),key,col)
      if(b.near)b.quad(at(s*r0,y0,d),at(s*r0,y0,-d),at(s*r1,y1,-d),at(s*r1,y1,d),key,col)
    }
  }
  // The stripe, cap and band occupy separate faces to prevent a shimmering
  // overlay on the long straights. The base is deliberately slightly wider.
  if(b.near){
    section(-.31,.102,.091,.088,'paint',0x5c574a)
    section(.102,.609,.088,.079,'paint',enamel)
    section(.609,.665,.079,.078,'solid',red)
    section(.665,.745,.078,.076,'paint',enamel)
  }else{
    // At distance the narrow side faces collapse to one tapered plane
    // each. Keep an actual dark band and reflectors on both approaches.
    section(-.34,.745,.092,.076,'paint',enamel)
    for(const s of [-1,1])b.quad(at(s*.092,-.34,d),at(s*.092,-.34,-d),
      at(s*.072,1.016,-d),at(s*.072,1.016,d),'paint',enamel)
  }
  section(.745,.948,.076,.073,'solid',dark)
  if(b.near){
    section(.948,.984,.073,.072,'paint',enamel)
    section(.984,1.016,.072,.054,'paint',enamel)
    b.quad(at(-.054,1.016,d),at(.054,1.016,d),at(.054,1.016,-d),at(-.054,1.016,-d),'paint',enamel)
  }else section(.948,1.016,.073,.072,'paint',enamel)
  // Opposite faces pick up amber light on the right, white on the left.
  for(const s of [-1,1]){
    const z=(d+(b.near?.014:.028))*s
    if(b.near)b.quad(at(-.058,.768,z*.9),at(.058,.768,z*.9),at(.058,.925,z*.9),at(-.058,.925,z*.9),'steel')
    b.quad(at(-.046,.784,z),at(.046,.784,z),at(.046,.909,z),at(-.046,.909,z),'glass',s>0?orange:white)
  }
}

// Galvanised double-wave profile. Each joint has one local transverse frame
// shared by both spans, including the joins split across streaming cells.
const corrugated=[
  [.031,.358],[.037,.389],[-.089,.451],[-.103,.467],[-.103,.486],[-.092,.504],
  [-.032,.549],[-.026,.568],[-.033,.585],[-.094,.634],[-.105,.651],[-.105,.675],
  [-.093,.692],[.037,.754],[.032,.784]
]
const distant=[[.023,.365],[-.092,.478],[-.033,.567],[-.095,.658],[.026,.77]]
const outward=(p:Joint)=>frame(p,p.h+(p.side<0?Math.PI:0))
function rail(b:Batch,nodes:Joint[],i:number){
  const u=nodes[i],p=nodes[i+1],a=outward(u),f=outward(p)
  const section=b.near?corrugated:distant
  const shade=i%11===5?0xf3efeb:i%7===1?0xf4f5f4:white
  const d0=u.dip*.81,d1=p.dip*.81
  for(let k=1;k<section.length;k++){
    const [x0,h0]=section[k-1],[x1,h1]=section[k]
    b.quad(a(x0,h0-d0),f(x0,h0-d1),f(x1,h1-d1),a(x1,h1-d0),
      'steel',b.near&&(k===7||k===8)?0xbcbebd:shade,!!(i&1),(h0-.35)/.44,(h1-.35)/.44)
  }
  if(p.dip>.95)return
  const cap=.738-d1
  if(!b.near){
    b.beam(f(.094,-.37),f(.094,cap),.155,.109,'back')
    return
  }
  // Folded steel post with a small stand-off block, folded seam and two
  // exposed fastening heads along the bottom of the central valley.
  const y=.564-d1
  b.beam(f(.096,-.32),f(.096,cap),.131,.089,'back')
  b.beam(f(.001,y),f(.068,y),.16,.104,'back',0xc7c5c2)
  b.beam(f(.061,cap-.017),f(.129,cap-.017),.16,.065,'steel')
  for(const z of [-.067,.067]){
    b.rod(f(-.026,y,z),f(-.033,y,z),.032,.032,'back',0x9e9c97,7)
    b.rod(f(-.033,y,z),f(-.052,y,z),.024,.022,'steel',0xf3f3f1,6)
  }
  if(i%3===0){
    for(let k=1;k<section.length;k++){
      const [x0,h0]=section[k-1],[x1,h1]=section[k]
      b.quad(f(x0-.004,h0-d1,-.005),f(x0-.004,h0-d1,.001),
        f(x1-.004,h1-d1,.001),f(x1-.004,h1-d1,-.005),'back',0xe8e5de)
    }
  }
  if(i%4===2&&p.dip===0){
    b.beam(f(.062,.713),f(.062,.937),.045,.136,'steel')
    for(const s of [-1,1]){
      const z=s*.027
      b.quad(f(.002,.817,z),f(.122,.817,z),f(.122,.914,z),f(.002,.914,z),'solid',dark)
      b.quad(f(.013,.827,z*1.1),f(.111,.827,z*1.1),f(.111,.904,z*1.1),f(.013,.904,z*1.1),'glass',s>0?orange:white)
    }
  }
}
function farm(b:Batch,strip:Strip,i:number){
  const railFence=strip.style>.39
  // On shorter stock fences, leave a cart-width opening between a pair
  // of white-tipped straining posts. The diagonal stays face the rails.
  const gap=strip.nodes.length<14&&strip.style>.688?Math.floor((strip.nodes.length-1)/2):-3
  const u=strip.nodes[i],p=strip.nodes[i+1],a=outward(u),f=outward(p)
  const tone=strip.style<.33?0xdacfbb:strip.style>.9?0xf6f5f4:0xd9d3ca
  function upright(n:number){
    const c=outward(strip.nodes[n]),tilt=.032*Math.sin(n*2.914+strip.style)
    const entrance=n===gap||n===gap+1
    const h=1.148+.034*Math.cos(n*4.74)+(entrance?.128:0)
    if(b.near){
      b.rod(c(0,-.29),c(tilt,h),.091,.074,'wood',tone,7)
      b.rod(c(0,-.19),c(tilt*.18,.18),.095,.091,'tar',0x907c67,7)
      if(entrance){
        b.rod(c(tilt*.86,h-.162),c(tilt,h+.01),.08,.075,'paint',ivory,7)
        b.rod(c(tilt*.62,.764),c(tilt*.7,.828),.091,.089,'steel',0xb9ae9c)
      }
    }else b.beam(c(0,-.4),c(tilt,h),.146,.146,'wood',tone)
  }
  if(!i)upright(0)
  upright(i+1)
  if(i===gap)return
  if(railFence){
    for(const y of [.49,.95]){
      if(b.near)b.beam(a(-.084,y),f(-.084,y),.047,.139,'wood',tone)
      else b.quad(a(-.084,y-.072),f(-.084,y-.072),f(-.084,y+.072),a(-.084,y+.072),'wood',tone)
    }
  }else if(b.near){
    for(const y of [.43,.702,.986])b.cord(a(-.083,y),f(-.083,y),.014,0x443b33)
  }
  if((i===0||i===strip.nodes.length-2||Math.abs(i-gap)===1)&&b.near){
    const left=i===0||i===gap+1
    const start=left?a:f,end=left?f:a
    b.beam(start(.053,.983),end(.052,.126),.055,.083,'tar',0xe8e5e3)
  }
}

function linePole(b:Batch,strip:Strip,i:number){
  const nodes=strip.nodes
  const top=7.21+strip.style*.49
  const height=(k:number)=>top+.081*Math.sin(k*2.1)
  const pins=[-1.11,0,1.11]
  function mast(k:number){
    const p=nodes[k],f=outward(p),h=height(k)
    const tone=k%3===0?0xeedcd0:white
    if(b.near){
      b.rod(f(0,-.55),f(0,h),.174,.103,'tar',tone,9)
      b.rod(f(0,-.25),f(0,.58),.177,.172,'tar',0x686460,9)
      b.rod(f(0,h-.154),f(0,h-.038),.121,.119,'back',0x9f9b88,8)
      for(const sign of [-1,1]){
        b.beam(f(0,h-.76,.115),f(.743*sign,h-.052,.129),.036,.051,'back',0xafaea6)
      }
      b.rod(f(0,h-.76,.129),f(0,h-.76,.169),.034,.034,'steel')
    }else b.beam(f(0,-.77),f(0,h),.249,.249,'tar',tone)
    b.beam(f(-1.28,h,.145),f(1.28,h,.145),.141,.163,'wood',0xbcb2a8)
    for(const x of pins){
      if(b.near){
        b.rod(f(x,h+.064,.145),f(x,h+.224,.145),.037,.03,'back')
        for(const y of [.172,.239,.303]){
          b.rod(f(x,h+y,.145),f(x,h+y+.066,.145),.097,.064,'glass',x?0x8caaa2:0xbab9b1)
        }
      }else b.beam(f(x,h+.06,.145),f(x,h+.37,.145),.139,.139,'back')
    }
  }
  if(!i)mast(0)
  mast(i+1)
  const f=outward(nodes[i]),g=outward(nodes[i+1])
  const steps=b.near?10:4
  for(const x of pins){
    const a=f(x,height(i)+.329,.145),c=g(x,height(i+1)+.329,.145)
    let u=a
    for(let j=1;j<=steps;j++){
      const t=j/steps,q=a.clone().lerp(c,t)
      q.y-=(.69+.14*strip.style+.05*x)*4*t*(1-t)
      b.cord(u,q,b.near?.024:.033,0x282425)
      u=q
    }
  }
}


const cellSize=144
type Cell={
  x:number,z:number,print:((batch:Batch)=>void)[],
  levels:[T.Mesh?,T.Mesh?],active?:T.Mesh,last:number,
  power:boolean
}

/** One visible draw per occupied road cell regardless of prop count. The two
 * immutable LODs are allocated on demand, with hysteresis and a short cache
 * so reversing into a recently visited cell does not trigger a rebuild. */
export async function createRoadside(island:Island,net:Network,obstacles:Obstacles){
  const load=new T.TextureLoader()
  const [color,surface,atlas]=await Promise.all([
    load.loadAsync('./roadside/enamel.webp'),
    load.loadAsync('./roadside/surface.webp'),
    fetch('./roadside/atlas.json').then(r=>r.json() as Promise<Atlas>)
  ])
  color.colorSpace=T.SRGBColorSpace;color.anisotropy=8
  surface.anisotropy=2
  const material=new T.MeshStandardMaterial({name:'Enamel, zinc and timber',map:color,
    roughness:1,roughnessMap:surface,metalness:1,metalnessMap:surface,
    vertexColors:true,side:T.DoubleSide})
  const plan=surveyRoadside(island,net,obstacles)
  const group=new T.Group()
  group.name='Bornholm · roadside'
  const cells=new Map<number,Cell>(),cache=new Set<Cell>()
  const key=(i:number,j:number)=>i+j*256
  function cell(p:XZ){
    const i=Math.floor(p.x/cellSize),j=Math.floor(p.z/cellSize)
    const k=key(i,j)
    let c=cells.get(k)
    if(!c){
      c={x:(i+.5)*cellSize,z:(j+.5)*cellSize,print:[],levels:[],last:0,power:false}
      cells.set(k,c)
    }
    return c
  }
  for(const p of plan.boards)cell(p).print.push(b=>plate(b,p,island))
  for(const p of plan.posts)cell(p).print.push(b=>post(b,p))
  for(const strip of plan.strips){
    for(let i=0;i<strip.nodes.length-1;i++){
      const c=cell(strip.nodes[i])
      if(strip.kind==='wire')c.power=true
      c.print.push(b=>{
        if(strip.kind==='rail')rail(b,strip.nodes,i)
        else if(strip.kind==='wire')linePole(b,strip,i)
        else farm(b,strip,i)
      })
    }
  }
  group.userData.survey={cells:cells.size,boards:plan.boards.length,posts:plan.posts.length,strips:plan.strips.length}
  function build(c:Cell,level:number){
    const b=new Batch(atlas,level===1)
    for(const stamp of c.print)stamp(b)
    const mesh=new T.Mesh(b.bake(),material)
    mesh.matrixAutoUpdate=false
    mesh.castShadow=b.near
    mesh.receiveShadow=true
    mesh.name='Verge '+c.x+','+c.z+(b.near?' · close':'')
    return mesh
  }
  function release(c:Cell){
    for(const m of c.levels)if(m)retire(m)
    c.levels=[];cache.delete(c)
  }
  let x=-Infinity,z=-Infinity,previous=-1,step=0
  const pos=new T.Vector3()
  function update(camera:T.Camera,_t:number,scale=1){
    camera.getWorldPosition(pos)
    if((pos.x-x)**2+(pos.z-z)**2<81&&Math.abs(previous-scale)<.04)return
    step++
    x=pos.x;z=pos.z;previous=scale
    const radius=clamp(395*scale,290,540)+cellSize*.7
    const reach=radius+117
    const near=clamp(109*scale,84,151)+cellSize*.69
    for(let j=Math.floor((z-reach)/cellSize);j<=(z+reach)/cellSize;j++){
      for(let i=Math.floor((x-reach)/cellSize);i<=(x+reach)/cellSize;i++){
        const c=cells.get(key(i,j))
        if(!c)continue
        const d=(x-c.x)**2+(z-c.z)**2
        if(d>(radius+(c.power?117:0))**2)continue
        c.last=step
        const level=d<(near+(c.active&&c.active===c.levels[1]?25:0))**2?1:0
        const m=c.levels[level]??=build(c,level)
        if(m!==c.active){
          if(c.active)group.remove(c.active)
          c.active=m
          group.add(m);cache.add(c)
        }
      }
    }
    for(const c of cache){
      if(c.last===step)continue
      if(c.active){group.remove(c.active);c.active=undefined}
      if(step-c.last>18||cache.size>104)release(c)
    }
  }
  function dispose(){
    group.clear()
    for(const c of cache)release(c)
    cells.clear()
    material.dispose();color.dispose();surface.dispose()
  }
  return {group,update,dispose,survey:plan}
}
