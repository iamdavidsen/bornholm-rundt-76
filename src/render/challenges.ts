import * as T from 'three/webgpu'
import type {Challenge,ChallengeKind,Challenges} from '../race/challenges'
import {sample} from '../race/line'
import type {Island} from '../world/terrain'
import {distSq,type XZ} from '../math'

const paint={speed:0xffbc22,drift:0x20dccc}
const dark=0x18272e,black=0x10161a,metal=0xa9aeb1,white=0xf5eed8
const unitBox=new T.BoxGeometry()
const unitRod=new T.CylinderGeometry(.5,.5,1,12)
const unitPlate=new T.PlaneGeometry()

// Double-sided printed boards. Draw both kinds once on the CPU so their
// lettering has mipmaps and remains stable at the end of a long approach.
function board(kind:ChallengeKind){
  const c=document.createElement('canvas')
  c.width=384;c.height=1024
  const p=c.getContext('2d')!
  const ink='#102330',cream='#fff4d8',tint=kind==='speed'?'#ffbf2c':'#41e1d1'
  p.fillStyle=tint;p.fillRect(0,0,c.width,c.height)
  p.lineWidth=7;p.strokeStyle=ink
  p.strokeRect(12,12,360,1000)
  p.fillStyle=ink;p.fillRect(23,23,338,242)
  p.strokeStyle=cream;p.lineCap='round';p.lineJoin='round'
  p.lineWidth=21;p.beginPath()
  if(kind==='speed'){
    p.arc(191,176,99,Math.PI*.93,Math.PI*2.07)
    p.moveTo(191,182);p.lineTo(244,111)
    p.stroke()
    p.fillStyle=cream;p.beginPath();p.arc(191,182,23,0,Math.PI*2);p.fill()
    p.strokeStyle=tint;p.lineWidth=14
    for(const a of [-1.4,-.78,-.18,.32,1.3]){
      p.beginPath()
      for(const r of [62,72])p.lineTo(191+r*Math.sin(a),176-r*Math.cos(a))
      p.stroke()
    }
  }else{
    for(const x of [104,192]){
      p.beginPath();p.moveTo(x,221)
      p.bezierCurveTo(x-21,163,x+141,188,x+54,122)
      p.quadraticCurveTo(x+13,94,x+41,66);p.stroke()
    }
  }
  p.save();p.translate(186,531);p.rotate(-Math.PI/2)
  p.fillStyle=ink;p.textAlign='center';p.textBaseline='middle'
  p.font='italic 900 203px Montserrat, sans-serif'
  p.fillText(kind.toUpperCase(),0,0,469)
  p.restore()
  // The rally organiser's slanted device and round number identify these
  // speed/drift timing stands from the same world as the grand prix grid.
  p.fillStyle=ink;p.fillRect(23,803,338,197)
  p.save();p.translate(72,856);p.transform(1,0,-.375,1,0,0)
  for(const [j,color] of ['#dd351f','#f8781e','#ffbd32'].entries()){
    p.fillStyle=color;p.fillRect(j*45,0,46,99)
  }
  p.restore()
  p.textAlign='center';p.fillStyle=cream;p.font='italic 900 136px Montserrat, sans-serif'
  p.fillText('76',263,952,143)
  for(const i of [25,337]){
    p.fillStyle='#fffa';p.fillRect(i,27,6,968)
    p.fillStyle='#0004';p.fillRect(i+6,30,4,965)
  }
  for(const x of [32,352])for(const y of [286,800]){
    p.beginPath();p.fillStyle='#594d3b';p.arc(x,y,8,0,2*Math.PI);p.fill()
    p.beginPath();p.fillStyle='#e3dac6';p.arc(x-2,y-2,5,0,2*Math.PI);p.fill()
  }
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  return new T.MeshStandardMaterial({map,roughness:.48,metalness:.08,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.07})
}

interface Part {matrix:T.Matrix4,color:number}
class Batch {
  private parts:Part[]=[]
  constructor(private geometry:T.BufferGeometry,private material:T.Material){}
  put(base:T.Matrix4,color:number,x:number,y:number,z:number,w:number,h:number,d:number,rotation=0){
    const matrix=new T.Matrix4().makeRotationY(rotation)
    matrix.scale(new T.Vector3(w,h,d))
    matrix.setPosition(x,y,z)
    matrix.premultiply(base)
    this.parts.push({matrix,color})
  }
  build(root:T.Group,shadow:boolean){
    const m=new T.InstancedMesh(this.geometry,this.material,this.parts.length)
    this.parts.forEach(({matrix,color},i)=>{
      m.setMatrixAt(i,matrix)
      m.setColorAt(i,new T.Color(color))
    })
    m.castShadow=shadow
    m.receiveShadow=true
    m.computeBoundingSphere()
    root.add(m)
  }
}

function frame(site:Challenge,metres:number,side:number,setback:number,island:Island){
  const p=sample(site.route.line,metres,side*(site.route.width*.5+setback))
  const y=island.height(p.x,p.z)
  return new T.Matrix4().makeRotationY(-p.heading).setPosition(p.x,y,p.z)
}

function fixtures(site:Challenge,island:Island,body:T.Material,plate:T.Material,lens:T.Material){
  const root=new T.Group()
  root.name=site.name+' timing gates'
  const boxes=new Batch(unitBox,body),tubes=new Batch(unitRod,body)
  const faces=new Batch(unitPlate,plate),lights=new Batch(unitRod,lens)
  const accent=paint[site.kind]
  for(const s of [site.start,site.end])for(const side of [-1,1]){
    const f=frame(site,s,side,.83,island)
    // Rubber feet, a bolted saddle and painted aluminium extrusions.
    boxes.put(f,black,0,.056,0,.84,.19,.76)
    boxes.put(f,metal,0,.173,0,.67,.085,.58)
    boxes.put(f,dark,0,.242,0,.5,.075,.46)
    for(const a of [-1,1]){
      tubes.put(f,metal,a*.193,.61,0,.065,.75,.065)
      for(const b of [-1,1])tubes.put(f,dark,a*.27,.226,b*.215,.046,.039,.046)
    }
    boxes.put(f,black,0,.65,0,.44,.28,.36)
    boxes.put(f,metal,0,.8,0,.48,.035,.395)
    boxes.put(f,accent,0,.63,0,.455,.072,.37)
    // A lateral timing eye faces across the road.
    boxes.put(f,black,-side*.25,.65,0,.12,.19,.23)
    boxes.put(f,0x366581,-side*.315,.65,0,.018,.128,.145)
    boxes.put(f,dark,0,2.13,0,.956,2.46,.136)
    for(const d of [0,Math.PI])faces.put(f,0xffffff,0,2.13,d?-.072:.072,.903,2.401,1,d)
    for(const d of [-1,1])boxes.put(f,metal,d*.48,2.13,0,.018,2.46,.149)
    boxes.put(f,black,0,3.376,0,1.003,.049,.218)
    // Transponder outside the carriageway, weather hood and striped feet.
    for(const dir of [-1,1]){
      boxes.put(f,metal,dir*.319,.123,0,.063,.071,.795)
      boxes.put(f,black,0,3.31,dir*.135,.97,.113,.125)
      boxes.put(f,accent,0,3.308,dir*.206,.807,.041,.018)
      boxes.put(f,metal,dir*.367,.834,0,.06,.113,.183)
    }
    tubes.put(f,dark,0,3.434,0,.33,.083,.33)
    lights.put(f,0xffffff,0,3.574,0,.271,.216,.271)
    tubes.put(f,metal,0,3.701,0,.318,.041,.318)
    tubes.put(f,black,0,3.753,0,.123,.078,.123)
    if(site.kind==='speed'){
      // Paired posts make it clear which two lines are timing the pass.
      for(const dir of [-1,1])boxes.put(f,white,0,.113,dir*.382,.64,.04,.018)
    }
  }
  // Short, flush witness marks at the timing eyes. Leave the driving line
  // clear and let the existing pavement show through the intervals.
  for(const s of [site.start,site.end])for(const side of [-1,1]){
    for(let i=0;i<4;i++){
      const m=frame(site,s,side,-.491-i*.438,island)
      boxes.put(m,i===0?accent:white,0,.012,0,.326,.018,.13)
    }
  }
  if(site.kind==='drift'){
    // Keep the outside edges readable through the transition, even at night.
    const spacing=site.length/8
    for(let i=1;i<8;i++)for(const side of [-1,1]){
      const f=frame(site,site.start+spacing*i,side,.375,island)
      boxes.put(f,black,0,.045,0,.41,.13,.36)
      tubes.put(f,dark,0,.51,0,.151,.93,.151)
      tubes.put(f,white,0,.39,0,.154,.086,.154)
      tubes.put(f,accent,0,.676,0,.158,.36,.158)
      lights.put(f,0xffffff,0,.903,0,.16,.069,.16)
    }
  }
  boxes.build(root,true)
  tubes.build(root,true)
  faces.build(root,false)
  lights.build(root,false)
  root.visible=false
  return root
}

/** Four instanced draws for a nearby site, no dynamic lights or colliders.
 * The lens uses the same HDR bloom path as the car lamps. */
export class ChallengeGates {
  private readonly print={speed:board('speed'),drift:board('drift')}
  private readonly lamps={speed:new T.MeshBasicMaterial(),drift:new T.MeshBasicMaterial()}
  private readonly signs:{site:Challenge,root:T.Group}[]=[]
  constructor(scene:T.Scene,island:Island,private readonly judge:Challenges){
    const body=new T.MeshStandardMaterial({roughness:.59,metalness:.24})
    for(const site of judge.sites){
      const root=fixtures(site,island,body,this.print[site.kind],this.lamps[site.kind])
      scene.add(root)
      this.signs.push({site,root})
    }
  }
  update(car:XZ,visible:boolean,night:number){
    for(const {site,root} of this.signs){
      const show=visible&&distSq(car,site)<(410+.5*site.length)**2
      root.visible=show
      if(!show)continue
      const active=this.judge.site===site&&this.judge.phase==='live'
      this.print[site.kind].emissiveIntensity=.08+.51*night
      this.lamps[site.kind].color.set(paint[site.kind]).multiplyScalar((active?6.6:2.2)+night*1.6)
    }
  }
}
