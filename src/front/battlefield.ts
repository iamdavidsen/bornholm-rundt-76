import * as T from 'three/webgpu'
import {attribute,texture} from 'three/tsl'
import {distSq,ease,random,sat,TAU,type XYZ} from '../math'
import {Quads} from '../render/effectQuads'
import type {Island} from '../world/terrain'
import type {Campaign} from './gameplay'
import type {BattleEvent} from './battleTypes'
import {fieldPosts,footprints} from './fieldworks'
import type {Hotspot} from './crossfire'
import type {Salvage} from './salvage'
import {deckHeight} from '../world/flotilla'
import {onDeck} from './deck'
import {aftermath} from './aftermath'

const {cos,sin,abs,min,max,sqrt,floor}=Math
const n=192,capacity=1836

/** The plate has two carbon blooms, a tracked vehicle print and the
 * packed earth under a field emplacement. Linear pigment with a rough
 * border, anisotropic grit and tread bars worn through at the centre. */
function prints(){
  const ink=new Uint8ClampedArray(n*n*4*4)
  const r=random(9710)
  for(let tile=0;tile<4;tile++){
    const rays=Float32Array.from({length:72},()=>r()**2*.682+.318)
    const knots=Float32Array.from({length:256},()=>r())
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const x=(i+.5)*2/n-1,y=(j+.5)*2/n-1
      const k=4*((tile&1)*n+i+2*n*((tile>>1)*n+j))
      const q=abs(x),w=abs(y)
      const dry=r(),salt=r(),grit=r()
      const a=i/12,b=j/12,u=ease(a%1),v=ease(b%1),l=(a|0)+16*(b|0)
      const rough=(knots[l]*(1-u)+knots[(l+1)&255]*u)*(1-v)+
        (knots[(l+16)&255]*(1-u)+knots[(l+17)&255]*u)*v
      let carbon=0,alpha=0
      if(tile<2){
        const d=sqrt(x*x+y*y),phase=Math.atan2(y,x)*72/TAU+36
        const hit=rays[floor(phase)%72]*(1-phase%1)+rays[(floor(phase)+1)%72]*(phase%1)
        const h=d*(1+.47*(rough-.5)+.193*(grit-.5))
        const core=1-ease((h-.206)/.37)
        const rim=1-ease(abs(h-.488)/.169)
        const hot=1-ease((h-.229)/.693)
        const streak=sat((hit+.047-h)*6.81)*(1-core)
        const chip=dry>.956?.5+.469*grit:0
        alpha=max(streak*.58,(core*.83+rim*.39+hot*.33)*(.681+salt*.29),chip*hot)
        carbon=(.009+.028*rough+.013*salt)+(.089*rim+.32*chip)*(.58+grit*.43)*(1-core)
        if(tile===1)carbon*=.74
      }else if(tile===2){
        const a=q+.018*(rough-.5),track=abs(a-.576)
        const band=1-ease((track-.096)/.142)
        const bar=abs(((y+.42*track+1)*11.61)%1-.5)
        const pad=1-ease((bar-.217)/.167)
        const contact=pad*saturate(track)
        const scour=1-ease((track-.16)/.223)
        alpha=(band*(.21+contact*.58)+scour*.19)*(.398+.371*dry+.46*rough)
        carbon=.024+.046*grit+.021*(1-contact)
      }else{
        const edge=max(q,w)*.84+sqrt(q*q+w*w)*.16
        const dust=1-ease((edge-.48+rough*.13)/.436)
        const shadow=1-ease((edge-.52)/.207)
        alpha=max(.71*shadow,dust*(.31+.46*salt))
        carbon=.014+.061*rough*(1-shadow)+.021*dry
      }
      ink[k]=255*carbon;ink[k+1]=211*carbon;ink[k+2]=168*carbon
      ink[k+3]=255*alpha*ease((1-max(q,w))*(tile===2?3.9:6.1))
    }
  }
  const map=new T.DataTexture(new Uint8Array(ink.buffer),2*n,2*n)
  map.name='Island War • carbon bloom and tracked mud'
  map.anisotropy=4;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.needsUpdate=true
  return map
}
const saturate=(track:number)=>1-ease((track-.109)*19)

interface Scar extends XYZ {seed:number;size:number;born:number;until:number;sector:number}

/** Record ground scars irrespective of camera position. Dense barrages
 * refresh the nearest stain instead of evicting an island's worth of
 * history. One grid conforms each print to the original terrain. */
export class Battlefield{
  readonly stains:Scar[]=[]
  private geo:Quads
  private count=0
  private eye=new T.Vector3()
  private view=new T.Frustum()
  private matrix=new T.Matrix4()
  private sphere=new T.Sphere()
  private island!:Island
  private light=1
  constructor(parent:T.Group){
    const map=prints(),mat=new T.MeshBasicNodeMaterial({polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
    const pigment=attribute('ink','vec4'),print=texture(map)
    mat.colorNode=print.rgb.mul(pigment.rgb)
    mat.opacityNode=print.a.mul(pigment.a)
    this.geo=new Quads(parent,capacity,'Island War • scorched verges and broken tarmac',2,map,mat)
  }
  clear(){
    this.stains.length=0
    this.geo.commit(0)
  }
  scar(c:Campaign,e:BattleEvent){
    if(e.kind!=='explosion'||e.size<2.1||e.material==='deck'||e.material==='water')return
    const {x,z,time:born,id:seed}=e,island=c.island,y=island.height(x,z)
    if(abs(e.y-y)>3.55||y<island.waterline(x,z)+.16||
       e.y>=deckHeight-.5&&onDeck(x,z))return
    const size=min(7.78,e.size*(1.015+.203*cos(seed*1.41)))
    let sector=-1,d=Infinity
    for(const q of c.war.points){
      const r=distSq(q,e)
      if(r<d){d=r;sector=q.id}
    }
    const until=born+126+size*13.9
    let oldest=0,local=-1,near=0
    for(const [i,p] of this.stains.entries()){
      if(p.until<this.stains[oldest].until)oldest=i
      if(p.sector!==sector)continue
      if(distSq(p,e)<(.263*(size+p.size))**2&&p.until>born){
        p.until=max(until,p.until);p.size=max(size,p.size);return
      }
      near++
      if(local===-1||p.until<this.stains[local].until)local=i
    }
    const scar={x,y,z,seed,size,born,until,sector}
    if(near>=23)this.stains[local]=scar
    else if(this.stains.length>=256)this.stains[oldest]=scar
    else this.stains.push(scar)
  }
  private stamp(tile:number,x:number,y:number,z:number,yaw:number,w:number,h:number,alpha:number,reach:number){
    const d2=(x-this.eye.x)**2+(y-this.eye.y)**2+(z-this.eye.z)**2
    if(d2>=reach*reach)return
    this.sphere.center.set(x,y,z);this.sphere.radius=w+h
    if(!this.view.intersectsSphere(this.sphere))return
    const d=sqrt(d2)
    const power=alpha*ease((reach-d)/(.334*reach))
    if(power<.013)return
    const c=cos(yaw),s=sin(yaw)
    const across=tile===2?2:tile===3?3:d<113?4:2
    const along=tile===2?6:across
    if(this.count+along*across>capacity)return
    const light=this.light
    const u0=.004+.5*(tile&1),v0=.004+.5*(tile>>1)
    for(let i=0;i<along;i++)for(let j=0;j<across;j++){
      const k=this.count++*36
      for(let m=0;m<4;m++){
        const u=(j+(m&1))/across,v=(i+(m>>1))/along
        const side=(u*2-1)*w,forward=(v*2-1)*h
        const X=x+side*c+forward*s,Z=z-side*s+forward*c
        const Y=this.island.height(X,Z)
        this.geo.vertex(k+9*m,X,Y+.025,Z,u0+.492*u,v0+.492*v,light,light,light,power)
      }
    }
  }
  draw(c:Campaign,camera:T.PerspectiveCamera,day:number,tier:number,fronts:Hotspot[],scrap:Salvage){
    const t=c.time
    this.count=0;this.island=c.island
    this.eye.copy(camera.position)
    this.light=day*(1-.346*c.island.damp)
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
      camera.coordinateSystem,camera.reversedDepth)
    const reach=125+41*tier
    for(const q of c.war.crossings??[])this.stamp(3,q.x,q.y,q.z,-q.heading,.836,.876,.756,reach)
    const sites=fieldPosts(c.walls),record=aftermath(c)
    if(sites)for(const p of sites){
      if(distSq(p,this.eye)>reach**2)continue
      const [w,d]=footprints[p.kind]
      this.stamp(3,p.x,p.y,p.z,p.yaw,w*.894,d*.952,.984,reach)
      if(!p.mast||tier===0)continue
      const sector=c.war.points[p.sector]
      const battle=sector.contested||sector.changedAt&&t-sector.changedAt<130
      const road=p.road-1.11
      this.stamp(2,p.x+sin(p.yaw)*road,p.y,p.z+cos(p.yaw)*road,p.yaw+Math.PI*.504,
        2.08,7.47,battle?.81:record.losses[p.sector]?.72:.59,reach)
    }
    // Keep cold ash at the actual dry fire sites and faded prints where
    // a road changed hands. Neither starts a fire or replays an impact.
    for(const f of fronts){
      const weight=record.losses[f.sector]??0
      const cold=weight>(f.outer?1:0)?.36+.082*weight:0
      const fresh=f.end>0?ease((f.end+160-t)/41)*ease(t-f.start):0
      const alpha=max(cold,fresh)
      if(!alpha)continue
      this.stamp(f.sector&1,f.x,f.y,f.z,f.seed,6.91,7.61,alpha,reach*1.35)
    }
    for(const road of record.roads){
      const {x,z}=road
      if(distSq(road,this.eye)>reach**2)continue
      const y=c.island.height(x,z)
      if(y<c.island.waterline(x,z)+.4)continue
      this.stamp((road.road??x)&1,x,y,z,(x+z)*.24,2.1,2.47,.56,reach)
    }
    let i=0
    for(const stain of this.stains){
      if(stain.until<=t)continue
      this.stains[i++]=stain
      const {x,y,z,born,until,size,seed}=stain
      const alpha=ease((until-t)/29)*ease((t-born)*1.6)
      this.stamp(seed&1,x,y,z,seed,size,size*1.09,alpha,reach*1.39)
      if(tier>1&&t-born>1.3)scrap.shrapnel(stain,alpha)
    }
    this.stains.length=i
    this.geo.commit(this.count)
  }
}
