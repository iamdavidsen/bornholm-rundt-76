import * as T from 'three/webgpu'
import {abs,cameraPosition,clamp as clip,dot,equirectUV,float,mix as blend,normalize,
  positionWorld,reflect,smoothstep,texture,uniform,vec2,vec3} from 'three/tsl'
import {escarpment} from './escarpment'
import {basins,beacon,type North} from '../world/north'
import {clamp,mix,random,TAU} from '../math'
import {makeBeacon} from './hammerfyr'
import {map} from './maps'
import {sunDirection,skyUV,lakeLight,lakeSparkle} from './lighting'
import {granite} from './granite'

/** One local colour-height map includes the real relief and tree crowns.
 * Short reflected rays through this field also see banks outside the screen.
 * No more scene passes or duplicate shadow maps are needed for inland water. */
function shoreline({island,flora}:North){
  const n=384,x0=1570,z0=482
  const pixels=new Uint8Array(n*n*4)
  const tint=new T.Color()
  const ground=[0x483e33,0x84864d,0xc1ac61,0x404628,0xd3c198,0x847971,0x9b8067,0x8a8646,0x90766c,0xa78444]
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=i+x0,z=j+z0,k=(j*n+i)*4
    const h=island.height(x,z)
    const sun=clamp(.81+.13*(island.height(x-2,z+2)-h),.37,1.1)
    tint.setHex(ground[island.cover[island.cell(x,z)]]).multiplyScalar(sun)
    pixels[k]=Math.round(255*tint.r);pixels[k+1]=Math.round(255*tint.g)
    pixels[k+2]=Math.round(255*tint.b);pixels[k+3]=clamp(Math.round(h*3),0,255)
  }
  for(const cell of flora.values()){
    if(cell.x<x0-64||cell.z<z0-64||cell.x>x0+n+64||cell.z>z0+n+64)continue
    for(const plant of cell.items){
      const x=Math.round(plant.x-x0),z=Math.round(plant.z-z0)
      const r=plant.index<7?3:1
      for(let j=z-r;j<=z+r;j++)for(let i=x-r;i<=x+r;i++){
        if(i<0||j<0||i>=n||j>=n)continue
        const angular=(i-x)**2+(j-z)**2
        if(angular>r*r)continue
        const k=(i+j*n)*4
        const h=plant.y+(plant.index<7?9.8:1.55)*plant.scale*(1-angular*.041)
        if(h*3<=pixels[k+3])continue
        const light=clamp(.88+.21*(i-x)+.12*(z-j),.45,1.5)
        pixels[k]=9*light;pixels[k+1]=16*light;pixels[k+2]=5*light;pixels[k+3]=clamp(h*3,0,255)
      }
    }
  }
  const bank=new T.DataTexture(pixels,n,n)
  bank.magFilter=bank.minFilter=T.LinearFilter
  bank.needsUpdate=true
  return {bank,x0,z0,n}
}

async function lakes(site:North){
  const {bank,x0,z0,n}=shoreline(site)
  const [noise,sky]=await Promise.all([map('weather'),map('sky',1)])
  const seconds=uniform(0)
  const world=positionWorld.xz
  const a=texture(noise,world.div(17).add(vec2(seconds.mul(.015),seconds.mul(-.005))))
  const b=texture(noise,world.div(6.6).add(vec2(seconds.mul(-.023),seconds.mul(.007))))
  const c=texture(noise,world.div(64).add(vec2(seconds.mul(.004),seconds.mul(.002))))
  const ripple=a.rg.sub(.5).mul(.094).add(b.rg.sub(.5).mul(.11)).add(c.rg.sub(.5).mul(.049))
  const normal=normalize(vec3(ripple.x,1,ripple.y))
  const view=normalize(cameraPosition.sub(positionWorld))
  const ray=reflect(view.negate(),normal).toVar()
  const above=texture(sky,skyUV(equirectUV(vec3(ray.x,abs(ray.y).add(.03),ray.z)))).rgb
  let reflected=above.mul(above).mul(1.91).add(.07).toVar()
  const uv=world.sub(vec2(x0-.5,z0-.5)).div(n)
  for(const step of [182,134,96,68,49,35,25,17,11,7,4,2]){
    const cell=texture(bank,uv.add(ray.xz.mul(step/n))).level(float(0)).toVar()
    const hit=smoothstep(.03,1.2,cell.a.mul(85).sub(positionWorld.y.add(ray.y.mul(step))))
    reflected=blend(reflected,cell.rgb.mul(1.24).add(vec3(.016,.022,.03)),hit).toVar()
  }
  const depth=positionWorld.y.sub(texture(bank,uv).a.mul(85))
  const beds=blend(vec3(.061,.154,.117),vec3(.009,.058,.082),smoothstep(.15,4,depth))
  const spec=dot(ray,sunDirection).max(0).pow(1250)
  const fresnel=clip(dot(normal,view),0,1).oneMinus().pow(4)
  const water=blend(beds,reflected,fresnel.mul(.69).add(.21))
    .mul(lakeLight).add(lakeSparkle.mul(spec).mul(float(4.5)))
  const mat=new T.MeshBasicNodeMaterial()
  mat.colorNode=water
  const group=new T.Group()
  for(const lake of basins){
    const path=new T.Shape(lake.shore.map(([x,z])=>new T.Vector2(x,-z)))
    const mesh=new T.Mesh(new T.ShapeGeometry(path).rotateX(-Math.PI*.5),mat)
    mesh.position.y=lake.water
    mesh.name=lake.name;group.add(mesh)
  }
  return {group,seconds}
}

function reeds({island}:North){
  const p:number[]=[],ix:number[]=[],rgb:number[]=[]
  const rnd=random(119431)
  const color=new T.Color()
  for(const {water,shore} of basins){
    for(let i=0;i<shore.length;i++){
      const [x0,z0]=shore[i],[x1,z1]=shore[(i+1)%shore.length]
      const clusters=Math.hypot(x1-x0,z1-z0)*1.6
      for(let j=0;j<clusters;j++){
        const s=rnd(),x=mix(x0,x1,s),z=mix(z0,z1,s)
        if(Math.sin(x*.27+z*.13)+2*rnd()<.48)continue
        for(let l=0;l<19;l++){
          const a=rnd()*TAU,r=rnd()*1.42,bx=x+r*Math.sin(a),bz=z+r*Math.cos(a)
          const y=island.height(bx,bz)-.093
          if(y<water-.6||y>water+.48)continue
          const h=.55+.89*rnd(),dx=.041*Math.sin(a),dz=.041*Math.cos(a)
          const n=p.length/3
          p.push(bx+dx,y,bz+dz,bx-dx,y,bz-dz,bx+.16+3*dz,y+h,bz-3*dx)
          color.setHex(rnd()<.2?0xa58044:0x838437)
          const shade=.64+rnd()*.63
          for(const k of [.31,.44,1])rgb.push(color.r*k*shade,color.g*k*shade,color.b*k*shade)
          ix.push(n,n+1,n+2)
        }
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setIndex(ix);geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.computeVertexNormals()
  const mesh=new T.Mesh(geo,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}))
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}

export async function createNorth(site:North){
  const group=new T.Group()
  const [ponds,station,stone]=await Promise.all([lakes(site),makeBeacon(),granite()])
  const cutting=escarpment(site.island,stone)
  const rushes=reeds(site)
  group.add(ponds.group,cutting,station.group,rushes)
  group.name='Hammerknuden · Ørnebjerget, Hammersø and the old quarries'
  return {group,update(camera:T.Camera,t:number,scale:number,horizon:number){
    const eye=camera.position,d=Math.hypot(eye.x-beacon.x,eye.z-beacon.z)
    group.visible=d<horizon+201
    if(!group.visible)return
    station.update(d,scale)
    rushes.visible=d<360*scale
    ponds.seconds.value=t
    cutting.visible=d<870*scale
  }}
}
