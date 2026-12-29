import type {Wake} from './wake'
import {grassView} from './grassView'
import {worldLocked} from './still'
import {gust,windPhase} from './wind'
import * as T from 'three/webgpu'
import {positionLocal,positionGeometry,uniform,vec3,sin,normalView,faceDirection,smoothstep,cameraPosition} from 'three/tsl'
import {type Island,PITCH,STRIDE} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {random,TAU,clamp,ease,sat} from '../math'
import {grainGrowth,standColours,type Growth} from './botany'
import {LivingGrass} from './treeMaterials'

/** Thin grain where a field runs into a rock cut. Both the nearby
 * stalks and distant cards use this boundary, leaving open fields alone. */
export function cropFringe(cover:Uint8Array,k:number,x:number,z:number){
  const west=cover[k-1]===5,east=cover[k+1]===5
  const north=cover[k-STRIDE]===5,south=cover[k+STRIDE]===5
  if(!west&&!east&&!north&&!south)return 1
  const u=x-k%STRIDE*PITCH,v=z-Math.floor(k/STRIDE)*PITCH
  const d=1+Math.min(west?u:1,east?-u:1,north?v:1,south?-v:1)
  const growth=.24*Math.sin(x*1.16-z*.69)+.15*Math.sin(z*1.74+x*.74)
  return .11+.89*ease((d+growth-.1)/1.68)
}

class Geometry {
  p:number[]=[]
  n:number[]=[]
  c:number[]=[]
  faces:number[]=[]
  toGeometry(){
    const geo=new T.BufferGeometry()
    geo.setIndex(this.faces)
    geo.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    geo.setAttribute('normal',new T.Float32BufferAttribute(this.n,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.c,3))
    return geo
  }
  color(t:T.Color,l:number){this.c.push(t.r*l,t.g*l,t.b*l)}
}
/** Curled blades, seed heads, low clover and little daisy clusters.
 * Patch normals bend toward the sky, mimicking two-sided back lighting. */
function blades(seed:number,crop=false,bloom=false,dune=false){
  const g=new Geometry(),rng=random(seed)
  const palette=(crop?['c9a35a','af8e3d','9b9147','e3cd8e','a47e32']:
    dune?['6b8654','7a884c','d2b571','918f57','c5b879','a6a870','819061']:
    ['4c7334','829348','5e732e','63783d','6a8044','3f5729','799343','9c9950','b1aa67']).map(s=>new T.Color('#'+s))
  const petals=['faecd3','fabc26','cbccd8','fffed9','db4f16'].map(s=>new T.Color('#'+s))
  const petal=petals[seed%petals.length]
  for(let i=0;i<(bloom?16:crop?51:dune?52:57);i++){
    const a=TAU*rng(),r=Math.sqrt(rng())*(dune?.327:.66)
    const x=Math.cos(a)*r,z=Math.sin(a)*r
    const h=(crop?.85+rng()*.27:.36+rng()*.93)*(bloom?1.12:1-r*(dune?.91:.37))
    const w=bloom?.004:crop?.009:dune?.004+.007*rng():.004+.012*rng()
    const c=palette[Math.floor(rng()*palette.length)]
    const bend=(crop?.026:.034)+rng()*(crop?.058:bloom?.123:.23)
    const phi=dune?a+(rng()-.5)*1.58:rng()*TAU
    const bx=bend*Math.sin(phi)+x*.122,bz=bend*Math.cos(phi)+z*.122
    const dx=Math.cos(phi)*w,dz=-Math.sin(phi)*w
    const k=g.p.length/3,shade=.42+rng()*.65
    for(let j=0;j<3;j++){
      const count=j===2?1:2,t=j===0?0:j===1?.56:1
      for(let v=0;v<count;v++){
        const side=j===2?0:(v?1:-1)*(1-t*.58)
        g.p.push(x+bx*t*t+dx*side,t*h,z+bz*t*t+dz*side)
        g.n.push(Math.sin(phi)*.34+x*.41,.94,Math.cos(phi)*.34+z*.41)
        g.color(c,shade*(j===0?.18:j===1?.78:1.55))
      }
    }
    g.faces.push(k,k+1,k+3,k,k+3,k+2,k+2,k+3,k+4)
    if((crop||dune)&&rng()<(crop?.43:.15)){
      // A tapered ear follows the bow of its stem. Thin crossed planes
      // retain the seed silhouette from a low camera and seen end-on.
      const lean=.031+rng()*.045,scl=.77+rng()*.55
      const u=x+bx,v=z+bz
      for(let n=0;n<2;n++){
        const o=g.p.length/3,twist=phi+n*Math.PI*.5
        for(let j=0;j<4;j++){
          const side=j===1?1:j===3?-1:0
          const t=j===0?0:j===2?1:.46
          const width=scl*(dune?.0056:.009)*side
          g.p.push(u+lean*Math.sin(phi)*t+Math.cos(twist)*width,h+scl*(t*.132-.017),
            v+lean*Math.cos(phi)*t-Math.sin(twist)*width)
          g.n.push(.42*Math.sin(twist),.91,.42*Math.cos(twist))
          g.color(c,(.93+t*.74)*shade)
        }
        g.faces.push(o,o+1,o+2,o,o+2,o+3)
      }
    }else if(bloom&&rng()<.66){
      const u=x+bx,v=z+bz,b=.016+rng()*.016
      const hue=seed===254?new T.Color(0x301c15):new T.Color(0xf6b33c)
      // A tiny disk of florets within separate spoon-shaped petals.
      // The slight droop and tilt keep a side-lit flower visible in profile.
      const lean=rng()-.5,tilt=rng()-.5
      for(let j=0;j<6;j++){
        const o=g.p.length/3
        for(let l=0;l<4;l++){
          const t=TAU*(j+[.5,.91,.09,-.5][l])/6
          const radius=l===3?0:l===0?.34:1
          const px=Math.cos(t)*radius,pz=Math.sin(t)*radius
          g.p.push(u+px*b,h+b*(lean*px+tilt*pz+.21*radius),v+pz*b)
          g.n.push(-lean+.19*px,.96,-tilt+.19*pz)
          g.color(l===3?hue:petal,(1.13+radius*.42)*shade)
        }
        g.faces.push(o,o+1,o+2,o,o+2,o+3)
      }
    }
  }
  return g.toGeometry()
}
function grit(seed:number,dark=false){
  const g=new Geometry(),rng=random(seed)
  const colors=(dark?['4a473b','59503a','705f3f','7e7460','78543c','a37e31']:
    ['646566','645e53','938368','594532','6f6758','584c41','baa78e']).map(x=>new T.Color('#'+x))
  for(let i=0;i<13;i++){
    const a=TAU*rng(),r=Math.sqrt(rng())*.62
    const x=Math.cos(a)*r,z=Math.sin(a)*r
    const s=Math.pow(rng(),2)*.034+.009
    const h=s*(.38+rng()*.62)
    const col=colors[Math.floor(rng()*colors.length)]
    const k=g.p.length/3
    for(let j=0;j<5;j++){
      const t=TAU*(j+rng()*.4)/5
      const vx=Math.sin(t),vz=Math.cos(t)
      g.p.push(x+vx*s,-.011,z+vz*s*1.3)
      g.n.push(vx*.83,.23,vz*.83)
      g.color(col,.41+rng()*.25)
      g.faces.push(k+j,k+(j+1)%5,k+5)
    }
    g.p.push(x+s*.18,h,z+s*.24);g.n.push(-.2,.83,.31);g.color(col,.81+rng()*.67)
  }
  return g.toGeometry()
}
type Patch={used:number,groups:Float32Array[],tints:(Float32Array|null)[]}
export function makeSward(island:Island,obstacles:Obstacles,wake:Wake,growth:Growth){
  const group=new T.Group()
  group.name='Near ground cover'
  const limit=uniform(32)
  const wind=sin(positionLocal.x.mul(.74).add(positionLocal.z.mul(.48)).add(windPhase.mul(2.42))).mul(gust)
    .mul(.83).add(sin(positionLocal.x.mul(.33).sub(positionLocal.z.mul(1.32)).add(windPhase.mul(1.84))).mul(.62).mul(gust))
  const far=smoothstep(limit.mul(.64),limit,positionLocal.sub(cameraPosition).length())
  const tip=positionGeometry.y
  const grass=new LivingGrass({vertexColors:true,side:T.DoubleSide})
  grass.normalNode=normalView.mul(faceDirection)
  grass.positionNode=worldLocked(positionLocal.add(vec3(wind.mul(.054).mul(tip),far.mul(-1.3),wind.mul(.02).mul(tip)).mul(tip)).add(wake.displacement()))
  const pebble=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide,roughness:.89})
  pebble.positionNode=worldLocked(positionLocal.sub(vec3(0,far.mul(.092),0)))
  const batches=[
    blades(170,false),blades(56,true),blades(85,false,true),blades(81,false,true),
    blades(254,false,true),grit(37),grit(13,true),blades(588,false,false,true)
  ].map((g,k)=>{
    const living=k<5||k===7
    const m=new T.InstancedMesh(g,living?grass:pebble,[6250,3600,550,550,380,2200,1240,2100][k])
    m.name=k===7?'Marram and dune grass':living?'Living verge '+k:'Gravel fan '+k
    if(living)wake.attach(m)
    if(k<2||k===7)m.instanceColor=new T.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count*3),3)
      .setUsage(T.StreamDrawUsage)
    m.instanceMatrix.setUsage(T.StreamDrawUsage);m.frustumCulled=false
    m.receiveShadow=true;m.castShadow=k===0||k===1
    m.count=0;group.add(m);return m
  })
  const cache=new Map<number,Patch>()
  function tile(i:number,j:number):Patch{
    const rnd=random(3237513+i*6723317+j*673819)
    const arrays=batches.map(()=>[] as number[])
    for(let a=0;a<15;a++)for(let b=0;b<15;b++){
      const x=8*(i+(a+rnd())/15),z=8*(j+(b+rnd())/15)
      const idx=island.cell(x,z),cover=island.cover[idx]
      const dist=island.shoulder(x,z),dirt=island.dirt[idx]<island.road[idx]
      if(cover===0||cover===6&&dist>.17)continue
      const y=island.height(x,z)
      if(y<.08)continue
      const dune=cover===4?growth(x,y,z,cover,dist):0
      if(cover===4&&(dune<.047||rnd()>.81*dune))continue
      const grit=dist<.36+(dirt?-.34:.02)||cover===8||cover===5
      if(grit){
        if(!dirt&&dist<-.56&&cover!==8)continue
        if(rnd()>(cover===8?.29:cover===5?.09:dist<-.71?.076:.5))continue
      }
      if(!grit&&!dune&&(dist>5&&rnd()<.48||y<.56))continue
      const sx=(island.height(x+.38,z)-island.height(x-.38,z))/.76
      const sz=(island.height(x,z+.38)-island.height(x,z-.38))/.76
      if(sx*sx+sz*sz>.86||obstacles.at(x,z,.075,true))continue
      const crop=(cover===9||cover===2)&&dist>4.9
      const fav=.43+.19*Math.sin(.63*x+.57*z)*Math.cos(.42*x-.86*z)+.26*Math.sin(.91*x-.22*z)
      const spin=rnd()*TAU
      function add(k:number,W:number,H:number,sink:number){
        const c=W*Math.cos(spin+k),s=W*Math.sin(spin+k)
        arrays[k].push(c,sx*c-sz*s,-s,0,0,H,0,0,s,sz*c+sx*s,c,0,x,y-sink,z,1)
      }
      if(dune){
        add(7,.46+rnd()*.63,(.24+dune*.42)*(.55+.55*rnd()),.025)
        continue
      }
      if(grit){
        const s=(.41+rnd()*.85)*(dist<-.74?.6:1)
        add((dirt||cover===8)&&rnd()>.22?5:6,s,s,.005)
        continue
      }
      const ramp=clamp((dist+.08)*.67,.11,1)
      const height=(.11+.28*fav+.22*rnd())*ramp*(cover===3?.79:1)
      const width=(.57+rnd()*.94)*clamp((dist+.12)*.95,.36,1)
      const fringe=crop?cropFringe(island.cover,idx,x,z):1
      add(crop?1:0,crop?1.36*(.49+.51*fringe):width,crop?(.76+.26*rnd())*fringe*grainGrowth(island,x,z,idx):height,.038)
      if(!crop&&fav>.49&&rnd()<.33&&dist>.69&&dist<7.3){
        add(2+Math.floor(rnd()*2.5),.64+rnd()*.58,height*(.76+rnd()*.56),.04)
      }
    }
    const groups=arrays.map(a=>new Float32Array(a))
    const tints=groups.map((rows,k)=>batches[k].instanceColor?standColours(island,rows,k===1):null)
    return {used:0,groups,tints}
  }
  let frame=0,lastX=-1e5,lastZ=0,lastScale=-1
  const forward=new T.Vector3(),old=new T.Vector3()
  function update(camera:T.Camera,t:number,scale:number){
    group.visible=scale>.6
    if(!group.visible)return
    const {x,z}=camera.position
    camera.getWorldDirection(forward)
    if((x-lastX)**2+(z-lastZ)**2<6.25&&lastScale===scale&&old.dot(forward)>.989)return
    old.copy(forward);lastX=x;lastZ=z;lastScale=scale
    const end=limit.value=22.8*scale
    const visible=grassView(camera,forward,end,5.7,2.52)
    const clump=grassView(camera,forward,end,0,2.52)
    frame++
    for(const mesh of batches){mesh.count=0;mesh.castShadow=scale>=1&&mesh.material===grass}
    const cells:{i:number,j:number,r:number}[]=[]
    for(let i=(x-end-9)>>3;i<=(x+end+9)>>3;i++)for(let j=(z-end-9)>>3;j<=(z+end+9)>>3;j++){
      const dx=i*8+4-x,dz=j*8+4-z,r=dx*dx+dz*dz
      if(!visible(dx,dz))continue
      cells.push({i,j,r})
    }
    cells.sort((a,b)=>a.r-b.r)
    for(const {i,j,r} of cells){
      const key=i+2048*j
      let g=cache.get(key)
      if(!g){g=tile(i,j);cache.set(key,g)}
      g.used=frame
      g.groups.forEach((v,k)=>{
        const mesh=batches[k]
        if(!v.length)return
        const data=mesh.instanceMatrix.array,tints=g.tints[k],tint=mesh.instanceColor?.array
        for(let i=0;i<v.length;i+=16){
          if(!clump(v[i+12]-x,v[i+14]-z))continue
          if(mesh.count>=mesh.instanceMatrix.count)return
          const a=mesh.count++*16
          for(let j=0;j<16;j++)data[a+j]=v[i+j]
          if(tints&&tint){
            const at=(mesh.count-1)*3,c=(i/16)*3
            tint[at]=tints[c];tint[at+1]=tints[c+1];tint[at+2]=tints[c+2]
          }
        }
      })
    }
    for(const mesh of batches){
      mesh.visible=mesh.count>0
      if(mesh.visible){
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
        mesh.instanceMatrix.needsUpdate=true
        if(mesh.instanceColor){
          mesh.instanceColor.clearUpdateRanges()
          mesh.instanceColor.addUpdateRange(0,mesh.count*3)
          mesh.instanceColor.needsUpdate=true
        }
        if(mesh.material===grass)wake.commit(mesh)
      }
    }
    for(const [k,v] of cache)if(v.used<frame-35)cache.delete(k)
  }
  return {group,update}
}
