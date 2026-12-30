import {binary,compressedSite} from '../assets'
import * as T from 'three/webgpu'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {attribute,cameraPosition,cameraViewMatrix,cameraWorldMatrix,dFdx,dFdy,float,fract,fwidth,mix,mrt,
  normalView,positionLocal,positionWorld,sign,sin,smoothstep,texture,uniform,uv,vec2,vec3,vec4,velocity} from 'three/tsl'
import {carrier,destroyer,frigate,parked,sections,shipMark,type ShipMark} from '../world/flotilla'
import type {SkyFrame} from '../world/conditions'
import {distSq,clamp} from '../math'
import {lakeLight,sunDirection,twilight,wetness} from './lighting'
import {map} from './maps'
import {worldLocked} from './still'
import type {DeckWatch} from './watch'

const formation=[
  {root:carrier,name:'87',length:333,beam:40,stem:155,stern:156},
  {root:destroyer,name:'135',length:156,beam:20,stem:69,stern:76},
  {root:frigate,name:'F369',length:139,beam:19.2,stem:60,stern:68}
] as const
const levels=3
const base=(import.meta.env?.BASE_URL??'/')+'flotilla/'
type Frame=Pick<SkyFrame,'time'|'night'|'mist'|'rain'|'wind'>

/** Split corner normals, baked cavity lighting and individual coat
 * properties survive the transfer. Each hull shares one vertex stream
 * between three triangle budgets. The sources live in tools/flotilla. */
export async function readHulls(data:ArrayBuffer){
  await MeshoptDecoder.ready
  const raw=new Uint8Array(data),view=new DataView(data)
  if(data.byteLength<4||view.getUint32(0)!==0x4237364e)throw Error('Incorrect flotilla file')
  let at=4
  function stream(bytes:number,mode:'TRIANGLES'|'ATTRIBUTES'){
    const count=view.getUint32(at,true),size=view.getUint32(at+4,true)
    at+=8
    if(count<1||count>1200000||at+size>raw.length)throw Error('Invalid flotilla stream')
    const out=new Uint8Array(count*bytes)
    MeshoptDecoder.decodeGltfBuffer(out,count,bytes,raw.subarray(at,at+size),mode)
    at+=size
    return out
  }
  const ships=formation.map(({name})=>{
    const bytes=stream(16,'ATTRIBUTES'),points=new DataView(bytes.buffer)
    const count=bytes.length/16
    const p=new Float32Array(count*3),n=new Float32Array(count*3)
    const ink=new Uint8Array(count*3),finish=new Uint8Array(count*4)
    for(let i=0;i<count;i++){
      const offset=16*i
      for(let j=0;j<3;j++){
        p[i*3+j]=points.getInt16(offset+2*j,true)/176
        n[i*3+j]=points.getInt8(offset+8+j)/127
        ink[i*3+j]=bytes[offset+12+j]
      }
      finish[i*4]=bytes[offset+6]
      finish[i*4+1]=bytes[offset+7]
      finish[i*4+2]=bytes[offset+11]
      finish[i*4+3]=bytes[offset+15]
    }
    const position=new T.BufferAttribute(p,3),normal=new T.BufferAttribute(n,3)
    const colour=new T.BufferAttribute(ink,3,true),coat=new T.BufferAttribute(finish,4,true)
    return Array.from({length:levels},(_,i)=>{
      const geom=new T.BufferGeometry()
      geom.name='Baltic squadron '+name+' / '+i
      const ix=new Uint32Array(stream(4,'TRIANGLES').buffer)
      geom.setIndex(new T.BufferAttribute(ix,1))
      geom.setAttribute('position',position)
      geom.setAttribute('normal',normal)
      geom.setAttribute('shipPigment',colour)
      geom.setAttribute('shipFinish',coat)
      geom.computeBoundingSphere()
      return geom
    })
  })
  if(at!==raw.byteLength)throw Error('Unexpected flotilla data')
  return ships
}

const perimeter:number[][]=[]
for(let i=1;i<sections.length;i++){
  const p=sections[i-1],q=sections[i],n=Math.ceil((q[0]-p[0])/17)
  for(let j=0;j<n;j++){
    const axis=(k:number)=>p[k]+(q[k]-p[k])*j/n
    const along=Math.max(-163.86,axis(0))
    perimeter.push([-axis(1)+.14,along],[axis(2)-.14,along])
  }
}

/** The deck is usually hundreds of metres beyond the sun shadow map.
 * Bake projected shade, warm and cool light pools and tight contact
 * shadows into one RGBA field, in deck coordinates. */
function apron(hull:T.BufferGeometry){
  const scale=4,w=104*scale,h=340*scale,data=new Uint8Array(w*h*4)
  function dab(x:number,y:number,heading:number,sx:number,sy:number,weight:number,channel=0){
    const c=Math.cos(heading),s=Math.sin(heading),span=Math.max(sx,sy)*scale
    const u=(x+57)*scale,v=(y+170)*scale
    for(let i=Math.max(0,Math.floor(v-span));i<Math.min(h,v+span);i++){
      for(let j=Math.max(0,Math.floor(u-span));j<Math.min(w,u+span);j++){
        const dx=(j+.5-u)/scale,dy=(i+.5-v)/scale
        const r2=((dx*c-dy*s)/sx)**2+((dx*s+dy*c)/sy)**2
        if(r2>=1)continue
        const k=(i*w+j)*4+channel
        data[k]=Math.max(data[k],Math.round(weight*(1-r2)**1.37*255))
      }
    }
  }
  // Read the lowest rubber vertices of the static ship once. This
  // follows the soles of the crew and all tow tractor tyres without
  // duplicating the yard's placement list or adding a shadow draw.
  const {position,shipFinish}=hull.attributes
  for(let i=0;i<position.count;i++){
    const height=position.getY(i)-20
    if(height<-.01||height>.085||shipFinish.getX(i)<.805||shipFinish.getY(i)>.03)continue
    const x=position.getX(i),y=-position.getZ(i)
    dab(x,y,0,.91,.91,.63)
    dab(x,y,0,.36,.36,.96,3)
  }
  const c=Math.cos(carrier.heading),s=Math.sin(carrier.heading)
  for(const p of parked){
    if(p===parked[7]||p===parked[8])continue // Keep the forward starboard lift clear, as in Hangar.
    const dx=p.x-carrier.x,dz=p.z-carrier.z
    const x=dx*c+dz*s,y=dx*s-dz*c,a=p.heading-carrier.heading
    dab(x,y,a,2.38,10,.89)
    dab(x,y,a,6.53,3.54,.88)
    dab(x-Math.sin(a)*5.5,y-Math.cos(a)*5.5,a,4.76,2.8,.72)
    // Gear centres in each model's frame. Leave the live catapult
    // unpainted so the player's moving aircraft never leaves a ghost.
    const mako=p.kind==='mako',track=mako?1.49:1.39,aft=mako?1.13:1.91,nose=mako?3.4:4.4
    const ca=Math.cos(a),sa=Math.sin(a)
    for(const side of [-track,track])dab(x+ca*side-sa*aft,y-sa*side-ca*aft,a,.56,.67,.99,3)
    dab(x+sa*nose,y+ca*nose,a,.49,.59,.98,3)
  }
  dab(25,-5,0,10.6,22,.95)
  for(const [x,y] of perimeter)dab(x,y,0,7.36,5.97,.91,1)
  for(let i=0;i<10;i++)for(const x of [9.4,-10.2])dab(x,56.4+i*10.56,0,2.84,4.84,.93,2)
  const tex=new T.DataTexture(data,w,h)
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.generateMipmaps=true
  tex.needsUpdate=true
  tex.name='87 • aircraft shadows and lamp spill'
  return tex
}

/** Detail in ship metres, registered to the panel seams, staggered tie-down
 * sockets and twin launch slots in the original paint master. Fade before
 * a socket spans only a few pixels. The stock mip chain takes over in flight. */
function nonSkid(grit:T.Texture,weather:T.Texture,albedo:T.Node<'vec3'>,mip:T.Node<'vec3'>,deck:T.Node<'float'>){
  grit.wrapS=grit.wrapT=T.RepeatWrapping
  grit.anisotropy=8
  const q=vec2(positionLocal.x,positionLocal.z.negate())
  const span=fwidth(q).length()
  const fine=smoothstep(.011,.064,span).oneMinus()
  const near=smoothstep(.063,.26,span).oneMinus()
  const chips=texture(grit,q.mul(vec2(.2734,.2676)).add(vec2(.27,.44)))
  const wear=texture(weather,q.mul(vec2(.174,.057))).b
  const damp=smoothstep(.36,.68,wear).oneMinus()
  const enamel=smoothstep(.143,.329,albedo.r)
  const panel=vec2(1.12,9.76)
  const edge=fract(q.add(vec2(0,165)).div(panel).add(.5)).sub(.5).abs().mul(panel)
  const joint=smoothstep(.003,.016,edge.x.min(edge.y)).oneMinus()

  const row=q.y.div(1.524).add(.5).floor(),shift=fract(row.mul(.5))
  const delta=vec2(fract(q.x.div(3.048).sub(shift).add(.5)).sub(.5).mul(3.048),q.y.sub(row.mul(1.524)))
  const centre=q.sub(delta)
  const spread=centre.x.add(.4).abs().sub(9.8).abs()
  const clear=centre.y.lessThan(35).or(centre.y.greaterThan(40.3)
    .select(spread.greaterThan(.86),spread.greaterThan(7.2)))
  // Fold the five spokes into three axes. Distance to the closest spoke
  // avoids a trigonometric polar seam through the middle of the socket.
  const y=delta.y.abs(),x=delta.x,radius=delta.length()
  const nearest=x.max(x.mul(.309017).add(y.mul(.951057))).max(x.mul(-.809017).add(y.mul(.587785)))
  const spoke=smoothstep(.005,.011,radius.mul(radius).sub(nearest.mul(nearest)).max(0).sqrt()).oneMinus()
  const socket=smoothstep(.108,.119,radius).oneMinus().mul(clear.select(1,0))
  const dish=smoothstep(.081,.095,radius).oneMinus().mul(spoke.oneMinus()).mul(socket)
  const steel=socket.sub(dish).mul(fine)
  // Existing forged beams sit 23 mm above the deck. The film's close
  // rail has eleven bolt heads on each side per five-metre section.
  const rail=q.x.add(.4).abs().sub(9.8).abs()
  const track=positionLocal.y.sub(20.023).abs().lessThan(.012)
    .and(rail.lessThan(.297)).and(q.y.sub(103.902).abs().lessThan(47.502)).select(fine,0)
  const bolt=vec2(rail.sub(.208),fract(q.y.sub(56.402).mul(2.2)).sub(.5).div(2.2)).length()
  const head=smoothstep(.012,.017,bolt).oneMinus()
  const seat=smoothstep(.018,.025,bolt).oneMinus()
  const polish=head.mul(.312).sub(seat.mul(.85)).add(chips.r.sub(.5).mul(.7)).mul(track)
  const detail=chips.r.sub(.5).mul(1.28).add(wear.sub(.5).mul(.455)).mul(near)
  // Keep the painted edges readable at walking height. Limit the
  // sharpening against the next mip to protect dark rubber streaks.
  const contrast=albedo.sub(mip).clamp(-.064,.122)
  const ink=albedo.add(contrast.mul(fine)).max(albedo.mul(.67))
  const paint=mix(ink.mul(joint.mul(fine).mul(.41).oneMinus()),vec3(.195,.206,.212),steel.mul(.84))
    .mul(dish.mul(fine).mul(.89).oneMinus()).mul(detail.add(1))

  // Recover the world slope from screen-space gradients. This also keeps
  // the relief aligned on the moving lift and during steep banked flybys.
  const height=chips.g.mul(.0018).add(enamel.mul(.0011)).sub(joint.mul(.0024))
    .add(socket.mul(.0028)).sub(dish.mul(.009))
  const du=dFdx(positionWorld.xz),dv=dFdy(positionWorld.xz)
  const det=du.x.mul(dv.y).sub(du.y.mul(dv.x))
  const dx=dFdx(height),dy=dFdy(height)
  const slope=vec2(dx.mul(dv.y).sub(dy.mul(du.y)),dy.mul(du.x).sub(dx.mul(dv.x)))
    .mul(sign(det)).div(det.abs().max(.000001)).clamp(-.24,.24).mul(fine).mul(deck)
  const normal=normalView.sub(cameraViewMatrix.mul(vec4(slope.x,0,slope.y,0)).xyz).normalize()
  const rough=chips.b.sub(.49).mul(.86).add(wear.sub(.5).mul(.36)).sub(steel.mul(.25))
    .sub(enamel.mul(.065)).mul(near)
  const water=damp.mul(.47).add(.099).mul(wetness).mul(near).mul(deck)
  return {paint,normal,rough,steel,water,polish}
}

function hullPaint(deck:T.Texture,grit:T.Texture,weather:T.Texture,field:T.Texture,deflector:T.Node<'float'>){
  deck.colorSpace=T.SRGBColorSpace
  deck.anisotropy=8
  const paint=new T.MeshStandardNodeMaterial({side:T.DoubleSide})
  paint.name='Salt streaks / flight deck'
  const p=positionLocal
  // Cut the moving platform out of the baked deck. The platform itself
  // shares this shader and UV projection, with its local Y at zero.
  paint.maskNode=p.x.sub(27).abs().greaterThan(7.17).or(p.z.add(25).abs().greaterThan(12.23))
    .or(p.y.lessThan(11.34)).or(p.y.greaterThan(20.64))
  // Fold the six existing blast panels into their recess during taxi.
  // The aft linkage retracts beneath the non-skid surface.
  const hinge=p.z.add(40),rise=p.y.sub(20.07)
  const panels=p.x.sub(9.4).abs().lessThan(6.77).and(hinge.greaterThan(-.26))
    .and(hinge.lessThan(4.66)).and(rise.greaterThan(-.031)).and(rise.lessThan(4.28))
  const a=deflector.mul(57*Math.PI/180),ca=a.cos(),sa=a.sin()
  paint.positionNode=panels.select(vec3(p.x,rise.mul(ca).sub(hinge.mul(sa)).add(20.07),
    hinge.mul(ca).add(rise.mul(sa)).sub(40)),p)
  const rgb=attribute('shipPigment','vec3'),coat=attribute('shipFinish','vec4')
  const at=vec2(p.x.add(57).div(104),p.z.div(-340).add(.5))
  const plan=texture(field,at)
  const s=Math.sin(carrier.heading),c=Math.cos(carrier.heading)
  const sun=vec2(sunDirection.x.mul(c).add(sunDirection.z.mul(s)),
    sunDirection.x.mul(s).sub(sunDirection.z.mul(c)))
  const displaced=at.add(sun.mul(vec2(1.63/104,1.63/340)).div(sunDirection.y.max(.239)))
  const shadow=texture(field,displaced).r.mul(smoothstep(.03,.27,sunDirection.y))
  const ink=texture(deck,at)
  const surface=nonSkid(grit,weather,ink.rgb,ink.level(float(1)).rgb,coat.w)
  const contact=plan.a.mul(.78).oneMinus()
  const pattern=surface.paint.mul(float(1).sub(plan.r.mul(.49)).sub(shadow.mul(.39))).mul(contact)
  const streak=texture(weather,vec2(p.z.sub(p.x.mul(.81)).div(19),p.y.div(55))).b
  const grime=mix(streak.mul(.19).add(.887),float(1),coat.w).add(surface.polish)
  const coated=rgb.mul(rgb).mul(mix(vec3(1),pattern,coat.w))
  const wet=wetness.mul(coat.w.mul(.46).add(.09))
  paint.colorNode=coated.mul(grime).mul(wet.mul(.49).oneMinus())
  paint.normalNode=surface.normal
  const rough=coat.x.add(mix(streak.sub(.5).mul(.124),surface.rough,coat.w))
  paint.roughnessNode=rough.mul(wet.oneMinus()).sub(surface.water.mul(.132)).clamp(.12,1)
  paint.metalnessNode=coat.y.add(surface.steel.mul(.46).mul(coat.w))
  paint.mrtNode=mrt({velocity:vec4(velocity.xy,surface.water.mul(contact),1)})
  const pool=plan.g.mul(vec3(.156,.075,.025)).add(plan.b.mul(vec3(.05,.103,.162)))
  const bridge=smoothstep(.153,.174,coat.x).oneMinus().mul(smoothstep(12,16,p.y))
    .mul(smoothstep(19,20,p.y).oneMinus().add(smoothstep(24,28,p.y)))
  const watch=vec3(.439,.247,.118).mul(streak.mul(.81).add(.29)).mul(bridge)
  paint.emissiveNode=coated.mul(coat.z).mul(twilight.mul(11.13).add(.277))
    .add(pool.mul(coat.w).mul(contact).add(watch).mul(twilight))
  return paint
}

/** Ribbon width changes along the actual waterline. The dark contact
 * under the overhanging deck, bow wave, broken shoulders and prop wash
 * share an animated field and one translucent draw for all three ships. */
function wakes(swell:T.Texture,clock:T.Node<'float'>,wind:T.Node<'float'>){
  const xyz:number[]=[],coords:number[]=[],ink:number[]=[],indices:number[]=[]
  function ribbon(root:ShipMark,stations:number[][],side:number,intensity:number,glow=0){
    for(let i=0;i<stations.length;i++){
      const [y,center,width,gain]=stations[i]
      for(let j=0;j<2;j++){
        const x=side*center+(j*2-1)*width
        const q=shipMark(root,x,y,.109)
        const k=xyz.length/3
        xyz.push(q.x,q.y,q.z)
        coords.push(2*j-1,y*.014)
        ink.push(gain,intensity,glow)
        if(i&&j)indices.push(k-3,k-2,k-1,k-2,k,k-1)
      }
    }
  }
  for(const {root,beam,stem:a,stern:b} of formation){
    const w=beam*.5
    ribbon(root,[[a,0,.2,0],[a*.66,0,w*1.6,.68],[0,0,w*1.89,.9],
      [-b*.77,0,w*1.72,.79],[-b-13,0,w*.9,0]],1,-1)
    for(const s of [-1,1]){
      ribbon(root,[[a+2,0,.41,0],[a-2,w*.11,w*.18,.88],[a*.91,w*.356,w*.28,1],
        [a*.75,w*.764,w*.34,.93],[a*.42,w*1.11,w*.41,.71],[0,w*1.23,w*.51,.42],
        [-b*.75,w*1.18,w*.49,.46],[-b,w*.914,w*.44,.65],[-b-63,w*1.44,w*.85,0]],s,1,root===carrier?1:.27)
      ribbon(root,[[a-1,0,.42,0],[a*.78,w*.88,w*.19,.68],[a*.48,w*1.65,w*.31,.61],
        [0,w*2.7,w*.48,.29],[-b*.73,w*4.1,w*.89,0]],s,.61)
    }
    ribbon(root,[[-b+9,0,w*.64,0],[-b,0,w*.98,1],[-b-12,0,w*1.18,.74],
      [-b-52,0,w*1.75,.43],[-b-98,0,w*2.21,.23],[-b-178,0,w*2.93,0]],1,1)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
  geometry.setAttribute('wash',new T.Float32BufferAttribute(ink,3))
  geometry.setIndex(indices)
  const m=new T.MeshBasicNodeMaterial({transparent:true,side:T.DoubleSide,depthWrite:false,forceSinglePass:true,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
  const wash=attribute('wash','vec3')
  const flow=vec2(uv().x,uv().y.sub(clock.mul(.081)))
  const broken=texture(swell,positionLocal.xz.mul(.051).add(flow.mul(.297)))
  const foam=texture(swell,positionLocal.zx.mul(.117).sub(flow.mul(.612)))
  const packet=texture(swell,positionLocal.xz.mul(.0121).add(flow.mul(.048)))
  const crest=broken.b.mul(.71).add(foam.a.mul(.45)).add(foam.b.mul(.47)).add(packet.b.sub(.5).mul(.53))
  const light=smoothstep(.398,1.14,crest).mul(wash.y.max(0))
  const cross=uv().x.add(broken.r.sub(.5).mul(.44)).add(packet.r.sub(.5).mul(.85))
  const edge=smoothstep(.06,.96,cross.abs()).oneMinus().mul(smoothstep(.66,1,uv().x.abs()).oneMinus())
  const brightness=light.mul(wind.mul(.18).add(.87))
  m.opacityNode=edge.mul(wash.x).mul(brightness.mul(.82).add(.394)).min(.95)
  const reflection=vec3(.247,.124,.037).mul(smoothstep(.54,.91,foam.b)).mul(wash.z).mul(twilight)
  m.colorNode=mix(vec3(.008,.025,.04),vec3(.87,.971,1),brightness).mul(lakeLight).add(reflection)
  m.positionNode=worldLocked(positionLocal)
  const mesh=new T.Mesh(geometry,m)
  mesh.name='Baltic • foam / wash'
  return mesh
}

/** Navigation lenses, gallery lamps, runway and mast flashers. The
 * optical diameter grows with distance so a bright filament can survive
 * a sub-pixel projection, without adding scene lights or per-lamp draws. */
function runningLights(clock:T.Node<'float'>,energy:T.Node<'float'>,horizon:T.Node<'float'>){
  const xyz:number[]=[],coords:number[]=[],colours:number[]=[],indices:number[]=[],blink:number[]=[]
  const warm=[1,.526,.195],red=[1,.021,.005],green=[.012,1,.43],cool=[.381,.694,1]
  function lens(p:ShipMark,col:number[],radius:number,pulse=0){
    const k=xyz.length/3
    for(let b=-1;b<=1;b+=2)for(let a=-1;a<=1;a+=2){
      xyz.push(p.x,p.y,p.z)
      coords.push(a,b)
      colours.push(...col,radius)
      blink.push(pulse)
    }
    indices.push(k,k+1,k+2,k+1,k+3,k+2)
  }
  for(const [x,y] of perimeter)lens(shipMark(carrier,x,y,20.041),warm,1)
  for(let j=0;j<=6;j++){
    lens(shipMark(carrier,j*4-12,168.86,20.044),green,.85)
    lens(shipMark(carrier,j*5-15,-163.86,20.044),red,.81)
  }
  for(let i=0;i<10;i++)for(const x of [9.4,-10.2])
    lens(shipMark(carrier,x,56.4+i*10.56,20.052),cool,.72)
  lens(shipMark(carrier,25,-7,63.4),red,1.81,1)
  lens(shipMark(carrier,32,-5,37),green,1.31)
  for(const [ship,mast,span,deck] of [[destroyer,38.3,9.9,6.9],[frigate,37.5,9.4,6.2]] as const){
    lens(shipMark(ship,0,10,mast),red,1.57,ship===destroyer?2:3)
    lens(shipMark(ship,span,17,deck+8),green,1.26)
    lens(shipMark(ship,-span,17,deck+8),red,1.26)
    for(const s of [-1,1])for(let i=0;i<4;i++)
      lens(shipMark(ship,s*span*.87,-38-i*7.1,deck+.11),cool,.86)
  }
  const geom=new T.BufferGeometry()
  geom.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geom.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
  geom.setAttribute('bulb',new T.Float32BufferAttribute(colours,4))
  geom.setAttribute('signal',new T.Float32BufferAttribute(blink,1))
  geom.setIndex(indices)
  const m=new T.MeshBasicNodeMaterial({transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    side:T.DoubleSide,forceSinglePass:true,fog:false})
  const bulb=attribute('bulb','vec4'),signal=attribute('signal','float')
  const eye=cameraPosition.sub(positionLocal),distance=eye.length()
  const size=distance.mul(.0035).add(smoothstep(2,32,distance).mul(.579)).add(.201).mul(bulb.w)
  const offset=cameraWorldMatrix.mul(vec4(uv().mul(size),0,0)).xyz
  m.positionNode=worldLocked(positionLocal.add(offset).add(eye.normalize().mul(.018)))
  m.mrtNode=mrt({normal:vec4(0),velocity:vec4(0)})
  const radius=uv().dot(uv())
  const glow=smoothstep(.15,.98,radius).oneMinus().div(radius.mul(15).add(1))
  const bulbCore=smoothstep(0,.098,radius).oneMinus().mul(2.64)
  const pulse=sin(clock.mul(3.43).add(signal.mul(2.2)))
  const flash=mix(float(1),smoothstep(.72,.989,pulse).mul(1.74).add(.205),signal.min(1))
  const visibility=smoothstep(horizon.mul(.41),horizon,distance).oneMinus()
  m.colorNode=bulb.rgb.mul(energy).mul(flash).mul(glow.add(bulbCore)).mul(visibility)
  const mesh=new T.Mesh(geom,m)
  mesh.name='87 • deck perimeter and escort lights'
  mesh.renderOrder=3
  return mesh
}

type Hulls=Awaited<ReturnType<typeof readHulls>>
async function loadShips(){
  return readHulls(await binary(base+(compressedSite?'hulls.bin.gz':'hulls.bin')))
}

/** The film only shows the closed elevator. Line the exposed well with
 * recessed steel panels, guide rails and working lamps. One draw call
 * close to the ship, with the same paint shader as the deck. */
function liftWell(){
  const parts:T.BoxGeometry[]=[]
  function part(x:number,forward:number,y:number,w:number,l:number,h:number,tint:number[],lamp=0){
    const box=new T.BoxGeometry(w,h,l).translate(x,y,-forward)
    const n=box.attributes.position.count
    const dye=new Float32Array(n*3),coat=new Float32Array(n*4)
    for(let i=0;i<n;i++){
      const ao=clamp(.64+box.attributes.position.getY(i)*.041,.51,1)
      dye.set([tint[0]*ao,tint[1]*ao,tint[2]*ao],3*i)
      coat.set([.55,.29,lamp,0],4*i)
    }
    box.setAttribute('shipPigment',new T.BufferAttribute(dye,3))
    box.setAttribute('shipFinish',new T.BufferAttribute(coat,4))
    parts.push(box)
  }
  const steel=[.235,.262,.292],guide=[.34,.38,.42],light=[1,.72,.34]
  part(27,25,-.4,14.61,24.8,.72,[.062,.07,.08])
  part(19.68,25,4.52,.23,24.88,9.26,steel)
  for(const z of [12.6,37.4])part(27,z,4.52,14.66,.25,9.26,steel)
  for(let i=0;i<8;i++){
    const z=14.24+3.1*i
    part(19.84,z,4.63,.18,.22,9.1,guide)
    part(19.9,z,8.05,.16,1.39,.12,light,2.4)
  }
  for(const z of [12.82,37.18]){
    for(const x of [20.4,24.8,29.2,33.6])part(x,z,4.53,.28,.24,9.1,guide)
    for(const y of [2.4,6.43,8.81])part(27,z,y,14.39,.14,.12,guide)
  }
  return mergeGeometries(parts)
}

/** No scene or network cost until the player approaches the north coast.
 * The deck remains fixed to the aircraft's launch reference even in high
 * seas. Only the water and light fields move relative to those marks. */
export class Flotilla {
  private readonly group=new T.Group()
  private readonly ships:T.Mesh[]=[]
  private readonly lod=[2,2,2]
  private readonly clock=uniform(0)
  private readonly wind=uniform(0)
  private readonly energy=uniform(0)
  private readonly horizon=uniform(1230)
  private readonly deflector=uniform(0)
  private pending?:Promise<void>
  private models?:Hulls
  private lift?:T.Mesh<T.BoxGeometry,T.MeshStandardNodeMaterial>
  private well?:T.Mesh
  private deck?:T.Texture
  private grit?:T.Texture
  private field?:T.Texture
  private paint?:T.MeshStandardNodeMaterial
  private wake?:ReturnType<typeof wakes>
  private lenses?:ReturnType<typeof runningLights>
  private crew?:DeckWatch
  private crewLoad?:Promise<void>
  private crewRetry=0
  private retry=0
  private disposed=false
  constructor(private readonly scene:T.Scene){
    this.group.name='Baltic squadron'
    this.group.visible=false
  }
  get ready(){return !!this.models&&!this.disposed}
  hide(){this.group.visible=false}
  load(){
    if(this.disposed)return Promise.resolve()
    return this.pending??=this.build().catch(error=>{
      this.pending=undefined
      this.retry=performance.now()+15000
      throw error
    })
  }
  /** Optional for an immediate carrier deployment. Normal drives load
   * only the offshore hulls until the camera actually reaches the ship. */
  async prepareDeck(){
    await this.load()
    if(!this.models||this.disposed)return
    const source=this.models[0][0]
    return this.crewLoad??=import('./watch').then(({DeckWatch})=>DeckWatch.load(source)).then(crew=>{
      if(this.disposed){crew.dispose();return}
      this.crew=crew
      this.group.add(crew.group)
    }).catch(error=>{
      this.crewLoad=undefined
      this.crewRetry=performance.now()+15000
      console.warn('Using distant deck figures',error)
    })
  }
  private async build(){
    const loader=new T.TextureLoader()
    // Close-up grain is optional. Losing just this request must never
    // hide a runway that a player can still land on.
    const grip=loader.loadAsync(base+'grit.webp').catch(()=>{
      const neutral=new T.DataTexture(new Uint8Array([128,128,125,255]),1,1)
      neutral.needsUpdate=true
      return neutral
    })
    const [models,deck,grit,weather,swell]=await Promise.all([
      loadShips(),loader.loadAsync(base+'deck.webp'),grip,map('weather'),map('swell',8)
    ])
    if(this.disposed){
      for(const hull of models)for(const level of hull)level.dispose()
      deck.dispose()
      grit.dispose()
      return
    }
    this.models=models
    this.deck=deck
    this.grit=grit
    const paint=this.paint=hullPaint(deck,grit,weather,this.field=apron(models[0][0]),this.deflector)
    for(const [i,{root,name}] of formation.entries()){
      const mesh=new T.Mesh(models[i][this.lod[i]],paint)
      mesh.name='Baltic • '+name
      mesh.receiveShadow=i===0
      mesh.position.set(root.x,root.y,root.z)
      mesh.rotation.y=-root.heading
      mesh.updateMatrix()
      mesh.matrixAutoUpdate=false
      this.ships.push(mesh)
      this.group.add(mesh)
    }
    const slab=new T.BoxGeometry(14.36,.74,24.49).translate(27,-.37,-25)
    const n=slab.attributes.position.count
    const dye=new Float32Array(n*3),coat=new Float32Array(n*4)
    for(let i=0;i<n;i++){
      const above=slab.attributes.normal.getY(i)>.75
      dye.fill(above?1:.35,3*i,3*i+3)
      coat.set([.68,.113,0,above?1:0],4*i)
    }
    slab.setAttribute('shipPigment',new T.BufferAttribute(dye,3))
    slab.setAttribute('shipFinish',new T.BufferAttribute(coat,4))
    this.lift=new T.Mesh(slab,paint)
    this.lift.name='87 • aircraft elevator'
    this.lift.receiveShadow=true
    this.lift.position.set(carrier.x,20,carrier.z)
    this.lift.rotation.y=-carrier.heading
    this.well=new T.Mesh(liftWell(),paint)
    this.well.name='87 • lift guides and well'
    this.well.position.set(carrier.x,10.36,carrier.z)
    this.well.rotation.y=-carrier.heading
    this.group.add(this.lift,this.well)
    this.wake=wakes(swell,this.clock,this.wind)
    this.lenses=runningLights(this.clock,this.energy,this.horizon)
    this.group.add(this.wake,this.lenses)
    this.scene.add(this.group)
  }
  update(camera:T.Camera,frame:Frame,range=1,visibility=1230*range,lift=20,fold=0){
    if(this.disposed)return false
    const p=camera.position
    const d2=distSq(p,carrier)
    if(!this.models){
      if(!this.pending&&d2<2700**2&&performance.now()>=this.retry)
        this.load().catch(error=>console.warn('Baltic squadron unavailable',error))
      return false
    }
    const scale=clamp(range,.48,1.37),reach=Math.min(2500,visibility+620)
    this.group.visible=d2<reach*reach
    if(!this.group.visible)return false
    this.clock.value=frame.time
    this.wind.value=frame.wind
    this.horizon.value=visibility
    this.energy.value=frame.night*(1-frame.mist*.85)*clamp((reach-Math.sqrt(d2))/670,0,1)
    this.lenses!.visible=this.energy.value>.003
    this.wake!.visible=d2<(visibility+339)**2
    for(const [i,{root,length}] of formation.entries()){
      const metres=Math.hypot(p.x-root.x,p.y,p.z-root.z)
      this.ships[i].visible=metres<visibility+length*.6
      const d=metres/scale
      const near=length*1.77,far=length*4.15
      const prev=this.lod[i]
      const next=d<near*(prev===0?1.09:.94)?0:d<far*(prev===2?.94:1.09)?1:2
      if(next!==prev){
        this.ships[i].geometry=this.models[i][next]
        this.lod[i]=next
      }
    }
    const approach=d2+(p.y-20)**2
    if(approach<475**2&&!this.crewLoad&&performance.now()>=this.crewRetry)void this.prepareDeck()
    if(this.crew){
      const close=this.lod[0]===0&&approach<(this.crew.group.visible?205:184)**2
      this.crew.update(camera,frame.time,close,1-fold)
      this.ships[0].geometry=close?this.crew.hull:this.models[0][this.lod[0]]
    }
    this.lift!.visible=this.ships[0].visible
    this.lift!.position.y=lift
    this.well!.visible=this.ships[0].visible&&d2<585**2
    this.deflector.value=fold
    return this.ships[0].visible
  }
  dispose(){
    if(this.disposed)return
    this.disposed=true
    this.group.removeFromParent()
    this.group.clear()
    this.ships.length=0
    this.crew?.dispose()
    for(const hull of this.models??[])for(const level of hull)level.dispose()
    this.models=undefined
    this.deck?.dispose()
    this.grit?.dispose()
    this.field?.dispose()
    this.lift?.geometry.dispose()
    this.well?.geometry.dispose()
    this.paint?.dispose()
    for(const effect of [this.wake,this.lenses]){
      effect?.geometry.dispose()
      effect?.material.dispose()
    }
  }
}
