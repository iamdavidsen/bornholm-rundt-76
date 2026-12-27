import type {Network} from './network'
import {project} from '../race/line'
import {Island,PITCH,STRIDE} from './terrain'
import type {Obstacles} from './obstacles'
import type {Flora} from './flora'
import type {Stratum} from './geology'
import {clamp,ease,mix,random,TAU} from '../math'

/** Rytterknægten, EPSG:25833 → island grid. The lookout's real position
 * is (3733.96,5442.69). Its architecture keeps human scale on the compressed
 * island. The two drives and wider apron are fictional racing adaptations.
 * The meadow and outcrop follow the steep side of the Echo Valley stage.
 * Layout studies: Skråfoto 9 Apr 2023 / 24 Mar 2025, no imagery embedded.
 */
export const lookout={x:3734,z:5443}
export const echoValley={x:3825,z:5545}
const azimuth=.197,c=Math.cos(azimuth),s=Math.sin(azimuth)
export function summitPoint(u:number,v:number){
  return {x:lookout.x+c*u+s*v,z:lookout.z-s*u+c*v}
}
function inverse(x:number,z:number){
  x-=lookout.x;z-=lookout.z
  return {u:c*x-s*z,v:s*x+c*z}
}
function segment(u:number,v:number,x:number,z:number,a:number,b:number){
  const t=clamp(((u-x)*(a-x)+(v-z)*(b-z))/((a-x)**2+(b-z)**2),0,1)
  return Math.hypot(u-x-t*(a-x),v-z-t*(b-z))
}
function clearing(u:number,v:number){
  const west=segment(u,v,-38,-41,-21,-7)-5.9
  const east=segment(u,v,37,-32,21,-8)-6.3
  const court=Math.hypot(u*.627,v+2.6)-18.9+.43*Math.sin(u*.32+v*.11)
  const foot=segment(u,v,1,-29,1,-15)-2
  return Math.min(west,east,court,foot)
}
const kiosk={u:15.6,v:14.15,width:12.4,depth:5.2}
const tables=[[-4.7,1.3,1.53],[4.8,1.6,-1.47],[12.9,9.3,.09],[17,9.5,-.05],[-19.2,12,-.29]] as const
const signs=[[-19.5,-21.5,.986],[19.4,-20,-.94]] as const
const logs=[[-2.2,-4.2,1.6],[2.3,-4.1,1.68],[-3.8,2.95,.05],[3.6,2.95,0]] as const
type Shelf={x:number,z:number,y:number,face:number,base:number,crown:number,cut:number,brook:number}
const start=3590,stop=3870
const bounds=(x:number,z:number)=>x>=3535&&x<=3920&&z>=5320&&z<=5650

/** Sample the eastward gravel stage in a fixed X frame. The terrain, the
 * visible sheet of granite, the topsoil, and its collision face share the
 * same profiles. Folds and notches continue across neighbouring sections. */
function valley(island:Island,net:Network){
  const line=net.course([[19,'krattet','eko']])
  const profile:Shelf[]=[]
  let index=0
  for(let x=start;x<=stop;x++){
    while(index+2<line.length&&line[index+1].x<x)index++
    const a=line[index],b=line[index+1]
    const z=mix(a.z,b.z,(x-a.x)/Math.max(.01,b.x-a.x))
    const y=island.height(x,z)
    const cut=ease((x-start)/64)*ease((stop-x)/52)
    const face=z-21.4-2.7*Math.sin(x*.067)-1.9*Math.sin(x*.114)-.54*Math.sin(x*.342)
    const base=y+1.6+.95*Math.sin(x*.127)+.53*Math.cos(x*.318)
    const cliff=5.9+4.46*Math.sin(x*.099)+2.37*Math.cos(x*.159)
    const top=island.height(x,face-14)
    const notch=1-.65*ease((15-Math.abs(x-3717))/14)-.5*ease((11-Math.abs(x-3795))/10)
    const crown=base+Math.max(1.3,.653*(top-base)+.42*cliff)*cut*notch
    const brook=z+23+4.8*Math.sin(x*.056)+2.1*Math.cos(x*.181)
    profile.push({x,z,y,face,base,crown,cut,brook})
  }
  return profile
}
function ridgeAt(profile:readonly Shelf[],x:number){
  return profile[clamp(Math.round(x)-start,0,profile.length-1)]
}
const brookWeight=(x:number)=>ease((x-3690)/21)*ease((3851-x)/27)
export function walk(v:number){
  const x=3773+3.2*Math.sin((v+3)*.142)+2.35*Math.cos((v-1)*.084)
  return {x,z:5525+v}
}
function exposed(x:number,z:number,line:Shelf[]){
  if(x<=start||x>=stop)return false
  const q=ridgeAt(line,x)
  // A scalloped tree line leaves natural gaps to see the ridge and meadow.
  return q.cut>.04&&z>q.face-6.1+2.7*Math.sin(x*.27)&&
    z<q.z+9+brookWeight(x)*(21+4.7*Math.sin(x*.093))
}
function remove(x:number,z:number,line:Shelf[]){
  if(!bounds(x,z))return false
  const {u,v}=inverse(x,z)
  const lawn=Math.hypot(u*.59,v+5)-23.9+1.44*Math.sin(u*.21+v*.18)
  return exposed(x,z,line)||clearing(u,v)<4.4||lawn<0||
    (Math.abs(u)<55&&v>-36&&v<-7&&Math.abs(u)<4-v*1.52)
}

/** Called after deterministic forest and rock generation. Local earthworks
 * leave those generators' random streams and the rest of the island alone. */
export function makeUplands(island:Island,net:Network,solid:Obstacles,flora:Flora,geology:Stratum[]){
  const line=valley(island,net)
  const {dirt,cover,elevation,shade}=island
  const level=island.height(lookout.x,lookout.z)-.34
  const approach=net.roads.find(r=>r.a==='taarn'&&r.b==='alm')
  const ground=(u:number,v:number)=>level-.007*u+.005*v
  for(let z=5368;z<=5644;z+=PITCH)for(let x=3580;x<=3880;x+=PITCH){
    const k=x/PITCH+z/PITCH*STRIDE
    const {u,v}=inverse(x,z)
    const d=clearing(u,v)
    const off=Math.min(island.road[k],dirt[k])*.0625
    let h=elevation[k]*.005
    if(remove(x,z,line))shade[k]=Math.round(shade[k]*.08)
    if(d<11){
      // The signed-distance grid saturates at 8 m. Use the actual curve
      // beyond that, leaving every original lane and both shoulders intact.
      const distance=approach?project(approach.line,x,z,290,142).distance-approach.width*.5:off
      const blend=ease((11-d)/10)*ease((distance-2.82)/11.5)
      h=mix(h,ground(u,v),blend)
      if(d<7.8){
        // Preserve the main road. Additional gravel affects both the tyre
        // samples and signed-distance surface, including both driveway mouths.
        if(off>=-.17)dirt[k]=Math.min(dirt[k],Math.max(-127,Math.round(d*16)))
        if(d<3.7&&off>1)cover[k]=1
      }
    }
    if(x>=start&&x<=stop&&off>3.9){
      const q=ridgeAt(line,x),t=q.face-z
      if(t>=-11&&t<24&&q.cut>0){
        const edge=ease((t+11)/8)*ease((24-t)/15)*ease((off-3.9)/3.7)*ease(q.cut*3)
        const foot=q.base+.063*t
        const rise=mix(foot,q.crown+.21*Math.sin(z*.43),ease((t-.55)/4.3))
        h=mix(h,rise,edge)
        if(edge>.44&&t>=-1.64&&t<=8)cover[k]=5
        if(edge>.51&&t< -1.64)cover[k]=1
      }
      if(z>q.z&&z<q.z+44){
        const w=brookWeight(x),d=Math.abs(z-q.brook)
        const meadow=w*ease((39-(z-q.z))/11)*ease((off-4)/4)
        const pitch=mix(h,q.y-.24-.042*(z-q.z),meadow*.78)
        h=pitch-w*.41*ease((4.3-d)/3.45)
        if(meadow>.25)cover[k]=7
        if(d<1.6&&w>.35){cover[k]=5;shade[k]=114}
        const planks=walk(z-5525)
        if(z>=5532&&z<5558&&Math.abs(x-planks.x)<2.33){
          cover[k]=8
          dirt[k]=Math.min(dirt[k],Math.round(16*(Math.abs(x-planks.x)-1.21)))
        }
      }
    }
    elevation[k]=Math.round(200*h)
  }
  // The contact for each retained plant is moved by the same height as
  // its mesh. No near-camera foliage vanishes as the driver enters a site.
  for(const copse of flora.values()){
    if(!bounds(copse.x,copse.z))continue
    copse.items=copse.items.filter(p=>{
      if(remove(p.x,p.z,line))return false
      p.y=island.height(p.x,p.z)-.06
      return true
    })
  }
  for(const [key,items] of solid.bins){
    if(!bounds((key%1024)*32,(key>>10)*32))continue
    const rest=items.filter(o=>{
      if(o.kind!=='tree'&&o.kind!=='rock')return true
      if(remove(o.x,o.z,line))return false
      if(o.kind==='tree'){
        const y=island.height(o.x,o.z)-.45
        o.top+=y-o.y;o.y=y
      }
      return true
    })
    if(rest.length)solid.bins.set(key,rest)
    else solid.bins.delete(key)
  }
  for(let i=geology.length-1;i>=0;i--){
    const p=geology[i]
    if(remove(p.x,p.z,line))geology.splice(i,1)
  }

  function site(u:number,v:number,rot=0){
    const {x,z}=summitPoint(u,v)
    return {x,y:island.height(x,z),z,yaw:azimuth+rot}
  }
  const tower=site(0,0),shop=site(kiosk.u,kiosk.v)
  solid.add('building',tower.x,tower.y-.36,tower.z,5.75,5.75,azimuth,22.4)
  solid.add('building',shop.x,shop.y-.43,shop.z,kiosk.width,kiosk.depth,azimuth,5.93)
  island.occlude(tower.x,tower.z,7,.93)
  for(let j=-1;j<=1;j++){
    const p=site(kiosk.u+j*4.6,kiosk.v)
    island.occlude(p.x,p.z,5.59,.81)
  }
  const benches=tables.map(([u,v,r])=>{
    const p=site(u,v,r)
    solid.add('wall',p.x,p.y-.14,p.z,2.22,1.51,p.yaw,1)
    island.occlude(p.x,p.z,2.53,.61)
    return p
  })
  const markers=signs.map(([u,v,r])=>{
    const p=site(u,v,r)
    solid.add('wall',p.x,p.y-.2,p.z,2.07,.23,p.yaw,2.18)
    island.occlude(p.x,p.z,1.82,.38)
    return p
  })
  const seats=logs.map(([u,v,r])=>{
    const p=site(u,v,r)
    solid.add('wall',p.x,p.y-.14,p.z,1.52,.46,p.yaw,.62)
    island.occlude(p.x,p.z,1.62,.49)
    return p
  })
  const rnd=random(1889)
  for(let k=2;k<line.length-2;k+=3){
    const a=line[k-1],q=line[k],b=line[k+1]
    if(q.crown-q.base<2||q.cut<.34)continue
    const slope=(b.face-a.face)*.5
    solid.add('rock',q.x,q.base-.91,q.face-1.85,3.54*Math.hypot(1,slope),5.49,
      -Math.atan(slope),q.crown-q.base+1.5)
    island.occlude(q.x,q.face+1,4.52,.57)
    for(let i=0;i<5;i++){
      const size=.13+.63*rnd()**2
      const x=q.x+(rnd()-.5)*3,z=q.face+1.2+3.7*rnd()**2
      if(island.shoulder(x,z)<5.4)continue
      const y=island.height(x,z),idx=2+(rnd()*4|0)
      geology.push({index:idx,x,y:y-.21*size,z,yaw:rnd()*TAU,w:size*.91,h:size*.6,d:size*.73,tint:0xd9d3ba})
      island.occlude(x,z,size*1.44,.45)
    }
  }
  // Mature oaks on the rim, saplings down the shaded wall and irregular
  // groups on the sunny side. Each trunk shares the normal forest collider.
  const seed=random(3260)
  function grow(x:number,z:number,scale:number,tree=false){
    if(island.shoulder(x,z)<(tree?5.8:3.3)||solid.at(x,z,tree?3.14:.37))return
    const key=(x>>6)+(z>>6)*128
    const y=island.height(x,z)
    let cell=flora.get(key)
    if(!cell){
      cell={x:(x>>6)*64+32,z:(z>>6)*64+32,y:y+4,items:[]}
      flora.set(key,cell)
    }
    const index=tree?seed()*4|0:7+(seed()*3|0)
    cell.items.push({index,x,y:y-.09,z,scale,yaw:seed()*TAU,warmth:.07+seed()*.72})
    if(tree)solid.add('tree',x,y-.45,z,.5*scale+.085,0,0,scale*7.9)
    island.occlude(x,z,scale*(tree?5.83:2.27),tree?.69:.53)
  }
  for(let i=12;i<line.length-10;i+=2){
    const q=line[i]
    if(seed()<.31){
      grow(q.x,q.face-8.3-seed()*6,.76+.47*seed(),true)
    }
    if(seed()<.66){
      const size=.68+.62*seed(),count=3+(seed()*7|0)
      for(let j=0;j<count;j++){
        grow(q.x+seed()*5.6-2.8,q.face-5-seed()*4.5,size*(.37+.66*seed()))
      }
    }
    if(seed()<.17){
      const size=.58+seed()*.71
      for(let j=0;j<7;j++){
        const x=q.x+seed()*6.41-3.2,d=ridgeAt(line,x)
        grow(x,d.face+2.55+seed()*4.46,size*(.48+.65*seed()))
      }
    }
    if(seed()<.067)grow(q.x,q.face+4.63,.69+.32*seed(),true)
    const cut=brookWeight(q.x)
    if(cut>.15&&Math.abs(q.x-3773)>8){
      if(seed()<.113)grow(q.x,q.brook+3.46,.75+seed()*.455,true)
      if(seed()<.45)grow(q.x,q.brook+1.6+seed()*2.2,.35+seed()*.6)
    }
  }
  for(const [u,v] of [[-36,3],[-32,-11],[-26,13],[-14,18],[-5,20],[5,18],[26,12],[31,4],[33,-8],[20,-17],[-17,-19],[14,-20],[-5,-20]]){
    const p=summitPoint(u,v)
    if(v>=0)grow(p.x,p.z,.758+.41*seed(),true)
    for(let i=0;i<8;i++){
      const x=u+seed()*4.72-2.36,z=v+seed()*3.24-1.62
      if(clearing(x,z)<1.86)continue
      const a=summitPoint(x,z)
      grow(a.x,a.z,.38+seed()*.53)
    }
  }
  const post=walk(11)
  const valleySign={x:post.x+3.7,z:post.z,y:island.height(post.x+3.7,post.z),yaw:2.41}
  solid.add('wall',valleySign.x,valleySign.y-.17,valleySign.z,2.1,.18,valleySign.yaw,2.16)
  island.occlude(valleySign.x,valleySign.z,2.2,.39)
  return {island,line,tower,shop,benches,markers,seats,valleySign}
}
export type Uplands=ReturnType<typeof makeUplands>
