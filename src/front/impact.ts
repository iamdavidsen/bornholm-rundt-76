import * as T from 'three/webgpu'
import {attribute,texture} from 'three/tsl'
import {distSq,ease,random,TAU} from '../math'
import {Quads} from '../render/effectQuads'
import {deckHeight} from '../world/flotilla'
import type {BattleEvent} from './battleTypes'
import type {Campaign} from './gameplay'
import {onDeck} from './deck'
import type {Salvage} from './salvage'

const {sin,cos,min,max,abs,sqrt}=Math
const slots=256

/** Chipped lime, hot metal, loose soil and radial blast spall. Broken
 * rims and forked splits share one linear decal sheet. No scene capture. */
function marks(){
  const n=128
  const pixels=new Uint8ClampedArray(n*n*8*4)
  const rand=random(8056)
  for(let tile=0;tile<8;tile++){
    const plaster=tile<2,steel=tile>=2&&tile<4,blast=tile>=6
    const radius=blast?.51:steel?.132:plaster?.219:.252
    const breaks=Float32Array.from({length:32},()=>rand()-.5)
    const splits=Array.from({length:blast?14:7},(_,i)=>{
      const a=i*2.39+rand()*.65
      return {x:sin(a),y:cos(a),length:.441+rand()*.463,bend:rand()*.38-.19}
    })
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const x=(i+.5)*2/n-1,y=(j+.5)*2/n-1
      const d=sqrt(x*x+y*y)
      if(d>.96)continue
      const arc=Math.atan2(y,x)*32/TAU+16
      const f=arc|0
      const rough=breaks[f&31]*(1-arc+f)+breaks[(f+1)&31]*(arc-f)
      const dust=rand()-.5
      const r=d*(1+.312*rough+.175*dust)
      const core=1-ease((r-radius*.36)/(.54*radius))
      const rim=1-ease(abs(r-radius)/(.52*radius))
      const stain=(1-ease((r-radius*.48)/(blast?.565:.47)))*(.47+dust*.426)
      const edge=1-ease((d-.59)/.32)
      let crack=0
      for(const s of splits){
        const ahead=x*s.x+y*s.y
        if(ahead<radius*.59||ahead>s.length)continue
        const across=abs(x*s.y-y*s.x+ahead*ahead*s.bend+dust*.019)
        const span=.023*(1-ahead)
        if(across<span)crack=max(crack,1-across/span)
      }
      const grit=dust>.393&&d<.73+rough*.25?rand()*.83*(1-d):0
      const alpha=max(core*(blast?.73+.25*dust:1),rim*(blast?.471:.962),crack*.78,grit,stain)
      const glint=(plaster?.58:steel?.43:blast?.119:.172)*(.91+dust*.811+y*.313)
      // Scour, grit and small bright chips break up a large carbon stain.
      // Retain some asphalt grain through the centre of the scar.
      const stone=blast?.037+.054*dust+.429*grit:0
      const pigment=(.009+.014*dust)+stone+glint*max(rim,grit)*(1-core)*(1-crack)
      const k=4*((tile&3)*n+i+(n*4)*((tile>>2)*n+j))
      pixels[k]=255*pigment*(steel?.87:1)
      pixels[k+1]=255*pigment*(steel?.941:plaster?.925:.773)
      pixels[k+2]=255*pigment*(steel?1.06:plaster?.795:.57)
      pixels[k+3]=255*alpha*edge
    }
  }
  const sheet=new T.DataTexture(new Uint8Array(pixels.buffer),4*n,2*n)
  sheet.name='Island War • impact marks'
  sheet.magFilter=T.LinearFilter;sheet.minFilter=T.LinearMipMapLinearFilter
  sheet.anisotropy=4;sheet.generateMipmaps=true;sheet.needsUpdate=true
  return sheet
}
class Mark {
  x=0;y=0;z=0
  nx=0;ny=1;nz=0
  ux=0;uy=0;uz=0
  vx=0;vy=0;vz=0
  tile=0;start=0;life=0
}

/** Preserve the material a round actually struck. Resolve the local
 * grade or wall plane once at birth. Separate rings prevent a large
 * engagement from evicting the player's last few shots in one frame. */
export class SurfaceHits {
  private pool=Array.from({length:slots},()=>new Mark())
  private cursor=[0,0,0]
  private quads:Quads
  constructor(parent:T.Group){
    const map=marks(),mat=new T.MeshBasicNodeMaterial()
    const ink=attribute('ink','vec4'),print=texture(map)
    mat.colorNode=print.rgb.mul(ink.rgb)
    mat.opacityNode=print.a.mul(ink.a)
    this.quads=new Quads(parent,slots,'Island War • chipped stone and blast marks',4,map,mat)
  }
  clear(){
    this.quads.commit(0)
    this.cursor.fill(0)
    for(const p of this.pool)p.life=0
  }
  add(c:Campaign,e:BattleEvent,eye:T.Vector3){
    const blast=e.kind==='explosion',player=e.source===-1
    const wall=e.material==='building'||e.material==='wall'
    const deck=e.material==='deck'||blast&&e.y>=deckHeight-.5&&onDeck(e.x,e.z)
    if(blast?e.size<2.1:!wall&&!deck&&e.material!=='terrain')return
    const d2=distSq(eye,e)+(eye.y-e.y)**2
    if(d2>(blast?181:player?69:42)**2)return
    const a=TAU*(e.id*.618034%1),c0=cos(a),s=sin(a)
    const heavy=blast||e.weapon==='tank'||e.weapon==='cannon'||e.weapon==='plasma'||e.weapon==='launcher'
    let r=blast?min(3.82,e.size*.473):(heavy?.411:wall?.143:.127)*(.92+.197*c0)
    let {x,y,z}=e
    let ux=c0,uy=0,uz=s,vx=-s,vy=0,vz=c0,nx=0,ny=1,nz=0
    if(wall){
      const o=c.walls.at(x,z,.025)
      if(!o||o.kind!==e.material||o.hz===0||o.asset)return
      const dx=x-o.x,dz=z-o.z
      const u=dx*o.cos-dz*o.sin,v=dx*o.sin+dz*o.cos
      const side=abs(abs(u)-o.hx)<abs(abs(v)-o.hz)
      const off=side?o.hx-abs(u):o.hz-abs(v)
      if(abs(off)>.02)return
      // Only mark the continuous lower wall. The upper collision box
      // spans empty space above the eaves on pitched roofs.
      const building=o.kind==='building'
      if(building&&(y-o.y>2.65||y-o.y<.46||o.hx>10||o.hz>5))return
      r=min(r,side?o.hz-abs(v):o.hx-abs(u),o.top-y,y-o.y)
      if(r<.04)return
      const sign=(side?u:v)<0?-1:1
      nx=(side?o.cos:o.sin)*sign;ny=0;nz=(side?-o.sin:o.cos)*sign
      // Surveyed house collision insets are 75 and 20 mm. Real trim,
      // shutters and display cases still depth-test in front of this.
      const lift=off+(building?side?.075:.02:0)+.004
      x+=nx*lift;z+=nz*lift
      ux=c0*nz;uy=s;uz=-c0*nx;vx=-s*nz;vy=c0;vz=s*nx
    }else{
      const island=c.island,floor=deck?deckHeight:island.height(x,z)
      if(abs(y-floor)>(blast?1.85:.091)||(!deck&&floor<island.waterline(x,z)))return
      if(deck&&!onDeck(x,z,r*1.41))return
      y=floor+(blast?.045:.009)
      if(!deck){
        const hx=(island.height(x+r,z)-island.height(x-r,z))/(r*2)
        const hz=(island.height(x,z+r)-island.height(x,z-r))/(r*2)
        if(abs(hx)+abs(hz)>.87)return
        uy=hx*c0+hz*s;vy=hz*c0-hx*s;nx=-hx;nz=-hz
      }
    }
    const index=blast?192+(this.cursor[2]++&63):player?128+(this.cursor[1]++&63):this.cursor[0]++&127
    const p=this.pool[index]
    p.x=x;p.y=y;p.z=z;p.nx=nx;p.ny=ny;p.nz=nz
    p.ux=ux*r;p.uy=uy*r;p.uz=uz*r
    p.vx=vx*r;p.vy=vy*r;p.vz=vz*r
    p.start=e.time;p.life=blast?27:player?21:10
    p.tile=(blast?6:wall?0:deck?2:4)+(e.id&1)
  }
  draw(t:number,eye:T.Vector3,forward:T.Vector3,day:number,debris:Salvage){
    const q=this.quads
    let n=0
    for(const p of this.pool){
      const age=t-p.start
      if(age<0||age>=p.life)continue
      const {x,y,z,nx,ny,nz,ux,uy,uz,vx,vy,vz}=p
      const dx=eye.x-x,dy=eye.y-y,dz=eye.z-z
      if(dx*nx+dy*ny+dz*nz<.01||dx*forward.x+dy*forward.y+dz*forward.z>2)continue
      const reach=p.tile>=6?181:69
      const d2=dx*dx+dy*dy+dz*dz
      const fade=ease((p.life-age)*.39)*ease((1-d2/(reach*reach))*1.76)
      if(fade<.035)continue
      if(p.tile<6&&age<.682&&d2<37**2)debris.chips(p,age,p.tile)
      const u=(p.tile&3)*.25,v=(p.tile>>2)*.5
      const i=n++*36
      q.vertex(i,x-ux-vx,y-uy-vy,z-uz-vz,u,v,day,day,day,fade)
      q.vertex(i+9,x+ux-vx,y+uy-vy,z+uz-vz,u+.25,v,day,day,day,fade)
      q.vertex(i+18,x-ux+vx,y-uy+vy,z-uz+vz,u,v+.5,day,day,day,fade)
      q.vertex(i+27,x+ux+vx,y+uy+vy,z+uz+vz,u+.25,v+.5,day,day,day,fade)
    }
    q.commit(n)
  }
}
