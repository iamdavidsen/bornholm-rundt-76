import {binary} from '../assets'
import * as T from 'three/webgpu'
import {attribute,float,mix,smoothstep,texture,uv,vec2,vec3} from 'three/tsl'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {distSq} from '../math'
import {parked,carrier} from '../world/flotilla'
import {apronQueue,deckQueue} from '../world/taxi'
import {stations,service,type Airspace,type FlightKind} from '../race/airspace'
import {Rift} from './rift'
import {ReserveWheels} from './undercarriage'

type Part=[name:string,count:number,indices:number,unit:number,rate:number]
type Frame={geo:T.BufferGeometry,rate:number}
type Atlas=Map<string,Frame>
const linear=Float32Array.from({length:256},(_,i)=>new T.Color().setRGB(i/255,0,0,T.SRGBColorSpace).r)

/** Indexed meshes retain their split corner normals, film paint, ambient
 * occlusion, UVs and luminous surfaces in twenty bytes per vertex. */
export function readFlight(data:ArrayBuffer){
  const u=new Uint8Array(data),d=new DataView(data)
  if(d.getUint32(0)!==0x42534131)throw Error('Invalid squadron')
  const header=d.getUint32(4,true)
  const parts:Part[]=JSON.parse(new TextDecoder().decode(u.subarray(8,8+header)))
  const all:Atlas=new Map()
  let offset=8+header
  for(const [key,n,idx,unit,rate] of parts){
    const p=new Float32Array(3*n),norm=new Float32Array(3*n),map=new Float32Array(2*n)
    const rgb=new Float32Array(3*n),paint=new Float32Array(4*n),index=new Uint16Array(idx)
    for(let i=0;i<3*n;i++,offset+=2)p[i]=d.getInt16(offset,true)*unit
    for(let i=0;i<3*n;i++,offset++)norm[i]=d.getInt8(offset)/127
    for(let i=0;i<2*n;i++,offset+=2)map[i]=d.getUint16(offset,true)/65535
    for(let i=0;i<3*n;i++)rgb[i]=linear[u[offset++]]
    for(let i=0;i<n;i++){paint[i*4]=u[offset++]/255;paint[i*4+1]=u[offset++]/255}
    for(let i=0;i<n;i++)paint[i*4+2]=(u[offset++]/48)**2
    const scale=key.startsWith('eclipse')?209:key==='anvil'?31:key==='talon'?5.3:4.63
    for(let i=0;i<n;i++){
      const region=paint[i*4+3]=u[offset++]
      if(region>=7){
        const x=p[i*3],y=p[i*3+1],z=p[i*3+2]
        map[i*2]=(x+z*.213+y*.563)/scale
        map[i*2+1]=(z+y*.681-x*.206)/scale
      }
    }
    for(let i=0;i<idx;i++,offset+=2)index[i]=d.getUint16(offset,true)
    const geo=new T.BufferGeometry()
    geo.setIndex(new T.BufferAttribute(index,1))
    geo.setAttribute('position',new T.BufferAttribute(p,3))
    geo.setAttribute('normal',new T.BufferAttribute(norm,3))
    geo.setAttribute('uv',new T.BufferAttribute(map,2))
    geo.setAttribute('tint',new T.BufferAttribute(rgb,3))
    geo.setAttribute('properties76',new T.BufferAttribute(paint,4))
    geo.computeBoundingSphere()
    geo.name=key
    all.set(key,{geo,rate})
  }
  if(offset!==data.byteLength)throw Error('Truncated aircraft')
  return all
}

function skin(atlas:T.Texture){
  atlas.anisotropy=4
  const m=new T.MeshStandardNodeMaterial({side:T.DoubleSide,alphaTest:.32})
  m.name='Maja • Danish fleet, nacre & gilt'
  const color=attribute('tint','vec3'),props=attribute('properties76','vec4')
  const region=props.w,slot=region.sub(1).max(0),etched=smoothstep(6.5,6.99,region)
  const origin=vec2(slot.mod(4),float(1).sub(slot.div(4).floor()))
  const st=mix(uv(),uv().fract(),etched).mul(.984375).add(.0078125)
  const sheet=texture(atlas,st.add(origin).mul(vec2(.25,.5)))
  const ink=smoothstep(.04,.93,region).mul(smoothstep(4.01,4.99,region).oneMinus())
  const panel=smoothstep(4.01,4.99,region)
  const mask=sheet.r.mul(2).sub(1)
  const albedo=color.mul(mix(vec3(1),sheet.rgb.pow(2.2),ink))
    .mul(mask.mul(panel).mul(.84).add(1))
  const filament=smoothstep(7.5,7.99,region).mul(sheet.b.pow(1.46)).mul(4.67)
  m.colorNode=albedo
  m.opacityNode=mix(float(1),sheet.a,ink)
  m.emissiveNode=color.mul(props.z).add(vec3(1.17,.23,.49).mul(filament))
  m.roughnessNode=props.x.sub(mask.mul(panel).mul(.109)).clamp(.06,.98)
  m.metalnessNode=props.y
  return m
}
export async function loadSquadron(){
  const [data,atlas]=await Promise.all([
    binary('./flight/squadron.bin.gz'),new T.TextureLoader().loadAsync('./flight/liveries.webp')
  ])
  return {frames:readFlight(data),material:skin(atlas)}
}
export type Squad=Awaited<ReturnType<typeof loadSquadron>>

export function model(s:Squad,kind:FlightKind,number:1|2){
  const gear=s.frames.get(kind+'Gear')?.geo
  const hull=new T.Mesh(s.frames.get(gear?kind+number:kind)!.geo,s.material)
  hull.name=kind+' • '+number
  if(gear)hull.add(new T.Mesh(gear,s.material))
  return hull
}
function onDeck(s:Squad){
  const frames:T.BufferGeometry[]=[]
  for(const p of parked){
    if(p===parked[7]||p===parked[8])continue // forward starboard lift
    const yaw=-p.heading,height=p.y+stations[p.kind==='mako'?'deck':'ronne'].stand
    for(const key of [p.kind+p.number,p.kind+'Gear']){
      frames.push(s.frames.get(key)!.geo.clone().rotateY(yaw).translate(p.x,height,p.z))
    }
  }
  const fleet=new T.Mesh(mergeGeometries(frames),s.material)
  fleet.name='87 • parked complement'
  fleet.receiveShadow=true
  return fleet
}

export class Hangar{
  readonly group=new T.Group()
  readonly rift:Rift
  private readonly models:T.Mesh[]=[]
  private readonly standbys:T.Mesh[]=[]
  private deck:T.Mesh|undefined
  private wheels?:ReserveWheels
  constructor(private squad:Squad,air:Airspace){
    this.group.name='Third Light • squadron'
    for(const f of air.aircraft){
      const o=model(squad,f.kind,f.number)
      this.group.add(o);this.models.push(o)
    }
    for(const b of ['ronne','deck'] as const){
      const o=model(squad,b==='deck'?'mako':'lark',2)
      const p=stations[b]
      o.position.set(p.x,(b==='deck'?stations.deck.y:air.terrain.height(p.x,p.z))+p.stand,p.z)
      o.rotation.y=-p.heading;o.receiveShadow=true;o.castShadow=true
      this.group.add(o);this.standbys.push(o)
    }
    this.rift=new Rift(squad)
    this.group.add(this.rift.group)
  }
  private paint(o:T.Mesh,kind:FlightKind,number:1|2){
    const geometry=this.squad.frames.get(kind+number)!.geo
    if(o.geometry===geometry)return
    o.geometry=geometry
    o.name=kind+' • '+number
  }
  update(air:Airspace,camera:T.Camera,ships:boolean,far:number){
    const p=camera.position,maxRange2=far*far
    const close=ships&&distSq(p,carrier)<(far+115)**2
    if(!this.deck&&close)this.group.add(this.deck=onDeck(this.squad))
    if(this.deck)this.deck.visible=close
    if(this.deck&&close){
      if(!this.wheels&&distSq(p,carrier)<178**2)this.deck.add(this.wheels=new ReserveWheels(this.squad.material))
      this.wheels?.update(p)
    }
    for(let i=0;i<2;i++){
      const o=this.standbys[i],b=i===0?'ronne':'deck'
      const t=air.time-air.ready[b]
      o.visible=(i===0||close)&&distSq(o.position,p)<maxRange2
      if(!o.visible)continue
      // The next aircraft rolls out while the catapult is resetting.
      if(t+service[b]<(i===0?.97:1.55)){o.visible=false;continue}
      this.paint(o,b==='deck'?'mako':'lark',air.standby(b))
      if(b==='deck'){
        const v=deckQueue(t+service.deck)
        o.rotation.y=-v.heading
        o.position.set(v.x,v.y+stations.deck.stand,v.z)
      }else{
        const v=apronQueue(t+service.ronne)
        o.rotation.y=-v.heading
        o.position.set(v.x,air.terrain.height(v.x,v.z)+stations.ronne.stand,v.z)
      }
    }
    this.rift.update(air)
    // The battle flies extra sections. Only instantiate their shared
    // meshes on first use, then stow them on return to a race or replay.
    while(this.models.length<air.aircraft.length){
      const f=air.aircraft[this.models.length],o=model(this.squad,f.kind,f.number)
      this.group.add(o);this.models.push(o)
    }
    for(let i=air.aircraft.length;i<this.models.length;i++)this.models[i].visible=false
    for(const f of air.aircraft){
      const o=this.models[f.id],d2=distSq(f,p)
      o.visible=f.active&&d2<maxRange2&&(f.origin!=='deck'||f.inAir||ships)
      if(!o.visible)continue
      if(!f.alien)this.paint(o,f.kind,f.number)
      o.position.set(f.x,f.y,f.z)
      o.rotation.set(f.pitch,-f.heading,-f.bank,'YXZ')
      o.scale.setScalar(f.size)
      o.castShadow=d2<340**2
      if(o.children.length){
        const gear=o.children[0]
        gear.visible=f.gear>.02&&d2<780**2
        if(gear.visible){
          gear.scale.y=f.gear
          gear.position.y=(1-f.gear)*.16
          gear.castShadow=o.castShadow
        }
      }
    }
  }
}
