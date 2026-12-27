import {createStage} from '../src/render/stage'
import {Island} from '../src/world/terrain'
import {Network} from '../src/world/network'
import {sample} from '../src/race/line'
import * as T from 'three/webgpu'

const [island,net]=await Promise.all([Island.load(),Network.load()])
const stage=await createStage(document.querySelector('canvas')!,island,net)
const {camera,renderer,roadside}=stage
let t=0
function draw(road=10,s=267,at=13,side=2,target=3,h=1.5,fov=52,pitch=.87,scale=1){
  const r=net.roads[road]
  const p=sample(r.line,s,side),q=sample(r.line,s+at,target)
  camera.position.set(p.x,island.height(p.x,p.z)+h,p.z)
  camera.lookAt(q.x,island.height(q.x,q.z)+pitch,q.z)
  camera.fov=fov;camera.updateProjectionMatrix()
  t+=1/60
  stage.render(t,scale)
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
  const meshes=roadside.group.children.filter(m=>frustum.intersectsObject(m))
  const triangles=meshes.reduce((n,m)=>n+(m as T.Mesh).geometry.index!.count/3,0)
  return {draws:meshes.length,triangles,sceneDraws:renderer.info.render.drawCalls}
}
function bench(){
  const costs:number[]=[]
  let total=0,max=0,calls=0
  for(const id of [3,4,5,6,9,10,11,12,15,16,17,18,19,103,104,105,66,67,68,69,70]){
    const r=net.roads[id]
    for(let i=0;i<r.length;i+=9.1){
      const p=sample(r.line,i)
      camera.position.set(p.x,island.height(p.x,p.z)+1.4,p.z)
      const now=performance.now()
      roadside.update(camera,t)
      const cost=performance.now()-now
      costs.push(cost);total+=cost;max=Math.max(max,cost);calls++
    }
  }
  costs.sort((a,b)=>a-b)
  return {calls,mean:total/calls,median:costs[calls>>1],p95:costs[Math.floor(.95*calls)],p99:costs[Math.floor(.99*calls)],max}
}
draw()
Object.assign(window,{roadtest:{draw,bench,stage,island,net,roadside}})
console.log('READY',stage.backend,JSON.stringify(roadside.group.userData.survey))
