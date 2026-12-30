import * as T from 'three/webgpu'
import type {Island} from '../world/terrain'
import type {Wake} from '../render/wake'
import {Chassis,Dust,type MotorPool} from '../render/defence'
import {distSq,angle,type XYZ} from '../math'
import type {BattleUnit,VehicleKind} from './battleTypes'
import {armour} from './sides'
import {mantaCrown,mantaHull} from './manta'
import {Forge,steel,gunmetal,dark,cell,cyan,warm,blaze,gold,type Finish} from './workshop'

const paint=[0x476259,.52,.36] as const
const cover=[0x1e332e,.493,.47] as const
const diamond=[0xa6e8cd,.33,.32,.28] as const
const liner=[0x6a7150,.59,.22] as const
const lens=[0x143652,.105,.69] as const
const led=[0xff3926,.32,.29,2.1] as const
const brass=[0x9a7848,.284,.85] as const
const ledPanel=[0xb92126,.522,.11] as const
const pale=[0xe4ddbb,.41,.19] as const

/** Shared series V hardware. Tapered sponsons, mantlet cheeks, lanterns,
 * smoke vents and an armoured dorsal sensor distinguish the two hulls.
 * All of the skirt travels with the chassis, never with the turret. */
function skirts(){
  const b=new Forge(.86)
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){
      const z=2.673-i*1.065,y=1.317-.012*Math.abs(i-2)
      const r=i===0||i===5?.092:.044
      const x=1.565*s
      b.box([x,y,z],[.182,.51,1.043],dark,.027,[0,0,s*.14])
      b.box([1.649*s,y,z],[.156,.472,1.006],i%3===0?paint:cell,r,[0,0,s*.19])
      b.box([1.733*s,y+.096,z],[.012,.037,.83],cover,0,[0,0,s*.191])
      for(const d of [-1,1]){
        b.rod([1.699*s,y-.118,z+d*.338],[1.784*s,y-.107,z+d*.338],.044,gunmetal,.039,6)
        b.rod([1.784*s,y-.107,z+d*.338],[1.79*s,y-.103,z+d*.338],.024,brass,.024,6)
      }
      if(i===2||i===4){
        b.box([1.748*s,y,z],[.015,.43,.134],diamond,.002,[.49,0,s*.18])
        b.box([1.746*s,y,z+.227],[.014,.436,.06],cyan,.002,[.49,0,s*.18])
      }
    }
    // The squad flag sits on top of the new side skirt. The old
    // chassis badge underneath is occluded even at grazing angles.
    b.box([1.62*s,1.099,0],[.17,.264,.51],cover,.018)
    b.box([1.793*s,1.32,-.018],[.022,.291,.426],ledPanel,.004,[0,0,s*.14])
    b.box([1.813*s,1.32,-.018],[.012,.052,.428],pale,0,[0,0,s*.14])
    b.box([1.813*s,1.32,-.069*s],[.012,.292,.052],pale,0,[0,0,s*.14])
    const x=1.293*s
    b.loft([[-3.79,x,1.10,.131,.091],[-3.57,x,1.268,.33,.251],
      [-3.23,x,1.41,.379,.304],[-2.743,x,1.419,.387,.255]],paint,8,.45)
    b.box([x,1.48,-3.546],[.698,.294,.31],dark,.046)
    for(let i=0;i<3;i++)b.box([x+(i-1)*.178,1.478,-3.71],[.139,.094,.035],i===0?warm:cyan,.009)
    b.rod([x-.357,1.616,-3.71],[x+.357,1.616,-3.71],.021,steel)
    b.box([x,1.278,3.54],[.645,.492,.264],paint,.061)
    b.box([x,1.346,3.685],[.516,.25,.081],gunmetal,.027)
    b.box([x,1.419,3.735],[.42,.044,.023],led,.005)
    b.box([x,1.278,3.735],[.42,.044,.023],blaze,.005)
    b.rod([x*.78,1.154,3.68],[x*.78,1.154,3.764],.108,dark,.076)
    b.ring([x*.78,1.154,3.79],.085,.023,brass)
    b.box([s*.552,1.669,2.697],[.623,.227,.818],gunmetal,.063)
    for(let j=0;j<7;j++)
      b.box([s*.552,1.79,2.389+j*.1],[.562,.04,.067],cell,.005,[.244,0,0])
  }
  b.box([0,1.34,-3.568],[1.991,.532,.253],cell,.071,[-.48,0,0])
  b.box([0,1.36,-3.736],[.528,.21,.057],cover,.027,[-.48,0,0])
  for(const side of [-1,1])
    b.box([.078*side,1.373,-3.786],[.191,.046,.023],cyan,.008,[-.48,0,side*.56])
  return b.geometry()
}

function crown(heavy:boolean){
  const b=new Forge(1.09)
  for(const s of [-1,1]){
    if(heavy){
      b.loft([[-1.758,.74*s,.639,.153,.236],[-1.314,1.039*s,.648,.255,.388],
        [-.416,1.191*s,.674,.169,.359],[-.181,1.186*s,.741,.131,.166]],cell,10,.4)
      b.box([s*1.117,.718,-1.202],[.279,.524,.255],gunmetal,.033,[0,-s*.379,0])
      b.box([s*1.171,.786,-1.315],[.193,.059,.024],cyan,.008,[0,-s*.379,0])
      b.box([s*1.214,.288,1.455],[.347,.546,1.113],cover,.063)
      b.box([s*1.214,.523,1.49],[.405,.108,1.144],paint,.035)
      for(let j=0;j<3;j++){
        const z=1.181+j*.325
        b.rod([s*1.271,.404,z],[s*1.496,.795,z-.144],.109,steel,.103)
        b.rod([s*1.496,.795,z-.144],[s*1.511,.824,z-.16],.094,dark,.094)
      }
      b.rod([s*.673,1.242,1.516],[s*.857,1.753,1.963],.056,gunmetal)
      b.box([s*.834,1.65,1.876],[.094,.265,.494],paint,.038,[.499,0,s*.126])
      b.box([s*.834,1.61,2.103],[.055,.186,.035],cyan,.008,[.512,0,s*.126])
    }else{
      b.box([s*.99,.454,.79],[.376,.725,1.574],paint,.044)
      b.box([s*1.167,.446,.769],[.07,.221,1.338],cover,.027)
      for(let i=0;i<5;i++){
        b.box([s*1.21,.446,.296+i*.23],[.023,.135,.141],i<3?cyan:lens,.009)
      }
      b.loft([[.31,s*.944,.584,.062,.141],[.876,s*1.027,.69,.128,.296],
        [1.672,s*1.162,1.088,.101,.378],[2.114,s*1.281,1.438,.077,.061]],cell,10,.56)
      b.box([1.23*s,1.33,1.92],[.189,.068,.236],diamond,.02,[-.603,s*.131,0])
    }
    const x=s*(heavy?.935:.812)
    b.rod([x,.082,.935],[x,.652,2.118],.037,steel)
    b.rod([x,.652,2.118],[x*.72,.975,2.118],.037,steel)
    b.rod([x*.72,.975,2.118],[x*.72,1.193,1.703],.037,steel)
    b.box([x*.638,.875,2.104],[.373,.149,.124],gunmetal,.015)
    b.box([x*.638,.875,2.183],[.231,.043,.033],cyan,.005)
  }
  const y=heavy?1.31:1.209
  b.box([0,y,.284],[.73,.195,.57],cover,.047)
  b.box([0,y+.135,.302],[.616,.183,.47],gunmetal,.023)
  b.box([0,y+.138,.051],[.512,.148,.043],lens,.02)
  b.box([0,y+.162,.017],[.28,.032,.011],cyan)
  for(const s of [-1,1]){
    b.box([.21*s,y+.155,.553],[.131,.12,.026],brass,.008)
    b.box([.21*s,y+.158,.576],[.111,.086,.02],lens,.005)
  }
  return b.geometry()
}
function fairing(heavy:boolean){
  const b=new Forge(1.38)
  for(const x of heavy?[0]:[-1.22,1.22]){
    const radius=heavy?.244:.149,l=heavy?4.894:4.39
    for(const [z,r,d,m]of [[-l+.471,radius,.668,cover],[-l+.141,radius*1.06,.107,brass],
      [-l+.28,radius*1.018,.052,diamond],[-l+.356,radius*1.022,.028,cyan]] as [number,number,number,Finish][])
      b.barrel([x,0,z],r,d,m,14)
    b.box([x,radius*.965,-l+.54],[radius*.72,radius*.21,.65],gunmetal,.008)
  }
  return b.geometry()
}

interface Rig{
  kind:VehicleKind
  epoch:number
  root:T.Group
  tracks?:Chassis
  shell?:T.Mesh
  crown?:T.Mesh
  muzzle?:T.Mesh
  wings:T.Mesh[]
  at:number
  x:number
  z:number
  s:number
  stamp:number
}

/** One cache across lives, with high-detail moving tracks at the near
 * camera. Far-away teams keep the same physics as a squad at the lens. */
export class ArmourArt {
  readonly group=new T.Group()
  private rigs=new Map<number,Rig>()
  private bins=[mantaHull(),mantaCrown(),mantaHull(true),mantaCrown(true),skirts(),crown(true),crown(false),fairing(true),fairing(false)]
  private dust:Dust
  private stamp=0
  private eye=new T.Vector3()
  private inverse=new T.Quaternion()
  private forward=new T.Vector3()
  private surface:T.MeshBasicMaterial
  private shadow:T.PlaneGeometry
  constructor(readonly island:Island,private pool:MotorPool,private finish:T.Material){
    this.group.name='Island War • armour'
    this.dust=new Dust(this.group,island)
    const n=96,canvas=document.createElement('canvas')
    canvas.width=canvas.height=n
    const ctx=canvas.getContext('2d')!
    const fade=ctx.createRadialGradient(n/2,n/2,1,n/2,n/2,n/2)
    fade.addColorStop(0,'rgba(5,2,9,.78)');fade.addColorStop(.55,'rgba(6,1,7,.54)');fade.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle=fade;ctx.fillRect(0,0,n,n)
    this.surface=new T.MeshBasicMaterial({transparent:true,map:new T.CanvasTexture(canvas),depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1})
    this.shadow=new T.PlaneGeometry(5.42,8.48).rotateX(-Math.PI/2)
  }
  private newRig(u:BattleUnit,kind:VehicleKind){
    const root=new T.Group(),wings:T.Mesh[]=[]
    const actor:Rig={kind,epoch:u.epoch,root,wings,at:-10,x:u.x,z:u.z,s:0,stamp:0}
    const part=(n:number,parent:T.Object3D)=>{
      const mesh=new T.Mesh(this.bins[n],this.finish)
      mesh.castShadow=mesh.receiveShadow=true
      parent.add(mesh)
      return mesh
    }
    if(kind==='skimmer'){
      actor.shell=part(0,root)
      actor.crown=part(1,root)
      const shade=new T.Mesh(this.shadow,this.surface)
      shade.renderOrder=3;root.add(shade)
    }else{
      const tank=kind==='tank'
      const t=actor.tracks=new Chassis(u.id,tank?'tank':'aaa',this.pool)
      root.add(t.root)
      wings.push(part(4,t.root),part(tank?5:6,t.az),part(tank?7:8,t.slide))
    }
    this.group.add(root)
    this.rigs.set(u.id,actor)
    return actor
  }
  private fit(r:Rig,u:BattleUnit,time:number,d2:number,wake?:Wake){
    const elapsed=time-r.at,dt=elapsed<0||elapsed>.44?0:elapsed
    const gone=u.hp<=0,age=time-u.lastShot
    if(!dt||r.epoch!==u.epoch){
      r.epoch=u.epoch
      if(r.tracks)r.tracks.traces.length=0
    }else r.s+=(u.x-r.x)*Math.sin(u.heading)-(u.z-r.z)*Math.cos(u.heading)
    r.stamp=this.stamp;r.x=u.x;r.z=u.z;r.at=time
    r.root.visible=true
    const pitch=gone?-.151:u.aimPitch
    if(r.tracks){
      const t=r.tracks
      const pose={x:u.x,z:u.z,heading:u.heading,turn:0}
      t.update(this,pose,time,r.s,d2,[],undefined,wake)
      t.sight(u.aimHeading,pitch,age<0?0:Math.exp(-age*(u.kind==='tank'?6:16)))
      const near=d2<158**2
      for(const m of r.wings)m.visible=near
      if(gone){
        t.root.position.y-=.302
        t.root.rotation.z+=.092
      }
      if(d2<120**2)this.dust.draw(t,this.eye,pose,time)
    }else{
      const {root}=r
      const drift=time*3.1+u.id*7.9
      const low=d2>97**2
      const height=Math.max(u.y,this.island.waterline(u.x,u.z))
      root.position.set(u.x,height+.069,u.z)
      root.rotation.set(u.pitch*.82,-u.heading,u.roll*.82,'YXZ')
      const offset=gone?-.81:.079*Math.sin(drift)
      r.shell!.geometry=this.bins[low?2:0]
      r.shell!.position.y=offset
      const top=r.crown!
      top.geometry=this.bins[low?3:1]
      top.position.set(0,2.095+offset,age<0?0:.18*Math.exp(-age*8))
      this.inverse.copy(root.quaternion).invert()
      this.forward.set(Math.sin(u.aimHeading)*Math.cos(pitch),Math.sin(pitch),-Math.cos(u.aimHeading)*Math.cos(pitch))
        .applyQuaternion(this.inverse)
      const d=this.forward
      top.rotation.set(Math.atan2(d.y,Math.hypot(d.x,d.z)),Math.atan2(-d.x,-d.z),0,'YXZ')
    }
    if(gone&&!r.tracks)r.root.rotation.x+=.067
  }
  update(time:number,units:readonly BattleUnit[],camera:T.PerspectiveCamera,hide=-2,wake?:Wake,chase?:XYZ){
    this.stamp++
    const eye=this.eye.copy(camera.position)
    this.pool.eye.value.set(eye.x,eye.z)
    this.dust.begin()
    for(const u of units){
      if(!u.vehicle||u.id===hide||!armour(u.kind)||u.hp<=0&&(time-u.died>4.5||u.died<0))continue
      const d2=distSq(u,eye)
      if(d2>648**2)continue
      // A neighbouring gun barrel can project through the chase lens.
      // Clip only housings below this short stretch of boom, behind the
      // driven vehicle. Targets on the road ahead stay fully visible.
      if(chase&&u.state!=='mounted'&&d2<7.7**2&&distSq(chase,u)>24){
        const x=chase.x-eye.x,z=chase.z-eye.z,n=x*x+z*z
        const t=n?Math.min(.55,Math.max(0,((u.x-eye.x)*x+(u.z-eye.z)*z)/n)):0
        if((u.x-eye.x-t*x)**2+(u.z-eye.z-t*z)**2<3.78**2&&eye.y+t*(chase.y+2-eye.y)<u.y+7.82)continue
      }
      let r=this.rigs.get(u.id)
      if(r&&r.kind!==u.kind){
        r.tracks?.dispose();r.root.removeFromParent()
        r=undefined
      }
      r??=this.newRig(u,u.kind)
      this.fit(r,u,time,d2,wake)
    }
    this.dust.end()
    for(const r of this.rigs.values())if(r.stamp!==this.stamp)r.root.visible=false
  }
  clear(){this.dust.begin();this.dust.end();for(const r of this.rigs.values())r.root.visible=false}
}
