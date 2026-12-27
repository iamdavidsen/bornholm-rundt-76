import {gust} from './wind'
import {twilight} from './lighting'
import * as T from 'three/webgpu'
import type {Drive} from '../race/drive'
import {sample,type RoutePoint,type RouteSample} from '../race/line'
import {categories} from '../race/events'
import type {Island} from '../world/terrain'
import {distance,ease,sat} from '../math'
import {pacePlan,PACE_STEP} from '../race/pace'

type BannerStyle='start'|'checkpoint'|'finish'
function printBanner(label:string,colour:string,check:boolean,horizontal=false){
  const c=document.createElement('canvas')
  c.width=horizontal?1024:180;c.height=horizontal?128:1024
  const p=c.getContext('2d')!
  const width=c.width,height=c.height
  p.fillStyle=colour
  p.fillRect(0,0,width,height)
  p.fillStyle='#102330'
  if(horizontal){
    p.font='italic 900 88px Montserrat'
    p.textAlign='center'
    p.fillText(label,width/2,94)
    for(let i=0;i<6;i++)for(let j=0;j<4;j++)if((i+j)%2===0){
      p.fillRect(i*32,j*32,32,32);p.fillRect(width-32*(i+1),j*32,32,32)
    }
  }else{
    for(let y=0;y<4;y++)for(let x=0;x<5;x++)if((x+y)%2===0&&check)p.fillRect(x*36,y*36,36,36)
    p.save()
    p.translate(width*.7,height*.84)
    p.rotate(-Math.PI*.5)
    p.font='italic 900 '+(label.length<7?'152':'101')+'px Montserrat'
    p.fillText(label,0,0,690)
    p.restore()
    for(let i=0;i<3;i++){
      p.beginPath()
      p.moveTo(0,880+i*49);p.lineTo(width,848+i*49)
      p.lineTo(width,880+i*49);p.lineTo(0,912+i*49);p.fill()
    }
    if(!check)for(let y=0;y<2;y++){
      p.beginPath()
      for(const [x,z] of [[15,86],[15,45],[90,8],[165,45],[165,86],[90,50]])p.lineTo(x,z+y*62)
      p.closePath();p.fill()
    }
  }
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return new T.MeshBasicMaterial({map,side:T.DoubleSide,toneMapped:false})
}
const flags=new Map<string,T.MeshBasicMaterial>()
function cloth(style:BannerStyle,color:string,over=false){
  const k=style+color+over
  if(!flags.has(k))flags.set(k,printBanner(style==='finish'?'FINISH':style==='start'?'BORNHOLM':'CHECKPOINT',color,style!=='checkpoint',over))
  const m=flags.get(k)!
  m.color.setScalar(1-.51*twilight.value)
  return m
}
const pole=new T.CylinderGeometry(.036,.054,1,6)
const shaft=new T.MeshStandardMaterial({color:0x26292a,metalness:.27,roughness:.48})
const flagGeo=new T.PlaneGeometry(.76,4.52,4,12)
const postGeo=new T.CylinderGeometry(.23,.41,.42,8)

class GateSet {
  group=new T.Group()
  private side=[-1,1].map(side=>{
    const stand=new T.Group()
    const base=new T.Mesh(postGeo,shaft);base.position.y=.12
    const mast=new T.Mesh(pole,shaft);mast.position.y=2.82;mast.scale.y=6
    const banner=new T.Mesh(flagGeo.clone(),shaft as T.Material)
    banner.position.set(side*.39,3.54,0)
    banner.rotation.y=side*.19
    stand.add(base,mast,banner)
    this.group.add(stand)
    return {stand,banner,mast,side}
  })
  private arch=new T.Mesh(new T.PlaneGeometry(1,1.35),shaft as T.Material)
  constructor(private ground:Island){this.group.add(this.arch)}
  set(p:RoutePoint,style:BannerStyle,color:string,t:number,cross=false){
    const x=p.x,z=p.z,h=p.heading
    this.group.visible=true;this.group.position.set(x,0,z);this.group.rotation.y=-h
    const radius=p.width*.5+(cross?(style==='finish'?2:3.3):style==='start'?.86:1.04)
    const capY=this.ground.height(x,z)+(cross?7.04:5.48)
    for(const {stand,banner,mast,side} of this.side){
      const offset=side*radius
      const y=this.ground.height(x+Math.cos(h)*offset,z+Math.sin(h)*offset)
      stand.position.set(offset,y,0)
      const length=Math.max(cross?7.5:5.85,capY-y+.77)
      banner.scale.setScalar(cross?1.32:1)
      banner.position.set(side*(cross?.51:.39),length-(cross?3.04:2.31),0)
      mast.position.y=length*.5-.16;mast.scale.y=length+.4
      banner.material=cloth(style,color)
      const attr=banner.geometry.getAttribute('position')
      for(let i=0;i<attr.count;i++){
        const s=(attr.getX(i)*side+.38)/.76,l=attr.getY(i)
        attr.setZ(i,s*.093*gust.value*Math.sin(s*3+l*2.7+t*2+side))
      }
      attr.needsUpdate=true
    }
    this.arch.visible=style==='finish'
    if(this.arch.visible){
      this.arch.position.y=capY;this.arch.scale.x=radius*2
      this.arch.material=cloth('finish',color,true)
    }
  }
}

/** Small terrain-conforming chevrons, coloured by braking distance and lateral grip. */
class RacingLine {
  readonly mesh:T.Mesh
  private count=58
  private points=new T.BufferAttribute(new Float32Array(this.count*12*3),3).setUsage(T.DynamicDrawUsage)
  private colours=new T.BufferAttribute(new Float32Array(this.count*12*4),4).setUsage(T.DynamicDrawUsage)
  private tint=new T.Color()
  private free=new T.Color('#ffcd56')
  private fast=new T.Color('#61f5ec')
  private slow=new T.Color('#ffab39')
  private brake=new T.Color('#ff3626')
  constructor(private ground:Island){
    const g=new T.BufferGeometry()
    const indices:number[]=[]
    for(let i=0;i<this.count;i++){
      const n=i*12
      // A dark edge keeps a thin strip of colour visible on sunlit paint.
      for(let j=0;j<6;j++){
        const k=(j+1)%6
        indices.push(n+j,n+j+6,n+k+6,n+j,n+k+6,n+k)
      }
      for(const k of [0,1,5,1,4,5,1,2,4,2,3,4])indices.push(n+k)
    }
    g.setIndex(indices);g.setAttribute('position',this.points);g.setAttribute('color',this.colours)
    this.mesh=new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,transparent:true,side:T.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-6,depthWrite:false,toneMapped:false,forceSinglePass:true}))
    this.mesh.frustumCulled=false;this.mesh.renderOrder=2
    this.mesh.name='Brake guide'
  }
  update(line:RouteSample[],s:number,speed:number,guide=false){
    const plan=pacePlan(line,this.ground.damp,this.ground.rain)
    let n=0
    const end=line.at(-1)!.s
    for(let k=0;k<this.count;k++){
      const i=Math.floor(s/PACE_STEP)+k
      const at=i*PACE_STEP
      if(at<=s+.4||at>end-1)continue
      const p=sample(line,at),d=at-s
      const width=guide?.46:p.offRoad?.83:.64
      let lift=.046
      if(p.offRoad&&this.ground.surface(p.x,p.z)==='grass'){
        const cover=this.ground.land(p.x,p.z)
        lift=(cover==='wheat'||cover==='grain')?1.02:.52
      }
      const a=Math.sin(p.heading),b=Math.cos(p.heading)
      const opacity=(guide?.8:.91)*ease((d-.4)/5)*(1-ease((d-94)/108))
      if(opacity<.003)continue
      const caution=speed/plan.limit(at+speed*.32)
      const tint=this.tint.copy(guide?this.free:this.fast)
      if(guide)tint.lerp(this.brake,sat((caution-1.026)/.216))
      else{
        tint.lerp(this.slow,sat((caution-.88)/.15)).lerp(this.brake,sat((caution-1.03)/.08))
      }
      const boost=1.42
      for(let j=0;j<6;j++){
        const side=j===0||j===5?-width:j===2||j===3?width:0
        const u=(j===1||j===4?.72:0)+(j<3?0:-.43)
        const x=p.x+b*side+a*u,z=p.z+a*side-b*u
        const v=n*12+j,outer=side*1.14,edge=u+(j<3?.104:-.104)-(side!==0?.096:0)
        const ex=p.x+b*outer+a*edge,ez=p.z+a*outer-b*edge
        this.points.setXYZ(v,x,this.ground.height(x,z)+lift,z)
        this.points.setXYZ(v+6,ex,this.ground.height(ex,ez)+lift,ez)
        this.colours.setXYZW(v,tint.r*boost,tint.g*boost,tint.b*boost,opacity)
        this.colours.setXYZW(v+6,.003,.009,.012,opacity*.72)
      }
      n++
    }
    this.mesh.geometry.setDrawRange(0,n*48)
    this.points.needsUpdate=this.colours.needsUpdate=true
    this.mesh.visible=n>0
  }
}
export class Course {
  private guides:RacingLine
  private gates:GateSet[]
  group=new T.Group()
  constructor(scene:T.Scene,island:Island){
    this.guides=new RacingLine(island)
    this.gates=[new GateSet(island),new GateSet(island),new GateSet(island)]
    this.group.add(...this.gates.map(g=>g.group),this.guides.mesh)
    scene.add(this.group)
  }
  update(drive:Drive,time:number,visible:boolean){
    this.group.visible=visible
    if(!visible)return
    for(const g of this.gates)g.group.visible=false
    const race=drive.session,guide=drive.guide
    this.guides.mesh.visible=false
    if(race){
      for(let j=0;j<2;j++){
        const next=race.event.gates[race.player.next+j]
        if(next&&distance(drive.car,next)<395){
          const cross=race.event.kind==='cross'
          this.gates[j].set(next,next.finish?'finish':'checkpoint',next.finish?'#fff5de':cross?categories.cross.color:'#daff54',time,cross)
        }
      }
      if(drive.career.options.racingLine)this.guides.update(race.event.line,race.player.s,drive.car.speed)
    }else{
      let i=0
      for(const e of drive.events)if(i<3&&distance(drive.car,e.marker)<375)this.gates[i++].set(e.marker,'start',categories[e.kind].color,time)
      if(guide&&guide.line.length>1&&drive.career.options.racingLine)this.guides.update(guide.line,guide.s,drive.car.speed,true)
    }
  }
}
