import * as T from 'three/webgpu'
import {angle,clamp,damp,mix,random,sat,TAU} from '../math'
import type {Campaign} from './gameplay'
import type {Arsenal} from './arsenal'
import {Canopy} from './canopy'
import {scopeSeat} from './handling'
import {HeldModel,shotgunHull,type Held} from './equipment'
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

/** All articulated parts share the simulation's reload and shot clocks.
 * The support hand pivots at the palm, so it can leave the fore-end,
 * follow a magazine and reach the handle without swinging the barrel. */
function mechanism(model:HeldModel,w:Arsenal,age:number,toss:number){
  const {hand,magazine:m,slide,feed,d,kind}=model
  const l=w.reload,empty=w.mag.loaded===0,small=kind==='pistol'
  hand.position.set(0,-d.seat,-d.reach)
  hand.rotation.set(0,0,0)
  m.position.copy(feed)
  model.rounds(w.mag.loaded,w.mag.profile.clip)
  if(model.side==='alien'){
    // The pair of cells opens, retracts into the shell and vents back
    // into the muzzle coils. No reciprocating bolt or spent brass.
    const change=envelope(l,.038,.236,.51,.86)
    const vent=envelope(l,.047,.18,.249,.34)-envelope(l,.286,.406,.443,.512)
    const pulse=.18*w.kick+.152*envelope(l,.457,.553,.581,.82)
    m.scale.x=1+.192*vent+pulse*.44
    m.position.z+=.021*vent
    slide.scale.set(1+pulse,1+pulse,1)
    slide.rotation.z=w.kick*.33+change*.41
    slide.position.z=.022*w.kick+.046*vent
    hand.position.lerp(v.set(kind==='launcher'?-.101:-.069,-.046,-.343),change)
    hand.rotation.set(.16*change,0,.81*change)
  }else if(kind==='shotgun'){
    const pull=envelope(age,.115,.213,.246,.368)
    const change=shape(.01,.18,w.loadTime-w.loading)*shape(0,.202,w.loading)
    const shell=w.shell,reach=envelope(shell,0,.273,.37,.862)
    const fetch=envelope(shell,.037,.254,.306,.581)
    const push=shape(.522,.975,shell)+shape(.198,0,shell)*Number(w.shellSeated)
    slide.position.z=.087*pull
    hand.position.z+=slide.position.z
    m.visible=shell>.273&&shell<.965
    m.position.x+=.107*fetch-.073*reach
    m.position.y-=.107*reach+.013-.035*push+.091*fetch
    m.position.z+=.066-.103*push+.152*fetch
    m.rotation.set(reach*.366,.44*reach,0)
    hand.position.lerp(v.set(m.position.x+.017,m.position.y-.034,m.position.z+.011),change)
    hand.rotation.set(.12*change,.3*reach,1.04*change)
  }else if(kind==='launcher'){
    const grip=envelope(l,.218,.36,.509,.809),away=1-shape(.321,.543,l)
    m.visible=!empty||l>.289
    if(empty){
      m.position.x-=.072*away
      m.position.y-=.163*away
      m.position.z-=.243*away
    }
    hand.position.lerp(v.set(-.035,-.113-.16*away,-.917-.108*away),grip)
    hand.rotation.set(.28*grip,0,.81*grip)
  }else{
    const change=envelope(l,.046,.16,.564,.754),away=envelope(l,.164,.292,.357,.523)
    const handle=envelope(l,.618,.737,.849,.941),rack=envelope(l,.733,.813,.822,.883)
    // Pivot the hand towards the belt for the exchange. Both magazines
    // pass below the frame, even when the action is rolled onto its side.
    const tuck=away*away
    m.position.x+=.097*tuck-.036*away
    m.position.y-=(small?.165:.256)*away
    m.position.z+=.061*away+.147*tuck
    m.rotation.set(.162*away,.132*away,.16*away)
    const bolt=w.scoped?envelope(age,.191,.247,.271,.356):envelope(age,-.006,.019,.027,.084)
    const open=empty?shape(.845,.79,l)*shape(.001,.018,age):0
    slide.position.z=Math.max((small?.056:w.scoped?.078:.039)*bolt,.074*rack,(small?.048:.054)*open)
    hand.position.lerp(v.set(m.position.x-.011,m.position.y-(small?.038:.011),m.position.z),change)
    hand.position.lerp(v.set(-.085,-.006,-.326+slide.position.z),handle)
    hand.rotation.set(.147*change,-.214*handle,.63*change+.16*away+1.217*handle)
  }
  if(toss){
    hand.position.lerp(v.set(-.218,.069,-d.reach-.209),toss)
    hand.rotation.set(.18*toss,-.132*toss,.69*toss)
  }
}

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
  private readonly brass:T.BufferGeometry
  private readonly hull:T.BufferGeometry
  private previous?:HeldModel
  private yaw=0
  private pitch=0
  private pace=0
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
    this.brass=f.geometry()
    const h=new Forge(3.2)
    shotgunHull(h)
    this.hull=h.geometry()
    for(let i=0;i<6;i++){
      const shell=new T.Mesh(this.brass,this.material)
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
      this.head=p.aimHeading;this.lastPitch=p.aimPitch;this.pace=p.stride
      this.pitch=this.yaw=0
      this.shot=w.shotCount
    }
    this.body.position.copy(camera.position)
    this.body.quaternion.copy(camera.quaternion)
    const dd=clamp(dt,0,.05)
    // Lag responds to the operator's turn, not to the return spring
    // already rotating the camera. It vanishes through the optic.
    if(dd){
      this.yaw=damp(this.yaw,.0147*angle(p.aimHeading-this.head)/dd,15.3,dd)
      this.pitch=damp(this.pitch,.0118*(p.aimPitch-this.lastPitch)/dd,14.8,dd)
      this.pace=damp(this.pace,p.stride,7.8,dd)
    }
    this.head=p.aimHeading;this.lastPitch=p.aimPitch
    const t=c.time,age=t-w.shotAt
    const l=w.reload,optic=shape(.022,w.scoped?scopeSeat:.983,p.ads)*(1-sat(w.drawn*8))
    const hip=1-optic,pump=w.weapon==='shotgun',small=w.weapon==='pistol',launcher=w.weapon==='launcher'
    const down=shape(0,Math.min(.267,w.mag.profile.draw),w.drawn)
    const change=w.mag.profile.tube?shape(0,.196,w.loadTime-w.loading)*shape(0,.22,w.loading):
      envelope(l,0,.174,.803,1)*(w.scoped?hip:1)
    const sprint=p.sprint*p.stride*hip*(1-change)*(1-.72*envelope(age,-.009,.047,.061,.137))
    const movement=hip*motion
    const stop=movement*(this.pace-p.stride)
    const lurch=w.kick*mix(1,.442,optic)*mix(.65,1,motion)
    const settle=envelope(age,.031,.083,.086,.173)*(pump||w.scoped?.014:.006)*motion
    const wave=Math.sin(p.gait*.5),beat=Math.cos(p.gait)
    const lift=movement*(Math.sin(t*1.93)*.002+Math.cos(p.gait-.59)*p.stride*(.008+.009*sprint))
    const roll=movement*(wave*p.stride*(.014+sprint*.017)-p.lean*.032)
    const swing=movement*clamp(this.yaw,-.084,.084)
    const slip=movement*clamp(this.pitch,-.079,.079)
    const arm=c.time-w.throwAt
    const toss=arm<.56?1-shape(.087,.56,arm):0
    const flinch=movement*(clamp(p.vy,-7,7)*-.0029-p.land*.036)
    const seat=motion*(w.mag.profile.tube?envelope(w.shell,.62,.85,.89,1):envelope(l,.482,.52,.531,.632))
    const centre=small?.143:launcher?.228:.213
    const x=(centre+.025*down)*hip+roll-swing*.27+.093*toss-.024*change
    // Keep broad muzzles below the reticle as the action rolls over.
    const dip=change*(1-change)*4
    const y=mix(small?-.202:launcher?-.239:-.219,-model.d.sight,optic)+lift+stop*.026
      -.132*down-.064*sprint+flinch-.025*toss+slip*.24+.044*change+.006*seat-.016*dip
    const z=mix(small?-.105:-.074,w.scoped?.018:-.021,optic)
      +lurch*.056-settle-.039*down-.082*change+stop*.038+movement*beat*p.stride*.005
    const carry=launcher?.086:pump?.09:.103
    model.root.rotation.set(hip*(carry-.171*sprint)-slip+down*.102+lurch*(small?.094:launcher?.034:.05)*mix(1,.31,optic)
      -settle-.037*change+.015*seat+stop*.039,
      hip*(small?.147:.22)+swing+.249*sprint-.181*down-.156*toss-.087*change,
      hip*(-.054-roll)-.72*down-.304*sprint+w.recoilX*1.84-(alien?.722:.947)*change+.024*seat,'YXZ')
    model.root.position.set(x,y,z)
    if(optic){
      // Recoil pivots around the eye-side sight. Keep the centre line
      // visible through the physical aperture at full magnification.
      v.set(0,model.d.sight,small?-.321:-.244).applyQuaternion(model.root.quaternion)
      model.root.position.x-=v.x*optic
      model.root.position.y-=(v.y-model.d.sight)*optic
    }
    mechanism(model,w,age,toss)
    // Spark extinction and ejection are measured from the authoritative
    // shot time. At low frame rates an old shot cannot flash for a frame.
    const life=launcher||pump?.061:small?.038:.045
    this.spark.visible=age>=0&&age<life&&!w.drawn
    if(this.spark.visible){
      const size=(small?.254:launcher?.631:pump?.513:.367)*(1-age*5)*mix(1,w.scoped?.274:.458,optic)
      this.spark.material.opacity=shape(life,.004,age)*mix(.58,.93,motion)
      this.spark.material.rotation=w.shotCount*2.503
      this.spark.material.color.setRGB(alien?4.7:5,alien?.45:2.1,alien?2.36:.408)
      this.spark.scale.set(size*(alien?1.23:.93),size*(alien?.676:1.04),1)
    }
    this.body.updateMatrixWorld(true)
    // The operator advances at 120 Hz, twice the battle clock. Move
    // existing hulls before ejecting so a new one starts at the port.
    for(const slot of this.cases){
      if(!slot.shell.visible)continue
      slot.age+=dt
      if(slot.age>.54){slot.shell.visible=false;continue}
      slot.shell.position.addScaledVector(slot.velocity,dt)
      slot.shell.position.y-=2.11*dt*dt
      slot.velocity.y-=4.22*dt
      slot.shell.rotateX(dt*39);slot.shell.rotateY(dt*19)
    }
    const ejectAt=pump?.194:w.scoped?.235:.016
    if(this.shot!==w.shotCount&&age>=ejectAt){
      this.shot=w.shotCount
      if(!alien&&!launcher&&age<ejectAt+.107&&tier>0){
        const slot=this.cases[this.serial++%this.cases.length]
        const {shell,velocity}=slot
        shell.geometry=pump?this.hull:this.brass
        model.eject.getWorldPosition(origin)
        shell.position.copy(origin)
        shell.quaternion.copy(this.body.quaternion)
        v.set(.46+this.random()*.27,.42+this.random()*.21,(this.random()-.5)*.193)
          .applyQuaternion(this.body.quaternion)
        velocity.set(p.vx+v.x,p.vy+v.y,p.vz+v.z)
        shell.scale.setScalar(pump?.3:.341)
        if(small)shell.scale.z*=.637
        slot.age=0;shell.visible=true
      }
    }
  }
}
