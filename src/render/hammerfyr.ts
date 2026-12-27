import * as T from 'three/webgpu'
import {abs,attribute,normalLocal,positionLocal,texture,vec2} from 'three/tsl'
import {beacon,cottages} from '../world/north'
import {Parts} from './scatter'
import {map} from './maps'
import {TAU,random} from '../math'

const ink=0x293535, stone=0xb2a693, chalk=0xede7d7, zinc=0x515e61, copper=0x64a594, copperEdge=0x43796e
const iron=0x393e3b,glass=0x476271,dark=0x232e36
const pi=Math.PI
const ashlar=[0xb8ac9a,0xd1c4b1,0xc0ad9c,0xa59988,0xe0d1bf,0xc7bdae,0xb7afac,0xb9ae9e]
const tiles=[0x495764,0x424e56,0x414f5d,0x536270,0x526372]
const theta=(x:number,z:number,yaw:number,side:number,d:number)=>{
  return [x+side*Math.cos(yaw)+d*Math.sin(yaw),z-side*Math.sin(yaw)+d*Math.cos(yaw)]
}

function models(fine:boolean){
  const walls=new Parts(),metal=new Parts(),windows=new Parts()
  const rnd=random(1872)
  function ring(y:number,r:number,t:number,col:number,p=metal,n=48){
    p.add(new T.TorusGeometry(r,t,fine?6:4,n),0,y,0,col,pi*.5)
  }
  function windowAt(x:number,y:number,z:number,yaw:number,w:number,h:number,door=false){
    const box=(p:Parts,s:number,v:number,t:number,a:number,b:number,d:number,col:number)=>{
      const [cx,cz]=theta(x,z,yaw,s,t)
      p.box(cx,y+v,cz,a,b,d,col,0,yaw)
    }
    box(walls,0,0,.03,w+.21,h+.2,.14,door?ink:0x867969)
    box(walls,0,0,.073,w+.12,h+.12,.14,chalk)
    box(windows,0,0,.138,w,h,.03,door?0x36554d:rnd()>.5?glass:dark)
    if(!fine)return
    box(walls,0,-h*.5-.05,.09,w+.35,.115,.39,stone)
    box(walls,0,h*.5+.09,.08,w+.26,.12,.19,0xded1ae)
    box(walls,0,0,.17,.052,h,.05,chalk)
    if(!door){
      for(const sign of [-1,1])box(walls,0,h*sign/6,.165,w,.037,.04,chalk)
    }else{
      for(const sign of [-1,1])for(const v of [-.25,.25])box(walls,w*.237*sign,h*v,.175,w*.35,h*.36,.05,0x29443f)
      box(metal,.145,.07,.224,.16,.035,.057,0xcca567)
    }
  }

  // The actual lighthouse is an unpainted masonry tower. The outer
  // surface uses interleaved courses with a recessed mortar core.
  walls.pole(0,6.32,0,fine?4.08:4.15,14.4,fine?0x645b51:0xc2b7ab,fine?3.05:3.17,fine?64:32)
  walls.pole(0,.27,0,4.41,1.31,0x776a57,4.28,48)
  walls.pole(0,.94,0,4.34,.22,0x938776,4.15,48)
  if(fine){
    for(let i=0;i<27;i++){
      const n=i<12?24:21
      const step=TAU/n,h=.46,y=1.04+(i+.5)*h
      const r=4.10-.068*(y-1)
      for(let j=0;j<n;j++){
        const a=(j+.47*(i%2))*step
        const shade=new T.Color(ashlar[rnd()*ashlar.length|0]).multiplyScalar(.82+.21*rnd())
        if(i>24)shade.multiplyScalar(.72)
        const depth=.225+.052*rnd()
        walls.box(Math.sin(a)*(r-.09),y,Math.cos(a)*(r-.09),
          2*(r+.035)*Math.tan(step*.5)-.021,h-.012-rnd()*.013,depth,shade,0,a)
      }
    }
  }
  for(const [a,y] of [[-.85,4.1],[1.08,4.1],[2.43,4.1],[-2.2,4.1],
    [-1.22,8.35],[.6,8.35],[2.1,8.35],[-2.93,8.35],[-.51,11.8],[1.79,11.8],[-2.6,11.8]]){
    const r=4.165-.068*(y-1)
    windowAt(Math.sin(a)*r,y,Math.cos(a)*r,a,.62,1.15)
  }
  // The band under the gallery, projecting brackets and three iron rails.
  for(const [h,r,v,shade] of [[13.52,3.52,.23,stone],[13.93,3.38,.68,0x8c7967],
    [14.37,3.88,.27,stone],[14.53,3.93,.11,ink],[15.27,2.52,1.43,0x917d69],[16,2.64,.15,zinc]]){
    walls.pole(0,h,0,r,v,shade,r,48)
  }
  for(let i=0;i<32;i++){
    const a=TAU*i/32,s=Math.sin(a),c=Math.cos(a)
    if(fine){
      walls.box(3.41*s,13.93,3.41*c,.23,.64,.59,0x9f907c,0,a)
      metal.pole(3.77*s,15.14,3.77*c,.034,1.21,iron)
    }
  }
  for(const y of [14.86,15.27,15.67])ring(y,3.77,.035,iron)
  windows.pole(0,17.13,0,2.30,2.35,0x5c848c,2.30,20)
  for(let i=0;i<20;i++){
    const a=TAU*i/20
    metal.pole(Math.sin(a)*2.304,17.13,Math.cos(a)*2.304,i%2?.037:.074,2.42,ink)
  }
  for(const y of [16.12,17.12,18.19])ring(y,2.30,.058,ink)
  metal.pole(0,18.33,0,2.68,.22,copperEdge,2.68,44)
  metal.add(new T.SphereGeometry(2.53,40,fine?16:7,0,TAU,0,pi/2).scale(1,.74,1),0,18.41,0,copper)
  if(fine)for(let i=0;i<16;i++){
    const arc=new T.TorusGeometry(2.53,.036,4,22,pi*.5)
    arc.scale(1,.74,1)
    metal.add(arc,0,18.41,0,0x87beae,0,TAU*i/16)
  }
  metal.pole(0,20.44,0,.53,.58,copperEdge,.36,20)
  metal.pole(0,20.78,0,.63,.24,copper,.04,20)
  metal.pole(0,21.5,0,.053,1.26,copperEdge)
  metal.add(new T.SphereGeometry(.19,12,8),0,21.38,0,0x9b8650)
  metal.box(.23,21.92,0,1.36,.044,.042,iron)
  metal.box(.65,21.97,0,.54,.31,.05,0x9b7840)

  for(let i=0;i<cottages.length;i++){
    const {u:x,v:z,w,d,h}=cottages[i],wall=i?0xb7a58d:0xc79679
    const base=i?.14:.24
    walls.box(x,base-.29,z,w+.14,1.35,d+.14,0x6a6259)
    walls.box(x,(h+.46)*.5,z,w,h-.46,d,wall)
    const pitch=i?.59:.72,reach=.38+w*.5,run=reach/Math.cos(pitch),rise=reach*Math.tan(pitch)
    walls.box(x,h-.16,z,w+.26,.24,d+.22,0xe3dbc5)
    for(const dir of [-1,1]){
      const facing=dir>0?0:pi
      const g=new T.CylinderGeometry(1,1,d+.02,3,1,false,0,TAU)
      g.rotateX(-pi*.5).scale(w/Math.sqrt(3),rise/1.5,1)
      if(dir>0)walls.add(g,x,h+rise/3-.13,z,wall)
      else g.dispose()
      // The white seaward gable is visible on the final approach.
      if(!i&&dir>0){
        walls.box(x,(h+.47)*.5,z+d*.5,w,h-.47,.04,chalk)
        const tri=new T.BufferGeometry()
        tri.setAttribute('position',new T.Float32BufferAttribute([-w*.5,0,0,w*.5,0,0,0,rise,0],3))
        tri.computeVertexNormals()
        walls.add(tri,x,h-.14,z+d*.5+.04,chalk)
      }
      windowAt(x,h+rise*.31,z+dir*(d*.5+.05),facing,1.08,1.32)
      for(const side of [-1,1])windowAt(x+w*.269*side,h*.5+.25,z+dir*d*.5,facing,1.18,1.64)
      const roofX=x+dir*reach*.5
      walls.box(roofX,h+rise*.5-.14,z,run,.25,d+.86,zinc,0,0,-dir*pitch)
      if(fine){
        for(let tile=0;tile<17;tile++){
          const a=-d*.5+(tile+.5)*d/17
          walls.box(roofX,h+rise*.5-.01,z+a,run,.099,d/17-.016,
            tiles[rnd()*tiles.length|0],0,0,-dir*pitch)
        }
        for(const end of [-1,1]){
          walls.box(roofX,h+rise*.5-.093,z+end*(d*.5+.401),run+.14,.29,.12,chalk,0,0,-dir*pitch)
        }
        metal.box(x+dir*(reach-.12),h-.15,z,.14,.12,d+.94,zinc)
        metal.pole(x+dir*(w*.5+.089),h*.5,z+d*.44,.069,h,zinc)
      }
      for(let n=-2;n<=2;n++){
        const door=n===0&&dir<0
        windowAt(x+dir*w*.5,door?1.57:h*.5+.32,z+n*d*.19,dir*pi*.5,
          door?1.11:.93,door?2.16:1.41,door)
      }
    }
    metal.box(x,h+rise-.09,z,.26,.23,d+1,0x424a50)
    for(const s of [-1,1]){
      const top=h+rise+.89
      walls.box(x,top-1.11,z+s*d*.30,.92,2.22,.81,wall)
      walls.box(x,top,z+s*d*.30,1.1,.19,1,0x64645b)
      walls.pole(x,top+.24,z+s*d*.30,.19,.38,0x89553a)
    }
  }
  return {walls:walls.build(),metal:metal.build(),windows:windows.build()}
}

export async function makeBeacon(){
  const grain=await map('weather',8)
  const walls=new T.MeshStandardNodeMaterial({roughness:.83,side:T.DoubleSide})
  const p=positionLocal
  const projected=vec2(p.x.add(p.z.mul(.82)),p.y.add(p.z.mul(abs(normalLocal.y)))).mul(.27)
  const patina=texture(grain,projected)
  const rain=texture(grain,vec2(projected.x.mul(4.5),p.y.mul(.124))).b
  walls.colorNode=attribute('color','vec3').mul(patina.r.mul(.56).add(.73))
    .mul(rain.mul(.29).add(.86)).mul(texture(grain,projected.mul(6.6)).b.mul(.58).add(.74))
  const metal=new T.MeshStandardMaterial({vertexColors:true,metalness:.48,roughness:.46})
  const windows=new T.MeshStandardMaterial({vertexColors:true,metalness:.69,roughness:.155,envMapIntensity:1.18})
  const group=new T.Group()
  group.name='Hammeren Fyr · granite lighthouse and keepers’ yard'
  group.position.set(beacon.x,beacon.y,beacon.z)
  group.rotation.y=beacon.yaw
  function assemble(fine:boolean){
    const parts=models(fine),assembly=new T.Group()
    for(const [geo,material] of [[parts.walls,walls],[parts.metal,metal],[parts.windows,windows]] as const){
      const mesh=new T.Mesh(geo,material)
      mesh.castShadow=fine;mesh.receiveShadow=true
      assembly.add(mesh)
    }
    group.add(assembly)
    return assembly
  }
  const near=assemble(true),far=assemble(false)
  return {group,update(d:number,scale:number){
    near.visible=d<230*scale
    far.visible=!near.visible
  }}
}
