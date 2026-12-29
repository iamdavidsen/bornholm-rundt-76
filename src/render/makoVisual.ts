import * as T from 'three/webgpu'
import type {Squad} from './hangar'
import type {MakoFrame} from './makoFrame'
import {abs,attribute,float,mix,positionLocal,smoothstep,vec3} from 'three/tsl'

/** Screen-filtered striping follows the aircraft instead of the UV seams.
 * Reuse the film stencils, engraved panels, paint wear and canopy. */
function paintMako(source:T.MeshStandardNodeMaterial){
  const m=source.clone()
  const p=positionLocal,x=abs(p.x),region=attribute('properties76','vec4').w
  const wing=x.sub(p.z.mul(.304))
  const e=wing.fwidth().clamp(.015,.38)
  const band=(centre:number,w:number)=>smoothstep(e.negate(),e,float(w).sub(abs(wing.sub(centre))))
  const stripe=band(2.84,.55).max(band(1.98,.083))
  const white=vec3(3.88,2.95,2.13),navy=vec3(.039,.091,.164),red=vec3(3.47,.051,.035)
  const sail=mix(mix(white,navy,band(2.81,1.08)),red,stripe)
  const mask=smoothstep(.35,.38,x.sub(p.z.mul(.028)))
  const fuselage=mix(navy,red,mask)
  const body=mix(fuselage,sail,smoothstep(.95,1.05,x))
  const tips=smoothstep(4.81,4.9,x).max(smoothstep(6.76,6.81,p.z.negate()))
  const coat=mix(body,red,tips)
  const factor=smoothstep(5.5,5.99,region)
  // hangar.skin supplies a vec3 albedo ahead of material lighting.
  const albedo=source.colorNode as T.Node<'vec3'>
  m.colorNode=albedo.mul(mix(vec3(1),coat,factor))
  return m
}

export class MakoVisual {
  readonly jet:T.Mesh
  private readonly gear:T.Mesh
  constructor(data:Squad){
    const source=data.frames.get('mako1')!.geo
    this.jet=new T.Mesh(source,paintMako(data.material))
    this.jet.name='Rønne • Mako'
    this.gear=new T.Mesh(data.frames.get('makoGear')!.geo,data.material)
    this.gear.receiveShadow=this.jet.receiveShadow=true
    this.jet.add(this.gear)
    this.jet.visible=false
  }
  update(a:MakoFrame,camera:T.PerspectiveCamera,range:number){
    const f=a.aircraft[0],o=this.jet,gear=this.gear
    o.position.copy(f)
    const d=o.position.distanceToSquared(camera.position)
    o.visible=d<(range+19)**2
    o.rotation.set(f.pitch,-f.heading,-f.bank,'YXZ')
    gear.visible=f.gear>.02
    gear.scale.y=f.gear;gear.position.y=(1-f.gear)*.16
    gear.castShadow=o.castShadow=d<340**2
  }
}
