import * as T from 'three/webgpu'
import {clamp} from '../math'
import type {Island} from '../world/terrain'
import type {Scatter} from './scatter'

/** One shared contact patch for small street fixtures. The metre-scale
 * ambient pass loses the feet of benches, posts and shop displays in motion.
 * Fit against the actual ground, once at placement or when a prop is hit. */
export function fixtureContacts(scene:Scatter,island:Island){
  const geometry=new T.PlaneGeometry(2,2,10,8).rotateX(-Math.PI/2)
  const p=geometry.getAttribute('position'),colour=new Float32Array(p.count*4)
  for(let i=0;i<p.count;i++){
    const u=p.getX(i),v=p.getZ(i),r2=u*u+v*v
    const contact=Math.max(0,1-r2)
    colour.set([.006,.008,.013,.59*contact*contact],i*4)
  }
  geometry.setAttribute('color',new T.BufferAttribute(colour,4))
  const material=new T.MeshBasicMaterial({transparent:true,vertexColors:true,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
  const model=scene.model('Street contact',[{geometry,material,shadow:false,receive:false}],56,1.8,280)
  model.lod[0].mesh.renderOrder=-5
  const xAxis=new T.Vector3(),zAxis=new T.Vector3(),up=new T.Vector3(0,1,0)
  const centre=new T.Vector3(),id=new T.Quaternion()
  const y=(x:number,z:number)=>island.height(x,z)
  function basis(m:T.Matrix4,x:number,z:number,c:number,s:number,w:number,d:number){
    const dx=c*w,dz=-s*w,ex=s*d,ez=c*d
    xAxis.set(dx,.5*(y(x+dx,z+dz)-y(x-dx,z-dz)),dz)
    zAxis.set(ex,.5*(y(x+ex,z+ez)-y(x-ex,z-ez)),ez)
    return m.makeBasis(xAxis,up,zAxis).setPosition(x,y(x,z)+.014,z)
  }
  return (x:number,z:number,yaw:number,halfWidth:number,halfDepth:number)=>{
    const stamp=scene.add(model,basis(new T.Matrix4(),x,z,Math.cos(yaw),Math.sin(yaw),halfWidth,halfDepth))
    // Use the physical base of the object. Lifted and tumbling objects
    // must not leave a mark at their previous position.
    return (at:T.Vector3,q:T.Quaternion)=>{
      const x=at.x,z=at.z,floor=y(x,z)
      scene.move(stamp,centre.set(x,floor,z),id)
      const extent=clamp(1-3.5*(at.y-floor-.03),.001,1)
      const a=1-2*(q.y*q.y+q.z*q.z),b=2*(q.w*q.y-q.x*q.z)
      const length=Math.hypot(a,b)
      basis(stamp.matrix,x,z,length>.01?a/length:1,length>.01?b/length:0,extent*halfWidth,extent*halfDepth)
    }
  }
}

export type FixtureContacts=ReturnType<typeof fixtureContacts>
