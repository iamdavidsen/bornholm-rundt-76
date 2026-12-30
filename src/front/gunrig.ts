import * as T from 'three/webgpu'
import {angle,clamp,damp,mix,random,sat,TAU} from '../math'
import type {Campaign} from './gameplay'
import {Canopy} from './canopy'
import {HeldModel,type Held} from './equipment'
import {finishMaterial,Forge,gold,steel,blaze} from './workshop'
import type {Side} from './battleTypes'
import {flying} from './sides'

function dazzle(){
  const c=document.createElement('canvas')
  c.width=c.height=256
  const g=c.getContext('2d')!,rng=random(0x7145)
  g.translate(128,128)
  const glow=g.createRadialGradient(0,0,0,0,0,127)
  glow.addColorStop(0,'#fff');glow.addColorStop(.14,'#ffffffe2')
  glow.addColorStop(.36,'#ffffff3c');glow.addColorStop(1,'#ffffff00')
  g.fillStyle=glow;g.fillRect(-128,-128,256,256)
  g.globalCompositeOperation='lighter'
  for(let j=0;j<52;j++){
    const r=28+rng()**2*99,w=1+rng()**5*19
    g.fillStyle='rgba(255,255,255,'+(.065+rng()*.39)+')'
    g.beginPath();g.moveTo(-w*.8,0);g.lineTo(w*.37,r*.38);g.lineTo(w,r)
    g.lineTo(w*.65,r*.39);g.lineTo(w*.82,0);g.fill()
    g.rotate(rng()*TAU)
  }
  return new T.CanvasTexture(c)
}
const origin=new T.Vector3(),v=new T.Vector3()
const shape=(a:number,b:number,x:number)=>{const u=sat((x-a)/(b-a));return u*u*(3-2*u)}
const envelope=(x:number,a:number,b:number,c:number,d:number)=>shape(a,b,x)*(1-shape(c,d,x))

export class GunRig {
  readonly group=new T.Group()
  private body=new T.Group()
  private models=new Map<string,HeldModel>()
  private stowed:(()=>void)[]=[]
  private primed=new Set<string>()
  private material:T.MeshStandardNodeMaterial
  private sail:Canopy
  private spark=new T.Sprite(new T.SpriteMaterial({map:dazzle(),transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,fog:false}))
  private cases:{shell:T.Mesh,velocity:T.Vector3,age:number}[]=[]
  private previous?:HeldModel
  private yaw=0
  private pitch=0
  private head=0
  private lastPitch=0
  private shot=0
  private serial=0
  private lastCut=-1
  private random=random(516)
  /** The camera model is scaled about the eye. Local proportions remain
   * intact while the muzzle stays between the operator and a nearby wall. */
  constructor(map:T.Texture){
    this.group.name='Shoulder and sight'
    this.material=finishMaterial(map,true)
    this.sail=new Canopy(this.group,this.material)
    this.body.scale.setScalar(.3)
    this.group.add(this.body)
    this.spark.renderOrder=10
    const f=new Forge(3.2)
    f.barrel([0,0,0],.006,.032,gold,10)
    f.barrel([0,0,.015],.007,.003,blaze,10)
    f.barrel([0,0,-.016],.005,.001,steel,10)
    const geo=f.geometry()
    for(let i=0;i<6;i++){
      const shell=new T.Mesh(geo,this.material)
      shell.visible=false
      this.cases.push({shell,velocity:new T.Vector3(),age:1})
      this.group.add(shell)
    }
  }
  // Build a spare per idle frame, then prime the first-person materials
  // once per pilot kit. Leaving the preview cancels unfinished work.
  pack(c:Campaign,drawEscape:()=>void){
    this.stowed.length=0
    const {side,ride}=c.p
    const key=c.weapons.weapon+side,launch=flying(ride)&&!this.primed.has(key)
    if(launch)this.stowed.push(()=>this.sail.prepare(side))
    for(const {weapon} of c.weapons.belt){
      if(!this.models.has(weapon+side))this.stowed.push(()=>this.prepare(weapon,side))
    }
    if(launch)this.stowed.push(()=>{
      drawEscape()
      this.primed.add(key)
    })
  }
  prepareNext(){this.stowed.shift()?.()}
  prepare(kind:Held,side:Side){
    const key=kind+side,old=this.models.get(key)
    if(old)return old
    const model=new HeldModel(kind,side,this.material)
    this.models.set(key,model)
    return model
  }
  clear(){
    this.stowed.length=0
    this.sail.clear()
    this.group.visible=false
    this.lastCut=-1
    this.spark.visible=false
    for(const c of this.cases){c.shell.visible=false;c.age=1}
  }
  get muzzle(){return this.previous?.muzzle}
  update(c:Campaign,camera:T.PerspectiveCamera,dt:number,tier:number,motion=1){
    const {p,weapons:w}=c
    if(!c.alive||!c.onFoot){
      if(this.group.visible)this.clear()
      return
    }
    const model=this.prepare(w.weapon,p.side)
    this.group.visible=true
    this.sail.update(p,camera,motion)
    const alien=p.side==='alien'
    if(model!==this.previous){
      if(this.previous)this.body.remove(this.previous.root)
      model.muzzle.add(this.spark)
      this.body.add(model.root)
      this.previous=model
    }
    if(this.lastCut!==c.cut){
      this.lastCut=c.cut
      this.head=c.viewHeading;this.lastPitch=c.viewPitch
      this.pitch=this.yaw=0
      this.shot=w.shotCount
    }
    this.body.position.copy(camera.position)
    this.body.quaternion.copy(camera.quaternion)
    const dd=clamp(dt,0,.05)
    this.yaw=damp(this.yaw+angle(c.viewHeading-this.head)*.24,0,14.4,dd)
    this.pitch=damp(this.pitch+(c.viewPitch-this.lastPitch)*.165,0,13,dd)
    this.head=c.viewHeading;this.lastPitch=c.viewPitch
    const t=c.time,age=t-w.shotAt
    const l=w.reload,optic=shape(.022,.983,p.ads)*(w.loading?1-shape(0,.15,l):1)*(1-sat(w.drawn*8))
    const hip=1-optic,pump=w.weapon==='shotgun',small=w.weapon==='pistol'
    const sprint=p.sprint*p.stride*hip
    const down=Math.max(envelope(l,0,.21,.76,1),shape(0,.279,w.drawn))
    const lurch=w.kick*mix(1,.27,optic)
    const wave=Math.sin(p.gait*.5),beat=Math.cos(p.gait)
    const lift=hip*(Math.sin(t*1.93)*.00177+p.stride*beat*(.0068+.0059*sprint))
    const roll=hip*(wave*p.stride*(.011+sprint*.016)-p.lean*.027)
    const swing=hip*clamp(this.yaw,-.084,.084)
    const slip=hip*clamp(this.pitch,-.079,.079)
    const arm=c.time-w.throwAt
    const toss=arm<.56?1-shape(.087,.56,arm):0
    const flinch=clamp(p.vy,-7,7)*-.002-p.land*.033
    const centre=small?.143:w.weapon==='launcher'?.228:.213
    const x=(centre+.02*down)*hip+roll-swing*.27+.093*toss
    const y=mix((small?-.202:w.weapon==='launcher'?-.239:-.219),-model.d.sight,optic)+lift
      -.122*down-.072*sprint+flinch*hip*.61-.025*toss+slip*.24
    const z=mix(small?-.105:-.074,w.scoped?.018:-.021,optic)+lurch*.038-.039*down
    model.root.position.set(x,y,z)
    model.root.rotation.set(hip*(.133-.21*sprint)-slip+down*.103+lurch*.048,
      hip*(small?.147:.22)+swing+.267*sprint-.184*down-.156*toss,
      hip*(-.054-roll)-.71*down-.318*sprint+w.recoilX*1.8,'YXZ')
    const lever=t-w.shotAt
    const pull=pump?envelope(lever,.08,.23,.269,.392):0
    const change=envelope(l,.112,.29,.69,.906)
    const mag=envelope(l,.198,.39,.514,.701)
    const extract=envelope(l,.646,.748,.78,.85)
    const launcher=w.weapon==='launcher'
    model.hand.position.set(-.054*change-.196*toss,-.066*change-.069*mag+.131*toss,
      pull*.09+(small?.021:launcher?-.16:.116)*change-.222*toss)
    model.hand.rotation.set(-.039*change+.18*toss,-.132*toss-.092*change,.051*change+.69*toss)
    if(pump&&!alien)model.hand.position.set(-.078*toss,.022*toss,pull*.088)
    model.slide.position.z=alien?.017*w.kick:pull*.036+.071*extract+
      (age<.13?envelope(age,-.01,.018,.027,.093)*(small?.058:.036):0)
    model.magazine.position.set(-.041*mag,-(small?.177:alien?.112:.22)*mag,launcher?-.082*mag:.027*mag)
    model.magazine.rotation.z=.24*mag
    model.magazine.visible=(!launcher||alien||w.mag.loaded>0||l>.397)&&(l<.385||l>.478)
    // Spark extinction and ejection are measured from the authoritative
    // shot time. At low frame rates an old shot cannot flash for a frame.
    this.spark.visible=age>=0&&age<.068&&!w.drawn
    if(this.spark.visible){
      const size=(small?.267:launcher?.64:pump?.539:.433)*(1-age*6)*mix(1,.57,optic)
      this.spark.material.opacity=shape(.068,0,age)*.92
      this.spark.material.rotation=w.shotCount*2.503
      this.spark.material.color.setRGB(alien?4.7:5,alien?.45:2.1,alien?2.36:.408)
      this.spark.scale.set(size,size,1)
    }
    this.body.updateMatrixWorld(true)
    if(this.shot!==w.shotCount){
      this.shot=w.shotCount
      if(!alien&&!launcher&&age<.101&&tier>0){
        const slot=this.cases[this.serial++%this.cases.length]
        const {shell,velocity}=slot
        model.eject.getWorldPosition(origin)
        shell.position.copy(origin)
        shell.quaternion.copy(this.body.quaternion)
        v.set(-.37-this.random()*.37,.59+this.random()*.33,(this.random()-.5)*.24)
          .applyQuaternion(this.body.quaternion)
        velocity.set(p.vx+v.x,p.vy+v.y,p.vz+v.z)
        shell.scale.setScalar(.37)
        slot.age=0;shell.visible=true
      }
    }
    for(const slot of this.cases){
      if(!slot.shell.visible)continue
      slot.age+=dd
      if(slot.age>.54){slot.shell.visible=false;continue}
      slot.velocity.y-=dd*4.22
      slot.shell.position.addScaledVector(slot.velocity,dd)
      slot.shell.rotateX(dd*39);slot.shell.rotateY(dd*19)
    }
  }
}
