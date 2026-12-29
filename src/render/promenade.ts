import {gust,windPhase} from './wind'
import * as T from 'three/webgpu'
import type {Lantern} from './signals'
import {twilight} from './lighting'
import {diffuseColor,mix,smoothstep,uv,vec3,uniform,positionLocal,positionGeometry,sin} from 'three/tsl'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'
import type {Heritage} from '../world/heritage'
import type {Obstacles} from '../world/obstacles'
import type {FurnitureKind} from '../world/furniture'
import {urban,type Towns} from '../world/towns'
import {sample} from '../race/line'
import {random,angle,clamp} from '../math'
import {Parts,Scatter} from './scatter'
import {footway,kerbstone} from './footway'
import {forecourts} from './forecourts'
import {stringLights} from './festoons'
import {curbside} from './curbside'
import {springs} from './springs'
import {fixtureContacts} from './fixtureContact'

/** Painted iron, oak and glass furniture on the town streets and at the quays. */
function lamp(){
  const p=new Parts()
  const iron=0x304044,copper=0x6a685a
  p.pole(0,1.9,0,.071,4.2,iron,.043,9)
   .pole(0,.27,0,.163,.78,iron,.114)
   .pole(0,.69,0,.14,.075,copper)
   .pole(0,.135,0,.177,.16,iron)
   .pole(0,3.98,0,.114,.24,copper,.073)
   .pole(0,4.12,0,.117,.13,iron,.267,6)
   .pole(0,4.424,0,.223,.48,0xffe6af,.29,6)
   .pole(0,4.69,0,.352,.071,copper,.353,6)
   .pole(0,4.82,0,.352,.237,iron,.086,6)
   .pole(0,4.99,0,.039,.19,copper,.008)
  for(let i=0;i<6;i++)p.box(.252*Math.sin(i*Math.PI/3),4.42,.252*Math.cos(i*Math.PI/3),.028,.53,.028,iron)
  return p.build()
}
function dockLamp(){
  // Enamelled reflector, ribbed blue glass, and a wire basket.
  const p=new Parts(),post=0x30414d,nut=0x788079
  p.pole(0,2.1,0,.082,4.63,post,.056,9)
   .pole(0,.37,0,.162,.91,post,.125)
   .pole(0,.89,0,.14,.151,nut,.081)
   .pole(0,4.187,0,.18,.104,post,.21)
   .pole(0,4.406,0,.187,.326,0x9de4ff,.26,10)
   .pole(0,4.58,0,.43,.059,nut,.441,12)
   .pole(0,4.695,0,.44,.192,post,.197,12)
   .pole(0,4.855,0,.145,.2,post,.092)
  for(let i=0;i<5;i++)p.box(.249*Math.sin(i*1.257),4.4,.249*Math.cos(i*1.257),.021,.39,.021,post)
  return p.build()
}
function flagpole(){
  return new Parts().pole(0,2.77,0,.057,5.88,0xe6e1d6,.04)
  .pole(0,.072,0,.135,.205,0x414446,.12)
  .pole(0,5.745,0,.058,.099,0xc4a06b,.05).build()
}
function dannebrog(){
  // Dannebrog 12:4:21 horizontally, 12:4:12 vertically. A divided plane follows wind.
  const g=new T.PlaneGeometry(1.74,1.317,12,6).translate(.9,4.985,0)
  const data=new Uint8Array(37*28*4)
  for(let y=0;y<28;y++)for(let x=0;x<37;x++){
    const cross=(x>=12&&x<16)||(y>=12&&y<16)
    data.set(cross?[255,251,238,255]:[207,17,40,255],(y*37+x)*4)
  }
  const tex=new T.DataTexture(data,37,28)
  tex.magFilter=T.LinearFilter
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true
  tex.colorSpace=T.SRGBColorSpace
  tex.needsUpdate=true
  const mat=new T.MeshLambertNodeMaterial({map:tex,side:T.DoubleSide,emissive:0x230506})
  const t=uniform(0)
  const strength=uv().x
  const p=positionLocal
  const phase=t.mul(3.43).sub(positionGeometry.x.mul(4.6)).add(p.y.mul(1.6)).add(p.z.mul(.032))
  const wave=sin(phase).mul(.145).add(sin(phase.mul(1.7)).mul(.052)).mul(strength).mul(gust)
  mat.positionNode=p.add(vec3(wave.mul(.23),wave.mul(.21).sub(strength.mul(gust.mul(-.17).add(.335).max(.027))),wave))
  return {mat,geometry:g,t}
}
function bench(){
  const p=new Parts()
  for(let k=0;k<5;k++)p.box(0,.48,(k-2)*.10,1.88,.047,.087,0x9a6540)
  for(let k=0;k<4;k++)p.box(0,.6+.105*k,-.236-.021*k,1.88,.088,.053,0xb47c50,-.13)
  for(const s of [-1,1]){
    for(const z of [-.16,.16])p.box(s*.72,.19,z,.07,.49,.065,0x344044)
    p.box(s*.72,.42,0,.086,.084,.53,0x283636)
    p.box(s*.72,.682,-.31,.062,.61,.062,0x2d3e42,-.17)
  }
  return p.build()
}
function bollard(){
  const p=new Parts()
  p.pole(0,.304,0,.086,.77,0x384049,.083)
    .pole(0,.66,0,.087,.047,0xe9dabc)
    .pole(0,.742,0,.083,.073,0x343b40,.047)
  return p.build()
}
function planks(){
  const p=new Parts()
  for(let j=0;j<20;j++)p.box((j-9.5)*.198,.88,0,.188,.14,3.4,j%3===0?0x765741:0x88694e)
  for(const side of [-1,1]){
    p.box(0,.729,side*1.52,4,.183,.16,0x48392b)
    p.pole(-1.85,-.18,side*1.5,.149,2.96,0x5c4234,.135)
    p.pole(-1.85,1.23,side*1.5,.145,.12,0xc4b49e)
  }
  return p.build()
}

export function promenade(island:Island,net:Network,towns:Towns,solid:Obstacles,heritage?:Heritage){
  const entrances=heritage?.lanes.flatMap(lane=>[lane[0],lane[lane.length-1]])??[]
  const drive=(x:number,z:number)=>entrances.some(p=>Math.abs(p.x-x)<10&&Math.abs(p.z-z)<10&&
    (p.x-x)**2+(p.z-z)**2<85)
  const scene=new Scatter('Street furniture')
  const matte=new T.MeshStandardMaterial({vertexColors:true,roughness:.72,metalness:.1})
  const mdl=(name:string,geometry:T.BufferGeometry,distance:number,r:number,cap=540)=>
    scene.model(name,[{geometry,material:matte}],distance,r,cap)
  const lanterns:Lantern[]=[]
  const occupied:{x:number,z:number}[]=[]
  const iron=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.72,metalness:.1})
  const glass=smoothstep(.44,.759,diffuseColor.g)
  const blue=smoothstep(.08,.38,diffuseColor.b.sub(diffuseColor.r))
  iron.emissiveNode=mix(vec3(3.92,1.67,.43),vec3(.69,2.52,6.14),blue).mul(glass).mul(twilight)
  const wharf=scene.model('Harbour lantern',[{geometry:dockLamp(),material:iron}],137,5,120)
  const lamps=scene.model('Fluted iron lantern',[{geometry:lamp(),material:iron}],125,5)
  const seats=mdl('Oak slat bench',bench(),94,2)
  const bollards=mdl('Bollard',bollard(),101,1)
  const staffs=mdl('Flagstaff',flagpole(),215,7)
  const flag=dannebrog()
  const cloth=scene.model('Dannebrog',[{geometry:flag.geometry,material:flag.mat}],215,7)
  const pier=mdl('Oak jetty',planks(),365,6)
  const kerb=scene.model('Granite kerbstone',[kerbstone()],143,2,1880)
  const pave=footway(scene,island)
  const contact=fixtureContacts(scene,island)
  const rnd=random(1876)
  const furniture=solid.furniture
  furniture.height=(x,z)=>island.height(x,z)
  const model={lamp:lamps,mast:staffs,bench:seats,bollard:bollards}
  const axis=new T.Vector3(0,1,0),pin=new T.Vector3(),edge=new T.Vector3(),vertical=new T.Vector3()
  const hinge=new T.Quaternion(),twisted=new T.Quaternion()
  function place(kind:FurnitureKind,x:number,y:number,z:number,yaw=0,cool=false){
    if(drive(x,z))return
    occupied.push({x,z})
    const item=scene.place(cool?wharf:model[kind],x,y,z,yaw)
    const reach=kind==='mast'?.31:kind==='bollard'?.395:.515
    const shade=kind==='bench'?contact(x,z,yaw,1.46,.65):contact(x,z,yaw,reach,reach)
    if(kind==='lamp')lanterns.push({matrix:item.matrix,cool})
    const textile=kind==='mast'?scene.place(cloth,x,y,z,yaw):null
    let twist=0
    furniture.add(kind,x,y,z,yaw,(p,q)=>{
      scene.move(item,p,q)
      shade(p,q)
      if(kind==='lamp')item.tint.setScalar(item.matrix.elements[5]<.98?.47:1)
      if(!textile)return
      // Cloth is free to pivot about the pole. As the pole falls, swing the
      // trailing edge out of the pavement along the nearest available arc.
      vertical.copy(axis).applyQuaternion(hinge.copy(q).invert())
      pin.set(0,vertical.y>0?4.33:5.63,0).applyQuaternion(q).add(p)
      edge.set(1.77,0,0).applyQuaternion(hinge.setFromAxisAngle(axis,twist)).applyQuaternion(q).add(pin)
      const gap=pin.y-Math.max(island.height(pin.x,pin.z),island.height(edge.x,edge.z))
      const span=1.77*Math.hypot(vertical.x,vertical.z)
      if(span>.001&&gap<span+.16){
        const range=Math.acos(clamp((.16-gap)/span,-1,1))
        const arc=angle(Math.atan2(-vertical.z,vertical.x)-twist)
        twist+=arc-clamp(arc,-range,range)
      }
      scene.move(textile,p,twisted.copy(q).multiply(hinge.setFromAxisAngle(axis,twist)))
    })
  }
  for(const r of net.roads){
    if(r.kind==='gravel')continue
    for(const side of [-1,1]){
      const offset=side*(r.width*.5+.37)
      let lastLamp=-18*rnd(),lastCloth=-144*rnd(),prev=-10
      const start=net.graph.get(r.a)!.length>2?10:0
      const end=r.length-(net.graph.get(r.b)!.length>2?10:0)
      for(let d=start;d<end;d+=2){
        const p=sample(r.line,d,offset)
        // Clear the working mouth of the ferry loading lanes and the Gudhjem fish market.
        if(p.x<604&&Math.abs(p.z-5707)<8||Math.abs(p.x-5018)<7&&Math.abs(p.z-2650)<8)continue
        if(island.land(p.x,p.z)!=='town'||island.shoulder(p.x,p.z)<.1)continue
        const y=island.height(p.x,p.z)
        const quay=r.way===0&&side===1&&((p.x>7790&&p.z>=4793&&p.z<5200)||(p.x<754&&p.z>5455&&p.z<5946)
          ||(p.x>4966&&p.x<5055&&p.z<2725)||(p.x>7170&&p.x<7315&&p.z>4450&&p.z<4550))
        const next=sample(r.line,Math.min(end,d+2),offset)
        const h2=island.height(next.x,next.z)
        const q=sample(r.line,d,offset+side*1.15)
        const height=island.height(q.x,q.z)
        if(y<.99||height<.92||island.shoulder(q.x,q.z)<1.07)continue
        if(urban(p.x,p.z)<.03)continue
        const flat=Math.hypot(next.x-p.x,next.z-p.z)
        const len=Math.hypot(flat,h2-y)
        const yaw=Math.atan2(p.z-next.z,next.x-p.x)
        const span=new T.Matrix4().makeRotationY(yaw).multiply(new T.Matrix4().makeRotationZ(Math.atan2(h2-y,flat)))
          .scale(new T.Vector3(len*.993,.22,.24)).setPosition((p.x+next.x)*.5,(y+h2)*.5-.028,(p.z+next.z)*.5)
        const colour=new T.Color().setScalar(.65+.31*rnd())
        if(!drive(p.x,p.z)){
          scene.add(kerb,span,colour)
          if(!quay&&!drive(next.x,next.z))pave(p,next,q,sample(r.line,Math.min(end,d+2),offset+side*1.15),side,d)
        }
        if(solid.at(q.x,q.z,.55))continue
        if(quay&&d-lastLamp>=51&&d-prev>=4){
          place('lamp',q.x,height,q.z,q.heading,true)
          lastLamp=d;prev=d
        }else if(d-lastCloth>=(quay?29:128)&&rnd()<(quay?.86:.082)){
          place('mast',q.x,height,q.z,.37+rnd()*.45)
          lastCloth=d;prev=d
        }else if(d-lastLamp>=(quay?39:45)&&d-prev>5&&rnd()<.7){
          place('lamp',q.x,height,q.z,q.heading,quay)
          lastLamp=d;prev=d
        }else if(quay&&d-prev>=4){
          if(rnd()<.24)place('bench',q.x,height,q.z,-p.heading+Math.PI*.5*side)
          else place('bollard',q.x,height,q.z)
          prev=d
        }
      }
    }
  }
  if(heritage)for(const p of heritage.furniture){
    place(p.kind,p.x,island.height(p.x,p.z),p.z,p.yaw)
  }
  // Loading apron lights face the open harbour yards, beyond the race line.
  for(const [x,z] of [[571,5691],[536,5715],[518,5662],[572,5648],[568,5754],[5010,2661],[5045,2667],[7922,5021],[7785,4714],
    [7661,6818],[7678,6776],[7700,6775],[7670,6714],[7669,6752],[7684,6675],[7741,6712],[7687,6869]]){
    const y=island.height(x,z)
    if(y>1&&island.shoulder(x,z)>1.1&&!solid.at(x,z,.85)&&!lanterns.some(({matrix:{elements:m}})=>Math.hypot(m[12]-x,m[14]-z)<11))place('lamp',x,y,z,0,true)
  }
  // The Rønne, Gudhjem, Svaneke and Nexø landings share their mooring layout
  // with the collision quays in world/harbours.ts.
  for(const [x,z,r,length] of [[7807,5486,.19,7],[7251,4464,.77,9],[7194,7761,.32,9]]){
    const dx=Math.cos(r),dz=-Math.sin(r)
    for(let i=0;i<length;i++){
      const a=x+i*3.96*dx,b=z+i*3.96*dz
      if(island.height(a,b)>.95||island.shoulder(a,b)<4)continue
      if(towns.boats.some(p=>Math.hypot(p.x-a,p.z-b)<5.3))continue
      scene.place(pier,a,0,b,r)
      if(i===length-1){
        const yaw=.37+rnd()*.45
        scene.place(staffs,a,.95,b,yaw)
        scene.place(cloth,a,.95,b,yaw)
      }
    }
  }
  forecourts(scene,matte,island,towns,solid,occupied,drive,contact)
  stringLights(scene)
  curbside(scene,island,contact)
  const water=springs(scene,island,contact)
  return {group:scene.group,lanterns,update(camera:T.Camera,t:number,scale:number){water.value=t;flag.t.value=windPhase.value;scene.update(camera,scale)}}
}
