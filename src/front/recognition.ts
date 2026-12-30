import * as T from 'three/webgpu'
import {attribute,frontFacing,positionLocal,sin,texture,uv,vec2,vec3} from 'three/tsl'
import {clamp,distSq,random} from '../math'
import {twilight} from '../render/lighting'
import {worldLocked} from '../render/still'
import {windPhase,gust} from '../render/wind'
import {wires} from '../render/festoons'
import type {Survey} from '../render/roadside'
import type {Island} from '../world/terrain'
import {airfield} from '../world/airfield'
import type {Campaign} from './gameplay'
import type {BattlePoint} from './battleTypes'
import {badge,shape} from './insignia'
import {district} from './lines'
import {underFire} from './blackout'
import {Forge,steel,silver} from './workshop'

const {sin:sine,cos}=Math
const paint=[
  ['#082526','#04695e','#5de7c1'],
  ['#2b1027','#9c194f','#fc87b0'],
  ['#251c18','#594739','#ffb844']
]
const tile=352,height=88,columns=7
const special=13
const sheetHeight=(special+1)*height
type Stamp='entry'|'cloth'|'wing'|'tag'|'approach'
export interface Notice {x:number;y:number;z:number;sector:number;stamp:Stamp;matrix:T.Matrix4}
export interface Span {x:number;y:number;z:number;matrix:T.Matrix4}

/** Road authority plates retain the town's name and exit stripe. Mount
 * the enamel slip immediately below on the actual pair of steel posts. */
export function recognitionSites(points:BattlePoint[],survey:Survey,island:Island){
  const signs:Notice[]=[],lines:Span[]=[]
  function add(sector:number,stamp:Stamp,x:number,y:number,z:number,yaw:number,w:number,h:number,grade=0){
    const c=cos(yaw),s=sine(yaw)
    const matrix=new T.Matrix4().set(c*w,0,s,x, grade*w,h,0,y, -s*w,0,c,z, 0,0,0,1)
    signs.push({x,y,z,sector,stamp,matrix})
  }
  for(const p of survey.boards){
    if(p.kind!=='town')continue
    const yaw=-p.h+(p.side<0?Math.PI:0),front=(p.local?-.118:0)+.076
    const q=points.find(q=>q.name===p.name)??district(points,p)
    const w=p.w*.936,h=w*.218
    add(q.id,'entry',p.x+sine(yaw)*front,p.y+1.168-h*.5,p.z+cos(yaw)*front,yaw,w,h)
  }
  // Existing roof anchors span the old town streets. Keep each sheet
  // high above the road, even on the short, steep span at Gudhjem.
  for(const [a,b,c,u,v,w] of wires){
    const x=(a+u)/2,y=(b+v)/2,z=(c+w)/2
    const span=Math.hypot(u-a,w-c),yaw=Math.atan2(c-w,u-a)
    const sector=district(points,{x,z}).id,grade=(v-b)/span
    const matrix=new T.Matrix4().set((u-a)/28,0,sine(yaw),x, (v-b)/28,1,0,y, (w-c)/28,0,cos(yaw),z, 0,0,0,1)
    lines.push({x,y,z,matrix})
    for(const dir of [0,-1,1]){
      const f=dir*.239
      const X=x+(u-a)*f,Z=z+(w-c)*f,H=y+(v-b)*f-sag(f)
      const width=dir?.912:clamp(span*.18,3.54,5.41)
      const h=Math.min(dir?1.09:width*.244,H-island.height(X,Z)-4.25)
      if(h<.43)continue
      add(sector,dir?'tag':'cloth',X,H-h*.5,Z,yaw,width,h,grade)
    }
  }
  // The Rønne dispersal lane and the blank backs of the two hangars.
  // Leave the actual runway numbers and sliding doors untouched.
  const gate=airfield.pos(airfield.lane+16,-148.086)
  add(3,'approach',gate.x,island.height(gate.x,gate.z)+.948,gate.z,Math.PI-airfield.angle,4.96,.825)
  for(const {kind,u,v,d,w} of airfield.equipment)if(kind==='hangar'){
    const q=airfield.pos(u,v),h=island.height(q.x,q.z)
    const rear=airfield.pos(u,v-d*.5-.105),side=u<airfield.lane?1:-1
    add(3,'wing',rear.x,h+4.58,rear.z,Math.PI-airfield.angle,16.3,3.78)
    const lane=airfield.pos(u+side*(w*.5+.298),v)
    add(3,'wing',lane.x,h+3.09,lane.z,side*Math.PI*.5-airfield.angle,10.48,2.52)
  }
  return {signs,lines}
}
const sag=(t:number)=>.502*(1-4*t*t)

function cable(){
  const b=new Forge(.67)
  for(let i=0;i<20;i++){
    const a=i/20-.5,k=(i+1)/20-.5
    b.rod([a*28,-sag(a),0],[k*28,-sag(k),0],.017,steel,.017,5)
  }
  for(const s of [-1,1])for(const x of [2.26,6.35,7.034])
    b.box([x*s,-sag(x/28)-.064,0],[.071,.177,.067],silver)
  return b.geometry()
}

function stamp(p:CanvasRenderingContext2D,svg:string,x:number,y:number,size:number){
  p.save()
  p.translate(x,y)
  p.scale(size/64,size/64)
  for(const match of svg.matchAll(/<path ([^>]*?)d="([^"]+)"([^>]*)>/g)){
    const path=new Path2D(match[2])
    if(match[0].includes('stroke=')){
      p.lineWidth=3;p.stroke(path)
    }else p.fill(path,'evenodd')
  }
  p.restore()
}

/** Dye, ink, pressed borders, fixing rivets and worn reflective strips
 * are printed once. Both sides of the cloth can be read from the road. */
function print(points:BattlePoint[]){
  const page=document.createElement('canvas'),r=random(1276)
  page.width=columns*tile;page.height=sheetHeight
  const p=page.getContext('2d',{alpha:false})!
  p.textBaseline='middle'
  for(let row=0;row<=special;row++)for(let col=0;col<columns;col++){
    const extra=row===special
    const side=extra?col<3?col:0:col<3?col:col%2?0:1
    const guard=side===0,neutral=side===2,cut=col===3||col===4,alert=col>=5
    const [ink,cloth,colour]=paint[side],trim=!extra&&(cut||alert)?'#ffb839':colour
    const hq=row===3||row===10
    p.save()
    p.translate(col*tile,row*height)
    p.fillStyle=ink
    p.fillRect(0,0,tile,height)
    p.fillStyle=cloth
    p.fillRect(1,1,96,86)
    p.beginPath()
    p.moveTo(92,2);p.lineTo(124,2);p.lineTo(96,86);p.closePath();p.fill()
    p.lineWidth=2;p.strokeStyle=trim;p.strokeRect(4,4,tile-8,height-8)
    p.fillStyle='#fff5dd'
    if(extra&&col<3){
      if(!neutral)stamp(p,badge(guard?'human':'alien'),14,10,68)
      else{
        p.lineWidth=7;p.beginPath()
        p.moveTo(23,16);p.lineTo(72,73);p.moveTo(72,16);p.lineTo(23,73);p.stroke()
      }
      p.lineWidth=2;p.strokeRect(4,4,87,80)
    }else if(extra&&(col===3||col===6)){
      // Each hangar keeps its civil number. Chevron direction agrees
      // on both faces, turning into the lane and then onto the runway.
      p.font='900 61px sans-serif';p.fillText(col===3?'01':'02',11,47,75)
      p.font='900 30px sans-serif';p.fillText('AIR WING',122,35,147)
      p.fillStyle=trim;p.font='800 16px sans-serif'
      p.fillText('D    •    RØNNE  11 / 29',119,64,151)
      const direction=col===3?-1:1
      for(const x of [295,316]){
        p.beginPath()
        p.moveTo(x,18);p.lineTo(x+direction*18,44);p.lineTo(x,70)
        p.lineTo(x-direction*12,70);p.lineTo(x+direction*6,44);p.lineTo(x-direction*12,18)
        p.closePath();p.fill()
      }
    }else{
      const letter=extra?'D':String.fromCharCode(65+row)
      p.font='900 72px sans-serif';p.fillText(letter,23,48,69)
      const main=extra?col===4?'MAKO V':'FLIGHT LINE':
        cut?'SUPPLY CUT':alert?'UNDER FIRE':neutral?'UNSECURED':guard?'ISLAND GUARD':'THE CHOIR'
      const sub=extra?col===4?'11 / 29  •  READY':'RØNNE  •  11 / 29':
        cut||alert?guard?'ISLAND GUARD':'THE CHOIR':hq?'HEADQUARTERS':points[row].name.toUpperCase()
      p.font='900 33px sans-serif';p.fillText(main,119,35,162)
      p.fillStyle=trim;p.font='800 16px sans-serif'
      p.fillText(sub,119,64,158)
      if(extra)stamp(p,shape('jet'),281,28,58)
      else if(!neutral)stamp(p,badge(guard?'human':'alien'),286,16,56)
      if(!extra&&(cut||alert||neutral)){
        p.fillStyle=trim
        for(let i=0;i<7;i++){
          const x=95+i*5
          p.beginPath();p.moveTo(x,7);p.lineTo(x+3,7);p.lineTo(x-25,80);p.lineTo(x-28,80)
          p.closePath();p.fill()
        }
      }
    }
    for(const x of [10,342])for(const y of [10,78]){
      p.fillStyle='#100e0e';p.fillRect(x-2,y-2,5,5)
      p.fillStyle='#ceb993';p.fillRect(x-2,y-2,3,3)
    }
    for(let i=0;i<516;i++){
      p.fillStyle=i%2?'#f7ecd321':'#241d1c38'
      p.fillRect(r()*tile,r()*height,r()**3*6+.5,1.25)
    }
    p.restore()
  }
  const map=new T.CanvasTexture(page)
  map.flipY=false;map.anisotropy=4;map.colorSpace=T.SRGBColorSpace
  map.name='Island War • sector recognition'
  return map
}

function enamel(points:BattlePoint[]){
  const map=print(points)
  const mat=new T.MeshStandardNodeMaterial({side:T.DoubleSide,roughness:.796,metalness:.079})
  const signal=attribute('panel','vec4'),u=uv().x,v=uv().y.oneMinus()
  const across=frontFacing.select(u,u.oneMinus())
  const width=signal.z.greaterThan(1.5).select(88,tile-6)
  const mark=texture(map,vec2(across.mul(width).add(3).add(signal.x.mul(tile)).div(tile*columns),
    v.mul(height-6).add(3).add(signal.y.mul(height)).div(sheetHeight))).rgb
  const t=windPhase.mul(3.71).add(signal.y)
  const mode=signal.z.clamp(0,1)
  const fold=sin(u.mul(11).add(t).add(v.mul(2.92))).mul(.057).add(sin(t).mul(.134))
  const wave=fold.mul(gust.mul(.42).add(.77)).mul(v).mul(mode)
  mat.positionNode=worldLocked(positionLocal.add(vec3(0,wave.abs().mul(.221),wave)))
  mat.colorNode=mark.mul(wave.mul(.39).add(1))
  mat.emissiveNode=mark.mul(signal.w).mul(twilight.mul(.49).add(.046))
  const geo=new T.PlaneGeometry(1,1,16,4)
  const data=new T.InstancedBufferAttribute(new Float32Array(96*4),4)
  data.setUsage(T.DynamicDrawUsage)
  geo.setAttribute('panel',data)
  const mesh=new T.InstancedMesh(geo,mat,96)
  return {mesh,data}
}

export class Recognition{
  readonly group=new T.Group()
  private wire:T.InstancedMesh
  private panel?:ReturnType<typeof enamel>
  private sites?:ReturnType<typeof recognitionSites>
  private until=new Float64Array(13)
  private points?:BattlePoint[]
  private last=-1
  constructor(private survey:Survey,material:T.Material){
    this.group.name='Island War • recognition'
    this.wire=new T.InstancedMesh(cable(),material,wires.length)
    this.group.add(this.wire)
    this.wire.name='Roof stays'
    this.wire.frustumCulled=this.wire.visible=false
    this.wire.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }
  update(c:Campaign,camera:T.PerspectiveCamera){
    const points=c.war.points
    if(points!==this.points||this.last>c.time)this.until.fill(-1)
    this.points=points;this.last=c.time
    for(const q of points)if(underFire(q))this.until[q.id]=c.time+5
    this.sites??=recognitionSites(points,this.survey,c.island)
    if(!this.panel){
      this.panel=enamel(points)
      const m=this.panel.mesh
      m.name='Area signals'
      m.frustumCulled=false
      m.receiveShadow=true
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.group.add(m)
    }
    const {mesh,data}=this.panel,eye=camera.position,wire=this.wire
    mesh.count=wire.count=0
    for(const p of this.sites.lines)if(distSq(p,eye)+(p.y-eye.y)**2<248**2)
      wire.setMatrixAt(wire.count++,p.matrix)
    for(const s of this.sites.signs){
      const hanging=s.stamp==='cloth'||s.stamp==='tag'
      const d=distSq(s,eye)+(s.y-eye.y)**2
      if(d>(hanging?248:s.stamp==='wing'?415:203)**2||mesh.count>=96)continue
      const q=points[s.sector]
      const side=q.owner==='human'?0:q.owner==='alien'?1:2
      const approach=s.stamp==='approach',hq=approach||s.stamp==='wing'
      const alert=c.time<this.until[q.id],tag=s.stamp==='tag'
      let col=side
      if(approach)col=c.apron.stands[0].active?4:5
      else if(hq)col=airfield.uv(s.x,s.z).u<airfield.lane?3:6
      else if(!tag&&side!==2)col+=q.supplied===false?3:alert?5:0
      const bright=hanging?.47:c.road.lamps&&c.p.ride==='car'&&d<80**2?1.63:1
      data.setXYZW(mesh.count,col,hq||tag?special:s.sector,tag?2:hanging?1:0,bright)
      mesh.setMatrixAt(mesh.count++,s.matrix)
    }
    for(const m of [wire,mesh]){
      m.visible=!!m.count
      if(m.visible)m.instanceMatrix.needsUpdate=true
    }
    if(mesh.count)data.needsUpdate=true
  }
}
