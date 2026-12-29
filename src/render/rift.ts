import * as T from 'three/webgpu'
import {cos,exp,float,mix,sin,smoothstep,texture,uniform,uv,vec2,vec3} from 'three/tsl'
import type {Squad} from './hangar'
import type {Airspace} from '../race/airspace'
import {random} from '../math'

/** Tileable star-dust field, sampled on two counter-rotating surfaces
 * within the aperture. The crown and orbiting blades are solid meshes. */
function stellar(){
  const n=256,rand=random(932),d=new Uint8Array(n*n*4)
  const a=Float32Array.from({length:n*n},rand)
  function noise(x:number,y:number,step:number){
    const ix=(x/step)|0,iy=(y/step)|0
    const u=x/step-ix,v=y/step-iy
    const fx=u*u*(3-2*u),fy=v*v*(3-2*v)
    const b=(i:number,j:number)=>a[(i%(n/step))+(j%(n/step))*n]
    return (b(ix,iy)*(1-fx)+b(ix+1,iy)*fx)*(1-fy)+(b(ix,iy+1)*(1-fx)+b(ix+1,iy+1)*fx)*fy
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=(x+n*y)*4
    d[i]=255*(.49*noise(x,y,32)+.28*noise(x,y,16)+.14*noise(x,y,8)+.09*noise(x,y,4))
    d[i+1]=255*(.37*noise(x,y,8)+.34*noise(x,y,4)+.2*noise(x,y,2)+.09*a[i/4])
    d[i+2]=rand()>.992?244:0;d[i+3]=255
  }
  const map=new T.DataTexture(d,n,n)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true
  map.needsUpdate=true
  return map
}
export class Rift{
  readonly group=new T.Group()
  private readonly shells:{m:T.Mesh,speed:number}[]=[]
  private readonly clock=uniform(0)
  private readonly pulse=uniform(0)
  constructor(squad:Squad){
    this.group.name='Inversion • Eclipse'
    for(const [name,{geo,rate}] of squad.frames){
      if(!name.startsWith('eclipse'))continue
      const m=new T.Mesh(geo,squad.material)
      m.name='Orrery • '+name
      this.group.add(m);this.shells.push({m,speed:-rate})
    }
    const map=stellar(),mat=new T.MeshBasicNodeMaterial({side:T.DoubleSide})
    mat.name='Inversion • event horizon'
    // Counter-rotation and radial compression, with a bright accretion
    // ring. No screen texture, full depth and spatial occlusion by ridges.
    const v=uv().sub(.5).mul(2),r=v.length(),t=this.clock
    const a=t.mul(.491).add(r.mul(3.21)).sub(this.pulse.mul(.72))
    const b=t.mul(-.326).sub(r.mul(4.65))
    const q=vec2(v.x.mul(cos(a)).sub(v.y.mul(sin(a))),v.x.mul(sin(a)).add(v.y.mul(cos(a))))
    const h=vec2(v.x.mul(cos(b)).sub(v.y.mul(sin(b))),v.x.mul(sin(b)).add(v.y.mul(cos(b))))
    const n=texture(map,q.mul(.76).add(t.mul(.038)))
    const veils=texture(map,h.mul(.352).div(r.add(.096)).add(.37))
    const energy=n.r.mul(.56).add(veils.g.mul(.44))
    const depth=energy.pow(3.22).mul(1.37)
    const rim=r.add(energy.sub(.53).mul(.17)).sub(.744)
    const arc=exp(rim.abs().mul(-35)).mul(3.14).add(exp(rim.abs().mul(-7)).mul(.78))
    const flash=this.pulse.mul(1.29).add(.89)
    const voidColor=vec3(.002,.003,.018)
    const fog=mix(vec3(.016,.03,.22),vec3(.54,.075,1.66),smoothstep(.2,.82,n.g))
      .mul(depth).add(veils.b.mul(1.85))
    const lens=mix(vec3(.26,.64,2.1),vec3(.94,.29,1.5),float(.5).add(v.x.mul(.5)))
      .mul(arc).mul(flash)
    mat.colorNode=voidColor.add(fog).add(lens)
      .add(vec3(.07,.51,.89).mul(this.pulse).mul(r.oneMinus().max(0).pow(1.2)))
    const horizon=new T.Mesh(new T.CircleGeometry(239,96),mat)
    horizon.name='Breach';horizon.position.z=2
    this.group.add(horizon)
  }
  update(air:Airspace){
    const g=air.gate
    this.group.visible=air.mode===2&&g.radius>.002
    if(!this.group.visible)return
    this.group.position.set(g.x,g.y,g.z)
    this.group.rotation.set(-g.tilt,-g.heading,.061*Math.sin(air.time*.16),'YXZ')
    this.group.scale.setScalar(.141*g.radius)
    for(const {m,speed} of this.shells)m.rotation.z=air.time*speed
    this.clock.value=air.time;this.pulse.value=g.pulse
  }
}
