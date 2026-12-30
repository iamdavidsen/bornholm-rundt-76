import * as T from 'three/webgpu'
import {attribute,positionGeometry,positionLocal,sin,vec3} from 'three/tsl'
import {twilight} from './lighting'
import {gust,windPhase} from './wind'
import {Parts,type Scatter} from './scatter'
import {worldLocked} from './still'

// Roof anchors on opposite sides of each street. The spans are permanent
// decorations for race week, independent of route guidance and entry flags.
export const wires=[
  // Rønne street circuit and Store Torv
  [780.52,12.76,5639.87,  774.67,12.35,5661.38],
  [957.55,17.6,5722.39,  939.34,16.86,5739.07],
  [725.86,9.9,5685.07,  723.94,9.56,5709.08],
  [769.04,11.61,5681.54,  765.84,13.13,5716.03],
  [783.14,12.43,5680.79,  778.6,11.76,5710.22],
  [800.44,12.97,5679.14,  822.38,14.33,5712.88],
  [979.42,18.71,5792.2,  1008.15,18.34,5799.21],
  [1003.13,18.07,5769.51,  1019.79,18.54,5789.31],
  [1014.73,17.73,5759.5,  1032.1,18.26,5777.22],
  [1075.9,17.98,5701.4,  1084.47,17.84,5727.52],
  // Nexø harbour approach and Torvet
  [7575.79,9.67,6914.13,  7597.26,11.36,6927.55],
  [7595.09,9.1,6895.86,  7620.5,9.57,6906.73],
  [7595.79,8.78,6787.87,  7602.71,8.51,6755.45],
  [7561.7,9.01,6785.89,  7573.27,8.99,6752.89],
  [7481.85,11.91,6769.37,  7486.48,12.75,6744.05],
  // Gudhjem, Østerlars, Aakirkeby, Hasle, Allinge and Svaneke
  [4962.36,11.4,2657.97,  4961.62,12.32,2630.73],
  [4845.73,71.72,3763.41,  4819.36,72.04,3756.54],
  [4146.99,57.93,6553.95,  4124.71,58.27,6541.38],
  [855.25,10.74,3308.02,  876.19,10.19,3292.45],
  [2262.83,35.36,992.88,  2287.36,34.94,1005.06],
  [7641.84,26.19,4865.91,  7664.71,25.36,4856.66],
]

const span=28
const sag=(x:number)=>.691*((2*x/span)**2-1)

function garland(){
  const p=new Parts(),tags:number[]=[]
  const tag=(tip:number,glow:number)=>{
    while(tags.length*3<p.pos.length*2)tags.push(tip,glow)
  }
  const pitch=span/28
  for(let i=0;i<28;i++){
    const x=(i-13.5)*pitch
    const l=sag(x-pitch*.5),r=sag(x+pitch*.5),y=(l+r)*.5
    p.box(x,y,0,Math.hypot(pitch,r-l)+.003,.022,.022,0x353330,0,0,Math.atan2(r-l,pitch))
    if(i<3||i>=25)continue
    const u=x-.411,v=sag(u)
    p.pole(u,v-.063,0,.032,.124,0x393e3b,.027,6)
    tag(0,0)
    p.add(new T.IcosahedronGeometry(.065,0),u,v-.157,0,0xf5ddb7)
    tag(0,1)
    const col=i%3===2?0xeee3cc:0xc81e29
    const triangle=new T.BufferGeometry()
    const mid=x+.082
    const vertices=[mid-.27,sag(mid-.27)-.014,0,mid+.27,sag(mid+.27)-.014,0,mid,y-.184,.029,mid-.005,y-.528,.014]
    triangle.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    triangle.setIndex([0,2,1,1,2,3,3,2,0])
    triangle.computeVertexNormals()
    tag(0,0)
    p.add(triangle,0,0,0,col)
    tags.push(0,0,0,0,.251,0,1,0)
  }
  tag(0,0)
  const geometry=p.build().setAttribute('tie',new T.Float32BufferAttribute(tags,2))
  const material=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide,roughness:.736})
  const data=attribute('tie','vec2'),strength=data.x.mul(gust)
  const phase=windPhase.mul(4.079).add(positionGeometry.x.mul(1.429))
  const arc=sin(phase).mul(.108).add(sin(phase.mul(.43)).mul(.044)).mul(strength)
  const push=arc.add(strength.mul(.078))
  material.positionNode=worldLocked(positionLocal.add(vec3(arc.mul(.24),push.abs().mul(.225),push)))
  material.emissiveNode=vec3(7.31,3.54,.99).mul(data.y).mul(twilight)
  return {geometry,material,shadow:false}
}

const festoonName='Rundt • festoon'

/** Scatter controls individual reads of mesh.visible. Preserve its
 * normal culling and cover the single shared string-light material. */
export function coverFestoons(scene:T.Scene){
  const mesh=scene.getObjectByName(festoonName) as T.InstancedMesh<T.BufferGeometry,T.Material>|undefined
  if(!mesh)return
  const material=mesh.material,visible=material.visible
  material.visible=false
  return ()=>{material.visible=visible}
}

export function stringLights(scatter:Scatter){
  const model=scatter.model(festoonName,[garland()],136,21,24)
  for(const [x,y,z,u,v,w] of wires){
    const along=new T.Vector3((u-x)/span,(v-y)/span,(w-z)/span)
    const up=new T.Vector3(0,1,0)
    const across=new T.Vector3().crossVectors(along,up).normalize()
    const mat=new T.Matrix4().makeBasis(along,up,across)
    scatter.add(model,mat.setPosition((x+u)*.5,(y+v)*.5,(z+w)*.5))
  }
}
