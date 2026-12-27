import * as T from 'three/webgpu'
import {clamp,ease,mix} from '../math'
import {STRIDE,type Island} from '../world/terrain'

function salt(x:number,z:number){
  let h=Math.imul(x,124517021)+Math.imul(z,212718873)
  h=Math.imul(h^(h>>>16),1308116119)
  return ((h^(h>>>13))>>>0)/4294967296
}
function noise(x:number,z:number){
  const u=Math.floor(x),v=Math.floor(z),a=ease(x-u),b=ease(z-v)
  return mix(mix(salt(u,v),salt(u+1,v),a),mix(salt(u,v+1),salt(u+1,v+1),a),b)
}
// Position across a joint, zero on a crack, one in the centre of a plate.
function rib(n:number){return 1-Math.abs((n-Math.floor(n))*2-1)}
const byte=(t:number)=>clamp(Math.round(t*255),0,255)

/** A single folded granite surface on the existing terrain, continuing
 * across road cuts and quarry benches. Each split follows the same tilted
 * planes in world coordinates, even as the bank turns around the lake. */
export function escarpment(island:Island,stone:T.Material){
  const group=new T.Group()
  group.name='Hammerknuden · exposed granite'
  const {elevation,cover,road,dirt}=island
  const side=128,sub=3,columns=side*sub/2+1
  const index=new Int32Array(columns*columns)
  const exposed=new Uint8Array(columns*columns)
  for(let tz=384;tz<896;tz+=side)for(let tx=1472;tx<1984;tx+=side){
    const verts:number[]=[],joints:number[]=[],tris:number[]=[]
    index.fill(-1)
    function add(i:number,j:number){
      const k=j*columns+i
      if(index[k]>=0)return index[k]
      const x=tx+i*2/sub,z=tz+j*2/sub
      const y=island.height(x,z)
      const dx=(island.height(x-1.6,z)-island.height(x+1.6,z))/3.2
      const dz=(island.height(x,z-1.6)-island.height(x,z+1.6))/3.2
      const slope=Math.sqrt(dx*dx+dz*dz)
      const slopeMask=ease((slope-.405)/.365)
      const cap=ease((island.shoulder(x,z)-2.26)/2.45)*ease((y-.16)/1.44)
      const u=x*.799+z*.601,v=z*.799-x*.601
      const large=noise(u*.047,v*.066),small=noise(u*.271,v*.231)
      const weather=noise(.092*u+.034*y,.073*v+.073*y)
      // Independent discontinuities: several steep cracks per exposed
      // block with a staggered, discontinuous subhorizontal parting.
      const offset=noise(.041*v+.05*y,.065*u)
      const fracture=noise(.195*u-.159*y,.187*v+.025*y)
      const seam=v*.122-u*.044+.041*y+.87*large+.29*small+.45*offset
      const strike=u*.083+v*.025-y*.021+.988*weather+.137*small
      const bedding=y*.178+.031*u-.043*v+.59*offset+.121*weather
      const a=rib(seam),b=rib(strike),c=rib(bedding)
      const gap=rib(u*.343+v*.022-y*.039+fracture*.33)
      const crack=Math.max((1-ease(a*2.7))*(.2+.8*weather),
        (1-ease(b*4.3))*large,(1-ease(c*3.1))*(1-weather),.51*(1-ease(gap*2.7))*offset)
      const face=salt(Math.floor(strike),Math.floor(seam)+Math.floor(bedding)*23)
      const grain=salt(i+tx,j+tz)
      const edge=cap*slopeMask
      const gouge=Math.abs(2*fracture-1)
      const sheet=(.18+face*.59+.64*large+.26*small+grain*.125-.8*crack+
        (.5-(bedding-Math.floor(bedding)))*.41+.34*gouge)*(.41+.76*ease((slope-.55)/.96))
      const depth=Math.max(.098,sheet)*edge-.365*(1-edge)
      const inv=depth/Math.sqrt(1+slope*slope)
      index[k]=verts.length/3
      exposed[index[k]]=depth>-.083?1:0
      verts.push(x+dx*inv,y+inv,z+dz*inv)
      joints.push(byte(.139+face*.289+large*.25),
        byte(.15+.537*crack+.113*(1-gouge)+.08*grain),
        byte(.09+weather*.68+.133*face),
        byte(.17+weather*.53+small*.27+.321*(1-ease((slope-.44)*1.3))))
      return index[k]
    }
    for(let b=0;b<side/2;b++)for(let a=0;a<side/2;a++){
      const n=island.cell(tx+a*2,tz+b*2)
      if(elevation[n]<-210||cover[n]===6||Math.min(road[n],dirt[n])<12)continue
      const sx=(elevation[n+1]-elevation[n-1])*.00125
      const sz=(elevation[n+STRIDE]-elevation[n-STRIDE])*.00125
      if(sx*sx+sz*sz<.12)continue
      for(let j=b*sub;j<(b+1)*sub;j++)for(let i=a*sub;i<(a+1)*sub;i++){
        const l=add(i,j),r=add(i+1,j),s=add(i,j+1),t=add(i+1,j+1)
        if(exposed[l]||exposed[r]||exposed[s]||exposed[t])tris.push(l,s,r,r,s,t)
      }
    }
    if(!tris.length)continue
    const geo=new T.BufferGeometry()
    geo.setIndex(tris)
    geo.setAttribute('position',new T.Float32BufferAttribute(verts,3))
    geo.setAttribute('joints',new T.Uint8BufferAttribute(joints,4,true))
    geo.computeVertexNormals()
    const block=new T.Mesh(geo,stone)
    block.name='Hammeren '+tx+' / '+tz
    block.castShadow=block.receiveShadow=true
    block.matrixAutoUpdate=false
    group.add(block)
  }
  return group
}
