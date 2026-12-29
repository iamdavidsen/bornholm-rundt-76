import {binary} from '../assets'
import * as T from 'three/webgpu'
import {attribute,texture,mix,vec2,vec3,vec4,smoothstep,normalWorldGeometry,positionWorld,
  cameraViewMatrix,normalView,normalFlat,positionLocal,faceDirection} from 'three/tsl'
import type {Stratum} from '../world/geology'
import {random,TAU} from '../math'
import {Scatter} from './scatter'
import {map} from './maps'
import {wetness} from './lighting'
import {decodeStone,type Exposure} from './cliff'
import {worldLocked} from './still'

async function geology(){
  return decodeStone(await binary('./world/stone.bin.gz'))
}

function layers(exposure:Exposure){
  const vertices=new T.InterleavedBuffer(exposure.vertices,6)
  const position=new T.InterleavedBufferAttribute(vertices,3,0)
  const normal=new T.InterleavedBufferAttribute(vertices,3,3)
  const data=new T.BufferAttribute(exposure.joints,4,true)
  return exposure.indices.map(indices=>{
    const geo=new T.BufferGeometry()
    geo.setIndex(new T.BufferAttribute(indices,1))
    geo.setAttribute('position',position)
    geo.setAttribute('normal',normal)
    geo.setAttribute('joints',data)
    return geo
  })
}

// The cliff, valley and quarry meshes share one shader and texture set.
// Drop the cache together with its owning scene when the renderer is closed.
let mineral:Promise<T.MeshStandardNodeMaterial>|undefined
export function granite(){
  return mineral??=makeGranite()
}

/** Film mineral layers. The three projections have the same physical
 * scale on quarry walls, overhanging lips and horizontal shoreline beds. */
async function makeGranite(){
  const [stone,relief,weather]=await Promise.all([map('outcrop',8),map('gneiss',8),map('weather')])
  stone.colorSpace=T.SRGBColorSpace
  const mat=new T.MeshStandardNodeMaterial({roughness:.79})
  mat.addEventListener('dispose',()=>{mineral=undefined})
  mat.name='Hammeren · feldspar, biotite and lichen'
  mat.positionNode=worldLocked(positionLocal)
  const joints=attribute('joints','vec4')
  const n=normalWorldGeometry
  const weights=n.mul(n).mul(n).mul(n)
  const w=weights.div(weights.x.add(weights.y).add(weights.z))
  const p=positionWorld.div(4.671)
  const x=p.zy,y=p.xz,z=p.xy
  const material=texture(stone,x).rgb.mul(w.x).add(texture(stone,y).rgb.mul(w.y))
    .add(texture(stone,z).rgb.mul(w.z))
  const nx=texture(relief,x).rgb,ny=texture(relief,y).rgb,nz=texture(relief,z).rgb
  const wax=nx.b.mul(w.x).add(ny.b.mul(w.y)).add(nz.b.mul(w.z))
  const q=positionWorld
  // Large patches of seepage bend the smaller lines of runoff.
  const wash=texture(weather,q.xz.div(14.83)).b
  const streak=texture(weather,vec2(q.x.add(q.z.mul(.831)),q.y.mul(.37).sub(q.z.mul(.411)))
    .div(8.7).add(wash.mul(.142))).b
  const sheet=texture(weather,vec2(q.x.sub(q.z.mul(.627)),q.y.mul(2.36).add(q.z.mul(.716)).add(q.x.mul(.383)))
    .div(8.32).add(streak.mul(.159)).add(wash.mul(.403))).b
  const oxide=smoothstep(.43,.79,joints.b.mul(.57).add(streak.mul(.43)))
  const rust=mix(vec3(.921,.976,1.04),vec3(1.259,1.024,.77),oxide)
  const rain=streak.mul(.88).add(.56).mul(sheet.mul(.72).add(.64))
  const tone=joints.r.mul(1.19).add(.43)
  const cavity=joints.g.mul(.846).oneMinus()
  // The damp line rises from below on tidal ledges. Higher banks
  // darken with the forecast, with water lingering in their fissures.
  const washLine=smoothstep(.21,1.53,q.y).oneMinus()
  const runnels=streak.mul(.397).add(n.y.max(0).mul(.237)).add(joints.g.mul(.204)).add(.29)
  const wet=washLine.max(runnels.mul(wetness).min(.86))
  const rock=material.mul(rust).mul(rain).mul(tone)
  // Crustose lichen takes hold in small colonies above the splash line.
  // Moss follows the joint moisture field and the upward-facing shelves.
  const age=joints.a
  const waxes=smoothstep(.431,.591,wax.mul(.81).add(age.mul(.19)))
  const rim=mix(vec3(.424,.389,.219),vec3(.192,.211,.119),smoothstep(.422,.58,wax))
  const dry=mix(rock,rim.mul(sheet.add(.43)),waxes.mul(.74))
  const roots=age.mul(.493).add(n.y.max(0).mul(.264)).add(wax.mul(.29)).add(streak.mul(.117)).add(wash.mul(.223))
  const moss=smoothstep(.721,.888,roots).mul(smoothstep(1.3,3.8,q.y))
  const leaf=mix(vec3(.023,.026,.008),vec3(.175,.169,.049),smoothstep(.16,.675,wax.mul(.57).add(sheet.mul(.43))))
  const tinted=mix(dry,leaf.mul(rain),moss.mul(.91))
  mat.colorNode=tinted.mul(cavity).mul(wet.mul(.65).oneMinus())
  mat.roughnessNode=sheet.mul(.21).add(.666).add(moss.mul(.11)).sub(wet.mul(.39))
  const a=nx.rg.sub(.5).mul(w.x),b=ny.rg.sub(.5).mul(w.y),c=nz.rg.sub(.5).mul(w.z)
  const grain=vec3(b.x.add(c.x),a.y.add(c.y),a.x.add(b.y))
  const bumped=cameraViewMatrix.mul(vec4(n.add(grain.mul(1.44)),0)).xyz.normalize()
  mat.normalNode=mix(bumped,normalFlat,.224).normalize()
  return mat
}

/** Both small plants taper into a single root so even on a steep shelf
 * the leaves cannot expose the straight lower edge of a texture card. */
function sprays(count:number){
  const pos:number[]=[],normal:number[]=[],uv:number[]=[],indices:number[]=[]
  const rnd=random(187+count),far=count<15
  for(let k=0;k<count;k++){
    const a=TAU*.381966*k,r=Math.sqrt(rnd())*.509
    const x=r*Math.cos(a),z=r*Math.sin(a)
    const h=.84-r*r*1.44+rnd()*.173
    const width=(far?.46:.38)+rnd()*.18
    const yaw=a+rnd()*2.2-1.11,dx=Math.sin(yaw)*width,dz=-Math.cos(yaw)*width
    const tile=[0,1,2,14,15][k%5]
    const b=pos.length/3
    for(const t of far?[0,1]:[0,.43,1])for(const side of [-.5,.5]){
      const spread=.07+1.42*t,w=far?.43+t*.78:.13+Math.min(t*2.39,.94)
      pos.push(x*spread+dx*side*w,t*h-.049,z*spread+dz*side*w)
      normal.push(x*1.52,.79,z*1.52)
      uv.push(((tile%4)+(side<0?.003:.997))*.25,1-((tile>>2)+.997-t*.994)*.25)
    }
    for(let i=b;i<(far?b+2:b+4);i+=2)indices.push(i,i+1,i+2,i+1,i+3,i+2)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  return geo
}

function fescue(count:number){
  const pos:number[]=[],normal:number[]=[],color:number[]=[],indices:number[]=[]
  const rnd=random(2327)
  const base=new T.Color(0x28270f),leaf=new T.Color(0x6a732e),tip=new T.Color(0xa7a45c)
  for(let k=0;k<count;k++){
    const a=TAU*.381966*k,r=Math.sqrt(rnd())*.496
    const x=r*Math.cos(a),z=r*Math.sin(a)
    const h=.65-r*.48+rnd()*.38
    const width=(.006+rnd()*.012)*(count<24?1.74:1)
    const yaw=a+rnd()*1.16-.58,dx=Math.sin(yaw)*width,dz=-Math.cos(yaw)*width
    const b=pos.length/3
    for(const t of count<24?[0,1]:[0,.61,1]){
      const c=t===0?base:t===1?tip:leaf
      const light=.66+rnd()*.44
      const w=t===1?0:t===0?.85:.96
      const spread=.089+.88*t*t
      for(const side of t===1?[0]:[-1,1]){
        pos.push(x*spread+dx*side*w-.12*t*t,t*h,z*spread+dz*side*w)
        normal.push(x*1.63,.67,z*1.63)
        color.push(c.r*light,c.g*light,c.b*light)
      }
    }
    indices.push(b,b+1,b+2)
    if(count>=24)indices.push(b+1,b+3,b+2,b+2,b+3,b+4)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(color,3))
  geo.setIndex(indices)
  return geo
}
async function scrub(scene:Scatter){
  const branches=await map('branches')
  branches.colorSpace=T.SRGBColorSpace
  function model(bush:boolean){
    const material=new T.MeshLambertNodeMaterial({map:bush?branches:null,vertexColors:!bush,
      alphaTest:bush?.315:0,side:T.DoubleSide,emissive:bush?0x0c1004:0x070b03})
    material.positionNode=worldLocked(positionLocal)
    material.normalNode=normalView.mul(faceDirection)
    return scene.model(bush?'Wind-pruned scrub':'Fescue',[
      {geometry:bush?sprays(27):fescue(44),material,shadow:bush,cap:400},
      {geometry:bush?sprays(10):fescue(15),material,at:bush?42:25,shadow:false}
    ],bush?226:92,4,1250)
  }
  const shrubs=model(true),tufts=model(false)
  const rnd=random(75143)
  const leaves=[0xd9bf82,0xdbdfaa,0xacb782,0x98a378,0xb0a992]
  const blades=[0xd8d4a3,0xe7d289,0xeae4bc,0xc0c996,0xd3c18f]
  return (roots:Float32Array)=>{
    for(let i=0;i<roots.length;i+=4){
      const size=Math.abs(roots[i+3]),bush=roots[i+3]<0
      const color=(bush?leaves:blades)[Math.floor(rnd()*5)]
      scene.place(bush?shrubs:tufts,roots[i],roots[i+1]-.124*size,roots[i+2],rnd()*TAU,
        size*(bush?1.16:1.86),size*(.74+rnd()*.29),size,color)
    }
  }
}

export async function makeStone(outcrops:Stratum[]){
  const scene=new Scatter('Hammer granite')
  const [{scans,faces,roots},material,plant]=await Promise.all([geology(),granite(),scrub(scene)])
  plant(roots)
  const models=scans.map((scan,i)=>{
    const shelf=i===6||i<2
    const [near,mid,far]=layers(scan)
    return scene.model(shelf?'Skerry':'Granite fragment',[
      {geometry:near,material,cap:210},
      {geometry:mid,material,at:shelf?46:17,shadow:false},
      {geometry:far,material,at:shelf?135:42,shadow:false,receive:false}
    ],i===6?610:shelf?399:110,i===6?22:shelf?10:4,448)
  })
  const origin=new T.Vector3(),axis=new T.Vector3(0,1,0),size=new T.Vector3()
  const yaw=new T.Quaternion(),roll=new T.Quaternion()
  for(const p of outcrops){
    const item=scene.place(models[p.index],p.x,p.y,p.z,p.yaw,p.w,p.h,p.d,p.tint)
    if(p.index>=2&&p.index<=5)p.sync=()=>{
      const m=p.motion
      yaw.setFromAxisAngle(axis,p.yaw)
      if(m)yaw.premultiply(roll.set(m.qx,m.qy,m.qz,m.qw))
      scene.move(item,origin.copy(m??p),yaw)
      item.matrix.scale(size.set(p.w,p.h,p.d))
    }
  }
  const ledges=faces.map((face,i)=>{
    const meshes=layers(face).map((geo,j)=>{
      const m=new T.Mesh(geo,material)
      m.name='Hammeren · ledge '+i+' / '+j
      m.castShadow=j===0
      m.receiveShadow=j<2
      m.visible=false
      m.matrixAutoUpdate=false
      scene.group.add(m)
      return m
    })
    meshes[0].geometry.computeBoundingSphere()
    const bounds=meshes[0].geometry.boundingSphere!
    for(const m of meshes)m.geometry.boundingSphere=bounds
    return {meshes,bounds}
  })
  function update(camera:T.Camera,scale:number){
    scene.update(camera,scale)
    for(const {meshes,bounds} of ledges){
      const d=camera.position.distanceTo(bounds.center)-bounds.radius
      const index=d<57*scale?0:d<154*scale?1:d<675*scale?2:-1
      for(let j=0;j<3;j++)meshes[j].visible=j===index
    }
  }
  function dispose(){
    for(const {meshes} of ledges)for(const m of meshes)m.geometry.dispose()
    scene.dispose()
  }
  return {group:scene.group,update,dispose}
}
