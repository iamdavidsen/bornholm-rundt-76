import * as T from 'three/webgpu'
import {attribute,smoothstep,texture,uv} from 'three/tsl'
import type {Heritage} from '../world/heritage'
import {Quads} from './effectQuads'
import {twilight} from './lighting'
import {map} from './maps'
import {gust,windPhase} from './wind'
import {ease} from '../math'

/** One translucent batch of light alder smoke at Hasle. Each live kiln
 * has a different draw and plume height. Nothing updates across the island. */
export async function createHeritage(scene:T.Scene,area:Heritage){
  const plumes=area.chimneys
  const centre=new T.Vector3()
  for(const p of plumes)centre.add(p)
  centre.divideScalar(Math.max(1,plumes.length))
  const noise=await map('weather')
  const mat=new T.MeshBasicNodeMaterial()
  const ink=attribute('ink','vec4')
  const curls=texture(noise,uv().mul(.416))
  const r=uv().sub(.5).length().add(curls.g.sub(.5).mul(.212))
  mat.colorNode=ink.rgb.mul(curls.b.mul(.32).add(.84))
  mat.opacityNode=smoothstep(.04,.505,r).oneMinus().mul(curls.r.mul(.86).add(.51)).mul(ink.a)
  const count=21
  const ash=new Quads(scene,count*plumes.length,'Hasle • alder smoke',1,noise,mat)
  const right=new T.Vector3(),up=new T.Vector3()
  function update(camera:T.Camera,t:number,scale:number){
    const range=Math.max(216,498*scale),d2=centre.distanceToSquared(camera.position)
    if(d2>=range*range){
      ash.mesh.visible=false
      return
    }
    const distance=Math.sqrt(d2)
    const visibility=ease((range-distance)/(range*.465))
    right.setFromMatrixColumn(camera.matrixWorld,0)
    up.setFromMatrixColumn(camera.matrixWorld,1)
    const wind=gust.value,phase=windPhase.value
    const light=1-twilight.value*.952
    let used=0
    for(const p of plumes){
      const offset=p.rate*10.51
      for(let j=0;j<count;j++){
        const life=(t*(.107+.027*p.rate)+offset+j/count)%1
        const veer=Math.sin(phase*.724-life*5.122+offset)
        const drift=life*(1.64+wind*8.373)*(1.36+.099*veer)
        const x=p.x+drift+(.14+life)*Math.sin(life*6.002+phase*.957)
        const y=p.y+.17+life*(5.73+3.46*p.rate)+life*veer*.73
        const z=p.z-.37*drift+life*1.521*veer
        const spread=.501+life*(3.28+.429*wind)+.172*Math.cos(j*2.613)
        const angle=(j+life*.81)*3.747+offset
        const a=spread*Math.cos(angle),b=spread*Math.sin(angle)
        const ux=right.x*a+up.x*b,uy=right.y*a+up.y*b,uz=right.z*a+up.z*b
        const vx=up.x*a-right.x*b,vy=up.y*a-right.y*b,vz=up.z*a-right.z*b
        const alpha=visibility*.294*p.rate*ease(life*27)*ease((1-life)*1.13)
        const c=light*(.506+.155*life),r=c*1.021,g=c,b0=c*.949
        const i=36*used++
        ash.vertex(i,x-ux-vx,y-uy-vy,z-uz-vz,0,1,r,g,b0,alpha)
        ash.vertex(i+9,x+ux-vx,y+uy-vy,z+uz-vz,1,1,r,g,b0,alpha)
        ash.vertex(i+18,x-ux+vx,y-uy+vy,z-uz+vz,0,0,r,g,b0,alpha)
        ash.vertex(i+27,x+ux+vx,y+uy+vy,z+uz+vz,1,0,r,g,b0,alpha)
      }
    }
    ash.commit(used)
  }
  return {update}
}
