import {BufferAttribute,type BufferGeometry} from 'three/webgpu'
import type {VehicleSpec} from './vehicles'

/** The two long-travel frames in tools/offroad-cars/coach.py have the
 * same ball joints and damper seats. Keep the welded frame still and
 * let the existing wheel poses drive the outboard ends of each link.
 * Bind once on decode, before any driver takes a copy for the wipers. */
export function wishbones(geometry:BufferGeometry,keys:string[],spec:VehicleSpec){
  const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal')
  const slots=geometry.getAttribute('uv1').array
  const weights=new Uint8Array(4*p.count)
  const shafts:number[]=[]
  const r=spec.radius,half=spec.wheelbase*.5
  const dampers:number[]=[],outer:number[]=[]
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i)),y=p.getY(i)-r,z=half-Math.abs(p.getZ(i))
    if(x<.435||x>.719||y<-.1||y>.401||Math.abs(z)>.16)continue
    const key=keys[(slots[i*2]>>13)+(slots[i*2+1]>>13)*8]
    const corner=(p.getX(i)>0?1:0)+(p.getZ(i)>0?2:0)
    if(key==='graphite'&&Math.abs(x-.718)<.0002&&Math.abs(y*y+z*z-.0025)<.00002){
      shafts.push(i)
    }else if((key==='black'&&x>.64&&Math.abs(z)<.06&&Math.abs(y)<.092&&Math.abs(y)>.065)||
             (key==='steel'&&x>.67&&x<.691&&Math.abs(z)<.02&&Math.abs(y)<.076)){
      weights[4*i+corner]=255
      outer.push(i)
    }else if(y>-.03&&Math.hypot(x-.626+y/3,z-.083-y*.044)<.06&&
      (key==='steel'||key==='black'||key==='chrome'||key==='accent'||key==='red')){
      // Project onto the inclined damper from the lower seat to the
      // upper seat, keeping both steel collars rigid and the coil live.
      const d=(.631-x)*.316+(y+.015)*.948+(z-.082)*.042
      dampers.push(i)
      const ratio=corner<2?.489:.77
      weights[4*i+corner]=Math.round(255*ratio*Math.max(0,Math.min(1,(.389-d)/.32)))
    }
  }
  // A re-authored frame keeps its static suspension until surveyed.
  // Check only these components, independent of trim and wiper order.
  if(shafts.length!==64||outer.length!==368||dampers.length!==2206)return
  const first=shafts[0],index=geometry.index!.array,begin=index.indexOf(first)
  if(begin<0||begin%3||begin+192>index.length||shafts[63]!==first+63)return
  for(let j=begin;j<begin+192;j++)if(index[j]<first||index[j]>=first+64)return
  // Move the damper seats inboard to clear the tread at full lock.
  for(const i of outer)p.setX(i,p.getX(i)+Math.sign(p.getX(i))*(spec.body==='pickup'?.046:.016))
  for(const i of dampers){
    const x=p.getX(i),z=p.getZ(i)
    p.setX(i,x-Math.sign(x)*(z<0?.162:.043))
    p.setZ(i,z+Math.sign(z)*(z<0?.082:.036))
  }
  // Repurpose two 16-sided tubes as four 8-sided half-shafts hinged
  // at the differential. Preserve index count and every blade address.
  for(let k=0;k<4;k++){
    const [x,y,z]=spec.wheels[k],sign=Math.sign(x)
    for(let j=0;j<8;j++){
      const u=Math.cos(j*Math.PI/4),v=Math.sin(j*Math.PI/4)*sign
      const a=first+k*16+2*j,b=a+(j===7?-14:2)
      p.setXYZ(a,sign*.15,y+.041*u,z+.041*v)
      p.setXYZ(a+1,x,y+.041*u,z+.041*v)
      n.setXYZ(a,0,u,v);n.setXYZ(a+1,0,u,v)
      weights[4*(a+1)+k]=255
      index.set([a,b,a+1,b,b+1,a+1],begin+48*k+6*j)
    }
  }
  geometry.setAttribute('stroke',new BufferAttribute(weights,4,true))
}

/** Bring the centre of the original black wheel backs forward into a
 * steel drum. The inner shoulder surrounds the axle even at full lock. */
export function brakeDrum(geometry:BufferGeometry,keys:string[],r:number){
  const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal')
  const slots=geometry.getAttribute('uv1').array,uv=geometry.getAttribute('uv')
  const steel=keys.indexOf('steel')
  if(steel<0)return
  const rings:number[]=[],colour=geometry.getAttribute('color')
  for(let i=0;i<p.count;i++){
    if(keys[(slots[2*i]>>13)+(slots[2*i+1]>>13)*8]==='graphite')rings.push(i)
  }
  // Use one atlas cell throughout so the sides never interpolate
  // between unrelated swatches over the drum shoulder.
  if(rings.length!==200)return
  for(const i of rings){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),rr=Math.hypot(y,z)
    const cap=x>.15*r,edge=rr>.3*r
    if(x>0&&rr>.001){
      const scale=(cap?(edge?.284:.006):.294)*r/rr
      const axial=cap?(edge?-.71:-1):-.819
      const side=Math.sqrt(1-axial*axial)/rr
      p.setXYZ(i,cap?(edge?-.10:-.107):.026,y*scale,z*scale)
      n.setXYZ(i,axial,y*side,z*side)
    }
    const shade=cap?(edge?.74:.38):.135
    colour.setXYZ(i,shade,shade,shade)
    uv.setXY(i,(1568+64*(steel%8))/2048,(1568+64*(steel>>3))/2048)
    slots[2*i]=(steel%8)*8192+4096
    slots[2*i+1]=(steel>>3)*8192+4096
  }
}
