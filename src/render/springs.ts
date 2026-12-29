import * as T from 'three/webgpu'
import {attribute,mix,normalGeometry,normalView,positionGeometry,positionLocal,positionViewDirection,
  sin,smoothstep,texture,uniform,vec2,vec3} from 'three/tsl'
import {random,TAU} from '../math'
import {deliveries,fountains} from '../world/markets'
import type {Island} from '../world/terrain'
import type {FixtureContacts} from './fixtureContact'
import {twilight,wetness} from './lighting'
import {Parts,type Scatter} from './scatter'
import {worldLocked} from './still'

const granite=0x9c897e,lip=0xb6aaa0,dark=0x665954,verdigris=0x436257,brass=0xc39c5d
const basin=0x284e4b,jet=0x95afb3
const point=(a:number,r:number,y:number,d=0)=>new T.Vector3(
  Math.sin(a)*r+Math.cos(a)*d,y,Math.cos(a)*r-Math.sin(a)*d)

/** Irregular feldspar flecks, with the higher frequencies filtered
 * independently of the shape of the blocks. No new texture requests. */
function mineral(){
  const n=192,rng=random(358),data=new Uint8Array(n*n*4)
  for(let i=0;i<n*n;i++){
    const grain=rng(),k=grain<.081?44:grain>.83?218:97+73*rng()
    data.set([k,255*rng(),255*rng(),255],4*i)
  }
  const m=new T.DataTexture(data,n,n)
  m.wrapS=m.wrapT=T.RepeatWrapping
  m.generateMipmaps=true
  m.minFilter=T.LinearMipmapLinearFilter
  m.magFilter=T.LinearFilter
  m.needsUpdate=true
  return m
}

/** One material and one draw for stone, bronze and running water. Tile
 * in the basin's own frame to retain precision at the east end of Nexø. */
function surface(){
  const mat=new T.MeshStandardNodeMaterial({vertexColors:true})
  const flecks=mineral(),clock=uniform(0)
  const q=positionGeometry,k=attribute('finish','float')
  const mineralSurface=k.lessThan(.5),metal=k.sub(1).abs().lessThan(.5),spray=k.greaterThan(2.5)
  const drop=smoothstep(3.5,4,k),water=smoothstep(1.5,2,k)
  const bob=sin(clock.mul(10.3).add(q.z.mul(27)).add(q.x.mul(41)))
  mat.positionNode=worldLocked(positionLocal.add(vec3(0,bob.mul(drop).mul(.052),0)))
  // Three projections keep the grain round on the sides of the kerb.
  const n=normalGeometry.mul(normalGeometry)
  const grain=texture(flecks,q.xy.mul(.688)).rgb.mul(n.z)
    .add(texture(flecks,q.xz.mul(.688)).rgb.mul(n.y))
    .add(texture(flecks,q.yz.mul(.688)).rgb.mul(n.x))
  const frost=grain.r.mul(1.034).add(.384).mul(smoothstep(-.032,.264,q.y).mul(.29).add(.704))
  const offset=q.xz.add(vec2(sin(q.x.mul(4.63)),sin(q.z.mul(7.84))).mul(.056))
  const phase=clock.mul(5.66).sub(offset.length().mul(24.47))
  const wave=sin(phase.add(grain.g.mul(.638))).add(sin(q.x.sub(q.z).mul(36).sub(clock.mul(3.56))).mul(.79))
  // Broken glints run from the mouths to the splash points. Use
  // distance along each arc instead of a travelling band in world space.
  const flow=attribute('flow','float')
  const crest=sin(flow.mul(119).sub(clock.mul(49)).add(grain.g.mul(1.562)))
    .add(sin(flow.mul(57).sub(clock.mul(29.48))).mul(.604))
  const shimmer=crest.mul(.5).add(.53).saturate()
  const sky=normalView.dot(positionViewDirection).abs().saturate()
  const shine=smoothstep(.57,1,shimmer).mul(.78).add(sky.oneMinus().pow(1.89).mul(.465))
  const radius=q.xz.length()
  const sprayZone=smoothstep(.45,.696,radius).mul(smoothstep(.88,1.3,radius).oneMinus())
  const disturbance=wave.add(grain.g.sub(.5).mul(4.5)).mul(sprayZone)
  const rings=smoothstep(.76,2.77,disturbance)
  const lapping=smoothstep(.488,.65,radius).mul(smoothstep(1.269,2.084,radius).oneMinus().mul(.36).add(.64))
  const wet=wetness.max(water)
  const specular=normalView.dot(positionViewDirection).abs().oneMinus().saturate().pow(3)
  const colour=metal.select(mix(vec3(.48,.69,.65),vec3(1.17,1.04,.83),grain.r),vec3(frost))
  const ripple=wave.mul(.229).add(.746).add(rings.mul(2.875)).mul(lapping)
  const surface=spray.select(shine.mul(1.28).add(.117).add(drop.mul(.63)),ripple)
  mat.colorNode=mix(colour.mul(wetness.mul(.28).oneMinus()),vec3(surface),water)
  mat.roughnessNode=water.greaterThan(.5).select(.19,metal.select(.45,.741).sub(wet.mul(.341)))
  mat.metalnessNode=metal.select(.64,.013)
  const du=mix(grain.g.sub(.5),wave,water)
  const dv=mix(grain.b.sub(.5),sin(phase.mul(.78).add(q.z.mul(17))),water)
  mat.normalNode=normalView.add(vec3(du,0,dv).mul(mineralSurface.select(.18,.115))).normalize()
  const daylight=twilight.oneMinus()
  const deeper=vec3(.131,.212,.244).mul(specular.mul(.84).add(.071)).mul(wave.mul(.232).add(.74))
  const pool=deeper.add(vec3(.25,.396,.431).mul(rings)).mul(daylight).mul(lapping)
  const stream=vec3(.61,.72,.76).mul(shine.mul(.76).add(.036)).mul(daylight)
  const submerged=vec3(.027,.124,.113).mul(twilight).mul(surface.add(.048))
  mat.emissiveNode=spray.select(stream,pool).add(submerged).mul(water)
  mat.addEventListener('dispose',()=>flecks.dispose())
  return {mat,clock}
}

class Spring extends Parts {
  constructor(readonly near:boolean){super()}
  readonly finish:number[]=[]
  readonly flow:number[]=[]
  seal(type:number){
    while(this.finish.length<this.pos.length/3)this.finish.push(type)
  }
  mesh(){
    this.seal(4)
    while(this.flow.length<this.finish.length)this.flow.push(0)
    return this.build().setAttribute('finish',new T.Float32BufferAttribute(this.finish,1))
      .setAttribute('flow',new T.Float32BufferAttribute(this.flow,1))
  }
  ellipsoid(at:T.Vector3,w:number,h:number,d:number,colour:number,yaw=0,tilt=0){
    this.add(new T.SphereGeometry(1,9,6).scale(w,h,d),at.x,at.y,at.z,colour,tilt,yaw)
  }
  tube(points:T.Vector3[],r:number,col:number,n=points.length,sides=5){
    const g=new T.TubeGeometry(new T.CatmullRomCurve3(points),n,r,sides)
    if(col===jet){
      while(this.flow.length<this.pos.length/3)this.flow.push(0)
      for(let i=0;i<g.attributes.position.count;i++)this.flow.push(g.attributes.uv.getX(i))
    }
    this.add(g,0,0,0,col)
  }
  course(steps:number[][],blocks:number,col:number,round:boolean){
    const path=steps.map(([r,y])=>new T.Vector2(r,y))
    if(!this.near){
      this.add(new T.LatheGeometry(path,round?32:6),0,0,0,col)
      return
    }
    const step=TAU/blocks
    const tint=new T.Color(col)
    for(let i=0;i<blocks;i++){
      const angle=i*step
      // Only the few millimetres of exposed mortar need a face.
      this.add(new T.LatheGeometry(path,1,angle-.0016,.0032),0,0,0,0x51433c)
      const stone=new T.LatheGeometry(path,round?4:1,angle+.0016,step-.0032)
      this.add(stone,0,0,0,tint.clone().multiplyScalar(.96+.057*Math.cos(4*i)))
    }
  }
}

function edge(p:Spring,round:boolean,size:number){
  const n=round?24:6,s=size,t=s-.46
  // The added stone kerb was already around the Rønne basin in 1976.
  p.pole(0,-.153,0,s-.035,.53,dark,s-.035,round?80:6)
  p.course([[s,-.29],[s,.131],[s-.056,.186],[s-.174,.192],[s-.2,.167],[t-.15,.167]],
    n,lip,round)
  p.course([[t+.123,.141],[t+.123,.205],[t+.088,.247],[t,.265],[t-.045,.329],
    [t-.045,.49],[t-.021,.531],[t+.028,.549],[t+.028,.587],[t-.315,.586]],round?16:6,granite,round)
  p.course([[t,.555],[t+.061,.591],[t+.061,.68],[t+.024,.714],[t-.213,.714],
    [t-.248,.693],[t-.248,.539],[t-.237,.493]],n,lip,round)
  // The turned granite plinth in the centre.
  p.pole(0,.35,0,t-.098,.471,dark,t-.094,round?64:6)
  p.course([[.548,.523],[.51,.704],[.466,.728],[.39,.728],[.34,.867],
    [.231,.955],[.241,1.01],[.376,1.058],[.379,1.143],[.338,1.169],[.001,1.17]],round?8:6,dark,round)
  p.seal(0)
}

function snail(p:Spring,a:number,r:number){
  const at=(dr:number,y:number,d=0)=>point(a,r+dr,y,d)
  const metal=0x526653
  p.ellipsoid(at(.07,.752),.118,.064,.276,metal,a)
  p.ellipsoid(at(.066,.89),.111,.163,.169,verdigris,a)
  p.ellipsoid(at(-.131,.817),.072,.081,.166,metal,a,.45)
  p.ellipsoid(at(-.235,.895),.066,.062,.066,verdigris)
  for(const s of [-1,1]){
    const tip=at(-.28,.985,s*.072)
    p.tube([at(-.228,.903,s*.025),at(-.245,.949,s*.055),tip],.01,brass,4,4)
    p.ellipsoid(tip,.016,.016,.016,brass)
    const spiral=[]
    for(let i=0;i<=26;i++){
      const a=i*.457,d=.018+i*.0057
      spiral.push(at(.073+d*Math.sin(a),.894+d*Math.cos(a),s*(.113-.085*(i/26)**2)))
    }
    p.tube(spiral,.013,0x89906a,27,5)
  }
}

/** A sea horn for the port. The bronze curls up to a fluted bell,
 * an interpretation of the Triton theme on the original Torv. */
function shell(p:Spring){
  p.pole(0,1.187,0,.303,.092,verdigris,.243,12)
  p.ellipsoid(new T.Vector3(-.171,1.24,.006),.155,.178,.114,verdigris)
  const axis=new T.CatmullRomCurve3([
    [-.15,1.18,.01],[-.374,1.394,-.032],[-.235,1.712,-.034],[.093,1.744,.044],
    [.249,1.52,.022],[.093,1.385,-.011],[-.056,1.537,.084],[.012,1.95,.069],
  ].map(v=>new T.Vector3(...v)))
  if(!p.near){
    p.add(new T.TubeGeometry(axis,20,.118,7),0,0,0,verdigris)
    p.pole(.012,1.837,.069,.112,.206,verdigris,.262,10)
    p.pole(.012,1.943,.069,.274,.038,brass,.274,10)
    return
  }
  const frames=axis.computeFrenetFrames(48,false)
  const ribs:T.Vector3[][]=Array.from({length:16},()=>[])
  const body=new T.TubeGeometry(axis,48,1,16),pos=body.attributes.position
  for(let i=0;i<=48;i++){
    const u=i/48,at=axis.getPointAt(u)
    const r=.068+.086*Math.sin(u*Math.PI)**2+.213*Math.pow(u,11)
    for(let j=0;j<=16;j++){
      const a=TAU*j/16+u*1.14,k=r*(1+.085*(j%2))
      const q=at.clone().addScaledVector(frames.normals[i],-Math.cos(a)*k)
        .addScaledVector(frames.binormals[i],Math.sin(a)*k)
      pos.setXYZ(i*17+j,q.x,q.y,q.z)
      if(j<16)ribs[j].push(q)
    }
  }
  body.computeVertexNormals()
  p.add(body,0,0,0,verdigris)
  for(let j=0;j<16;j+=2)p.tube(ribs[j],.014,0x898261,31,4)
  const mouth=ribs.map(r=>r[48])
  p.tube([...mouth,mouth[0]],.02,brass,32)
  p.pole(.012,1.874,.069,.042,.084,0x3e5347,.23,16)
}


function fountain(round:boolean,r:number,near:boolean){
  const p=new Spring(near),rng=random(round?1908:1950)
  edge(p,round,r)
  if(round){
    p.pole(0,1.203,0,.273,.096,verdigris,.232,16)
    p.pole(0,1.31,0,.104,.172,brass,.181,12)
    if(near)for(let i=0;i<8;i++)snail(p,(i+.5)*TAU/8,r-.541)
  }else shell(p)
  p.seal(1)
  const liquid=.624
  p.pole(0,liquid-.037,0,r-.677,.074,basin,r-.677,round?80:6)
  p.seal(2)
  const jets:T.Vector3[][]=[]
  const arc=(a:number,from:number,h:number,to:number,lift:number,n:number)=>{
    const path=[]
    for(let i=0;i<=n;i++){
      const u=i/n
      path.push(point(a,from+(to-from)*u,h+u*(liquid-h-.015)+4*u*(1-u)*lift))
    }
    jets.push(path)
    return path
  }
  if(round&&near)for(let j=0;j<8;j++){
    const path=arc((j+.5)*TAU/8,r-.801,.914,.688,.793,18)
    p.tube(path,.0118,jet,24)
  }
  const plumes=near?(round?8:6):3
  for(let i=0;i<plumes;i++){
    const a=TAU*(i+.33)/plumes
    const path=arc(a,round?.074:0,round?1.39:1.877,.835+rng()*.255,.6+.59*rng(),18)
    p.tube(path,near?.0137:.019,jet,near?27:13,near?5:3)
  }
  p.seal(3)
  if(near)for(const path of jets){
    const target=path[path.length-1]
    for(let i=0;i<16;i++){
      const s=.44+.559*rng()
      const v=path[Math.floor(s*(path.length-1))].clone()
      const spread=i<9?s*s*.064:.207
      if(i>=9){v.copy(target);v.y+=rng()*.144}
      v.x+=(rng()-.5)*spread
      v.z+=(rng()-.5)*spread
      const w=.011+.012*rng()
      p.add(new T.OctahedronGeometry(w).scale(1,1.5,1),v.x,v.y,v.z,jet)
    }
  }
  return p.mesh()
}

export function springs(scene:Scatter,island:Island,contact:FixtureContacts){
  const {mat,clock}=surface()
  for(const {name,x,z,radius,round,yaw} of fountains){
    const model=scene.model(name,[
      {geometry:fountain(round,radius,true),material:mat},
      {geometry:fountain(round,radius,false),material:mat,at:57},
    ],124,3.54,1)
    scene.place(model,x,island.height(x,z)+.006,z,yaw)
  }
  for(const [name,x,z,yaw,s] of deliveries){
    const dz=name==='varevogn'?1.26:1.398
    for(const side of [-1,1]){
      const u=side*dz*s
      contact(x+u*Math.sin(yaw),z+u*Math.cos(yaw),yaw,1.431*s,1.916*s)
    }
  }
  return clock
}
