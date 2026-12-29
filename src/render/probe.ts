import * as T from 'three/webgpu'
import type {VehicleVisual} from './vehicles'
import {architectureSize} from './architecture'
import type {Island} from '../world/terrain'
import type {Towns,BuildingPlot} from '../world/towns'
import type {Obstacles} from '../world/obstacles'
import {followLight,probeLight} from './lighting'
import {clamp} from '../math'

const colours:Record<string,string>={house1:'#eef0e1',house2:'#d29b4d',house3:'#f3ddb5',
  house4:'#a9472a',house5:'#dda148',house6:'#b84525',bakery:'#e1bc53',inn:'#d19e72',
  apotek:'#f2eadc',boghandel:'#b05a41',radio:'#dcab66',vaerksted:'#ebe4cc',keramik:'#efb23f',fisk:'#f4ede0',
  farm:'#b43921',smokehouse:'#f1e7ca',hammershus:'#846457',lighthouse:'#715943'}
const tint=new T.Color(),local=new T.Matrix4(),size=new T.Vector3()
function batch(scene:T.Scene,geo:T.BufferGeometry,capacity:number){
  const m=new T.InstancedMesh(geo,new T.MeshLambertMaterial(),capacity)
  m.instanceMatrix.setUsage(T.StreamDrawUsage);m.count=0;m.frustumCulled=false
  scene.add(m)
  return m
}
function place(m:T.InstancedMesh,x:number,y:number,z:number,yaw:number,w:number,h:number,d:number,colour:T.ColorRepresentation,gain=1){
  if(m.count>=m.instanceMatrix.count)return
  local.makeRotationY(yaw).scale(size.set(w,h,d)).setPosition(x,y,z)
  m.setColorAt(m.count,tint.set(colour).multiplyScalar(gain))
  m.setMatrixAt(m.count++,local)
}
type RigWithProbe=VehicleVisual&{setEnvironment?:(map:T.Texture|null,strength:number)=>void}

/** A second, coarse representation of just the immediate surroundings.
 * Buildings, gaps in canopies, nearby competitors and the HDR sky appear in
 * the enamel and glass even when they are outside the driver's view. */
export class Reflection {
  private scene=new T.Scene()
  private boxes=batch(this.scene,new T.BoxGeometry(),2260)
  private leaves=batch(this.scene,new T.IcosahedronGeometry(.5,0),1850)
  private ground=new T.Mesh(new T.PlaneGeometry(340,340),new T.MeshBasicMaterial({color:'#726e66'}))
  private key=new T.DirectionalLight()
  private fill=new T.HemisphereLight()
  private groundLight=new T.Color()
  private generator:T.PMREMGenerator
  private rt:T.CubeRenderTarget|null=null
  private last=new T.Vector3(1e5,1e5,1e5)
  private lastUpdate=-100
  private plots=new Map<number,BuildingPlot[]>()
  private ids=new Set<number>()
  private strike=0
  private rig?:RigWithProbe
  private position=new T.Vector3()
  enabled=true
  strength=.82
  constructor(renderer:T.WebGPURenderer,source:T.Scene,private island:Island,towns:Towns,private obstacles:Obstacles){
    this.scene.backgroundNode=source.backgroundNode
    this.scene.background=source.background
    this.generator=new T.PMREMGenerator(renderer)
    this.scene.add(this.key,this.fill,this.ground)
    this.ground.rotation.x=-Math.PI*.5
    for(const a of towns.plots){
      const key=(a.x>>6)+(a.z>>6)*128
      const cell=this.plots.get(key)
      if(cell)cell.push(a)
      else this.plots.set(key,[a])
    }
  }
  private surroundings(p:T.Vector3){
    const boxes=this.boxes,leaves=this.leaves
    boxes.count=leaves.count=0
    const x=p.x,z=p.z
    this.ground.position.set(x,Math.min(p.y-.7,this.island.height(x,z))-.12,z)
    const surface=this.island.surface(x,z)
    this.ground.material.color.set(surface==='asphalt'?'#656768':surface==='gravel'?'#94806a':'#5c632d').multiply(this.groundLight)
    for(let i=(x>>6)-2;i<=(x>>6)+2;i++)for(let j=(z>>6)-2;j<=(z>>6)+2;j++){
      const list=this.plots.get(i+j*128)
      if(!list)continue
      for(const b of list){
        const {x:bx,y,z:bz,name,yaw,width:w,depth:d}=b
        const dx=bx-x,dz=bz-z
        if(dx*dx+dz*dz>11664)continue
        const style=b.frontage??name,h=architectureSize[style][2]*b.scale*.77
        place(boxes,bx,y+h*.5-.4,bz,yaw,w,h+.84,d,b.wash??colours[style]??'#ece4d3')
        place(boxes,bx,y+h*1.1,bz,yaw,w*1.04,h*.31,d*.91,'#b54727')
        if(dx*dx+dz*dz<2401)for(let k=-1;k<=1;k++){
          const sin=Math.sin(yaw),cos=Math.cos(yaw)
          const u=k*w*.29
          place(boxes,bx+u*cos+sin*d*.5,y+2.03,bz-u*sin+cos*d*.5,yaw,w*.14,1.96,.28,'#242f39')
        }
      }
    }
    const ids=this.ids
    ids.clear()
    for(let i=(x>>5)-2;i<=(x>>5)+2;i++)for(let j=(z>>5)-2;j<=(z>>5)+2;j++){
      const bin=this.obstacles.bins.get(i+1024*j)
      if(!bin)continue
      for(const o of bin){
        if(ids.has(o.id)||o.kind==='building'||o.asset?.motion||o.light)continue
        const dx=o.x-x,dz=o.z-z
        if(dx*dx+dz*dz>5100)continue
        ids.add(o.id)
        const h=o.top-o.y
        if(o.kind==='tree'){
          place(boxes,o.x,o.y+h*.31,o.z,0,o.hx*2,h*.67,o.hx*2,'#48382e')
          const variant=(o.id%17)/17
          place(leaves,o.x,o.y+h*.89,o.z,o.id,h*.87,h*1.21,h*.86,'#496430',.37+variant)
          place(leaves,o.x+h*.24,o.y+h*.75,o.z-h*.21,o.id,h*.61,h*.75,h*.6,'#658041',.31+variant)
        }else{
          place(boxes,o.x,o.y+h*.5,o.z,Math.atan2(o.sin,o.cos),o.hx*2,h,o.hz*2||o.hx,o.kind==='rail'?'#c5c6c2':'#88735f')
        }
      }
    }
  }
  update(hero:RigWithProbe,cars:readonly {rig:VehicleVisual}[],t:number,scale:number){
    if(!this.enabled||scale<.93){
      if(this.rig){this.rig.setEnvironment?.(null,1);this.rig=undefined}
      return
    }
    if(!hero.setEnvironment)return
    const p=this.position.copy(hero.root.position)
    p.y+=1.17
    const delta=t-this.lastUpdate
    const dist=this.last.distanceTo(p)
    const rate=scale>1.13?.087:.17
    const changed=followLight(this.scene,this.key,this.fill,'probe',this.groundLight)
    if(!changed&&this.strike===this.obstacles.breakables.serial&&this.rig===hero&&dist<10&&(delta<rate||dist<.24&&cars.length<2))return
    this.strike=this.obstacles.breakables.serial
    this.lastUpdate=t
    this.surroundings(p)
    for(const {rig} of cars){
      if(rig===hero||rig.root.position.distanceToSquared(p)>1300)continue
      const q=rig.root.position
      place(this.boxes,q.x,q.y+.47,q.z,rig.root.rotation.y,rig.spec.width,.83,rig.spec.length,rig.spec.color)
      place(this.boxes,q.x,q.y+1,q.z,rig.root.rotation.y,1.65,.53,2.1,'#243545')
    }
    for(const b of [this.boxes,this.leaves]){
      b.instanceMatrix.needsUpdate=true
      if(b.instanceColor)b.instanceColor.needsUpdate=true
    }
    this.last.copy(p)
    this.rt=this.generator.fromScene(this.scene,0,.2,145,{size:256,position:p,renderTarget:this.rt})
    hero.setEnvironment(this.rt.texture,this.strength*probeLight())
    this.rig=hero
  }
}
