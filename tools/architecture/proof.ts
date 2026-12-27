// Local, offline asset turntable. The page receives Blob URLs from proof.mjs.
import * as T from 'three/webgpu'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { loadArchitecture,architectureSize,type ArchitectureName,type ArchitecturePlacement } from '../../src/render/architecture'

const root=globalThis as any
const files:Record<string,string>={}
root.storeFile=(name:string,bytes:string,type:string)=>{
  const raw=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))
  files[name]=URL.createObjectURL(new Blob([raw],{type}))
}
T.DefaultLoadingManager.setURLModifier(url=>files[url.split('/').pop()!]??url)
const scene=new T.Scene()
const sun=new T.DirectionalLight('#ffdfaa',3.65)
sun.castShadow=true
sun.shadow.mapSize.set(1280,1280)
Object.assign(sun.shadow.camera,{top:29,bottom:-29,right:29,left:-29,near:1,far:240})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.normalBias=.021
sun.shadow.bias=-.00015
sun.shadow.radius=1.6
const hemi=new T.HemisphereLight('#cfdeff','#ffdbab',.68)
scene.add(sun,sun.target,hemi)
const floor=new T.Mesh(new T.PlaneGeometry(4000,4000),new T.MeshStandardMaterial({color:0x827957,roughness:.89}))
floor.rotation.x=-Math.PI*.5
floor.receiveShadow=true
scene.add(floor)
const camera=new T.PerspectiveCamera(43,960/540,.072,3100)
let renderer:T.WebGPURenderer
let world:Awaited<ReturnType<typeof loadArchitecture>>
const names=Object.keys(architectureSize) as ArchitectureName[]
const objects:ArchitecturePlacement[]=names.map((name,i)=>({x:(i%5)*1800,z:Math.floor(i/5)*1800,y:0,name}))
root.start=async(gl:boolean,street:boolean)=>{
  renderer=new T.WebGPURenderer({forceWebGL:gl,antialias:true,alpha:false})
  await renderer.init()
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.02
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.setSize(960,540)
  document.body.style.margin='0'
  document.body.replaceChildren(renderer.domElement)
  if(files['baltic.hdr']){
    const sky=await new HDRLoader().loadAsync('baltic.hdr')
    sky.mapping=T.EquirectangularReflectionMapping
    scene.environment=sky
    scene.environmentIntensity=.61
    scene.background=sky
    scene.backgroundIntensity=1
  }else scene.background=new T.Color('#b6d2e5')
  if(street) {
    objects.length=0
    const row:ArchitectureName[]=['house2','house3','bakery','house5','house6','inn','house4','house1']
    for(let i=0;i<42;i++)for(const side of [-1,1]){
      objects.push({name:row[(i*(side<0?5:3)+(side<0?0:1))%row.length],x:side*8.46,y:0,
          z:i*16.36,yaw:-side*Math.PI/2})
    }
  }
  world=await loadArchitecture(objects)
  scene.add(world.group)
  return (renderer.backend as any).isWebGPUBackend?'WebGPU':'WebGL2'
}
root.street=async(s:number)=>{
  floor.material.color.setHex(0x736e68)
  world.group.position.set(0,0,-s)
  camera.position.set(-.84,1.52,0)
  camera.fov=69
  camera.lookAt(1.7,2.9,19.5)
  camera.updateProjectionMatrix()
  sun.position.set(35,62,87)
  world.update(camera,s/23)
  renderer.render(scene,camera)
  await new Promise(resolve=>requestAnimationFrame(resolve))
  renderer.render(scene,camera)
  const active=world.group.children.filter(o=>o.visible) as T.InstancedMesh[]
  return {draws:active.length,visible:active.reduce((a,b)=>a+b.count,0)}
}
root.proof=async(name:ArchitectureName,far=false,variation=0)=>{
  const shift=objects[names.indexOf(name)]
  world.group.position.set(-shift.x,0,-shift.z)
  const [w,d,h]=architectureSize[name]
  const boats=name.includes('boat')||name.includes('cutter')
  floor.material.color.setHex(boats?0x33666e:0x807652)
  const range=Math.max(w,d,h*1.6)*(name==='hammershus'?.708:1)
  const ax=boats?.739:name==='hammershus'?.622:variation===1?-.7:.355
  const lift=boats?.181:name==='hammershus'?.641:variation===1?.557:.267
  const cx=name==='lighthouse'?4.2:0
  const cy=h*.438
  const k=far?4.7:1.
  camera.position.set(cx+range*ax*k,cy+range*lift*k,range*(boats?.596:1.04)*k)
  camera.fov=far?9.8:43
  if(variation===2){
    camera.position.set(-w*.54,1.678,d*.5+3.68)
    camera.fov=67
    camera.lookAt(.0,2.127,d*.5)
  }else camera.lookAt(cx,cy,0)
  camera.updateProjectionMatrix()
  sun.position.set(71,55,89)
  world.update(camera,4.6,far?(name==='hammershus'?.86:name==='dueodde'?.59:name==='farm'?.47:.326):1.24)
  renderer.render(scene,camera)
  await new Promise(resolve=>requestAnimationFrame(resolve))
  renderer.render(scene,camera)
  return world.group.children.filter(o=>o.visible).map(o=>o.name)
}
root.stop=()=>{world.dispose();renderer.dispose()}

