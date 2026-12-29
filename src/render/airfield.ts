import {gust,windPhase} from './wind'
import * as T from 'three/webgpu'
import {positionGeometry,positionLocal,sin,uniform,uv,vec3} from 'three/tsl'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {airfield as field} from '../world/airfield'
import type {Island} from '../world/terrain'
import {TAU,clamp,mix,random} from '../math'
import {Parts} from './scatter'

const {left,right,center,apron,lane,pos}=field
const iron=0x30414d, black=0x1e2529, white=0xe6e1d3, red=0xb63b2b, gold=0xf6b338
const ivory=0xd4cbb3, silver=0x9ca4a5, navy=0x284956, coal=0x191c21
const roof=0x515954, rust=0x864532

/** Tileable pitted paint for the airfield. RGB supplies wall patina, alpha
 * breaks up the markings so the textured road is visible underneath. */
function patina(){
  const n=256, pixels=new Uint8Array(n*n*4),rand=random(761004)
  const grid=Float32Array.from({length:n*n},rand)
  function noise(x:number,y:number,size:number){
    const fx=x/size,fy=y/size,i=Math.floor(fx),j=Math.floor(fy)
    const a=fx-i,b=fy-j,mask=n/size-1
    const f=(ix:number,iy:number)=>grid[(ix&mask)+(iy&mask)*n]
    return mix(mix(f(i,j),f(i+1,j),a),mix(f(i,j+1),f(i+1,j+1),a),b)
  }
  for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k+=4){
    const grain=grid[k>>2],local=noise(i,j,4)
    const f=grain*.34+local*.29+noise(i,j,16)*.215+noise(i,j,32)*.155
    const stain=clamp(125+f*148,0,254)
    pixels[k]=stain
    pixels[k+1]=stain
    pixels[k+2]=stain
    pixels[k+3]=clamp((f-.202)*700,0,255)
  }
  const map=new T.DataTexture(pixels,n,n)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.anisotropy=8
  map.needsUpdate=true
  return map
}

/** One draw for the old runway paint, the club's three practice circles
 * and the rubber scuffs. All marks lie on the physical ground triangles. */
class Markings {
  private p:number[]=[]
  private tint:number[]=[]
  private normal:number[]=[]
  private uv:number[]=[]
  private indices:number[]=[]
  private tone=new T.Color()
  private rnd=random(195376)
  constructor(private island:Island){}
  private point(x:number,z:number,alpha:number){
    const q=pos(x,z)
    this.p.push(x,this.island.height(q.x,q.z)+.012,z)
    this.tint.push(this.tone.r,this.tone.g,this.tone.b,alpha)
    this.normal.push(-.004,1,.004)
    this.uv.push(x*.21,z*.21)
  }
  private strip(i:number,reverse=false){
    if(reverse)this.indices.push(i,i+2,i+1,i+1,i+2,i+3)
    else this.indices.push(i,i+1,i+2,i+1,i+3,i+2)
  }
  line(x:number,z:number,tx:number,tz:number,w:number,col=white,opacity=.8){
    const dx=tx-x,dz=tz-z,d=Math.hypot(dx,dz)
    if(d<1e-4)return
    const ex=-dz*.5*w/d,ez=dx*.5*w/d
    const n=Math.ceil(d/((Math.min(z,tz)<-80&&Math.abs(x-lane)<18)?1:9))
    this.tone.setHex(col)
    for(let i=0;i<=n;i++){
      const u=x+dx*i/n,v=z+dz*i/n
      const fade=opacity*(.94+.06*this.rnd())
      this.point(u-ex,v-ez,fade)
      this.point(u+ex,v+ez,fade)
      if(i)this.strip(this.p.length/3-4)
    }
  }
  /** A curved strip with tapered ends and low-frequency wander for rubber. */
  arc(x:number,z:number,r:number,start:number,extent:number,w:number,col:number,opacity:number,rubber=false){
    const steps=Math.max(2,Math.ceil(Math.abs(extent)*r/1.82))
    this.tone.setHex(col)
    for(let i=0;i<=steps;i++){
      const t=i/steps,a=start+extent*t,sa=Math.sin(a),ca=Math.cos(a)
      const bleed=rubber?.64+.36*this.rnd():1
      const alpha=opacity*bleed*(rubber?Math.min(1,t*5,(1-t)*5):1)
      const radius=r+(rubber?.6*Math.sin(a*3.1)+.08*Math.sin(a*6.4):0)
      const k=.5*w*bleed
      this.point(x+(radius+k)*ca,z+(radius+k)*sa,alpha)
      this.point(x+(radius-k)*ca,z+(radius-k)*sa,alpha)
      if(i)this.strip(this.p.length/3-4,extent<0)
    }
  }
  numerals(x:number,z:number,sign:number,digits:(0|1|2|3|9)[],scale=1){
    const glyphs={
      0:[[-.93,1.7,.93,1.7],[.93,1.7,.93,-1.7],[.93,-1.7,-.93,-1.7],[-.93,-1.7,-.93,1.7]],
      1:[[-.9,.45,0,1.7],[0,1.7,0,-1.7]],
      2:[[-.93,1.7,.93,1.7],[.93,1.7,.93,.35],[.93,.35,-.93,-.9],[-.93,-.9,-.93,-1.7],[-.93,-1.7,.93,-1.7]],
      3:[[-.93,1.7,.93,1.7],[.93,1.7,.93,-1.7],[.93,.1,-.72,.1],[-.93,-1.7,.93,-1.7]],
      9:[[-.93,1.7,.93,1.7],[.93,1.7,.93,-1.7],[-.93,1.7,-.93,.1],[-.93,.1,.93,.1]]
    }
    const wx=scale===1?2.85:2.41,wy=scale===1?3.35:6.14,step=scale===1?7.6:6.9
    for(let i=0;i<digits.length;i++)for(const [a,b,c,d] of glyphs[digits[i]]){
      const offset=(i-(digits.length-1)*.5)*step
      this.line(x+b*scale*sign*wy,z+(offset+a*wx)*scale*sign,
        x+d*scale*sign*wy,z+(offset+c*wx)*scale*sign,1.41*scale,white,scale===1?.91:.75)
    }
  }
  threshold(x:number,sign:number){
    // Towards the magnetic runway number from either approach.
    const u=(m:number)=>x+m*sign
    for(const dir of [-1,1])for(let i=0;i<6;i++){
      const z=center+(2.2+i*2.96)*dir
      this.line(u(3.2),z,u(18.9),z,1.58,white,.82)
    }
    this.line(u(2),center-19,u(2),center+19,.76)
    this.numerals(u(29),center,sign,sign>0?[1,1]:[2,9])
  }
  layout(){
    const rnd=this.rnd
    // Dark bitumen joints and repair runs give a sense of scale at speed.
    for(let v=-105;v<69;v+=8){
      const inset=Math.abs(v-center)>69?13:0
      this.line(110+inset,v,380-inset,v,.046,black,.19+rnd()*.23)
    }
    for(let x=129;x<376;x+=14)this.line(x,-110,x,66,.033,black,.19)
    for(let x=left+12;x<right-16;x+=23){
      const v=center+(.5-rnd())*22
      this.line(x,v,x+6+rnd()*9,v,1+rnd()*3,0x35312d,.08*rnd())
    }
    for(let i=0;i<85;i++){
      const x=125+rnd()*242,z=-103+rnd()*159
      const w=rnd()*.73+.25
      this.line(x,z,x+w*(2+rnd()*4),z,w,coal,.041+rnd()*.126)
    }
    this.threshold(left,1)
    this.threshold(right,-1)
    for(const side of [-1,1]){
      const z=center+19.18*side
      const amber=gold
      const fade=side<0?.74:.81
      this.line(left+2,z,side>0?107:-192,z,.37,white,fade)
      this.line(383,z,right-2,z,.37,white,fade)
      for(let x=-199;x<89;x+=54){
        this.line(x,z-side*7,x+12,z-side*7,1.66,white,.62)
      }
      this.line(lane+side*7.35,-154,lane+side*7.35,-81,.17,amber,.83)
    }
    for(let x=left+44;x<right-55;x+=31){
      this.line(x,center,x+17.2,center,.52,white,x<88?.83:.385)
    }
    // The paint is tied to the same two survey planes as the timing clock.
    const {u:start,length,halfWidth}=field.sprint
    const stripe=start+length,cell=halfWidth/18
    for(const dir of [-1,1]){
      this.line(start,center,start,center+dir*halfWidth,.31,gold,.96)
      for(let gate=1;gate<=3;gate++){
        const x=start+100*gate
        this.line(x,center+dir*16.5,x,center+dir*halfWidth,.38,gold,.84)
      }
    }
    for(let i=0;i<36;i++)for(let row=0;row<3;row++){
      const x=stripe+(row-1.5)*cell,z=center+(i-17.5)*cell
      this.line(x,z,x+cell,z,cell,(i+row)%2?white:coal,.965)
    }
    for(const x of [stripe-1.88,stripe+1.88])this.line(x,center-halfWidth,x,center+halfWidth,.19,gold,.92)
    // Braking references for a standing start on runway 11.
    for(const hundreds of [3,2,1] as const){
      const u=right-100*hundreds+(hundreds===3?2.45:0),v=center-11
      this.line(u-5.7,v,u+5.7,v,9.3,coal,.33)
      this.numerals(u,v,1,[hundreds,0,0],.415)
      this.line(u+5.3,v-4.65,u+5.3,v+4.65,.43,gold,.75)
    }
    this.line(lane,-155,lane,-61,.24,gold,.88)
    this.arc(lane+14,-61,14,Math.PI,-Math.PI/2,.24,gold,.88)
    this.line(lane+14,-47,76,-47,.24,gold,.88)
    this.arc(76,-34,13,-Math.PI/2,Math.PI/2,.24,gold,.88)
    this.line(89,-34,89,center,.24,gold,.88)
    // Wheel line from the sliding bay doors around the threshold.
    this.line(-151,-77,-151,-65,.21,gold,.78)
    this.arc(-161,-65,10,0,Math.PI/2,.21,gold,.78)
    this.line(-161,-55,-178,-55,.21,gold,.78)
    this.arc(-178,-43.75,11.25,-Math.PI/2,-Math.PI,.21,gold,.78)
    for(const x of [-176,-161,-146,-131,-64,-49,-34,-19,4,19,34,49,64]){
      this.line(x,-76,x,-55,.13,white,.66)
      this.line(x,-55,x+4,-55,.13,white,.58)
    }
    for(let j=-4;j<4;j++)this.line(lane+j*1.6,-135,lane+j*1.6+1,-135,.38,white,.72)

    // Club practice paint over the runway. Keep the centre unobstructed.
    for(const r of [33,58,82]){
      const count=r===33?28:r===58?48:64
      for(let k=0;k<count;k++)this.arc(apron,center,r,k*TAU/count,TAU/count*(r===58?.72:.46),
        r===58?.35:.19,r===58?gold:white,r===58?.91:.73)
    }
    for(const side of [-1,1]){
      this.line(apron+4*side,center,apron+8*side,center,.51,gold)
      this.line(apron,center+4*side,apron,center+8*side,.51,gold)
      this.line(351,-80+side*1.72,345,-80+side*1.72,.19,white)
      this.line(345,-80+side*1.72,345,-80+side*.36,.19,white)
      this.line(345,-80+side*.78,320.2,-80+side*.78,.21,black,.39)
      this.line(318,-80+side*5.53,338,-80+side*5.53,.237,gold,.85)
    }
    for(let k=0;k<10;k++)for(let j=0;j<4;j++){
      const x=320.16-j*1.08,z=-80+(k-4.5)*1.08
      this.line(x,z,x-1.08,z,1.08,(j+k)%2?white:coal,.975)
    }
    // Broad, foreshortened arrow just beyond the chequered turn-in stripe.
    this.line(310,-84.4,310,-79.2,3.54,gold,.93)
    const k=this.p.length/3
    this.point(315,-79.2,.93);this.point(305,-79.2,.93);this.point(310,-75.5,.93)
    this.indices.push(k,k+1,k+2)
    // Tyre pairs drift away from the rings along arcs of changing radius.
    for(const main of [33,58,82]){
      for(let i=0;i<17;i++){
        const a=rnd()*TAU,r=main+(rnd()-.5)*10
        const reach=.68+rnd()*1.93,u=apron+(rnd()-.5)*7,v=center+(rnd()-.5)*6
        const alpha=.115+rnd()*.34
        for(const half of [-.786,.786]){
          this.arc(u,v,r+half,a,reach,.303,coal,alpha,true)
          if(i%4===0)this.arc(u,v,r+half-.27,a,reach*.78,.21,coal,.26,true)
        }
      }
    }
    for(let i=0;i<19;i++){
      const x=left+16+rnd()*182,z=center+(rnd()-.5)*11
      for(const d of [-.8,.8])this.line(x,z+d,x+8+rnd()*38,z+d+rnd()*1.9,.21,coal,.11+rnd()*.31)
    }
    for(const d of [-.78,.78]){
      this.arc(317,-16,64+d,-Math.PI/2,-1.37,.26,coal,.65,true)
      this.arc(312,-16,64+d,-Math.PI/2,-1.73,.21,coal,.51,true)
    }
  }
  mesh(map:T.Texture){
    this.layout()
    const g=new T.BufferGeometry()
    g.setIndex(this.indices)
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(this.normal,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.tint,4))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    const material=new T.MeshStandardMaterial({map,vertexColors:true,transparent:true,
      roughness:.78,side:T.DoubleSide,forceSinglePass:true,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-6})
    const mesh=new T.Mesh(g,material)
    mesh.name='11/29 • worn paint and rubber'
    mesh.renderOrder=1
    mesh.receiveShadow=true
    return mesh
  }
}

/** A single set of UVs in metres, projected along the face normal of
 * each fascia, beam and door. Avoid stretching the grain over an entire wall. */
function structure(body:Parts,material:T.Material){
  const g=body.build()
  const p=g.attributes.position,n=g.attributes.normal
  const uv=new Float32Array(p.count*2)
  for(let i=0;i<p.count;i++){
    const side=Math.abs(n.getX(i))>Math.abs(n.getZ(i))
    uv[i*2]=(side?p.getZ(i):p.getX(i))*.18
    uv[i*2+1]=(Math.abs(n.getY(i))>.64?p.getZ(i):p.getY(i))*.16
  }
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
  const mesh=new T.Mesh(g,material)
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}

/** Timber sliding doors, standing-seam roofs and clerestory glazing. */
function hangar(w:number,d:number,h:number,first:boolean,doors:Parts[]){
  const p=new Parts(),half=w*.5,front=d*.5
  const eave=h-2.57,tin=first?0x737f80:0x9e4735
  const window=0x456372
  if(first){
    // Leave an actual void behind the running doors. Dark return walls,
    // a line of roof trusses and tool lockers give the opening depth.
    const gap=(w-4)*.25
    p.box(0,eave*.5-.3,-front+.19,w,eave+.6,.38,0x1b262d)
      .box(0,.031,0,w,.123,d,0x3c4445)
      .box(0,eave-.06,0,w,.18,d,0x313336)
    for(const side of [-1,1]){
      const x=(half+gap)*side*.5
      p.box(x,eave*.5-.3,0,half-gap,eave+.6,d,0x97805f)
       .box(x,.12,0,half-gap,.81,d+.39,0x645f52)
       .box((gap-.12)*side,eave*.5,0,.24,eave,d,0x172b32)
      for(let j=0;j<7;j++){
        const z=front-3.84*j-.39
        p.box((gap-.39)*side,eave*.5,z,.54,eave,.31,iron)
         .box((gap-1.42)*side,eave-1.21,z,3.54,.27,.25,iron,0,0,side*.742)
         .box((gap-1)*side,.97,z-1.53,1.3,1.85,2.1,j%2?0x614032:0x344c50)
         .box((gap-.61)*side,2.14,z,.27,.23,.37,gold)
      }
    }
    for(let i=0;i<5;i++){
      p.box(0,eave-1.03,front-1.2-5.3*i,gap*2,.24,.28,iron)
       .box(0,eave-1.22,front-1.2-5.3*i,9.23,.12,.17,white)
    }
  }else{
    p.box(0,eave*.5-.3,0,w,eave+.6,d,0xc2b7a0)
     .box(0,.12,0,w+.39,.81,d+.39,0x645f52)
  }
  p.box(0,eave-.27,0,w+.52,.74,d+.36,iron)
  const gable=new T.Shape()
  gable.moveTo(-half,0);gable.lineTo(half,0);gable.lineTo(0,2.54);gable.lineTo(-half,0)
  p.add(new T.ExtrudeGeometry(gable,{depth:d,bevelEnabled:false}),0,eave,-front,ivory)
  const angle=Math.atan2(2.57,half)
  for(const side of [-1,1]){
    p.box(side*half*.5,eave+1.23,0,Math.hypot(half,2.57)+1.08,.24,d+1.8,roof,0,0,-side*angle)
    for(let i=-12;i<=12;i++)p.box(side*half*.5,eave+1.39,i*1.14,half+.98,.092,.057,0x444e51,0,0,-side*angle)
    p.box(half*side,eave-.02,0,.49,.25,d+1.62,iron)
    p.box(half*.56*side,eave-.45,front+.28,w*.45,.09,.55,silver)
    p.box((half-.87)*side,eave*.46,front+.19,1.42,eave-.55,.37,ivory)
    p.pole((half-1.42)*side,eave*.47,front+.49,.084,eave+.65,iron)
    for(let k=-5;k<=5;k++){
      const z=k*2.35
      p.box((half+.06)*side,eave-.98,z,.09,1.35,2.09,iron)
       .box((half+.12)*side,eave-.98,z,.075,1.14,1.96,window)
       .box((half+.19)*side,eave-.98,z,.08,1.22,.058,iron)
       .box((half+.19)*side,eave-.98,z,.085,.061,2.04,iron)
       .box((half+.12)*side,(eave-1.2)*.5,z-1.15,.17,eave-.43,.23,ivory)
    }
    p.box(0,eave+1.3,side*(front+.091),3.7,1.22,.18,0x443f38)
    for(let j=0;j<4;j++)p.box(0,eave+.9+j*.27,side*(front+.21),3.6,.083,.15,silver,.24)
  }
  const pitch=(w-4)/8,frame=p
  for(let i=0;i<8;i++){
    const x=(i-3.5)*pitch,moving=first&&i>=2&&i<6
    const z=front+.16+(i%2)*.082+(moving?.448:0)
    const p=moving?doors[i<4?0:1]:frame
    p.box(x,eave*.448,z,pitch-.025,eave-.65,.24,tin)
    for(let k=-6;k<=6;k++)p.box(x+k*pitch/13,eave*.35,z+.13,.041,eave*.77,.051,tin)
    for(let k=-1;k<=1;k++){
      p.box(x+k*(pitch/3.2),eave-1.78,z+.17,pitch*.267,1.24,.099,black)
       .box(x+k*(pitch/3.2),eave-1.78,z+.218,pitch*.238,1.05,.053,window)
    }
    p.box(x,eave-.64,z+.14,pitch,.17,.22,silver)
     .box(x,.26,z+.14,pitch,.47,.12,0x343636)
     .box(x-pitch*.5,eave*.45,z+.21,.13,eave-.55,.15,first?iron:rust)
  }
  p.box(0,eave+.45,front+.644,13.61,1.842,.288,iron)
  for(const x of [-14,14])p.box(x,eave-.1,front+.59,1.67,.31,.52,iron)
    .box(x,eave-.23,front+.61,1.54,.18,.48,white)
  return p
}

function terminal(w:number,d:number){
  const p=new Parts(),f=d*.5
  p.box(0,1.77,0,w,5.25,d,0x914f37)
   .box(0,4.59,0,w+.5,.89,d+1.1,ivory)
   .box(0,5.1,0,w+1.04,.24,d+1.44,iron)
   .box(0,3.8,f+1.88,w+.3,.31,3.84,iron)
   .box(0,3.71,f+3.73,w+.32,.37,.31,white)
   .box(0,5.08,f+3.84,19.74,2.58,.29,iron)
   .box(0,.14,f+1.54,w+.03,.46,3.92,0x868179)
  for(let j=0;j<16;j++){
    const x=(j-7.5)*2.95
    p.box(x,1.95,f+.065,2.81,2.92,.17,iron)
     .box(x,2,f+.18,2.61,2.62,.092,0x466476)
     .box(x,2.79,f+.26,2.68,.083,.071,ivory)
     .box(x,1.97,f+.26,.069,2.74,.083,ivory)
    if(j%2)p.pole(x+1.33,1.93,f+3.18,.079,3.61,white)
  }
  for(const x of [-16,0,16]){
    p.box(x,5.43,-2,4.12,.87,3.32,0x777e81)
     .box(x,5.86,-2,4.28,.13,3.46,iron)
     .box(x,5.51,-.297,3.78,.41,.13,black)
  }
  return p
}

/** A period club timing caravan. Chassis, pressed body, rubber window seals,
 * sliding panes, signboard and roof PA are batched with the wheels. */
function caravan(){
  const p=new Parts()
  p.box(0,.553,0,8.52,.244,2.61,iron)
   .add(new RoundedBoxGeometry(8.99,2.65,2.76,2,.272),0,1.926,0,ivory)
   .add(new RoundedBoxGeometry(9.02,.58,2.79,1,.115),0,.87,0,navy)
   .box(0,1.282,0,8.95,.238,2.781,red)
   .box(0,1.477,0,8.95,.078,2.79,red)
   .box(0,3.22,0,8.71,.133,2.66,silver)
   .box(0,3.404,0,7.85,.32,2.18,ivory)
   .box(0,3.59,0,7.97,.103,2.26,iron)
   .box(0,4.157,1.06,7.35,1.012,.144,iron)
  for(const s of [-1,1]){
    const z=s*1.41,x=4.5*s
    for(let i=0;i<5;i++){
      const u=(i-2)*1.58
      p.box(u,2.224,z,1.488,1.201,.08,black)
       .box(u,2.224,z+s*.041,1.365,1.083,.062,0x375667)
       .box(u+.127,2.224,z+s*.083,.041,1.101,.043,silver)
       .box(u,2.524,z+s*.085,1.37,.043,.041,silver)
       .box(u,2.934,z+s*.022,1.594,.065,.285,white)
    }
    p.box(x,2.224,0,.074,1.23,2.23,black)
     .box(x+s*.042,2.22,0,.039,1.102,2.107,0x415e6a)
     .box(x+s*.081,2.22,0,.043,1.127,.075,silver)
     .box(x+s*.132,2.927,0,.518,.076,2.38,white,0,0,-s*.137)
     .box(x+s*.008,.851,0,.142,.272,2.62,iron)
     .box(3.55*s,.332,1.029,.11,.868,.121,iron)
     .box(3.55*s,.332,-1.029,.11,.868,.121,iron)
    for(const j of [-1,1]){
      p.add(new T.CylinderGeometry(.417,.417,.235,18),.623*j,.37,1.31*s,coal,Math.PI/2)
       .add(new T.CylinderGeometry(.249,.249,.061,12),.623*j,.37,1.437*s,silver,Math.PI/2)
       .add(new T.CylinderGeometry(.156,.166,.071,12),.623*j,.37,1.464*s,iron,Math.PI/2)
       .box(x+s*.041,1.032,1.003*j,.128,.177,.21,red)
    }
    p.box(0,.866,z,2.328,.124,.296,ivory)
     .pole(3.57*s,3.927,1.032,.045,1.232,iron)
     .pole(3.66*s,3.97,-.756,.055,1.013,iron)
     .add(new T.CylinderGeometry(.342,.117,.575,16),3.66*s,4.468,-.481,silver,Math.PI*.5)
     .add(new T.CylinderGeometry(.305,.309,.016,16),3.66*s,4.468,-.183,iron,Math.PI*.5)
     .add(new T.CylinderGeometry(.089,.12,.231,10),3.66*s,4.468,-.143,ivory,Math.PI*.5)
    for(let k=0;k<8;k++)p.box(x+s*.044,1.279,(k-3.5)*.291,.055,.243,.291,k%2?white:red)
  }
  p.pole(-2.39,4.716,-.64,.034,2.483,silver,.016)
   .box(-3.17,1.714,1.513,1.46,2.078,.119,white)
   .box(-3.17,2.128,1.585,1.011,.888,.034,iron)
   .box(-3.17,1.408,1.625,.565,.066,.081,iron)
   .box(-3.17,.303,1.717,1.635,.167,.519,silver)
  return p
}

/** Low mid-century observation tower with a glass lantern and gallery rail. */
function tower(){
  const p=new Parts()
  p.box(0,5.47,0,8.48,12.67,8.48,0xe8dbc4)
   .box(0,.34,0,9.24,1.61,9.24,0x827f6d)
   .box(0,11.67,0,9.33,.81,9.33,red)
   .box(0,12.27,0,12,.52,12,white)
   .box(0,13.21,0,8.97,1.44,8.97,iron)
   .box(0,15.48,0,9.86,3.16,9.86,0x345869)
   .box(0,17.13,0,11.32,.42,11.32,ivory)
   .box(0,17.47,0,10.64,.32,10.64,iron)
   .box(0,17.81,0,7.36,.74,7.36,0x777b79)
  for(const side of [-1,1]){
    for(let j=0;j<3;j++){
      const y=2.63+3.58*j
      for(const x of [-2.26,0,2.26]){
        p.box(x,y,4.27*side,1.49,1.82,.15,iron)
         .box(x,y,4.353*side,1.29,1.61,.14,0x567281)
         .box(4.27*side,y,x,.15,1.82,1.49,iron)
         .box(4.353*side,y,x,.14,1.61,1.29,0x567281)
      }
    }
    for(let i=-4;i<=4;i++){
      p.box(i*1.233,15.43,4.97*side,.11,3.23,.14,black)
       .box(4.97*side,15.43,i*1.233,.14,3.23,.11,black)
       .pole(i*1.438,13.02,5.82*side,.04,1.18,iron)
       .pole(5.82*side,13.02,i*1.438,.04,1.18,iron)
    }
    for(const y of [12.93,13.58]){
      p.box(0,y,5.82*side,11.76,.062,.071,iron)
       .box(5.82*side,y,0,.071,.062,11.76,iron)
    }
    for(let b=0;b<10;b++)for(let row=0;row<2;row++){
      const x=(b-4.5)*.896,y=12.92+row*.68,col=(b+row)%2?white:red
      p.box(x,y,4.504*side,.892,.68,.039,col)
       .box(4.504*side,y,x,.039,.68,.892,col)
    }
    p.pole(3.2*side,19.1,3.2*side,.055,4.12,iron)
     .pole(3.2*side,21.14,3.2*side,.13,.31,red)
  }
  p.pole(0,20.64,0,.22,6.12,white,.1)
   .pole(0,22.64,0,.16,2.23,red,.14)
   .pole(0,23.82,0,.225,.32,red)
  for(let j=0;j<3;j++)p.box(0,20.17+j*.71,0,3.19-j*.49,.091,.14,iron)
  return p
}


function markerPosts(island:Island){
  const p=new Parts()
  function ground(u:number,v:number){
    const q=pos(u,v)
    return island.height(q.x,q.z)
  }
  for(const [u,v] of field.socks){
    const y=ground(u,v)
    p.pole(u,y+.12,v,.39,.61,iron,.25)
     .pole(u,y+3.94,v,.102,7.88,white,.063)
     .pole(u,y+1.93,v,.113,2.38,red,.105)
     .pole(u,y+5.73,v,.09,1.81,red,.083)
     .pole(u,y+7.86,v,.16,.29,iron)
  }
  for(const [u,v] of field.flags){
    const y=ground(u,v)
    p.pole(u,y+.19,v,.246,.642,iron,.177)
     .pole(u,y+4.49,v,.087,9.08,white,.056)
     .pole(u,y+9.046,v,.106,.152,gold,.079)
  }
  const {from,to,v}=field.barrier
  for(let u=from,j=0;u<=to;u+=4,j++){
    const y=ground(u,v)
    p.box(u,y+.311,v+.13,.184,1.164,.162,iron)
    if(u===to)break
    const delta=ground(u+4,v)-y
    const pitch=Math.atan(delta*.25),b=y+delta*.5
    p.box(u+2,b+.638,v,4.034,.499,.174,silver,0,0,pitch)
     .box(u+2,b+.623,v-.113,4.034,.245,.091,j%2?red:white,0,0,pitch)
    for(const y of [.443,.824])p.box(u+2,b+y,v-.119,4.046,.078,.099,iron,0,0,pitch)
  }
  for(const [u,v] of field.edgeLights){
    const y=ground(u,v)
    p.pole(u,y+.08,v,.135,.39,iron,.094)
     .pole(u,y+.24,v,.12,.19,ivory,.082)
  }
  function cone(u:number,v:number,s=1){
    const y=ground(u,v)
    p.box(u,y+.031*s,v,.395*s,.077*s,.395*s,black)
     .pole(u,y+.226*s,v,.17*s,.335*s,0xea5128,.094*s,12)
     .pole(u,y+.445*s,v,.094*s,.113*s,white,.067*s,12)
     .pole(u,y+.577*s,v,.067*s,.153*s,0xea5128,.034*s,12)
  }
  for(const side of [-1,1]){
    const stripe=field.sprint.u+field.sprint.length
    for(const du of [-2,0,2])cone(stripe+du,center+side*19.56,1.48)
    cone(318,-80+side*6.19,1.6)
    cone(318,-80+side*7.42,1.6)
  }
  for(let k=0;k<11;k++)for(const side of [-1,1]){
    cone(145+k*19.86,center+side*94.8)
    if(k%3===0)cone(146.1+k*19.86,center+side*94.8)
  }
  for(let k=0;k<4;k++){
    cone(381,16+k*7)
    cone(381,-60-k*7)
  }
  for(const u of [-201,-191,-181,-171])cone(u,-44)
  return p
}

function windsocks(island:Island){
  const group=new T.Group()
  const p=new Parts()
  const n=7,L=4.76
  for(let j=0;j<n;j++){
    const a=mix(.565,.177,j/n),b=mix(.565,.177,(j+1)/n)
    p.add(new T.CylinderGeometry(b,a,L/n+.008,16,5,true),
      (j+.5)*L/n,0,0,j%2?white:0xf54122,0,0,-Math.PI/2)
  }
  const geometry=p.build()
  const clock=uniform(0)
  const mat=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide,roughness:.71})
  const width=positionGeometry.x.div(L),phase=clock.mul(3.2).sub(width.mul(6.7))
  const sag=width.mul(width).mul(gust.mul(.46).sub(1.37)).add(sin(phase).mul(.17).mul(width))
  const wave=sin(phase.mul(.77)).mul(.27).add(sin(phase.mul(1.52)).mul(.094)).mul(width).mul(gust)
  mat.positionNode=positionLocal.add(vec3(0,sag,wave))
  for(const [u,v] of field.socks){
    const q=pos(u,v)
    const m=new T.Mesh(geometry,mat)
    m.position.set(u,island.height(q.x,q.z)+7.26,v)
    m.rotation.y=.66
    m.castShadow=true
    group.add(m)
  }
  const socks=[...group.children]
  // A single cloth draw. Keep the 12:4:21 and 12:4:12 Dannebrog panels
  // intact at the mast, letting the loose ends follow the same wind.
  const flags=new Parts(),texcoords:number[]=[]
  const c=Math.cos(.66),s=Math.sin(.66)
  for(const [id,[u,v]] of field.flags.entries()){
    const q=pos(u,v),h=island.height(q.x,q.z)+8.88
    const race=id===1||id===3
    const xs=race?Array.from({length:11},(_,i)=>i*3.7):[0,3,6,9,12,14,16,19,22,25,28,31,34,37]
    for(let i=0;i<xs.length-1;i++)for(let j=0;j<7;j++){
      const light=race?(i+j)%2===0:j===3||xs[i]>=12&&xs[i]<16
      const colour=new T.Color(light?0xfff7e5:race?black:0xc6102c)
      const k=flags.pos.length/3
      for(const row of [j+1,j])for(const x of [xs[i],xs[i+1]]){
        const w=.04+x*.093
        flags.pos.push(u+c*w,h-row*.372,v-s*w)
        flags.norm.push(s,0,c)
        flags.rgba.push(colour.r,colour.g,colour.b)
        texcoords.push(x/37,row/7)
      }
      flags.ix.push(k,k+1,k+2,k+2,k+1,k+3)
    }
  }
  const cloth=flags.build()
  cloth.setAttribute('uv',new T.Float32BufferAttribute(texcoords,2))
  const fabric=new T.MeshLambertNodeMaterial({vertexColors:true,side:T.DoubleSide,emissive:0x130705})
  const end=uv().x
  const wind=clock.mul(3.43).sub(end.mul(9)).add(positionGeometry.x.mul(.117)).add(uv().y)
  const sway=sin(wind).mul(.239).add(sin(wind.mul(1.6)).mul(.089)).mul(end).mul(gust)
  fabric.positionNode=positionLocal.add(vec3(sway.mul(s),sway.mul(.25).sub(end.mul(.24)),sway.mul(c)))
  const banners=new T.Mesh(cloth,fabric)
  banners.castShadow=true
  group.add(banners)
  return {group,update(t:number){
    clock.value=windPhase.value
    for(const m of socks)m.rotation.y=.66+Math.sin(.75*clock.value+m.position.x)*.088*gust.value
  }}
}

/** Painted lettering, drawn once to a shared sign texture. */
function signs(island:Island){
  const canvas=document.createElement('canvas')
  const labels=['R Ø N N E','H A N G A R    0 1','H A N G A R    0 2','LUFTHAVN   11 / 29','BORNHOLM   •   76']
  canvas.width=1024;canvas.height=128*labels.length
  const g=canvas.getContext('2d')!
  g.textAlign='center'
  g.textBaseline='middle'
  const rnd=random(1951)
  for(let j=0;j<labels.length;j++){
    g.fillStyle=j===3?'#d89f2c':j===4?'#b33322':'#24353c'
    g.fillRect(0,j*128,1024,128)
    g.lineWidth=4
    g.fillStyle=g.strokeStyle=j===3?'#211d26':'#f3edda'
    g.strokeRect(8,j*128+7,1008,114)
    g.font='800 '+(j===0?'94':'79')+'px Montserrat, sans-serif'
    g.fillText(labels[j],512,j*128+68,964)
  }
  for(let i=0;i<19500;i++){
    g.fillStyle=rnd()>.5?'#23181134':'#f8f2d924'
    g.fillRect(rnd()*1024,rnd()*canvas.height,1+rnd()*3,1+rnd()*2)
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  const mat=new T.MeshStandardMaterial({map,roughness:.76})
  const group=new T.Group()
  const p=new Parts(),letters=new Parts(),uvs:number[]=[]
  function place(n:number,u:number,v:number,y:number,width:number,rotation=0){
    const q=pos(u,v),h=island.height(q.x,q.z)
    const geom=new T.PlaneGeometry(width,width*.125)
    const uv=geom.attributes.uv
    for(let i=0;i<uv.count;i++)uvs.push(uv.getX(i),(labels.length-1-n+.989*uv.getY(i)+.006)/labels.length)
    letters.add(geom,u,h+y,v,white,0,rotation)
  }
  place(0,33,-72.973,5.08,19.5)
  place(0,70.305,-86,8.05,7.92,Math.PI/2)
  place(1,-151,-76.67,9.08,13.4)
  place(2,-44,-76.67,8.29,13.4)
  place(4,field.club.u,field.club.v+1.157,4.157,7.25)
  const u=lane+16,v=-148,q=pos(u,v)
  const height=island.height(q.x,q.z)
  for(const x of [-2,2])p.pole(x,.97,0,.063,2.55,silver)
  p.box(0,1.88,0,6.12,.84,.098,iron)
  const board=new T.Mesh(p.build(),new T.MeshStandardMaterial({vertexColors:true}))
  board.position.set(u,height,v);board.rotation.y=Math.PI
  board.castShadow=board.receiveShadow=true
  group.add(board)
  place(3,u,v-.071,1.88,6,Math.PI)
  place(3,u,v+.071,1.88,6)
  const labelsGeo=letters.build()
  labelsGeo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  const names=new T.Mesh(labelsGeo,mat)
  names.receiveShadow=true
  group.add(names)
  return group
}

export function createAirfield(island:Island){
  const group=new T.Group()
  group.name='Rønne • runway and practice apron'
  const origin=field.pos(0,0)
  group.position.set(origin.x,0,origin.z)
  group.rotation.y=-field.angle
  group.visible=false
  const material=new T.MeshStandardMaterial({map:patina(),vertexColors:true,roughness:.73,metalness:.115})
  const paint=new Markings(island).mesh(material.map!)
  const socks=windsocks(island)
  const markers=structure(markerPosts(island),material)
  const words=signs(island)
  const timing=structure(caravan(),material)
  const trailer=pos(field.club.u,field.club.v)
  timing.position.set(field.club.u,island.height(trailer.x,trailer.z),field.club.v)
  group.add(paint,socks.group,markers,words,timing)
  const slides:T.Mesh[]=[],leaves=[new Parts(),new Parts()]
  for(const {kind,u,v,w,d,h} of field.equipment){
    const geo=kind==='tower'?tower():kind==='hall'?terminal(w,d):hangar(w,d,h,u< -90,leaves)
    const obj=structure(geo,material)
    obj.name=kind
    const q=pos(u,v)
    obj.position.set(u,island.height(q.x,q.z),v)
    group.add(obj)
    if(kind==='hangar'&&u< -90){
      for(const leaf of leaves){
        const door=structure(leaf,material)
        obj.add(door);slides.push(door)
      }
    }
  }
  return {group,doors(progress:number){
    slides[0].position.x=-11.745*progress
    slides[1].position.x=11.745*progress
  },update(camera:T.Camera,seconds:number,scale:number){
    const p=camera.position
    if(p.x>3200||p.z<5200||p.z>8450){group.visible=false;return}
    const {u,v}=field.uv(p.x,p.z)
    const d=Math.hypot(u-clamp(u,left,right),v-clamp(v,-118,74))
    group.visible=d<420+650*scale
    if(!group.visible)return
    markers.visible=words.visible=timing.visible=d<180+264*scale
    paint.visible=d<195+270*scale
    socks.group.visible=d<210+428*scale
    if(socks.group.visible)socks.update(seconds)
  }}
}
