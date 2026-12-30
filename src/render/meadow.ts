import {grassView} from './grassView'
import {worldLocked} from './still'
import {gust,windPhase} from './wind'
import * as T from 'three/webgpu'
import {positionLocal,positionGeometry,uniform,vec3,sin,normalView,faceDirection,smoothstep,cameraPosition} from 'three/tsl'
import {DEPTH,PITCH,STRIDE,WIDTH,type Island} from '../world/terrain'
import type {Network} from '../world/network'
import type {Obstacles} from '../world/obstacles'
import {TAU,random,clamp} from '../math'
import {Wake} from './wake'
import {cropFringe,makeSward} from './sward'
import {coverGrowth,grainGrowth,standColours,type Growth} from './botany'
import {LivingGrass} from './treeMaterials'
import {map} from './maps'

// Three bowed sprays displaced around a root. Their planes form a loose
// whorl seen from above, and each carries its own profile in the atlas.
const sprays=[
  [0,1,0],[1,7,13],[2,0,12],[3,15,0],[4,5,4],[5,4,5],[6,0,11],
  [8,7,8],[9,10,9],[11,14,11]
]
function clump(tile:number){
  const pos:number[]=[],norm:number[]=[],uv:number[]=[],indices:number[]=[]
  const crop=tile===4||tile===5
  const spread=crop?.169:tile===9?.204:.14
  const panels=tile===4||tile===5||tile>=7?3:2
  for(let k=0;k<3;k++){
    const patch=sprays[tile][k]
    const a=TAU*k/3+.108*Math.sin(tile*3.4+k*5.2),c=Math.cos(a),s=Math.sin(a)
    for(let i=0;i<=panels;i++){
      const side=i*2/panels-1
      const root=pos.length/3,depth=spread*(1.17-.82*side*side)
      const h=(.942+.096*Math.cos(k*11+tile))*(1-side*side*(crop?.12:.044))
      for(let end=0;end<2;end++){
        const w=side*(.486+.049*end)
        const d=depth+end*(.092+.061*Math.cos(k*19+tile))
        pos.push(c*w-s*d,h*end,s*w+c*d)
        norm.push(c*side*.31-s*.32,.94,s*side*.31+c*.32)
        uv.push(((patch%4)+.007+.986*i/panels)*.25,1-((patch>>2)+(end?.008:.992))*.25)
      }
      if(i)indices.push(root-2,root-1,root,root,root-1,root+1)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(norm,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  return geo
}
/** Thin blades instead of intersecting planes on exposed banks. Root, belly
 * and tip shades are baked into the vertices. A single shared shape is spun
 * and scaled independently for each tuft. */
function bankTuft(){
  const pos:number[]=[],norm:number[]=[],rgb:number[]=[],indices:number[]=[]
  const rnd=random(19546)
  const palette=[0x5d7336,0x83954b,0x8c9649,0xac9f61,0xd2bd7f,0x708141].map(c=>new T.Color(c))
  for(let i=0;i<24;i++){
    const a=TAU*rnd(),r=.125*Math.sqrt(rnd())
    const x=r*Math.cos(a),z=r*Math.sin(a)
    const b=a+(rnd()-.5)*2.6,t=TAU*rnd(),w=.0038+.0069*rnd()
    const lean=.021+.097*rnd(),dx=lean*Math.cos(b),dz=lean*Math.sin(b)
    const sx=w*Math.cos(t),sz=w*Math.sin(t)
    const height=(.58+rnd()*.66)*(1-2.25*r)
    const color=palette[Math.floor(rnd()*palette.length)]
    const shade=.73+rnd()*.49
    const base=pos.length/3,curled=i%4===0
    function point(u:number,v:number,light:number){
      pos.push(x+dx*u*u+sx*v,u*height,z+dz*u*u+sz*v)
      norm.push(2*x,.96,2*z)
      rgb.push(color.r*light*shade,color.g*light*shade,color.b*light*shade)
    }
    point(0,-1,.19);point(0,1,.19)
    if(curled){
      point(.57,-.62,.76);point(.57,.62,.76);point(1,0,1.52)
      indices.push(base,base+1,base+3,base,base+3,base+2,base+2,base+3,base+4)
    }else{
      point(1,0,1.36)
      indices.push(base,base+1,base+2)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(norm,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.setIndex(indices)
  return geo
}

export const bankLimit=2880
interface GrassTile {used:number,groups:Float32Array[],tints:Float32Array[],bank:Float32Array}

/** Generate the existing card sequence independently of bank planting.
 * A new tuft on an outcrop must not rearrange grain further down the tile. */
export function meadowTile(island:Island,obstacles:Obstacles,i:number,j:number,growth?:Growth):GrassTile{
  const rnd=random(76+i*983791+j*8753753)
  const seed=random(909+i*439277+j*926701)
  const wild=random(1681+i*393337+j*456421)
  const lists=Array.from({length:growth?sprays.length:7},()=>[] as number[]),bank:number[]=[]
  for(let m=0;m<20;m++)for(let n=0;n<20;n++){
    const x=(i+(n+rnd())/20)*16,z=(j+(m+rnd())/20)*16
    const k=island.cell(x,z),type=island.cover[k]
    // Sand, granite and woodland get low plants of their own. Use a
    // separate random stream so the other fields keep their positions.
    if(growth&&(type===4||type===5||type===3)){
      const y=island.height(x,z),d=island.shoulder(x,z)
      const lush=type===3?(y>1&&d>1.3?.185+.201*Math.sin(.53*x+.26*z)*Math.cos(.42*x-.58*z):0):
        growth(x,y,z,type,d)
      if(lush>.043&&wild()<lush*.931&&!obstacles.at(x,z,.49,true)){
        const sx=(island.height(x+.46,z)-island.height(x-.46,z))/.92
        const sz=(island.height(x,z+.46)-island.height(x,z-.46))/.92
        const grade=sx*sx+sz*sz
        if(grade<(type===4?.38:.24)){
          const a=wild()*TAU
          const w=(.82+.6*wild())*(.52+.66*lush)*(type===3?1.52:1)
          const h=(.61+.62*wild())*(.41+.66*lush)*(type===4?.71:type===5?.49:1.04)
          const c=w*Math.cos(a),s=w*Math.sin(a)
          lists[type===4?7:type===5?8:9].push(c,sx*c-sz*s,-s,0, 0,h,0,0,s,sz*c+sx*s,c,0,x,y-.058,z,1)
        }
      }
    }
    if(type===0||type===4||type===6||type===8)continue
    const bare=type===5&&rnd()<.7
    const d=island.shoulder(x,z)
    const verge=island.dirt[k]<island.road[k]?.34:.62
    if(d<verge)continue
    const crop=(type===2||type===9)&&d>5.1
    const forest=type===3
    if(!bare&&!crop&&rnd()>(d<5?.99:forest?.89:.82))continue
    const y=island.height(x,z)
    if(y<.58||obstacles.at(x,z,.2,true))continue
    const sx=(island.height(x+.8,z)-island.height(x-.8,z))*.625
    const sz=(island.height(x,z+.8)-island.height(x,z-.8))*.625
    const grade=sx*sx+sz*sz
    const cut=.16+.126*seed()
    const edge=crop||type===1&&y<7.2?cropFringe(island.cover,k,x,z):1
    // A flat shelf can still meet the sea abruptly. Narrow leaves rooted
    // in the granite read as tufts from the driver's seat and from above.
    const shelf=type===5&&y<7.2
    const incline=clamp((Math.sqrt(grade)-cut+.014)/.213,0,1)
    const fringe=shelf||edge<(crop?.36:.7)
    const inclined=fringe||incline>.944
    if(!bare&&grade<=.67){
      const t=rnd(),hue=crop?4+(rnd()>.5?1:0):forest?(t<.39?6:t<.66?0:t<.81?3:2):t<.45?0:t<.72?1:t<.87?2:3
      const w=crop?1.84*(.89+rnd()*.29)*(.36+.64*edge):(.891+rnd()*1.177)*clamp(d*.76,.38,1)
      const fade=clamp(.17+(d-verge)*.6,.19,1)
      const h=crop?(.94+rnd()*.29)*edge:(.29+rnd()*.41+.14*Math.sin(x*.72-z*.56))*(forest?.72:1)*fade
      const a=TAU*rnd()
      if(!inclined){
        const width=w*(1-.52*incline)
        const height=h*(1-.69*incline)*(crop?grainGrowth(island,x,z,k):1)
        const c=width*Math.cos(a),s=width*Math.sin(a)
        lists[hue].push(c,sx*c-sz*s,-s,0, 0,height,0,0, s,sz*c+sx*s,c,0, x,y-.081,z,1)
      }
    }
    if(!fringe&&grade<=cut*cut)continue
    // Broken patches of soil and hardy grass follow grade rather than
    // 2 m cover-cell boundaries. Leave the steepest exposed stone clear.
    const patch=.62*Math.sin(.82*x+.45*z)*Math.cos(.87*z-.31*x)+.38*Math.sin(.63*z+.32*x)
    const density=shelf?clamp(.348+.81*patch-.32*grade,.048,.826):clamp(.65+.76*patch-.43*grade,0,1)
    if(seed()>density)continue
    // Offset a few shorter shoots around mature plants. Breaking up the
    // uniform spacing exposes strips of bare, eroded ground between clumps.
    const count=1+Math.floor(seed()*(1.6+density*3))
    const size=(.68+.56*seed())*(shelf?.965+.428*patch:1)
    const spread=.15+.19*seed()
    for(let b=0;b<count;b++){
      const a=seed()*TAU,r=b?spread*Math.sqrt(seed()):0
      const tx=x+Math.sin(a)*r,tz=z+Math.cos(a)*r
      if(b&&(island.cover[island.cell(tx,tz)]!==type||island.shoulder(tx,tz)<verge||obstacles.at(tx,tz,.13,true)))continue
      const ty=b?island.height(tx,tz):y
      if(ty<.58)continue
      const w=(.56+seed()*.70)*size,spin=TAU*seed(),c=w*Math.cos(spin),s=w*Math.sin(spin)
      const h=(.15+.155*seed()+.052*patch)*size*(b?.59+.35*seed():1)+.09*(1-edge)
      const dx=(island.height(tx+.16,tz)-island.height(tx-.16,tz))/.32
      const dz=(island.height(tx,tz+.16)-island.height(tx,tz-.16))/.32
      bank.push(c,dx*c-dz*s,-s,0, 0,h,0,0, s,dz*c+dx*s,c,0, tx,ty-.028,tz,1)
    }
  }
  const groups=lists.map(a=>new Float32Array(a))
  const tints=groups.map((rows,index)=>standColours(island,rows,index===4||index===5,index===2||index===3))
  return {used:0,groups,tints,bank:new Float32Array(bank)}
}
/** At aircraft altitude the entire field of distant cards can be below
 * the bottom of the picture. Test that plane against a cylinder containing
 * the whole batch. A heightfield triangle cannot exceed its highest corner.
 * The close, shadow-casting grass and the moving track map stay independent. */
function belowFrame(camera:T.Camera,forward:T.Vector3,island:Island,reach:number){
  const m=camera.projectionMatrix.elements,w=camera.matrixWorld.elements
  if(m[11]!==-1)return false
  const down=(1+Math.abs(m[9]))/Math.abs(m[5])
  const nx=w[4]+forward.x*down,ny=w[5]+forward.y*down,nz=w[6]+forward.z*down
  if(ny<=0)return false
  // Account for travel on either side of a refresh, the sector guard,
  // two tile radii and wind-bent overhang.
  const radius=reach+2*5.7+2+2*11.4+4
  const {x,y,z}=camera.position
  const ceiling=y-6-radius*Math.hypot(nx,nz)/ny
  if(ceiling<=0||island.height(x,z)>=ceiling)return false
  const i0=Math.max(0,Math.floor((x-radius)/PITCH)),i1=Math.min(WIDTH/PITCH,Math.ceil((x+radius)/PITCH))
  const j0=Math.max(0,Math.floor((z-radius)/PITCH)),j1=Math.min(DEPTH/PITCH,Math.ceil((z+radius)/PITCH))
  const bound=ceiling/.005 // elevation is stored in 5 mm steps.
  for(let j=j0;j<=j1;j++)for(let k=j*STRIDE+i0,last=j*STRIDE+i1;k<=last;k++){
    if(island.elevation[k]>=bound)return false
  }
  return true
}

/** The shader fades in 3D. A wide lens on a jet can see the ground even
 * when every stem under it is past the fade. Reject a tile only when all
 * of its terrain vertices are below the sphere. The 16 m grid coincides
 * with the heightfield, so a triangle inside cannot peak any higher.
 * Leave two metres around the roots for wind, three above for tall crops
 * and a full camera step in the radius for the next update. */
function pastFade(island:Island,i:number,j:number,dx:number,dz:number,y:number,radiusSq:number){
  const u=Math.max(0,Math.abs(dx)-10),v=Math.max(0,Math.abs(dz)-10)
  const remaining=radiusSq-u*u-v*v
  if(remaining<=0)return true
  const bottom=(y-3-Math.sqrt(remaining))/.005
  if(bottom<=0)return false
  const span=16/PITCH,base=(j*STRIDE+i)*span
  for(let row=base;row<=base+span*STRIDE;row+=STRIDE){
    for(let k=row;k<=row+span;k++)if(island.elevation[k]>=bottom)return false
  }
  return true
}

export async function makeMeadow(island:Island,obstacles:Obstacles,net?:Network){
  const growth=coverGrowth(net)
  const wake=new Wake()
  const near=makeSward(island,obstacles,wake,growth)
  const atlas=await map('hedgerow',4)
  atlas.colorSpace=T.SRGBColorSpace
  const group=new T.Group()
  group.name='Wildflowers and grain'
  group.add(near.group)
  const mat=new LivingGrass({map:atlas,alphaTest:.251,side:T.DoubleSide,color:0xe9ebe0})
  const limit=uniform(87)
  const tip=positionGeometry.y
  const wind=sin(positionLocal.x.mul(.51).add(positionLocal.z.mul(.37)).add(windPhase.mul(2.2))).mul(gust)
  const out=smoothstep(limit.mul(.62),limit,positionLocal.sub(cameraPosition).length())
  mat.positionNode=worldLocked(positionLocal.add(vec3(wind.mul(.093),out.mul(-1.32),wind.mul(.029)).mul(tip)).add(wake.displacement()))
  // Geometry uses upward normals on both sides to approximate light through the leaves.
  mat.normalNode=normalView.mul(faceDirection)
  mat.opacityNode=wake.cards()
  const batches=sprays.map((_,j)=>{
    const capacity=j===7||j===8?17600:j===9?7400:j<2||j===4||j===5||j===6?23600:8400
    const mesh=new T.InstancedMesh(clump(j),mat,capacity)
    mesh.name='Wayside growth '+j
    mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*capacity),3).setUsage(T.StreamDrawUsage)
    wake.attach(mesh)
    mesh.instanceMatrix.setUsage(T.StreamDrawUsage)
    mesh.frustumCulled=false
    mesh.castShadow=false
    mesh.receiveShadow=true
    mesh.count=0
    group.add(mesh)
    return mesh
  })
  const reach=uniform(34)
  const blades=new LivingGrass({vertexColors:true,side:T.DoubleSide})
  const far=smoothstep(reach.mul(.61),reach,positionLocal.sub(cameraPosition).length())
  blades.normalNode=normalView.mul(faceDirection)
  blades.positionNode=worldLocked(positionLocal.add(vec3(wind.mul(.04),far.mul(-.65),wind.mul(.022)).mul(tip)).add(wake.displacement()))
  const bank=new T.InstancedMesh(bankTuft(),blades,bankLimit)
  bank.name='Hillside bentgrass'
  bank.count=0;bank.frustumCulled=false;bank.receiveShadow=true
  bank.instanceMatrix.setUsage(T.StreamDrawUsage)
  wake.attach(bank)
  group.add(bank)
  const cache=new Map<number,GrassTile>()
  let frame=0,lastX=-1e5,lastZ=-1e5,lastY=0,lastScale=-1,lastFov=0,aloft=false
  const old=new T.Vector3(),forward=new T.Vector3()
  function update(camera:T.Camera,t:number,scale:number){
    near.update(camera,t,scale)
    const {x,y,z}=camera.position
    camera.getWorldDirection(forward)
    const fov=camera.projectionMatrix.elements[5]
    if((x-lastX)**2+(z-lastZ)**2<32&&Math.abs(y-lastY)<(aloft?3:18)&&lastScale===scale&&
      old.dot(forward)>.989&&Math.abs(lastFov-fov)<.08)return
    const range=91*scale
    if(y>40&&belowFrame(camera,forward,island,range)){
      for(const mesh of batches)mesh.visible=false
      bank.visible=false
      lastScale=-1
      return
    }
    old.copy(forward);lastX=x;lastY=y;lastZ=z;lastScale=scale;lastFov=fov
    aloft=y>40&&y-island.height(x,z)>range*.45
    const radiusSq=(range+6.5)**2
    const end=limit.value=range
    const visible=grassView(camera,forward,end,11.4,5.7)
    const foot=reach.value=Math.min(36,33*scale)
    const close=grassView(camera,forward,foot,.3,5.7)
    bank.count=0
    frame++
    for(const mesh of batches)mesh.count=0
    const i0=Math.max(0,(x-end-13)>>4),i1=Math.min(511,(x+end+13)>>4)
    const j0=Math.max(0,(z-end-13)>>4),j1=Math.min(575,(z+end+13)>>4)
    const cells:{i:number,j:number,r:number}[]=[]
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const dx=i*16+8-x,dz=j*16+8-z
      if(!visible(dx,dz)||aloft&&pastFade(island,i,j,dx,dz,y,radiusSq))continue
      cells.push({i,j,r:dx*dx+dz*dz})
    }
    cells.sort((a,b)=>a.r-b.r)
    for(const {i,j} of cells){
      const key=i+1024*j
      let g=cache.get(key)
      if(!g){g=meadowTile(island,obstacles,i,j,growth);cache.set(key,g)}
      g.used=frame
      if(g.bank.length&&bank.count<bankLimit&&Math.hypot(i*16+8-x,j*16+8-z)<foot+20){
        const a=g.bank,dst=bank.instanceMatrix.array
        for(let l=0;l<a.length&&bank.count<bankLimit;l+=16){
          if(!close(a[l+12]-x,a[l+14]-z))continue
          const row=bank.count++*16
          for(let b=0;b<16;b++)dst[row+b]=a[l+b]
        }
      }
      for(let k=0;k<batches.length;k++){
        const array=g.groups[k]
        const mesh=batches[k]
        if(!array.length||mesh.count+array.length/16>=mesh.instanceMatrix.count)continue
        mesh.instanceMatrix.array.set(array,mesh.count*16)
        mesh.instanceColor!.array.set(g.tints[k],mesh.count*3)
        mesh.count+=array.length/16
      }
    }
    for(const mesh of [...batches,bank]){
      mesh.visible=mesh.count>0
      if(!mesh.count)continue
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
      mesh.instanceMatrix.needsUpdate=true
      if(mesh.instanceColor){
        mesh.instanceColor.clearUpdateRanges()
        mesh.instanceColor.addUpdateRange(0,mesh.count*3)
        mesh.instanceColor.needsUpdate=true
      }
      wake.commit(mesh)
    }
    for(const [k,v] of cache)if(v.used<frame-22)cache.delete(k)
  }
  return {group,update,near,batches,wake,bank}
}
