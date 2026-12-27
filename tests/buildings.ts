import * as T from 'three/webgpu'
import {mrt,output,velocity,vec4} from 'three/tsl'
import {loadArchitecture,type ArchitecturePlacement} from '../src/render/architecture'

/** Change the side culling plane without moving the render camera. Only a
 * building outside the image is added or removed, so a change in the
 * visible image or a motion vector in the centre reveals a batching error. */
export async function inspectBuildings(webgl=false){
  const renderer=new T.WebGPURenderer({forceWebGL:webgl})
  await renderer.init()
  const gpu=!!(renderer.backend as {isWebGPUBackend?:boolean}).isWebGPUBackend
  const w=512,h=288
  renderer.setSize(w,h)
  const target=new T.RenderTarget(w,h,{count:gpu?2:1,depthBuffer:true})
  target.textures[0].name='output'
  if(gpu){
    target.textures[1].name='velocity'
    target.textures[1].type=T.HalfFloatType
    renderer.setMRT(mrt({output,velocity:vec4(velocity.xy,0,1)}))
  }
  renderer.setRenderTarget(target)
  const camera=new T.PerspectiveCamera(54,w/h,.085,3500)
  camera.position.set(0,3,0)
  const scene=new T.Scene()
  scene.add(new T.HemisphereLight('#fff', '#a8b7b2',2))
  const sun=new T.DirectionalLight('#ffdabe',2.4)
  sun.position.set(12,9,12)
  scene.add(sun)
  const results=[]
  for(const count of [6,512]){
    const placements:ArchitecturePlacement[]=[{name:'house1',x:57,y:0,z:-30}]
    for(let i=0;i<5;i++)placements.push({name:'house1',x:(i-2)*12.8,y:0,z:-30,tint:i%2?0xaacccc:0xffddaa})
    while(placements.length<count)placements.push({name:'house1',x:5000,y:0,z:-30})
    const buildings=await loadArchitecture(placements)
    scene.add(buildings.group)
    const batch=buildings.group.getObjectByName('house1 • near') as T.InstancedMesh
    const frames=[]
    let baseline:Uint8Array|undefined
    for(let k=0;k<12;k++){
      camera.rotation.y=k<2||k%2===0?.19:-.19
      buildings.update(camera,k/60,1)
      camera.rotation.y=0
      renderer.render(scene,camera)
      const image=await renderer.readRenderTargetPixelsAsync(target,0,0,w,h) as Uint8Array
      const flow=gpu?await renderer.readRenderTargetPixelsAsync(target,0,0,w,h,1) as Uint16Array:null
      if(k===1)baseline=image
      let visible=0,changed=0,moving=0
      for(let j=0;j<w*h*4;j+=4){
        if(image[j]+image[j+1]+image[j+2]>24)visible++
        if(baseline&&Math.abs(image[j]-baseline[j])+Math.abs(image[j+1]-baseline[j+1])+Math.abs(image[j+2]-baseline[j+2])>12)changed++
        if(flow&&Math.hypot(T.DataUtils.fromHalfFloat(flow[j]),T.DataUtils.fromHalfFloat(flow[j+1]))>.01)moving++
      }
      frames.push({count:batch.count,visible,changed,moving})
    }
    results.push({count,frames})
    buildings.dispose()
  }
  // Objects inside a shorter fog range must remain when Auto drops a
  // level. Only near shells belong in the 160 m shadow neighbourhood.
  const skyline=await loadArchitecture([120,310,510,900,1750].map(d=>({name:'house1',x:0,y:0,z:-d})))
  scene.add(skyline.group)
  renderer.shadowMap.enabled=true
  sun.castShadow=true
  const far=skyline.group.getObjectByName('house1 • far') as T.InstancedMesh
  const levels:{scale:number,visible:number,casters:number}[]=[]
  const before=far.onBeforeShadow
  let casters=-1
  far.onBeforeShadow=function(...args){
    before.apply(this,args)
    casters=far.count
  }
  for(const scale of [.54,1.28,.79,.54]){
    await new Promise(requestAnimationFrame)
    sun.shadow.needsUpdate=true
    casters=-1
    skyline.update(camera,0,scale,1230*scale)
    renderer.render(scene,camera)
    levels.push({scale,visible:far.count,casters})
  }
  skyline.dispose()
  renderer.setRenderTarget(null)
  renderer.setMRT(null)
  target.dispose()
  renderer.dispose()
  return {gpu,results,levels}
}
